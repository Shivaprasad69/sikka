import { collection, getDocs } from 'firebase/firestore';
import { solaraDb } from './solaraFirebase';
import { roundINR } from './format';

export interface BeastTier {
  name: string;
  minScore: number;
  badgeColor: string;
}

export const BEAST_TIERS: BeastTier[] = [
  { name: 'Dragon', minScore: 600, badgeColor: '#EF4444' },
  { name: 'Elephant', minScore: 500, badgeColor: '#F5E6A8' },
  { name: 'Rhino', minScore: 420, badgeColor: '#D4AF37' },
  { name: 'Grizzly Bear', minScore: 340, badgeColor: '#D4AF37' },
  { name: 'Lion', minScore: 250, badgeColor: '#EAB308' },
  { name: 'Black Panther', minScore: 150, badgeColor: '#A855F7' },
  { name: 'Wolf', minScore: 1, badgeColor: '#9A9A9A' },
];

export function getBeastTier(score: number): BeastTier {
  for (const tier of BEAST_TIERS) {
    if (score >= tier.minScore) return tier;
  }
  return { name: 'Dormant', minScore: 0, badgeColor: '#666666' };
}

export interface RawSolaraSet {
  reps?: number;
  kg?: number;
  weight?: number;
  tag?: string;
  completed?: boolean;
}

export interface RawSolaraExercise {
  id?: string;
  exerciseId?: string;
  name?: string;
  equipment?: string;
  primaryMuscle?: string;
  unit?: string;
  sets?: RawSolaraSet[];
}

export interface RawSolaraWorkout {
  id?: string;
  date?: number | { toMillis?: () => number } | string;
  exercises?: RawSolaraExercise[];
}

export interface SolaraDaySummary {
  dateKey: string;
  solaraScore: number;
  tier: BeastTier;
  workoutCount: number;
}

export interface SolaraClaimableDay extends SolaraDaySummary {
  entitledAmount: number;
  alreadyClaimed: number;
  unclaimedDelta: number;
}

