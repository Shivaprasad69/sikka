import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { useWallet } from './WalletContext';
import { useToast } from '../components/Toast';
import { wipeAllSikkaData } from '../lib/backupAndWipe';
import { db } from '../lib/firebase';
import { formatINR, getCurrentSeasonKey } from '../lib/format';
import {
  buyFreezePassTx,
  claimSolaraDeltasTx,
  claimVanaDeltasTx,
  createDefaultSyncState,
  evaluateAndApplyPenalties,
  normalizeSyncState,
} from '../lib/penaltyEngine';
import { checkAndRunSeasonReset } from '../lib/seasonReset';
import { sfx } from '../lib/sfx';
import {
  connectSolaraWithGoogle,
  disconnectSolara,
  subscribeSolaraAuth,
} from '../lib/solaraFirebase';
import {
  computeSolaraClaimablesForSeason,
  fetchSolaraDailyScores,
  type SolaraClaimableDay,
  type SolaraDaySummary,
} from '../lib/solaraSync';
import {
  computeVanaClaimablesForSeason,
  DEFAULT_VANA_PREFERENCES,
  fetchVanaReadOnlySnapshot,
  getCurrentStudyDate,
  type VanaClaimableDay,
  type VanaReadSnapshot,
} from '../lib/vanaSync';
import type { AppliedPenaltyInfo, CasinoSyncState, SeasonArchiveDoc } from '../types/casino';

interface SyncContextValue {
  syncState: CasinoSyncState;
  vanaSnapshot: VanaReadSnapshot;
  vanaLoading: boolean;
  vanaError: string | null;
  vanaClaimables: VanaClaimableDay[];
  vanaTotalUnclaimed: number;
  claimingVana: boolean;
  refreshVanaSync: (runPenaltyCheck?: boolean) => Promise<AppliedPenaltyInfo[]>;
  claimVanaDeltas: () => Promise<void>;

  solaraUser: User | null;
  solaraLoading: boolean;
  solaraError: string | null;
  solaraClaimables: SolaraClaimableDay[];
  solaraTotalUnclaimed: number;
  solaraLatestDay: SolaraDaySummary | null;
  claimingSolara: boolean;
  connectSolara: () => Promise<void>;
  disconnectSolaraAccount: () => Promise<void>;
  refreshSolaraSync: () => Promise<void>;
  claimSolaraDeltas: () => Promise<void>;

  recentPenalties: AppliedPenaltyInfo[];
  dismissPenalties: () => void;
  checkingPenalties: boolean;
  checkPenaltiesNow: () => Promise<void>;

