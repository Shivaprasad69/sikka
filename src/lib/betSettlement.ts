import { doc, increment, writeBatch, type Firestore } from 'firebase/firestore';
import { roundINR } from './format';
import type { BetRecord } from '../types/casino';

export interface QueuedSettlementBatch {
  flushId: string;
  bets: BetRecord[];
  balanceDelta: number;
  wageredDelta: number;
  wonDelta: number;
}

export const FLUSH_INTERVAL_MS = 5000;
export const FLUSH_IDLE_MS = 1500;
export const FLUSH_MAX_BATCH_SIZE = 20;

export function stripUndefined<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key as keyof T] = value as T[keyof T];
    }
  }
  return out;
}

export function createBetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bet_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createFlushId(): string {
  return `flush_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Commit a batch of settled bets + atomic wallet increments in a single Spark-safe writeBatch.
 */
export async function commitSettlementBatch(
  db: Firestore,
  uid: string,
  payload: QueuedSettlementBatch,
): Promise<void> {
  if (payload.bets.length === 0) return;

  const batch = writeBatch(db);
  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');
  const now = Date.now();

  batch.set(
    walletRef,
    stripUndefined({
      activeBalance: increment(roundINR(payload.balanceDelta)),
      totalWagered: increment(roundINR(payload.wageredDelta)),
      totalWon: increment(roundINR(payload.wonDelta)),
      updatedAt: now,
      lastFlushId: payload.flushId,
    }),
    { merge: true },
  );

  for (const bet of payload.bets) {
    const betRef = doc(db, 'users', uid, 'casinoBets', bet.id);
    batch.set(betRef, stripUndefined(bet as unknown as Record<string, unknown>));
  }

  await batch.commit();
}
