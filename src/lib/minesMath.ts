import { roundINR } from './format';

export const MINES_GRID_SIZE = 25;
export const MINES_HOUSE_EDGE_RTP = 0.99;

/**
 * Combinatorial Stake Originals Mines multiplier (99% RTP / 1% house edge):
 * multiplier = 0.99 * product(i = 0..k-1) of ((25 - i) / (25 - m - i))
 */
export function calculateMinesMultiplier(minesCount: number, gemsFound: number): number {
  const m = Math.max(1, Math.min(24, Math.floor(minesCount)));
  const maxGems = MINES_GRID_SIZE - m;
  const k = Math.max(0, Math.min(maxGems, Math.floor(gemsFound)));

  if (k === 0) return 1;

  let product = 1;
  for (let i = 0; i < k; i++) {
    product *= (MINES_GRID_SIZE - i) / (MINES_GRID_SIZE - m - i);
  }

  return MINES_HOUSE_EDGE_RTP * product;
}

export function formatMultiplier(mult: number): string {
  if (!Number.isFinite(mult) || mult <= 0) return '0.00×';
  if (mult >= 1000) {
    return `${mult.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}×`;
  }
  return `${mult.toFixed(2)}×`;
}

export function calculateMinesPayout(betAmount: number, multiplier: number): number {
  return roundINR(betAmount * multiplier);
}

/**
 * Generate `minesCount` unique mine positions out of 0..24 using crypto RNG when available.
 */
export function generateMineIndices(minesCount: number): Set<number> {
  const pool = Array.from({ length: MINES_GRID_SIZE }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = getSecureRandomInt(i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return new Set(pool.slice(0, minesCount));
}

export function getSecureRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    let rand = 0;
    do {
      crypto.getRandomValues(arr);
      rand = arr[0];
    } while (rand >= limit);
    return rand % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}
