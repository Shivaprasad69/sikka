import { doc, runTransaction, type Firestore } from 'firebase/firestore';
import { stripUndefined } from './betSettlement';
import { DEFAULT_DEBT_FLOOR, getCurrentSeasonKey, roundINR } from './format';
import { type SolaraClaimableDay } from './solaraSync';
import {
  formatStudyDuration,
  iterateDateKeys,
  shiftDateKey,
  type VanaClaimableDay,
  type VanaReadSnapshot,
} from './vanaSync';
import type { AppliedPenaltyInfo, CasinoSyncState, WalletDoc } from '../types/casino';

export function createDefaultSyncState(currentStudyDate: string): CasinoSyncState {
  return {
    claimedVanaByDate: {},
    claimedSolaraByDate: {},
    penaltyStartDate: currentStudyDate,
    penalizedDates: {},
    consecutiveMissedDays: 0,
    lastSyncAt: Date.now(),
  };
}

export function normalizeSyncState(
  data: Partial<CasinoSyncState> | undefined,
  fallbackStudyDate: string,
): CasinoSyncState {
  return {
    claimedVanaByDate:
      data?.claimedVanaByDate && typeof data.claimedVanaByDate === 'object'
        ? data.claimedVanaByDate
        : {},
    claimedSolaraByDate:
      data?.claimedSolaraByDate && typeof data.claimedSolaraByDate === 'object'
        ? data.claimedSolaraByDate
        : {},
    penaltyStartDate:
      typeof data?.penaltyStartDate === 'string' && data.penaltyStartDate
        ? data.penaltyStartDate
        : fallbackStudyDate,
    penalizedDates:
      data?.penalizedDates && typeof data.penalizedDates === 'object' ? data.penalizedDates : {},
    consecutiveMissedDays: Math.max(0, Number(data?.consecutiveMissedDays ?? 0) || 0),
    lastSyncAt: Number(data?.lastSyncAt ?? Date.now()),
  };
}

