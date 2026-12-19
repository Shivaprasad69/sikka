import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from './firebase';
import { roundINR } from './format';
import type { BetRecord, CasinoGame, EconomyLedgerEntry } from '../types/casino';

export type BetGameFilter = 'all' | CasinoGame;

export interface FetchBetsPageResult {
  bets: BetRecord[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

function normalizeBetDoc(id: string, raw: Partial<BetRecord>): BetRecord {
  return {
    id,
    game: (raw.game as CasinoGame) || 'mines',
    betAmount: roundINR(Number(raw.betAmount ?? 0)),
    multiplier: Number(raw.multiplier ?? 0),
    payout: roundINR(Number(raw.payout ?? 0)),
    profit: roundINR(Number(raw.profit ?? 0)),
    meta: raw.meta && typeof raw.meta === 'object' ? raw.meta : {},
    season: String(raw.season ?? ''),
    createdAt: Number(raw.createdAt ?? 0),
  };
}

function isMissingIndexError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message).toLowerCase() : '';
  return code === 'failed-precondition' || msg.includes('index');
}

export async function fetchBetsPage(
  uid: string,
  options: {
    gameFilter?: BetGameFilter;
    pageSize?: number;
    lastDoc?: QueryDocumentSnapshot<DocumentData> | null;
  } = {},
): Promise<FetchBetsPageResult> {
  const { gameFilter = 'all', pageSize = 50, lastDoc = null } = options;
  const betsRef = collection(db, 'users', uid, 'casinoBets');

  const runUnfilteredFallback = async (): Promise<FetchBetsPageResult> => {
    const fetchLimit = gameFilter === 'all' ? pageSize : Math.min(250, pageSize * 4);
    const q = lastDoc
      ? query(betsRef, orderBy('createdAt', 'desc'), startAfter(lastDoc), limit(fetchLimit))
      : query(betsRef, orderBy('createdAt', 'desc'), limit(fetchLimit));
    const snap = await getDocs(q);
    const allBets = snap.docs.map((d) => normalizeBetDoc(d.id, d.data() as Partial<BetRecord>));
    const filtered =
      gameFilter === 'all' ? allBets : allBets.filter((b) => b.game === gameFilter);
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      bets: filtered,
      lastDoc: nextCursor,
      hasMore: snap.docs.length === fetchLimit,
    };
  };

  if (gameFilter === 'all') {
    return runUnfilteredFallback();
  }

  try {
    const q = lastDoc
      ? query(
          betsRef,
          where('game', '==', gameFilter),
          orderBy('createdAt', 'desc'),
          startAfter(lastDoc),
          limit(pageSize),
        )
      : query(
          betsRef,
          where('game', '==', gameFilter),
          orderBy('createdAt', 'desc'),
          limit(pageSize),
        );
    const snap = await getDocs(q);
    const bets = snap.docs.map((d) => normalizeBetDoc(d.id, d.data() as Partial<BetRecord>));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      bets,
      lastDoc: nextCursor,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err: unknown) {
    if (isMissingIndexError(err)) {
      return runUnfilteredFallback();
    }
    throw err;
  }
}

export async function fetchAnalyticsBets(
  uid: string,
  season?: string,
  localRecentBets: BetRecord[] = [],
): Promise<BetRecord[]> {
  const betsRef = collection(db, 'users', uid, 'casinoBets');
  let remoteBets: BetRecord[] = [];

  if (season) {
    try {
      const q = query(
        betsRef,
        where('season', '==', season),
        orderBy('createdAt', 'desc'),
        limit(500),
      );
      const snap = await getDocs(q);
      remoteBets = snap.docs.map((d) => normalizeBetDoc(d.id, d.data() as Partial<BetRecord>));
    } catch (err: unknown) {
      if (isMissingIndexError(err)) {
        const fallbackQ = query(betsRef, orderBy('createdAt', 'desc'), limit(500));
        const snap = await getDocs(fallbackQ);
        remoteBets = snap.docs
          .map((d) => normalizeBetDoc(d.id, d.data() as Partial<BetRecord>))
          .filter((b) => b.season === season);
      } else {
        throw err;
      }
    }
  } else {
    const q = query(betsRef, orderBy('createdAt', 'desc'), limit(500));
    const snap = await getDocs(q);
    remoteBets = snap.docs.map((d) => normalizeBetDoc(d.id, d.data() as Partial<BetRecord>));
  }

  const localFiltered = season
    ? localRecentBets.filter((b) => b.season === season)
    : localRecentBets;

  const byId = new Map<string, BetRecord>();
  for (const bet of remoteBets) {
    byId.set(bet.id, bet);
  }
  for (const bet of localFiltered) {
    byId.set(bet.id, bet);
  }

  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export async function fetchEconomyLedger(
  uid: string,
  limitCount = 100,
): Promise<EconomyLedgerEntry[]> {
  const ledgerRef = collection(db, 'users', uid, 'economyLedger');
  const q = query(ledgerRef, orderBy('createdAt', 'desc'), limit(limitCount));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Partial<EconomyLedgerEntry>;
    return {
      id: d.id,
      source: data.source || 'dev',
      amount: roundINR(Number(data.amount ?? 0)),
      label: String(data.label ?? ''),
      dateKey: String(data.dateKey ?? ''),
      createdAt: Number(data.createdAt ?? 0),
    };
  });
}
