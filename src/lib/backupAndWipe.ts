import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  writeBatch,
  type DocumentData,
  type DocumentReference,
} from 'firebase/firestore';
import { stripUndefined } from './betSettlement';
import { db } from './firebase';
import { DEFAULT_DEBT_FLOOR, getCurrentSeasonKey, getTodayDateKey, roundINR } from './format';
import { createDefaultSyncState, normalizeSyncState } from './penaltyEngine';
import type {
  BetRecord,
  CasinoSyncState,
  EconomyLedgerEntry,
  SeasonArchiveDoc,
  WalletDoc,
} from '../types/casino';

export interface SikkaBackupPayload {
  app: 'SIKKA';
  version: number;
  exportedAt: number;
  wallet: WalletDoc;
  syncState: CasinoSyncState | null;
  casinoSeasons: SeasonArchiveDoc[];
  economyLedger: EconomyLedgerEntry[];
  casinoBets: BetRecord[];
}

const MAX_BATCH_OPS = 450;

function triggerBlobDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function buildSikkaBackup(uid: string): Promise<SikkaBackupPayload> {
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');
  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');
  const seasonsQ = query(collection(db, 'users', uid, 'casinoSeasons'), orderBy('season', 'desc'));
  const ledgerQ = query(
    collection(db, 'users', uid, 'economyLedger'),
    orderBy('createdAt', 'desc'),
    limit(1000),
  );
  const betsQ = query(
    collection(db, 'users', uid, 'casinoBets'),
    orderBy('createdAt', 'desc'),
    limit(1000),
  );

  const [walletSnap, syncSnap, seasonsSnap, ledgerSnap, betsSnap] = await Promise.all([
    getDoc(walletRef),
    getDoc(syncRef),
    getDocs(seasonsQ),
    getDocs(ledgerQ),
    getDocs(betsQ),
  ]);

  const rawWallet = walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : {};
  const wallet: WalletDoc = {
    activeBalance: roundINR(Number(rawWallet.activeBalance ?? 0)),
    vaultBalance: Math.max(0, roundINR(Number(rawWallet.vaultBalance ?? 0))),
    debtFloor: Number(rawWallet.debtFloor ?? DEFAULT_DEBT_FLOOR),
    totalWagered: roundINR(Number(rawWallet.totalWagered ?? 0)),
    totalWon: roundINR(Number(rawWallet.totalWon ?? 0)),
    totalClaimedVana: roundINR(Number(rawWallet.totalClaimedVana ?? 0)),
    totalClaimedSolara: roundINR(Number(rawWallet.totalClaimedSolara ?? 0)),
    totalPenalties: roundINR(Number(rawWallet.totalPenalties ?? 0)),
    currentSeason: rawWallet.currentSeason || getCurrentSeasonKey(),
    updatedAt: Number(rawWallet.updatedAt ?? Date.now()),
  };

  const syncState = syncSnap.exists()
    ? normalizeSyncState(syncSnap.data() as Partial<CasinoSyncState>, getTodayDateKey())
    : null;

  const casinoSeasons: SeasonArchiveDoc[] = seasonsSnap.docs.map((d) => ({
    ...(d.data() as SeasonArchiveDoc),
    season: String((d.data() as Partial<SeasonArchiveDoc>).season || d.id),
  }));

  const economyLedger: EconomyLedgerEntry[] = ledgerSnap.docs.map((d) => ({
    ...(d.data() as Omit<EconomyLedgerEntry, 'id'>),
    id: d.id,
  }));

  const casinoBets: BetRecord[] = betsSnap.docs.map((d) => ({
    ...(d.data() as Omit<BetRecord, 'id'>),
    id: d.id,
  }));

  return {
    app: 'SIKKA',
    version: 1,
    exportedAt: Date.now(),
    wallet,
    syncState,
    casinoSeasons,
    economyLedger,
    casinoBets,
  };
}

