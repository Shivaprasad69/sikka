import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  commitSettlementBatch,
  createBetId,
  createFlushId,
  FLUSH_IDLE_MS,
  FLUSH_INTERVAL_MS,
  FLUSH_MAX_BATCH_SIZE,
  stripUndefined,
  type QueuedSettlementBatch,
} from '../lib/betSettlement';
import { DEFAULT_DEBT_FLOOR, getCurrentSeasonKey, MIN_BET, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import type {
  ApplyLedgerInput,
  BetRecord,
  EconomyLedgerEntry,
  NewBetInput,
  WalletDoc,
} from '../types/casino';
import type { NewSportsTicketInput, SportsTicket } from '../types/sports';

interface WalletContextValue {
  user: User | null;
  authLoading: boolean;
  wallet: WalletDoc;
  displayBalance: number;
  pendingBalanceDelta: number;
  pendingBetsCount: number;
  walletLoading: boolean;
  walletReady: boolean;
  walletError: string | null;
  isInDebt: boolean;
  ledgerEntries: EconomyLedgerEntry[];
  recentBets: BetRecord[];
  reserveBet: (amount: number) => boolean;
  releaseUnsettledBet: (amount: number) => void;
  settleBet: (record: NewBetInput) => BetRecord;
  flushPendingBets: () => Promise<void>;
  clearLocalBetBuffers: () => void;
  depositToVault: (amount: number) => Promise<void>;
  withdrawFromVault: (amount: number) => Promise<void>;
  applyLedgerEntry: (input: ApplyLedgerInput) => Promise<boolean>;
  placeSportsTickets: (tickets: NewSportsTicketInput[]) => Promise<SportsTicket[]>;
}

const DEFAULT_WALLET: WalletDoc = {
  activeBalance: 0,
  vaultBalance: 0,
  debtFloor: DEFAULT_DEBT_FLOOR,
  totalWagered: 0,
  totalWon: 0,
  totalClaimedVana: 0,
  totalClaimedSolara: 0,
  totalPenalties: 0,
  currentSeason: getCurrentSeasonKey(),
  updatedAt: Date.now(),
};

function createDefaultWallet(): WalletDoc {
  return {
    ...DEFAULT_WALLET,
    currentSeason: getCurrentSeasonKey(),
    updatedAt: Date.now(),
  };
}

function normalizeWallet(data: Partial<WalletDoc> | undefined): WalletDoc {
  const normalized: WalletDoc = {
    activeBalance: roundINR(Number(data?.activeBalance ?? 0)),
    vaultBalance: Math.max(0, roundINR(Number(data?.vaultBalance ?? 0))),
    debtFloor: Number(data?.debtFloor ?? DEFAULT_DEBT_FLOOR),
    totalWagered: roundINR(Number(data?.totalWagered ?? 0)),
    totalWon: roundINR(Number(data?.totalWon ?? 0)),
    totalClaimedVana: roundINR(Number(data?.totalClaimedVana ?? 0)),
    totalClaimedSolara: roundINR(Number(data?.totalClaimedSolara ?? 0)),
    totalPenalties: roundINR(Number(data?.totalPenalties ?? 0)),
    currentSeason: data?.currentSeason || getCurrentSeasonKey(),
    updatedAt: Number(data?.updatedAt ?? Date.now()),
  };
  if (typeof data?.lastFlushId === 'string' && data.lastFlushId.length > 0) {
    normalized.lastFlushId = data.lastFlushId;
  }
  return normalized;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [wallet, setWallet] = useState<WalletDoc>(createDefaultWallet);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletReady, setWalletReady] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<EconomyLedgerEntry[]>([]);
  const [recentBets, setRecentBets] = useState<BetRecord[]>([]);

  // Optimistic local ledger state
  const [inFlightBalanceDelta, setInFlightBalanceDelta] = useState(0);
  const [queuedBalanceDelta, setQueuedBalanceDelta] = useState(0);
  const [flushingBalanceDelta, setFlushingBalanceDelta] = useState(0);
  const [pendingBets, setPendingBets] = useState<BetRecord[]>([]);

  // Refs for synchronous access inside rapid-fire loops & timers
  const walletRefState = useRef<WalletDoc>(wallet);
  walletRefState.current = wallet;

  const inFlightBalanceRef = useRef(0);
  const inFlightWageredRef = useRef(0);

  const queuedBetsRef = useRef<BetRecord[]>([]);
  const queuedBalanceRef = useRef(0);
  const queuedWageredRef = useRef(0);
  const queuedWonRef = useRef(0);

  const activeFlushRef = useRef<QueuedSettlementBatch | null>(null);
  const flushPromiseRef = useRef<Promise<void> | null>(null);

  const intervalTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const clearFlushTimers = useCallback(() => {
    if (intervalTimerRef.current !== null) {
      window.clearInterval(intervalTimerRef.current);
      intervalTimerRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const syncPendingStateFromRefs = useCallback(() => {
    setInFlightBalanceDelta(roundINR(inFlightBalanceRef.current));
    setQueuedBalanceDelta(roundINR(queuedBalanceRef.current));
    setFlushingBalanceDelta(roundINR(activeFlushRef.current?.balanceDelta ?? 0));
    setPendingBets([...queuedBetsRef.current]);
  }, []);

  const flushPendingBets = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;

    if (flushPromiseRef.current) {
      await flushPromiseRef.current;
    }

    while (queuedBetsRef.current.length > 0) {
      const batchPayload: QueuedSettlementBatch = {
        flushId: createFlushId(),
        bets: [...queuedBetsRef.current],
        balanceDelta: roundINR(queuedBalanceRef.current),
        wageredDelta: roundINR(queuedWageredRef.current),
        wonDelta: roundINR(queuedWonRef.current),
      };

      // Move from queued -> activeFlush atomically in refs
      queuedBetsRef.current = [];
      queuedBalanceRef.current = 0;
      queuedWageredRef.current = 0;
      queuedWonRef.current = 0;
      activeFlushRef.current = batchPayload;

      if (queuedBetsRef.current.length === 0) {
        clearFlushTimers();
      }
      syncPendingStateFromRefs();

      const run = (async () => {
        try {
          await commitSettlementBatch(db, activeUser.uid, batchPayload);
          if (activeFlushRef.current?.flushId === batchPayload.flushId) {
            window.setTimeout(() => {
              if (activeFlushRef.current?.flushId === batchPayload.flushId) {
                activeFlushRef.current = null;
                syncPendingStateFromRefs();
              }
            }, 300);
          }
        } catch (err: unknown) {
          if (activeFlushRef.current?.flushId === batchPayload.flushId) {
            activeFlushRef.current = null;
          }
          queuedBetsRef.current = [...batchPayload.bets, ...queuedBetsRef.current];
          queuedBalanceRef.current = roundINR(queuedBalanceRef.current + batchPayload.balanceDelta);
          queuedWageredRef.current = roundINR(queuedWageredRef.current + batchPayload.wageredDelta);
          queuedWonRef.current = roundINR(queuedWonRef.current + batchPayload.wonDelta);
          syncPendingStateFromRefs();
          setWalletError(
            err instanceof Error ? `Bet sync delayed: ${err.message}` : 'Bet sync delayed.',
          );
        } finally {
          flushPromiseRef.current = null;
        }
      })();

      flushPromiseRef.current = run;
      await run;
    }
  }, [clearFlushTimers, syncPendingStateFromRefs]);

  const scheduleFlush = useCallback(() => {
    if (queuedBetsRef.current.length >= FLUSH_MAX_BATCH_SIZE) {
      void flushPendingBets();
      return;
    }

    if (intervalTimerRef.current === null) {
      intervalTimerRef.current = window.setInterval(() => {
        if (queuedBetsRef.current.length > 0) {
          void flushPendingBets();
        } else {
          clearFlushTimers();
        }
      }, FLUSH_INTERVAL_MS);
    }

    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      if (queuedBetsRef.current.length > 0) {
        void flushPendingBets();
      }
    }, FLUSH_IDLE_MS);
  }, [clearFlushTimers, flushPendingBets]);

  // Flush when tab becomes hidden
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && queuedBetsRef.current.length > 0) {
        void flushPendingBets();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [flushPendingBets]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (!firebaseUser) {
        clearFlushTimers();
        inFlightBalanceRef.current = 0;
        inFlightWageredRef.current = 0;
        queuedBetsRef.current = [];
        queuedBalanceRef.current = 0;
        queuedWageredRef.current = 0;
        queuedWonRef.current = 0;
        activeFlushRef.current = null;
        syncPendingStateFromRefs();
        setWallet(createDefaultWallet());
        setWalletReady(false);
        setLedgerEntries([]);
        setRecentBets([]);
        setWalletError(null);
      }
    });
    return unsubscribe;
  }, [clearFlushTimers, syncPendingStateFromRefs]);

  useEffect(() => {
    if (!user) {
      setWalletLoading(false);
      setWalletReady(false);
      return;
    }

    setWalletLoading(true);
    setWalletReady(false);
    setWalletError(null);

    const walletRef = doc(db, 'users', user.uid, 'casino', 'wallet');
    const unsubWallet = onSnapshot(
      walletRef,
      (snap) => {
        if (!snap.exists()) {
          const initial = createDefaultWallet();
          void setDoc(walletRef, stripUndefined(initial)).catch((err: unknown) => {
            setWalletError(err instanceof Error ? err.message : 'Failed to initialize wallet.');
          });
          setWallet(initial);
          setWalletLoading(false);
          setWalletReady(true);
          return;
        }
        const nextWallet = normalizeWallet(snap.data() as Partial<WalletDoc>);
        if (
          activeFlushRef.current &&
          nextWallet.lastFlushId &&
          nextWallet.lastFlushId === activeFlushRef.current.flushId
        ) {
          activeFlushRef.current = null;
          setFlushingBalanceDelta(0);
        }
        setWallet(nextWallet);
        setWalletLoading(false);
        setWalletReady(true);
      },
      (err) => {
        setWalletError(err.message);
        setWalletLoading(false);
      },
    );

    const ledgerRef = collection(db, 'users', user.uid, 'economyLedger');
    const ledgerQuery = query(ledgerRef, orderBy('createdAt', 'desc'), limit(25));
    const unsubLedger = onSnapshot(
      ledgerQuery,
      (snap) => {
        const items: EconomyLedgerEntry[] = snap.docs.map((d) => {
          const data = d.data() as Omit<EconomyLedgerEntry, 'id'>;
          return {
            id: d.id,
            source: data.source,
            amount: roundINR(Number(data.amount ?? 0)),
            label: String(data.label ?? ''),
            dateKey: String(data.dateKey ?? ''),
            createdAt: Number(data.createdAt ?? 0),
          };
        });
        setLedgerEntries(items);
      },
      () => {
        // Non-fatal if index or rules are restricted; wallet remains primary.
      },
    );

    // Hydrate latest 50 bets once on login
    const betsRef = collection(db, 'users', user.uid, 'casinoBets');
    const betsQuery = query(betsRef, orderBy('createdAt', 'desc'), limit(50));
    void getDocs(betsQuery)
      .then((snap) => {
        const loaded: BetRecord[] = snap.docs.map((d) => {
          const data = d.data() as Partial<BetRecord>;
          return {
            id: d.id,
            game: data.game || 'mines',
            betAmount: roundINR(Number(data.betAmount ?? 0)),
            multiplier: Number(data.multiplier ?? 0),
            payout: roundINR(Number(data.payout ?? 0)),
            profit: roundINR(Number(data.profit ?? 0)),
            meta: data.meta && typeof data.meta === 'object' ? data.meta : {},
            season: String(data.season ?? ''),
            createdAt: Number(data.createdAt ?? 0),
          };
        });
        setRecentBets((prev) => {
          const merged = [...prev, ...loaded];
          const seen = new Set<string>();
          return merged
            .filter((b) => {
              if (seen.has(b.id)) return false;
              seen.add(b.id);
              return true;
            })
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 50);
        });
      })
      .catch(() => {
        // Non-fatal on fresh account
      });

    return () => {
      unsubWallet();
      unsubLedger();
    };
  }, [user]);

  const pendingBalanceDelta = roundINR(
    inFlightBalanceDelta + queuedBalanceDelta + flushingBalanceDelta,
  );
  const displayBalance = roundINR(wallet.activeBalance + pendingBalanceDelta);
  const isInDebt = displayBalance < 0;

  const getSyncDisplayBalance = useCallback(() => {
    const pending =
      inFlightBalanceRef.current +
      queuedBalanceRef.current +
      (activeFlushRef.current?.balanceDelta ?? 0);
    return roundINR(walletRefState.current.activeBalance + pending);
  }, []);

  const reserveBet = useCallback(
    (rawAmount: number): boolean => {
      const amount = roundINR(rawAmount);
      const currentDisplay = getSyncDisplayBalance();
      if (currentDisplay < 0) return false;
      if (!Number.isFinite(amount) || amount < MIN_BET) return false;
      if (amount > currentDisplay) return false;

      inFlightBalanceRef.current = roundINR(inFlightBalanceRef.current - amount);
      inFlightWageredRef.current = roundINR(inFlightWageredRef.current + amount);
      syncPendingStateFromRefs();
      sfx.betPlace();
      return true;
    },
    [getSyncDisplayBalance, syncPendingStateFromRefs],
  );

  const releaseUnsettledBet = useCallback(
    (rawAmount: number): void => {
      const amount = roundINR(rawAmount);
      if (amount <= 0) return;
      inFlightBalanceRef.current = roundINR(inFlightBalanceRef.current + amount);
      inFlightWageredRef.current = Math.max(0, roundINR(inFlightWageredRef.current - amount));
      syncPendingStateFromRefs();
    },
    [syncPendingStateFromRefs],
  );

  const settleBet = useCallback(
    (input: NewBetInput): BetRecord => {
      const betAmount = roundINR(input.betAmount);
      const payout = roundINR(input.payout);
      const profit = roundINR(payout - betAmount);

      const fullRecord: BetRecord = {
        ...input,
        betAmount,
        payout,
        profit,
        id: createBetId(),
        season: walletRefState.current.currentSeason || getCurrentSeasonKey(),
        createdAt: Date.now(),
      };

      inFlightBalanceRef.current = roundINR(inFlightBalanceRef.current + betAmount);
      inFlightWageredRef.current = Math.max(0, roundINR(inFlightWageredRef.current - betAmount));

      queuedBalanceRef.current = roundINR(queuedBalanceRef.current + profit);
      queuedWageredRef.current = roundINR(queuedWageredRef.current + betAmount);
      queuedWonRef.current = roundINR(queuedWonRef.current + payout);
      queuedBetsRef.current = [...queuedBetsRef.current, fullRecord];

      syncPendingStateFromRefs();
      setRecentBets((prev) => [fullRecord, ...prev].slice(0, 50));
      scheduleFlush();

      return fullRecord;
    },
    [scheduleFlush, syncPendingStateFromRefs],
  );

  const depositToVault = useCallback(
    async (rawAmount: number) => {
      if (!user) throw new Error('Sign in required.');
      const amount = roundINR(rawAmount);
      if (amount <= 0) {
        sfx.error();
        throw new Error('Enter a deposit amount greater than ₹0.00.');
      }

      if (amount > getSyncDisplayBalance()) {
        sfx.error();
        throw new Error('Insufficient active balance for this vault deposit.');
      }

      await flushPendingBets();

      const walletRef = doc(db, 'users', user.uid, 'casino', 'wallet');
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(walletRef);
        const current = snap.exists()
          ? normalizeWallet(snap.data() as Partial<WalletDoc>)
          : createDefaultWallet();

        if (current.activeBalance < amount) {
          throw new Error('Insufficient active balance for this vault deposit.');
        }

        const nextActive = roundINR(current.activeBalance - amount);
        const nextVault = roundINR(current.vaultBalance + amount);

        tx.set(
          walletRef,
          stripUndefined({
            ...current,
            activeBalance: nextActive,
            vaultBalance: nextVault,
            updatedAt: Date.now(),
          }),
          { merge: true },
        );
      });

      sfx.vaultLock();
    },
    [flushPendingBets, getSyncDisplayBalance, user],
  );

  const withdrawFromVault = useCallback(
    async (rawAmount: number) => {
      if (!user) throw new Error('Sign in required.');
      const amount = roundINR(rawAmount);
      if (amount <= 0) {
        sfx.error();
        throw new Error('Enter a withdrawal amount greater than ₹0.00.');
      }

      await flushPendingBets();

      const walletRef = doc(db, 'users', user.uid, 'casino', 'wallet');
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(walletRef);
        const current = snap.exists()
          ? normalizeWallet(snap.data() as Partial<WalletDoc>)
          : createDefaultWallet();

        if (current.vaultBalance < amount) {
          throw new Error('Insufficient vault balance.');
        }

        const nextVault = roundINR(current.vaultBalance - amount);
        const nextActive = roundINR(current.activeBalance + amount);

        tx.set(
          walletRef,
          stripUndefined({
            ...current,
            activeBalance: nextActive,
            vaultBalance: nextVault,
            updatedAt: Date.now(),
          }),
          { merge: true },
        );
      });

      sfx.vaultUnlock();
    },
    [flushPendingBets, user],
  );

  const applyLedgerEntry = useCallback(
    async (input: ApplyLedgerInput): Promise<boolean> => {
      if (!user) throw new Error('Sign in required.');
      const cleanAmount = roundINR(input.amount);
      if (cleanAmount === 0) return false;

      await flushPendingBets();

      const walletRef = doc(db, 'users', user.uid, 'casino', 'wallet');
      const entryRef = doc(db, 'users', user.uid, 'economyLedger', input.entryId);

      const applied = await runTransaction(db, async (tx) => {
        const existingEntry = await tx.get(entryRef);
        if (existingEntry.exists()) {
          return false;
        }

        const walletSnap = await tx.get(walletRef);
        const current = walletSnap.exists()
          ? normalizeWallet(walletSnap.data() as Partial<WalletDoc>)
          : createDefaultWallet();

        const rawNext = roundINR(current.activeBalance + cleanAmount);
        const clampedActive =
          cleanAmount < 0 ? Math.max(current.debtFloor, rawNext) : rawNext;

        const now = Date.now();
        const ledgerPayload: Omit<EconomyLedgerEntry, 'id'> = {
          source: input.source,
          amount: cleanAmount,
          label: input.label,
          dateKey: input.dateKey,
          createdAt: now,
        };

        tx.set(entryRef, stripUndefined(ledgerPayload));
        tx.set(
          walletRef,
          stripUndefined({
            ...current,
            activeBalance: clampedActive,
            totalClaimedVana:
              input.source === 'vana' && cleanAmount > 0
                ? roundINR(current.totalClaimedVana + cleanAmount)
                : current.totalClaimedVana,
            totalClaimedSolara:
              input.source === 'solara' && cleanAmount > 0
                ? roundINR(current.totalClaimedSolara + cleanAmount)
                : current.totalClaimedSolara,
            totalPenalties:
              cleanAmount < 0
                ? roundINR(current.totalPenalties + Math.abs(cleanAmount))
                : current.totalPenalties,
            updatedAt: now,
          }),
          { merge: true },
        );

        return true;
      });

      return applied;
    },
    [flushPendingBets, user],
  );

  const clearLocalBetBuffers = useCallback(() => {
    clearFlushTimers();
    inFlightBalanceRef.current = 0;
    inFlightWageredRef.current = 0;
    queuedBetsRef.current = [];
    queuedBalanceRef.current = 0;
    queuedWageredRef.current = 0;
    queuedWonRef.current = 0;
    activeFlushRef.current = null;
    syncPendingStateFromRefs();
    setRecentBets([]);
  }, [clearFlushTimers, syncPendingStateFromRefs]);

  const placeSportsTickets = useCallback(
    async (inputs: NewSportsTicketInput[]): Promise<SportsTicket[]> => {
      if (!user) throw new Error('Sign in required.');
      if (inputs.length === 0) throw new Error('Add at least one selection to place a bet.');

      const totalStake = roundINR(inputs.reduce((sum, t) => sum + roundINR(t.stake), 0));
      if (totalStake < MIN_BET) {
        throw new Error('Minimum stake is ₹0.10.');
      }

      const currentDisplay = getSyncDisplayBalance();
      if (currentDisplay < 0) {
        throw new Error('Tables are locked while account is in debt.');
      }
      if (totalStake > currentDisplay) {
        throw new Error('Insufficient balance for this sportsbook wager.');
      }

      if (!reserveBet(totalStake)) {
        throw new Error('Unable to reserve stake.');
      }

      try {
        await flushPendingBets();

        const now = Date.now();
        const season = walletRefState.current.currentSeason || getCurrentSeasonKey();
        const createdTickets: SportsTicket[] = inputs.map((item) => ({
          ...item,
          id: `sb_${createBetId()}`,
          stake: roundINR(item.stake),
          potentialPayout: roundINR(item.potentialPayout),
          payout: 0,
          profit: 0,
          season,
          createdAt: now,
        }));

        const flushId = createFlushId();
        inFlightBalanceRef.current = roundINR(inFlightBalanceRef.current + totalStake);
        inFlightWageredRef.current = Math.max(0, roundINR(inFlightWageredRef.current - totalStake));

        activeFlushRef.current = {
          flushId,
          bets: [],
          balanceDelta: -totalStake,
          wageredDelta: totalStake,
          wonDelta: 0,
        };
        syncPendingStateFromRefs();

        const batch = writeBatch(db);
        const walletRef = doc(db, 'users', user.uid, 'casino', 'wallet');
        batch.set(
          walletRef,
          stripUndefined({
            activeBalance: increment(-totalStake),
            totalWagered: increment(totalStake),
            updatedAt: now,
            lastFlushId: flushId,
          }),
          { merge: true },
        );

        for (const ticket of createdTickets) {
          const ticketRef = doc(db, 'users', user.uid, 'sportsBets', ticket.id);
          const cleanLegs = ticket.legs.map((l) =>
            stripUndefined(l as unknown as Record<string, unknown>),
          );
          batch.set(
            ticketRef,
            stripUndefined({
              ...ticket,
              legs: cleanLegs,
            }),
          );
        }

        await batch.commit();

        window.setTimeout(() => {
          if (activeFlushRef.current?.flushId === flushId) {
            activeFlushRef.current = null;
            syncPendingStateFromRefs();
          }
        }, 300);

        return createdTickets;
      } catch (err) {
        activeFlushRef.current = null;
        inFlightBalanceRef.current = 0;
        inFlightWageredRef.current = 0;
        syncPendingStateFromRefs();
        throw err;
      }
    },
    [flushPendingBets, getSyncDisplayBalance, reserveBet, syncPendingStateFromRefs, user],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      user,
      authLoading,
      wallet,
      displayBalance,
      pendingBalanceDelta,
      pendingBetsCount: pendingBets.length,
      walletLoading,
      walletReady,
      walletError,
      isInDebt,
      ledgerEntries,
      recentBets,
      reserveBet,
      releaseUnsettledBet,
      settleBet,
      flushPendingBets,
      clearLocalBetBuffers,
      depositToVault,
      withdrawFromVault,
      applyLedgerEntry,
      placeSportsTickets,
    }),
    [
      user,
      authLoading,
      wallet,
      displayBalance,
      pendingBalanceDelta,
      pendingBets.length,
      walletLoading,
      walletReady,
      walletError,
      isInDebt,
      ledgerEntries,
      recentBets,
      reserveBet,
      releaseUnsettledBet,
      settleBet,
      flushPendingBets,
      clearLocalBetBuffers,
      depositToVault,
      withdrawFromVault,
      applyLedgerEntry,
      placeSportsTickets,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used within WalletProvider');
  }
  return ctx;
}
