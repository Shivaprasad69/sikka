import type {
  CricketMatchSummary,
  CricketScorecardData,
  F1ScheduleResponse,
  SportCategory,
  SportsFixture,
  SportsLeague,
  SportsScoreEvent,
} from '../types/sports';

const CLIENT_CACHE_MS = 10 * 60 * 1000;

interface ClientCacheEntry<T> {
  data: T;
  creditsRemaining: string | null;
  expiresAt: number;
}

const clientCache = new Map<string, ClientCacheEntry<unknown>>();
let latestCreditsRemaining: string | null = null;

export function getLatestCreditsRemaining(): string | null {
  return latestCreditsRemaining;
}

function getClientCached<T>(key: string): ClientCacheEntry<T> | null {
  const hit = clientCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    clientCache.delete(key);
    return null;
  }
  return hit as ClientCacheEntry<T>;
}

function setClientCached<T>(key: string, data: T, creditsRemaining: string | null): void {
  if (creditsRemaining) {
    latestCreditsRemaining = creditsRemaining;
  }
  clientCache.set(key, {
    data,
    creditsRemaining,
    expiresAt: Date.now() + CLIENT_CACHE_MS,
  });
}

async function callSportsEndpoint<T extends object>(
  params: Record<string, string>,
): Promise<T & { creditsRemaining?: string | null }> {
  const qs = new URLSearchParams(params);
  const res = await fetch(`/api/sports?${qs.toString()}`);
  const headerCredits = res.headers.get('x-requests-remaining');
  if (headerCredits) {
    latestCreditsRemaining = headerCredits;
  }

  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    creditsRemaining?: string | null;
  } & T;

  if (json.creditsRemaining) {
    latestCreditsRemaining = json.creditsRemaining;
  }

  if (!res.ok || json.ok === false) {
    throw new Error(json.error || `Sports API request failed (${res.status})`);
  }

  return json;
}

export async function fetchSportsLeagues(
  category: Exclude<SportCategory, 'f1'>,
  forceRefresh = false,
): Promise<{ leagues: SportsLeague[]; creditsRemaining: string | null }> {
  const cacheKey = `leagues:${category}`;
  if (!forceRefresh) {
    const cached = getClientCached<SportsLeague[]>(cacheKey);
    if (cached) {
      return { leagues: cached.data, creditsRemaining: cached.creditsRemaining };
    }
  }

  const res = await callSportsEndpoint<{ leagues: SportsLeague[] }>({
    action: 'leagues',
    category,
    ...(forceRefresh ? { refresh: '1' } : {}),
  });

  const credits = res.creditsRemaining ?? latestCreditsRemaining;
  setClientCached(cacheKey, res.leagues, credits);
  return { leagues: res.leagues, creditsRemaining: credits };
}

export async function fetchSportsOdds(
  sportKey: string,
  forceRefresh = false,
): Promise<{ fixtures: SportsFixture[]; creditsRemaining: string | null }> {
  const cacheKey = `odds:${sportKey}`;
  if (!forceRefresh) {
    const cached = getClientCached<SportsFixture[]>(cacheKey);
    if (cached) {
      return { fixtures: cached.data, creditsRemaining: cached.creditsRemaining };
    }
  }

  const res = await callSportsEndpoint<{ fixtures: SportsFixture[] }>({
    action: 'odds',
    sportKey,
    ...(forceRefresh ? { refresh: '1' } : {}),
  });

  const credits = res.creditsRemaining ?? latestCreditsRemaining;
  setClientCached(cacheKey, res.fixtures, credits);
  return { fixtures: res.fixtures, creditsRemaining: credits };
}

export async function fetchSportsScores(
  sportKey: string,
): Promise<{ scores: SportsScoreEvent[]; creditsRemaining: string | null }> {
  const res = await callSportsEndpoint<{ scores: SportsScoreEvent[] }>({
    action: 'scores',
    sportKey,
  });
  return { scores: res.scores, creditsRemaining: res.creditsRemaining ?? latestCreditsRemaining };
}

export async function fetchCricketLive(): Promise<CricketMatchSummary[]> {
  const res = await callSportsEndpoint<{ matches: CricketMatchSummary[] }>({
    action: 'cricket_live',
  });
  return res.matches;
}

export async function fetchCricketScorecard(matchId: string): Promise<CricketScorecardData> {
  const res = await callSportsEndpoint<{ scorecard: CricketScorecardData }>({
    action: 'cricket_scorecard',
    matchId,
  });
  return res.scorecard;
}

export async function fetchF1Schedule(forceRefresh = false): Promise<F1ScheduleResponse> {
  const cacheKey = 'f1_schedule';
  if (!forceRefresh) {
    const cached = getClientCached<F1ScheduleResponse>(cacheKey);
    if (cached) return cached.data;
  }

  const res = await callSportsEndpoint<F1ScheduleResponse>({
    action: 'f1_schedule',
    ...(forceRefresh ? { refresh: '1' } : {}),
  });

  setClientCached(cacheKey, res, latestCreditsRemaining);
  return res;
}

export function formatMatchIST(isoString: string): string {
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return 'TBD';
  const dt = new Date(ms);
  const datePart = dt.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
  const timePart = dt.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

export function getMatchCountdown(isoString: string, nowMs = Date.now()): {
  isStarted: boolean;
  label: string;
} {
  const target = Date.parse(isoString);
  if (!Number.isFinite(target)) {
    return { isStarted: false, label: 'Scheduled' };
  }
  const diff = target - nowMs;
  if (diff <= 0) {
    return { isStarted: true, label: 'IN PLAY · Betting Closed' };
  }

  const totalMins = Math.floor(diff / 60_000);
  const days = Math.floor(totalMins / (24 * 60));
  const hours = Math.floor((totalMins % (24 * 60)) / 60);
  const mins = totalMins % 60;

  if (days > 0) {
    return { isStarted: false, label: `Starts in ${days}d ${hours}h` };
  }
  if (hours > 0) {
    return { isStarted: false, label: `Starts in ${hours}h ${mins}m` };
  }
  return { isStarted: false, label: `Starts in ${Math.max(1, mins)}m` };
}
