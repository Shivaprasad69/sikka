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

export const FREEZE_PASS_PRICE = 500;
export const MAX_FREEZE_PASSES = 3;

export interface AppliedFreezeInfo {
  dateKey: string;
  remainingPasses: number;
}

export function createDefaultSyncState(currentStudyDate: string): CasinoSyncState {
  return {
    claimedVanaByDate: {},
    claimedSolaraByDate: {},
    penaltyStartDate: currentStudyDate,
    penalizedDates: {},
    consecutiveMissedDays: 0,
    freezePasses: 0,
    frozenDates: {},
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
    freezePasses: Math.max(
      0,
      Math.min(MAX_FREEZE_PASSES, Math.floor(Number(data?.freezePasses ?? 0) || 0)),
    ),
    frozenDates:
      data?.frozenDates && typeof data.frozenDates === 'object' ? data.frozenDates : {},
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
 * Automatically consumes Freeze Passes (if held) before applying escalating penalties.
 */
export async function evaluateAndApplyPenalties(
  db: Firestore,
  uid: string,
  vanaSnapshot: VanaReadSnapshot,
): Promise<{
  syncState: CasinoSyncState;
  appliedPenalties: AppliedPenaltyInfo[];
  newlyFrozenDates: AppliedFreezeInfo[];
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
      return { syncState: initial, appliedPenalties: [], newlyFrozenDates: [] };
    }

    const currentSync = normalizeSyncState(
      syncSnap.data() as Partial<CasinoSyncState>,
      vanaSnapshot.currentStudyDate,
    );

    const allDates = iterateDateKeys(currentSync.penaltyStartDate, yesterdayStudyDate);
    const uncheckedDates = allDates.filter(
      (dateKey) =>
        !Object.prototype.hasOwnProperty.call(currentSync.penalizedDates, dateKey) &&
        currentSync.frozenDates[dateKey] !== true,
    );

    if (uncheckedDates.length === 0) {
      return { syncState: currentSync, appliedPenalties: [], newlyFrozenDates: [] };
    }

    let consecutive = currentSync.consecutiveMissedDays;
    let passesLeft = currentSync.freezePasses;
    const nextPenalizedDates: Record<string, number> = { ...currentSync.penalizedDates };
    const nextFrozenDates: Record<string, boolean> = { ...currentSync.frozenDates };

    const penaltyCandidates: AppliedPenaltyInfo[] = [];
    const freezeCandidates: AppliedFreezeInfo[] = [];

    for (const dateKey of uncheckedDates) {
      const totalSeconds = vanaSnapshot.secondsByDate[dateKey] ?? 0;
      if (totalSeconds >= minRequiredSeconds) {
        consecutive = 0;
        nextPenalizedDates[dateKey] = 0;
      } else if (passesLeft > 0) {
        passesLeft -= 1;
        nextFrozenDates[dateKey] = true;
        freezeCandidates.push({ dateKey, remainingPasses: passesLeft });
      } else {
        consecutive += 1;
        const penaltyAmount = consecutive === 1 ? 200 : consecutive === 2 ? 400 : 600;
        nextPenalizedDates[dateKey] = penaltyAmount;
        penaltyCandidates.push({
          dateKey,
          amount: penaltyAmount,
          reason: totalSeconds === 0 ? 'missed' : 'withered',
        });
      }
    }

    // Read all candidate ledger documents BEFORE any writes
    const penaltyLedgerRefs = penaltyCandidates.map((c) =>
      doc(db, 'users', uid, 'economyLedger', `penalty_${c.dateKey}`),
    );
    const freezeLedgerRefs = freezeCandidates.map((f) =>
      doc(db, 'users', uid, 'economyLedger', `freeze_used_${f.dateKey}`),
    );

    const [penaltyLedgerSnaps, freezeLedgerSnaps] = await Promise.all([
      Promise.all(penaltyLedgerRefs.map((ref) => tx.get(ref))),
      Promise.all(freezeLedgerRefs.map((ref) => tx.get(ref))),
    ]);

    const now = Date.now();
    const actuallyApplied: AppliedPenaltyInfo[] = [];
    const actuallyFrozen: AppliedFreezeInfo[] = [];
    let totalPenaltyToDeduct = 0;

    freezeCandidates.forEach((fc, idx) => {
      if (freezeLedgerSnaps[idx]?.exists()) return;
      tx.set(
        freezeLedgerRefs[idx],
        stripUndefined({
          source: 'store',
          amount: 0,
          label: `Freeze Pass Auto-Used (${fc.dateKey}) — Penalty Blocked`,
          dateKey: fc.dateKey,
          createdAt: now,
        }),
      );
      actuallyFrozen.push(fc);
    });

    penaltyCandidates.forEach((candidate, idx) => {
      if (penaltyLedgerSnaps[idx]?.exists()) return;

      const label =
        candidate.reason === 'missed'
          ? `Missed Study Day (${candidate.dateKey})`
          : `Withered Study Day (<${vanaSnapshot.preferences.minGrowthMinutes}m on ${candidate.dateKey})`;

      tx.set(
        penaltyLedgerRefs[idx],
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
      freezePasses: passesLeft,
      frozenDates: nextFrozenDates,
      lastSyncAt: now,
    };

    tx.set(syncRef, stripUndefined(updatedSync), { merge: true });
    return {
      syncState: updatedSync,
      appliedPenalties: actuallyApplied,
      newlyFrozenDates: actuallyFrozen,
    };
  });
}

/**
 * Purchases 1 Vana Clock 1-Day Freeze Pass for ₹500.00 (max 3 held).
 */
export async function buyFreezePassTx(
  db: Firestore,
  uid: string,
  currentStudyDate: string,
): Promise<{ newFreezePasses: number }> {
  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');

  return runTransaction(db, async (tx) => {
    const [syncSnap, walletSnap] = await Promise.all([tx.get(syncRef), tx.get(walletRef)]);

    const currentWallet = normalizeWalletDoc(
      walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : undefined,
    );

    if (currentWallet.activeBalance < 0) {
      throw new Error('Cannot purchase Store items while account is in debt.');
    }
    if (currentWallet.activeBalance < FREEZE_PASS_PRICE) {
      throw new Error('Insufficient Active Balance (₹500.00 required).');
    }

    const currentSync = syncSnap.exists()
      ? normalizeSyncState(syncSnap.data() as Partial<CasinoSyncState>, currentStudyDate)
      : createDefaultSyncState(currentStudyDate);

    if (currentSync.freezePasses >= MAX_FREEZE_PASSES) {
      throw new Error(`Maximum limit reached (${MAX_FREEZE_PASSES}/${MAX_FREEZE_PASSES} Freeze Passes held).`);
    }

    const now = Date.now();
    const nextPasses = currentSync.freezePasses + 1;
    const ledgerRef = doc(db, 'users', uid, 'economyLedger', `store_freeze_${now}`);

    tx.set(
      ledgerRef,
      stripUndefined({
        source: 'store',
        amount: -FREEZE_PASS_PRICE,
        label: 'Bought Vana Clock 1-Day Freeze Pass',
        dateKey: currentStudyDate,
        createdAt: now,
      }),
    );

    tx.set(
      walletRef,
      stripUndefined({
        ...currentWallet,
        activeBalance: roundINR(currentWallet.activeBalance - FREEZE_PASS_PRICE),
        updatedAt: now,
      }),
      { merge: true },
    );

    tx.set(
      syncRef,
      stripUndefined({
        ...currentSync,
        freezePasses: nextPasses,
        lastSyncAt: now,
      }),
      { merge: true },
    );

    return { newFreezePasses: nextPasses };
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