function toEpochMs(rawDate: RawSolaraWorkout['date']): number {
  if (typeof rawDate === 'number' && Number.isFinite(rawDate)) return rawDate;
  if (rawDate && typeof rawDate === 'object' && typeof rawDate.toMillis === 'function') {
    return rawDate.toMillis();
  }
  if (typeof rawDate === 'string') {
    const parsed = Date.parse(rawDate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function toLocalDateKey(epochMs: number): string {
  const d = new Date(epochMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isCardioExercise(ex: RawSolaraExercise): boolean {
  return ex.equipment === 'Cardio' || ex.primaryMuscle === 'Cardio' || ex.unit === 'min';
}

interface PriorSetSnapshot {
  weight: number;
  reps: number;
}

/**
 * Port of Solara's exact chronological workout scoring engine.
 */
export function evaluateWorkoutsChronologically(
  workouts: RawSolaraWorkout[],
): Map<string, SolaraDaySummary> {
  const sorted = [...workouts]
    .map((w) => ({ workout: w, dateMs: toEpochMs(w.date) }))
    .filter((item) => item.dateMs > 0)
    .sort((a, b) => a.dateMs - b.dateMs);

  const allTimeBestMap = new Map<string, number>();
  const lastSessionSetsMap = new Map<string, PriorSetSnapshot[]>();
  const prAwardedPerDay = new Set<string>();

  const dailyRawScore = new Map<string, number>();
  const dailyWorkoutCount = new Map<string, number>();

  for (const { workout, dateMs } of sorted) {
    const dayKey = toLocalDateKey(dateMs);
    dailyWorkoutCount.set(dayKey, (dailyWorkoutCount.get(dayKey) ?? 0) + 1);

    const exercises = Array.isArray(workout.exercises) ? workout.exercises : [];
    let workoutRawScore = 0;

    for (const ex of exercises) {
      const sets = Array.isArray(ex.sets) ? ex.sets : [];
      const workingSets = sets.filter((s) => s && s.tag !== 'warmup');
      if (workingSets.length === 0) continue;

      if (isCardioExercise(ex)) {
        for (const s of workingSets) {
          const minutes = Math.max(0, Number(s.reps ?? 0) || 0);
          const level = Math.max(0, Number(s.kg ?? s.weight ?? 0) || 0);
          if (minutes <= 0) continue;
          const setScore = minutes * 3.5 + minutes * Math.min(level * 0.15, 1.5);
          workoutRawScore += setScore;
        }
        continue;
      }

      // Strength scoring
      const baseName = String(ex.name || ex.exerciseId || ex.id || 'exercise')
        .trim()
        .toLowerCase();

      // Determine mode per exercise (weighted if any working set has weight > 0)
      const hasWeight = workingSets.some((s) => Math.max(0, Number(s.kg ?? s.weight ?? 0) || 0) > 0);
      const modeKey = `${baseName}::${hasWeight ? 'wt' : 'bw'}`;

      const priorBest = allTimeBestMap.get(modeKey);
      const hasPriorForMode = priorBest !== undefined;
      const priorSessionSets = lastSessionSetsMap.get(modeKey) ?? [];

      let beatAllTimeBest = false;
      let sessionMaxPerf = 0;
      const currentSessionSets: PriorSetSnapshot[] = [];

      workingSets.forEach((s, setIdx) => {
        const reps = Math.max(0, Number(s.reps ?? 0) || 0);
        const weight = Math.max(0, Number(s.kg ?? s.weight ?? 0) || 0);

        let setScore = 12;
        if (s.tag === 'failure' || s.tag === 'drop') {
          setScore += 4;
        }

        // Rep effort
        setScore += 0.5 * Math.min(reps, 20);

        // Epley est1RM when weight > 0, else reps for bodyweight
        const perf = weight > 0 ? weight * (1 + reps / 30) : reps;

        // Relative intensity vs prior all-time best
        if (!hasPriorForMode) {
          setScore += 6;
        } else if (priorBest > 0) {
          const ratio = perf / priorBest;
          if (ratio < 0.7) {
            setScore += 2;
          } else if (ratio < 0.85) {
            setScore += 5;
          } else if (ratio < 0.95) {
            setScore += 8;
          } else {
            setScore += 10;
          }
        } else {
          setScore += 10;
        }

        // Progression bonus vs matching setIdx in most recent prior session
        const prev = priorSessionSets[setIdx];
        if (
          prev &&
          ((weight > prev.weight && reps >= prev.reps) ||
            (reps > prev.reps && weight >= prev.weight))
        ) {
          setScore += 5;
        }

        if (hasPriorForMode && perf > priorBest) {
          beatAllTimeBest = true;
        }
        if (perf > sessionMaxPerf) {
          sessionMaxPerf = perf;
        }

        currentSessionSets.push({ weight, reps });
        workoutRawScore += setScore;
      });

      const prDayKey = `${dayKey}::${modeKey}`;
      if (hasPriorForMode && beatAllTimeBest && !prAwardedPerDay.has(prDayKey)) {
        workoutRawScore += 20;
        prAwardedPerDay.add(prDayKey);
      }

      const nextBest = Math.max(priorBest ?? 0, sessionMaxPerf);
      if (nextBest > 0) {
        allTimeBestMap.set(modeKey, nextBest);
      }
      if (currentSessionSets.length > 0) {
        lastSessionSetsMap.set(modeKey, currentSessionSets);
      }
    }

    dailyRawScore.set(dayKey, (dailyRawScore.get(dayKey) ?? 0) + workoutRawScore);
  }

  const result = new Map<string, SolaraDaySummary>();
  for (const [dateKey, raw] of dailyRawScore.entries()) {
    const solaraScore = Math.round(raw);
    result.set(dateKey, {
      dateKey,
      solaraScore,
      tier: getBeastTier(solaraScore),
      workoutCount: dailyWorkoutCount.get(dateKey) ?? 0,
    });
  }

  return result;
}

/**
 * Strictly read-only fetch of Solara workouts for `solaraUid`.
 */
export async function fetchSolaraDailyScores(
  solaraUid: string,
): Promise<Map<string, SolaraDaySummary>> {
  const workoutsRef = collection(solaraDb, 'users', solaraUid, 'workouts');
  const snap = await getDocs(workoutsRef);
  const workouts: RawSolaraWorkout[] = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<RawSolaraWorkout, 'id'>),
  }));
  return evaluateWorkoutsChronologically(workouts);
}

export function computeSolaraClaimablesForSeason(
  dailyScores: Map<string, SolaraDaySummary>,
  claimedSolaraByDate: Record<string, number>,
  seasonKey: string,
): {
  days: SolaraClaimableDay[];
  totalUnclaimed: number;
  latestDay: SolaraDaySummary | null;
} {
  const days: SolaraClaimableDay[] = [];
  let totalUnclaimed = 0;
  let latestDay: SolaraDaySummary | null = null;

  const sortedKeys = Array.from(dailyScores.keys()).sort();
  for (const dateKey of sortedKeys) {
    const summary = dailyScores.get(dateKey);
    if (!summary) continue;

    if (!latestDay || dateKey > latestDay.dateKey) {
      latestDay = summary;
    }

    if (!dateKey.startsWith(seasonKey) || summary.solaraScore <= 0) continue;

    const entitledAmount = roundINR(summary.solaraScore); // 1 pt = ₹1.00
    const alreadyClaimed = roundINR(claimedSolaraByDate[dateKey] ?? 0);
    const unclaimedDelta = Math.max(0, roundINR(entitledAmount - alreadyClaimed));

    days.push({
      ...summary,
      entitledAmount,
      alreadyClaimed,
      unclaimedDelta,
    });
    totalUnclaimed = roundINR(totalUnclaimed + unclaimedDelta);
  }

  return { days, totalUnclaimed, latestDay };
}