export async function exportSikkaBackupJson(uid: string): Promise<SikkaBackupPayload> {
  const payload = await buildSikkaBackup(uid);
  const dateStr = getTodayDateKey();
  triggerBlobDownload(
    `sikka-backup-${dateStr}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
  return payload;
}

export async function exportBetsCsv(uid: string): Promise<number> {
  const betsQ = query(
    collection(db, 'users', uid, 'casinoBets'),
    orderBy('createdAt', 'desc'),
    limit(1000),
  );
  const snap = await getDocs(betsQ);
  const rows: string[] = ['Timestamp,Game,Bet,Multiplier,Payout,Profit,Season'];

  for (const d of snap.docs) {
    const b = d.data() as Partial<BetRecord>;
    const iso = b.createdAt ? new Date(Number(b.createdAt)).toISOString() : '';
    rows.push(
      [
        escapeCsvCell(iso),
        escapeCsvCell(String(b.game ?? '')),
        escapeCsvCell(roundINR(Number(b.betAmount ?? 0)).toFixed(2)),
        escapeCsvCell(Number(b.multiplier ?? 0).toFixed(4)),
        escapeCsvCell(roundINR(Number(b.payout ?? 0)).toFixed(2)),
        escapeCsvCell(roundINR(Number(b.profit ?? 0)).toFixed(2)),
        escapeCsvCell(String(b.season ?? '')),
      ].join(','),
    );
  }

  triggerBlobDownload(
    `sikka-bets-${getTodayDateKey()}.csv`,
    rows.join('\n'),
    'text/csv;charset=utf-8',
  );

  return snap.docs.length;
}

export function parseAndValidateBackup(rawText: string): SikkaBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup JSON must be an object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== undefined && obj.app !== 'SIKKA') {
    throw new Error('JSON file is not a valid SIKKA backup.');
  }
  if (!obj.wallet || typeof obj.wallet !== 'object') {
    throw new Error('Backup is missing the required "wallet" object.');
  }

  const w = obj.wallet as Record<string, unknown>;
  if (typeof w.activeBalance !== 'number' || typeof w.vaultBalance !== 'number') {
    throw new Error('Backup wallet fields activeBalance and vaultBalance must be numbers.');
  }

  const casinoSeasons = Array.isArray(obj.casinoSeasons)
    ? (obj.casinoSeasons as SeasonArchiveDoc[])
    : [];
  const economyLedger = Array.isArray(obj.economyLedger)
    ? (obj.economyLedger as EconomyLedgerEntry[])
    : [];
  const casinoBets = Array.isArray(obj.casinoBets) ? (obj.casinoBets as BetRecord[]) : [];
  const syncState =
    obj.syncState && typeof obj.syncState === 'object'
      ? normalizeSyncState(obj.syncState as Partial<CasinoSyncState>, getTodayDateKey())
      : null;

  return {
    app: 'SIKKA',
    version: Number(obj.version ?? 1),
    exportedAt: Number(obj.exportedAt ?? Date.now()),
    wallet: {
      activeBalance: roundINR(w.activeBalance),
      vaultBalance: Math.max(0, roundINR(w.vaultBalance)),
      debtFloor: Number(w.debtFloor ?? DEFAULT_DEBT_FLOOR),
      totalWagered: roundINR(Number(w.totalWagered ?? 0)),
      totalWon: roundINR(Number(w.totalWon ?? 0)),
      totalClaimedVana: roundINR(Number(w.totalClaimedVana ?? 0)),
      totalClaimedSolara: roundINR(Number(w.totalClaimedSolara ?? 0)),
      totalPenalties: roundINR(Number(w.totalPenalties ?? 0)),
      currentSeason:
        typeof w.currentSeason === 'string' && w.currentSeason
          ? w.currentSeason
          : getCurrentSeasonKey(),
      updatedAt: Number(w.updatedAt ?? Date.now()),
    },
    syncState,
    casinoSeasons,
    economyLedger,
    casinoBets,
  };
}

interface BatchWriteOp {
  ref: DocumentReference<DocumentData>;
  data: Record<string, unknown>;
}

async function commitChunkedSets(ops: BatchWriteOp[]): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const slice = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(op.ref, stripUndefined(op.data));
    }
    await batch.commit();
  }
}

async function deleteCollectionInChunks(uid: string, collectionName: string): Promise<void> {
  const colRef = collection(db, 'users', uid, collectionName);
  const snap = await getDocs(colRef);
  if (snap.empty) return;

  for (let i = 0; i < snap.docs.length; i += MAX_BATCH_OPS) {
    const slice = snap.docs.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const d of slice) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export async function restoreSikkaBackup(
  uid: string,
  backup: SikkaBackupPayload,
): Promise<void> {
  const ops: BatchWriteOp[] = [];

  ops.push({
    ref: doc(db, 'users', uid, 'casino', 'wallet'),
    data: backup.wallet as unknown as Record<string, unknown>,
  });

  if (backup.syncState) {
    ops.push({
      ref: doc(db, 'users', uid, 'casino', 'syncState'),
      data: backup.syncState as unknown as Record<string, unknown>,
    });
  }

  for (const season of backup.casinoSeasons) {
    if (!season.season) continue;
    ops.push({
      ref: doc(db, 'users', uid, 'casinoSeasons', season.season),
      data: season as unknown as Record<string, unknown>,
    });
  }

  for (const entry of backup.economyLedger) {
    if (!entry.id) continue;
    const { id: _ignored, ...rest } = entry;
    ops.push({
      ref: doc(db, 'users', uid, 'economyLedger', entry.id),
      data: rest as unknown as Record<string, unknown>,
    });
  }

  for (const bet of backup.casinoBets) {
    if (!bet.id) continue;
    ops.push({
      ref: doc(db, 'users', uid, 'casinoBets', bet.id),
      data: bet as unknown as Record<string, unknown>,
    });
  }

  await commitChunkedSets(ops);
}

/**
 * Deletes ONLY SIKKA documents under users/{uid} and re-initializes clean wallet & syncState.
 * Vana Clock and Solara data are never touched.
 */
export async function wipeAllSikkaData(uid: string, currentStudyDate: string): Promise<void> {
  await Promise.all([
    deleteCollectionInChunks(uid, 'casinoBets'),
    deleteCollectionInChunks(uid, 'economyLedger'),
    deleteCollectionInChunks(uid, 'casinoSeasons'),
  ]);

  const batch = writeBatch(db);
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');
  const syncRef = doc(db, 'users', uid, 'casino', 'syncState');

  const cleanWallet: WalletDoc = {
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

  const cleanSync = createDefaultSyncState(currentStudyDate);

  batch.set(walletRef, stripUndefined(cleanWallet));
  batch.set(syncRef, stripUndefined(cleanSync));
  await batch.commit();
}