function normalizeWalletDoc(data: Partial<WalletDoc> | undefined): WalletDoc {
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

/**
 * Evaluates completed past study days from `penaltyStartDate` through `yesterdayStudyDate`.
 * First run initializes `penaltyStartDate = currentStudyDate` with zero retroactive penalties.
 */
export async function evaluateAndApplyPenalties(
  db: Firestore,
  uid: string,
  vanaSnapshot: VanaReadSnapshot,
): Promise<{
  syncState: CasinoSyncState;
  appliedPenalties: AppliedPenaltyInfo[];
}> {
  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');
  const minRequiredSeconds = vanaSnapshot.preferences.minGrowthMinutes * 60;
  const yesterdayStudyDate = shiftDateKey(vanaSnapshot.currentStudyDate, -1);

  return runTransaction(db, async (tx) => {
    const [syncSnap, walletSnap] = await Promise.all([tx.get(syncRef), tx.get(walletRef)]);

    if (!syncSnap.exists()) {
      const initial = createDefaultSyncState(vanaSnapshot.currentStudyDate);
      tx.set(syncRef, stripUndefined(initial));
      return { syncState: initial, appliedPenalties: [] };
    }

    const currentSync = normalizeSyncState(
      syncSnap.data() as Partial<CasinoSyncState>,
      vanaSnapshot.currentStudyDate,
    );

    const allDates = iterateDateKeys(currentSync.penaltyStartDate, yesterdayStudyDate);
    const uncheckedDates = allDates.filter(
      (dateKey) => !Object.prototype.hasOwnProperty.call(currentSync.penalizedDates, dateKey),
    );

    if (uncheckedDates.length === 0) {
      return { syncState: currentSync, appliedPenalties: [] };
    }

    let consecutive = currentSync.consecutiveMissedDays;
    const nextPenalizedDates: Record<string, number> = { ...currentSync.penalizedDates };
    const candidates: AppliedPenaltyInfo[] = [];

    for (const dateKey of uncheckedDates) {
      const totalSeconds = vanaSnapshot.secondsByDate[dateKey] ?? 0;
      if (totalSeconds >= minRequiredSeconds) {
        consecutive = 0;
        nextPenalizedDates[dateKey] = 0;
      } else {
        consecutive += 1;
        const penaltyAmount = consecutive === 1 ? 200 : consecutive === 2 ? 400 : 600;
        nextPenalizedDates[dateKey] = penaltyAmount;
        candidates.push({
          dateKey,
          amount: penaltyAmount,
          reason: totalSeconds === 0 ? 'missed' : 'withered',
        });
      }
    }

    // Read all candidate ledger documents before any writes
    const ledgerRefs = candidates.map((c) =>
      doc(db, 'users', uid, 'economyLedger', `penalty_${c.dateKey}`),
    );
    const ledgerSnaps = await Promise.all(ledgerRefs.map((ref) => tx.get(ref)));

    const now = Date.now();
    const actuallyApplied: AppliedPenaltyInfo[] = [];
    let totalPenaltyToDeduct = 0;

    candidates.forEach((candidate, idx) => {
      if (ledgerSnaps[idx]?.exists()) return;

      const label =
        candidate.reason === 'missed'
          ? `Missed Study Day (${candidate.dateKey})`
          : `Withered Study Day (<${vanaSnapshot.preferences.minGrowthMinutes}m on ${candidate.dateKey})`;

      tx.set(
        ledgerRefs[idx],
        stripUndefined({
          source: 'penalty',
          amount: -candidate.amount,
          label,
          dateKey: candidate.dateKey,
          createdAt: now,
        }),
      );
      totalPenaltyToDeduct = roundINR(totalPenaltyToDeduct + candidate.amount);
      actuallyApplied.push(candidate);
    });

    if (totalPenaltyToDeduct > 0) {
      const currentWallet = normalizeWalletDoc(
        walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : undefined,
      );
      const nextActive = Math.max(
        currentWallet.debtFloor,
        roundINR(currentWallet.activeBalance - totalPenaltyToDeduct),
      );
      tx.set(
        walletRef,
        stripUndefined({
          ...currentWallet,
          activeBalance: nextActive,
          totalPenalties: roundINR(currentWallet.totalPenalties + totalPenaltyToDeduct),
          updatedAt: now,
        }),
        { merge: true },
      );
    }

    const updatedSync: CasinoSyncState = {
      ...currentSync,
      penalizedDates: nextPenalizedDates,
      consecutiveMissedDays: consecutive,
      lastSyncAt: now,
    };

    tx.set(syncRef, stripUndefined(updatedSync), { merge: true });
    return { syncState: updatedSync, appliedPenalties: actuallyApplied };
  });
}

/**
 * Atomically claims all unclaimed Vana Clock deltas for the current season.
 */
export async function claimVanaDeltasTx(
  db: Firestore,
  uid: string,
  claimableDays: VanaClaimableDay[],
  fallbackStudyDate: string,
): Promise<{ claimedAmount: number; daysClaimed: number }> {
  const candidates = claimableDays.filter((d) => d.unclaimedDelta > 0);
  if (candidates.length === 0) {
    return { claimedAmount: 0, daysClaimed: 0 };
  }

  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');

  return runTransaction(db, async (tx) => {
    const [syncSnap, walletSnap] = await Promise.all([tx.get(syncRef), tx.get(walletRef)]);

    const currentSync = syncSnap.exists()
      ? normalizeSyncState(syncSnap.data() as Partial<CasinoSyncState>, fallbackStudyDate)
      : createDefaultSyncState(fallbackStudyDate);

    const pendingItems: Array<{
      day: VanaClaimableDay;
      delta: number;
      entryId: string;
    }> = [];

    for (const day of candidates) {
      const already = roundINR(currentSync.claimedVanaByDate[day.dateKey] ?? 0);
      const delta = Math.max(0, roundINR(day.entitledAmount - already));
      if (delta <= 0) continue;
      const entryId = `vana_${day.dateKey}_${Math.round(day.entitledAmount * 100)}`;
      pendingItems.push({ day, delta, entryId });
    }

    if (pendingItems.length === 0) {
      return { claimedAmount: 0, daysClaimed: 0 };
    }

    const ledgerRefs = pendingItems.map((item) =>
      doc(db, 'users', uid, 'economyLedger', item.entryId),
    );
    const ledgerSnaps = await Promise.all(ledgerRefs.map((ref) => tx.get(ref)));

    const now = Date.now();
    const nextClaimedMap = { ...currentSync.claimedVanaByDate };
    let totalDelta = 0;
    let count = 0;

    pendingItems.forEach((item, idx) => {
      if (ledgerSnaps[idx]?.exists()) return;

      const bonusTag =
        item.day.milestoneBonus > 0 ? ` + ₹${item.day.milestoneBonus} milestone` : '';
      tx.set(
        ledgerRefs[idx],
        stripUndefined({
          source: 'vana',
          amount: item.delta,
          label: `Vana Study (${formatStudyDuration(item.day.totalSeconds)}${bonusTag})`,
          dateKey: item.day.dateKey,
          createdAt: now,
        }),
      );

      nextClaimedMap[item.day.dateKey] = item.day.entitledAmount;
      totalDelta = roundINR(totalDelta + item.delta);
      count += 1;
    });

    if (totalDelta <= 0) {
      return { claimedAmount: 0, daysClaimed: 0 };
    }

    const currentWallet = normalizeWalletDoc(
      walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : undefined,
    );

    tx.set(
      walletRef,
      stripUndefined({
        ...currentWallet,
        activeBalance: roundINR(currentWallet.activeBalance + totalDelta),
        totalClaimedVana: roundINR(currentWallet.totalClaimedVana + totalDelta),
        updatedAt: now,
      }),
      { merge: true },
    );

    tx.set(
      syncRef,
      stripUndefined({
        ...currentSync,
        claimedVanaByDate: nextClaimedMap,
        lastSyncAt: now,
      }),
      { merge: true },
    );

    return { claimedAmount: totalDelta, daysClaimed: count };
  });
}

/**
 * Atomically claims all unclaimed Solara workout deltas for the current season.
 */
export async function claimSolaraDeltasTx(
  db: Firestore,
  uid: string,
  claimableDays: SolaraClaimableDay[],
  fallbackStudyDate: string,
): Promise<{ claimedAmount: number; daysClaimed: number }> {
  const candidates = claimableDays.filter((d) => d.unclaimedDelta > 0);
  if (candidates.length === 0) {
    return { claimedAmount: 0, daysClaimed: 0 };
  }

  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');

  return runTransaction(db, async (tx) => {
    const [syncSnap, walletSnap] = await Promise.all([tx.get(syncRef), tx.get(walletRef)]);

    const currentSync = syncSnap.exists()
      ? normalizeSyncState(syncSnap.data() as Partial<CasinoSyncState>, fallbackStudyDate)
      : createDefaultSyncState(fallbackStudyDate);

    const pendingItems: Array<{
      day: SolaraClaimableDay;
      delta: number;
      entryId: string;
    }> = [];

    for (const day of candidates) {
      const already = roundINR(currentSync.claimedSolaraByDate[day.dateKey] ?? 0);
      const delta = Math.max(0, roundINR(day.entitledAmount - already));
      if (delta <= 0) continue;
      const entryId = `solara_${day.dateKey}_${Math.round(day.entitledAmount * 100)}`;
      pendingItems.push({ day, delta, entryId });
    }

    if (pendingItems.length === 0) {
      return { claimedAmount: 0, daysClaimed: 0 };
    }

    const ledgerRefs = pendingItems.map((item) =>
      doc(db, 'users', uid, 'economyLedger', item.entryId),
    );
    const ledgerSnaps = await Promise.all(ledgerRefs.map((ref) => tx.get(ref)));

    const now = Date.now();
    const nextClaimedMap = { ...currentSync.claimedSolaraByDate };
    let totalDelta = 0;
    let count = 0;

    pendingItems.forEach((item, idx) => {
      if (ledgerSnaps[idx]?.exists()) return;

      tx.set(
        ledgerRefs[idx],
        stripUndefined({
          source: 'solara',
          amount: item.delta,
          label: `Solara ${item.day.tier.name} (Score ${item.day.solaraScore})`,
          dateKey: item.day.dateKey,
          createdAt: now,
        }),
      );

      nextClaimedMap[item.day.dateKey] = item.day.entitledAmount;
      totalDelta = roundINR(totalDelta + item.delta);
      count += 1;
    });

    if (totalDelta <= 0) {
      return { claimedAmount: 0, daysClaimed: 0 };
    }

    const currentWallet = normalizeWalletDoc(
      walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : undefined,
    );

    tx.set(
      walletRef,
      stripUndefined({
        ...currentWallet,
        activeBalance: roundINR(currentWallet.activeBalance + totalDelta),
        totalClaimedSolara: roundINR(currentWallet.totalClaimedSolara + totalDelta),
        updatedAt: now,
      }),
      { merge: true },
    );

    tx.set(
      syncRef,
      stripUndefined({
        ...currentSync,
        claimedSolaraByDate: nextClaimedMap,
        lastSyncAt: now,
      }),
      { merge: true },
    );

    return { claimedAmount: totalDelta, daysClaimed: count };
  });
}
