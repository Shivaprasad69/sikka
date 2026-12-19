import { collection, doc, getDoc, getDocs, type Firestore } from 'firebase/firestore';
import { roundINR } from './format';

export interface VanaPreferences {
  dayResetHour: number;
  minGrowthMinutes: number;
}

export const DEFAULT_VANA_PREFERENCES: VanaPreferences = {
  dayResetHour: 4,
  minGrowthMinutes: 25,
};

export interface VanaClaimableDay {
  dateKey: string;
  totalSeconds: number;
  entitledAmount: number;
  milestoneBonus: number;
  alreadyClaimed: number;
  unclaimedDelta: number;
}

export interface VanaReadSnapshot {
  preferences: VanaPreferences;
  currentStudyDate: string;
  secondsByDate: Record<string, number>;
}

/**
 * Formats a Date into local YYYY-MM-DD.
 */
export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the active study date (YYYY-MM-DD) accounting for `dayResetHour` (default 4 AM).
 * Any time before 4:00 AM local time counts as the previous calendar day.
 */
export function getCurrentStudyDate(dayResetHour = 4, now = new Date()): string {
  const shifted = new Date(now.getTime() - dayResetHour * 3600_000);
  return formatLocalDateKey(shifted);
}

/**
 * Shifts a YYYY-MM-DD key by `deltaDays` cleanly using local calendar arithmetic.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateKey(dt);
}

/**
 * Generates an inclusive ascending list of YYYY-MM-DD keys from start to end.
 */
export function iterateDateKeys(startDateKey: string, endDateKeyInclusive: string): string[] {
  if (!startDateKey || !endDateKeyInclusive || startDateKey > endDateKeyInclusive) {
    return [];
  }
  const keys: string[] = [];
  let cursor = startDateKey;
  let guard = 0;
  while (cursor <= endDateKeyInclusive && guard < 400) {
    keys.push(cursor);
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  return keys;
}

export function calculateVanaMilestoneBonus(totalSeconds: number): number {
  let bonus = 0;
  if (totalSeconds >= 4 * 3600) bonus += 150;
  if (totalSeconds >= 6 * 3600) bonus += 300;
  if (totalSeconds >= 8 * 3600) bonus += 500;
  return bonus;
}

export function calculateVanaDayEntitlement(totalSeconds: number): {
  entitledAmount: number;
  milestoneBonus: number;
} {
  if (totalSeconds <= 0) {
    return { entitledAmount: 0, milestoneBonus: 0 };
  }
  const base = (totalSeconds / 3600) * 100;
  const milestoneBonus = calculateVanaMilestoneBonus(totalSeconds);
  return {
    entitledAmount: roundINR(base + milestoneBonus),
    milestoneBonus,
  };
}

export function getNextVanaMilestone(totalSeconds: number): {
  label: string;
  progressPct: number;
  remainingSeconds: number;
} | null {
  const wholeMinutesStudied = Math.floor(Math.max(0, totalSeconds) / 60);
  if (totalSeconds < 4 * 3600) {
    const remainingMinutes = Math.max(0, 4 * 60 - wholeMinutesStudied);
    return {
      label: '4h Bonus (+₹150)',
      progressPct: Math.min(100, Math.round((totalSeconds / (4 * 3600)) * 100)),
      remainingSeconds: remainingMinutes * 60,
    };
  }
  if (totalSeconds < 6 * 3600) {
    const remainingMinutes = Math.max(0, 6 * 60 - wholeMinutesStudied);
    return {
      label: '6h Bonus (+₹300)',
      progressPct: Math.min(100, Math.round((totalSeconds / (6 * 3600)) * 100)),
      remainingSeconds: remainingMinutes * 60,
    };
  }
  if (totalSeconds < 8 * 3600) {
    const remainingMinutes = Math.max(0, 8 * 60 - wholeMinutesStudied);
    return {
      label: '8h Bonus (+₹500)',
      progressPct: Math.min(100, Math.round((totalSeconds / (8 * 3600)) * 100)),
      remainingSeconds: remainingMinutes * 60,
    };
  }
  return null;
}

export function formatStudyDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours === 0) return `${mins}m`;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

/**
 * Strictly read-only fetch of Vana Clock preferences and study sessions from Hub Firestore.
 */
export async function fetchVanaReadOnlySnapshot(
  db: Firestore,
  uid: string,
): Promise<VanaReadSnapshot> {
  let preferences: VanaPreferences = { ...DEFAULT_VANA_PREFERENCES };

  try {
    const prefRef = doc(db, 'users', uid, 'settings', 'preferences');
    const prefSnap = await getDoc(prefRef);
    if (prefSnap.exists()) {
      const data = prefSnap.data() as Partial<VanaPreferences>;
      const dayResetHour = Number(data.dayResetHour);
      const minGrowthMinutes = Number(data.minGrowthMinutes);
      preferences = {
        dayResetHour:
          Number.isFinite(dayResetHour) && dayResetHour >= 0 && dayResetHour <= 12
            ? dayResetHour
            : DEFAULT_VANA_PREFERENCES.dayResetHour,
        minGrowthMinutes:
          Number.isFinite(minGrowthMinutes) && minGrowthMinutes > 0
            ? minGrowthMinutes
            : DEFAULT_VANA_PREFERENCES.minGrowthMinutes,
      };
    }
  } catch {
    // Fallback cleanly to defaults
  }

  const sessionsRef = collection(db, 'users', uid, 'sessions');
  const sessionsSnap = await getDocs(sessionsRef);
  const secondsByDate: Record<string, number> = {};

  for (const d of sessionsSnap.docs) {
    const data = d.data() as {
      studyDate?: unknown;
      date?: unknown;
      durationSeconds?: unknown;
    };
    const rawKey = typeof data.studyDate === 'string' && data.studyDate
      ? data.studyDate
      : typeof data.date === 'string' && data.date
        ? data.date
        : '';
    const dateKey = rawKey.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;

    const secs = Math.max(0, Number(data.durationSeconds ?? 0) || 0);
    if (secs <= 0) continue;

    secondsByDate[dateKey] = (secondsByDate[dateKey] ?? 0) + secs;
  }

  const currentStudyDate = getCurrentStudyDate(preferences.dayResetHour);
  return {
    preferences,
    currentStudyDate,
    secondsByDate,
  };
}

export function computeVanaClaimablesForSeason(
  secondsByDate: Record<string, number>,
  claimedVanaByDate: Record<string, number>,
  seasonKey: string,
): {
  days: VanaClaimableDay[];
  totalUnclaimed: number;
} {
  const days: VanaClaimableDay[] = [];
  let totalUnclaimed = 0;

  const sortedDates = Object.keys(secondsByDate).sort();
  for (const dateKey of sortedDates) {
    if (!dateKey.startsWith(seasonKey)) continue;
    const totalSeconds = secondsByDate[dateKey] ?? 0;
    if (totalSeconds <= 0) continue;

    const { entitledAmount, milestoneBonus } = calculateVanaDayEntitlement(totalSeconds);
    const alreadyClaimed = roundINR(claimedVanaByDate[dateKey] ?? 0);
    const unclaimedDelta = Math.max(0, roundINR(entitledAmount - alreadyClaimed));

    days.push({
      dateKey,
      totalSeconds,
      entitledAmount,
      milestoneBonus,
      alreadyClaimed,
      unclaimedDelta,
    });

    totalUnclaimed = roundINR(totalUnclaimed + unclaimedDelta);
  }

  return { days, totalUnclaimed };
}