  completedSeasonArchive: SeasonArchiveDoc | null;
  dismissSeasonModal: () => void;
  wipeAllData: () => Promise<void>;
  buyingFreezePass: boolean;
  buyFreezePass: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, wallet, walletReady, flushPendingBets, clearLocalBetBuffers } = useWallet();
  const { showToast } = useToast();

  const initialStudyDate = getCurrentStudyDate(DEFAULT_VANA_PREFERENCES.dayResetHour);
  const [syncState, setSyncState] = useState<CasinoSyncState>(() =>
    createDefaultSyncState(initialStudyDate),
  );
  const [syncResolved, setSyncResolved] = useState(false);

  // Vana state
  const [vanaSnapshot, setVanaSnapshot] = useState<VanaReadSnapshot>({
    preferences: DEFAULT_VANA_PREFERENCES,
    currentStudyDate: initialStudyDate,
    secondsByDate: {},
  });
  const [vanaLoading, setVanaLoading] = useState(false);
  const [vanaError, setVanaError] = useState<string | null>(null);
  const [claimingVana, setClaimingVana] = useState(false);

  // Solara state
  const [solaraUser, setSolaraUser] = useState<User | null>(null);
  const [solaraScores, setSolaraScores] = useState<Map<string, SolaraDaySummary>>(
    () => new Map(),
  );
  const [solaraLoading, setSolaraLoading] = useState(false);
  const [solaraError, setSolaraError] = useState<string | null>(null);
  const [claimingSolara, setClaimingSolara] = useState(false);

  // Penalty & Season Reset state
  const [recentPenalties, setRecentPenalties] = useState<AppliedPenaltyInfo[]>([]);
  const [checkingPenalties, setCheckingPenalties] = useState(false);
  const [completedSeasonArchive, setCompletedSeasonArchive] =
    useState<SeasonArchiveDoc | null>(null);
  const [buyingFreezePass, setBuyingFreezePass] = useState(false);

  const initialPenaltyRanForUidRef = useRef<string | null>(null);
  const seasonResetCheckedForUidRef = useRef<string | null>(null);

  // Subscribe to secondary Solara Auth
  useEffect(() => {
    const unsub = subscribeSolaraAuth((sUser) => {
      setSolaraUser(sUser);
      if (!sUser) {
        setSolaraScores(new Map());
        setSolaraError(null);
      }
    });
    return unsub;
  }, []);

  // Subscribe to users/{uid}/casino/syncState
  useEffect(() => {
    if (!user) {
      initialPenaltyRanForUidRef.current = null;
      seasonResetCheckedForUidRef.current = null;
      setSyncResolved(false);
      setSyncState(createDefaultSyncState(getCurrentStudyDate(4)));
      setVanaSnapshot({
        preferences: DEFAULT_VANA_PREFERENCES,
        currentStudyDate: getCurrentStudyDate(4),
        secondsByDate: {},
      });
      setRecentPenalties([]);
      setCompletedSeasonArchive(null);
      return;
    }

    const syncRef = doc(db, 'users', user.uid, 'casino', 'syncState');
    const unsub = onSnapshot(
      syncRef,
      (snap) => {
        if (snap.exists()) {
          setSyncState(
            normalizeSyncState(
              snap.data() as Partial<CasinoSyncState>,
              vanaSnapshot.currentStudyDate,
            ),
          );
        }
        setSyncResolved(true);
      },
      () => {
        setSyncResolved(true);
      },
    );

    return unsub;
  }, [user, vanaSnapshot.currentStudyDate]);

  const refreshVanaSync = useCallback(
    async (runPenaltyCheck = false): Promise<AppliedPenaltyInfo[]> => {
      if (!user) return [];
      setVanaLoading(true);
      setVanaError(null);
      try {
        const snapshot = await fetchVanaReadOnlySnapshot(db, user.uid);
        setVanaSnapshot(snapshot);

        if (runPenaltyCheck) {
          await flushPendingBets();
          const {
            syncState: nextSync,
            appliedPenalties,
            newlyFrozenDates,
          } = await evaluateAndApplyPenalties(db, user.uid, snapshot);
          setSyncState(nextSync);
          setSyncResolved(true);
          if (newlyFrozenDates.length > 0) {
            sfx.vaultUnlock();
            for (const frozen of newlyFrozenDates) {
              showToast(
                `Freeze Pass auto-used for ${frozen.dateKey} — Penalty blocked (${frozen.remainingPasses} left)`,
                'info',
              );
            }
          }
          if (appliedPenalties.length > 0) {
            setRecentPenalties((prev) => {
              const seen = new Set(prev.map((p) => p.dateKey));
              const merged = [...prev];
              for (const p of appliedPenalties) {
                if (!seen.has(p.dateKey)) merged.push(p);
              }
              return merged;
            });
            const totalPen = appliedPenalties.reduce((acc, p) => acc + p.amount, 0);
            sfx.error();
            showToast(
              `Penalty applied: -${formatINR(totalPen)} across ${appliedPenalties.length} day(s)`,
              'error',
            );
          }
          return appliedPenalties;
        }
        return [];
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to sync Vana Clock.';
        setVanaError(message);
        return [];
      } finally {
        setVanaLoading(false);
      }
    },
    [flushPendingBets, showToast, user],
  );

  // Automatic Vana sync + penalty check once per user login
  useEffect(() => {
    if (!user) return;
    if (initialPenaltyRanForUidRef.current === user.uid) return;
    initialPenaltyRanForUidRef.current = user.uid;
    void refreshVanaSync(true);
  }, [refreshVanaSync, user]);

  // Monthly Season Auto-Reset Check once wallet & syncState have resolved
  useEffect(() => {
    if (!user || !walletReady || !syncResolved) return;
    if (seasonResetCheckedForUidRef.current === user.uid) return;
    seasonResetCheckedForUidRef.current = user.uid;

    const currentMonthKey = getCurrentSeasonKey();
    if (!wallet.currentSeason || wallet.currentSeason >= currentMonthKey) return;

    void (async () => {
      try {
        await flushPendingBets();
        const archived = await checkAndRunSeasonReset(db, user.uid, currentMonthKey);
        if (archived) {
          setCompletedSeasonArchive(archived);
          if (archived.badgeTier === 'broken_stone') {
            sfx.error();
          } else {
            sfx.winBig();
          }
        }
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? `Season archive notice: ${err.message}` : 'Season reset delayed.',
          'error',
        );
      }
    })();
  }, [flushPendingBets, showToast, syncResolved, user, wallet.currentSeason, walletReady]);

  const refreshSolaraSync = useCallback(async () => {
    if (!solaraUser) return;
    setSolaraLoading(true);
    setSolaraError(null);
    try {
      const scores = await fetchSolaraDailyScores(solaraUser.uid);
      setSolaraScores(scores);
    } catch (err: unknown) {
      setSolaraError(err instanceof Error ? err.message : 'Failed to read Solara workouts.');
    } finally {
      setSolaraLoading(false);
    }
  }, [solaraUser]);

  useEffect(() => {
    if (solaraUser) {
      void refreshSolaraSync();
    }
  }, [refreshSolaraSync, solaraUser]);

  const activeSeasonKey = useMemo(() => {
    if (vanaSnapshot.currentStudyDate.length >= 7) {
      return vanaSnapshot.currentStudyDate.slice(0, 7);
    }
    return wallet.currentSeason || getCurrentSeasonKey();
  }, [vanaSnapshot.currentStudyDate, wallet.currentSeason]);

  const { days: vanaClaimables, totalUnclaimed: vanaTotalUnclaimed } = useMemo(
    () =>
      computeVanaClaimablesForSeason(
        vanaSnapshot.secondsByDate,
        syncState.claimedVanaByDate,
        activeSeasonKey,
      ),
    [activeSeasonKey, syncState.claimedVanaByDate, vanaSnapshot.secondsByDate],
  );

  const {
    days: solaraClaimables,
    totalUnclaimed: solaraTotalUnclaimed,
    latestDay: solaraLatestDay,
  } = useMemo(
    () =>
      computeSolaraClaimablesForSeason(
        solaraScores,
        syncState.claimedSolaraByDate,
        activeSeasonKey,
      ),
    [activeSeasonKey, solaraScores, syncState.claimedSolaraByDate],
  );

  const claimVanaDeltas = useCallback(async () => {
    if (!user || claimingVana) return;
    setClaimingVana(true);
    try {
      await flushPendingBets();
      const { claimedAmount, daysClaimed } = await claimVanaDeltasTx(
        db,
        user.uid,
        vanaClaimables,
        vanaSnapshot.currentStudyDate,
      );
      if (claimedAmount > 0) {
        sfx.coinClaim();
        showToast(
          `Claimed +${formatINR(claimedAmount)} from Vana Clock (${daysClaimed} day${daysClaimed === 1 ? '' : 's'})`,
          'win',
        );
      } else {
        sfx.click();
        showToast('No unclaimed Vana Clock study chips right now.', 'info');
      }
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Vana claim failed.', 'error');
    } finally {
      setClaimingVana(false);
    }
  }, [
    claimingVana,
    flushPendingBets,
    showToast,
    user,
    vanaClaimables,
    vanaSnapshot.currentStudyDate,
  ]);

  const claimSolaraDeltas = useCallback(async () => {
    if (!user || !solaraUser || claimingSolara) return;
    setClaimingSolara(true);
    try {
      await flushPendingBets();
      const { claimedAmount, daysClaimed } = await claimSolaraDeltasTx(
        db,
        user.uid,
        solaraClaimables,
        vanaSnapshot.currentStudyDate,
      );
      if (claimedAmount > 0) {
        sfx.coinClaim();
        showToast(
          `Claimed +${formatINR(claimedAmount)} from Solara (${daysClaimed} workout day${daysClaimed === 1 ? '' : 's'})`,
          'win',
        );
      } else {
        sfx.click();
        showToast('No unclaimed Solara workout chips right now.', 'info');
      }
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Solara claim failed.', 'error');
    } finally {
      setClaimingSolara(false);
    }
  }, [
    claimingSolara,
    flushPendingBets,
    showToast,
    solaraClaimables,
    solaraUser,
    user,
    vanaSnapshot.currentStudyDate,
  ]);

  const connectSolara = useCallback(async () => {
    try {
      sfx.click();
      await connectSolaraWithGoogle();
    } catch (err: unknown) {
      sfx.error();
      showToast(
        err instanceof Error ? err.message : 'Could not connect Solara account.',
        'error',
      );
    }
  }, [showToast]);

  const disconnectSolaraAccount = useCallback(async () => {
    try {
      sfx.click();
      await disconnectSolara();
      showToast('Solara account disconnected.', 'info');
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Disconnect failed.', 'error');
    }
  }, [showToast]);

  const checkPenaltiesNow = useCallback(async () => {
    if (!user || checkingPenalties) return;
    setCheckingPenalties(true);
    try {
      const applied = await refreshVanaSync(true);
      if (applied.length === 0) {
        sfx.click();
        showToast('Penalty check complete — no new missed days.', 'gold');
      }
    } finally {
      setCheckingPenalties(false);
    }
  }, [checkingPenalties, refreshVanaSync, showToast, user]);

  const wipeAllData = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    clearLocalBetBuffers();
    await wipeAllSikkaData(user.uid, vanaSnapshot.currentStudyDate);
    setRecentPenalties([]);
    setCompletedSeasonArchive(null);
    setSyncState(createDefaultSyncState(vanaSnapshot.currentStudyDate));
    await refreshVanaSync(false);
    if (solaraUser) {
      await refreshSolaraSync();
    }
  }, [
    clearLocalBetBuffers,
    refreshSolaraSync,
    refreshVanaSync,
    solaraUser,
    user,
    vanaSnapshot.currentStudyDate,
  ]);

  const dismissPenalties = useCallback(() => {
    setRecentPenalties([]);
  }, []);

  const dismissSeasonModal = useCallback(() => {
    setCompletedSeasonArchive(null);
  }, []);

  const buyFreezePass = useCallback(async () => {
    if (!user || buyingFreezePass) return;
    setBuyingFreezePass(true);
    try {
      await flushPendingBets();
      const res = await buyFreezePassTx(db, user.uid, vanaSnapshot.currentStudyDate);
      sfx.vaultLock();
      showToast(
        `Vana Clock 1-Day Freeze Pass acquired (${res.newFreezePasses}/3 held)`,
        'gold',
      );
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Freeze Pass purchase failed.', 'error');
    } finally {
      setBuyingFreezePass(false);
    }
  }, [buyingFreezePass, flushPendingBets, showToast, user, vanaSnapshot.currentStudyDate]);

  const value = useMemo<SyncContextValue>(
    () => ({
      syncState,
      vanaSnapshot,
      vanaLoading,
      vanaError,
      vanaClaimables,
      vanaTotalUnclaimed,
      claimingVana,
      refreshVanaSync,
      claimVanaDeltas,

      solaraUser,
      solaraLoading,
      solaraError,
      solaraClaimables,
      solaraTotalUnclaimed,
      solaraLatestDay,
      claimingSolara,
      connectSolara,
      disconnectSolaraAccount,
      refreshSolaraSync,
      claimSolaraDeltas,

      recentPenalties,
      dismissPenalties,
      checkingPenalties,
      checkPenaltiesNow,

      completedSeasonArchive,
      dismissSeasonModal,
      wipeAllData,
      buyingFreezePass,
      buyFreezePass,
    }),
    [
      syncState,
      vanaSnapshot,
      vanaLoading,
      vanaError,
      vanaClaimables,
      vanaTotalUnclaimed,
      claimingVana,
      refreshVanaSync,
      claimVanaDeltas,
      solaraUser,
      solaraLoading,
      solaraError,
      solaraClaimables,
      solaraTotalUnclaimed,
      solaraLatestDay,
      claimingSolara,
      connectSolara,
      disconnectSolaraAccount,
      refreshSolaraSync,
      claimSolaraDeltas,
      recentPenalties,
      dismissPenalties,
      checkingPenalties,
      checkPenaltiesNow,
      completedSeasonArchive,
      dismissSeasonModal,
      wipeAllData,
      buyingFreezePass,
      buyFreezePass,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSync must be used within SyncProvider');
  }
  return ctx;
}
