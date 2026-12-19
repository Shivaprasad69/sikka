interface CacheEntry<T = unknown> {
  data: T;
  creditsRemaining: string | null;
  expiresAt: number;
}

const TEN_MIN_MS = 10 * 60 * 1000;
const memoryCache = new Map<string, CacheEntry>();

const TOP_FOOTBALL_KEYS = [
  'soccer_epl',
  'soccer_uefa_champs_league',
  'soccer_spain_la_liga',
  'soccer_italy_serie_a',
  'soccer_germany_bundesliga',
  'soccer_france_ligue_one',
  'soccer_fifa_world_cup',
];

function getCached<T>(key: string): CacheEntry<T> | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry as CacheEntry<T>;
}

function setCached<T>(key: string, data: T, creditsRemaining: string | null = null): void {
  memoryCache.set(key, {
    data,
    creditsRemaining,
    expiresAt: Date.now() + TEN_MIN_MS,
  });
}

function getQueryParam(
  query: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const raw = query[name];
  if (Array.isArray(raw)) return raw[0] ?? '';
  return typeof raw === 'string' ? raw : '';
}

interface RawOddsOutcome {
  name?: string;
  price?: number;
  point?: number;
}

interface RawOddsMarket {
  key?: string;
  outcomes?: RawOddsOutcome[];
}

interface RawOddsBookmaker {
  key?: string;
  title?: string;
  markets?: RawOddsMarket[];
}

interface RawOddsEvent {
  id: string;
  sport_key: string;
  sport_title: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: RawOddsBookmaker[];
}

function normalizeOddsEvents(events: RawOddsEvent[]) {
  return events.map((ev) => {
    const homePrices: number[] = [];
    const awayPrices: number[] = [];
    const drawPrices: number[] = [];
    const totalsByPoint = new Map<number, { over: number[]; under: number[] }>();

    for (const bm of ev.bookmakers ?? []) {
      for (const m of bm.markets ?? []) {
        if (m.key === 'h2h') {
          for (const out of m.outcomes ?? []) {
            const price = Number(out.price ?? 0);
            if (!Number.isFinite(price) || price <= 1) continue;
            if (out.name === ev.home_team) homePrices.push(price);
            else if (out.name === ev.away_team) awayPrices.push(price);
            else if (out.name?.toLowerCase() === 'draw') drawPrices.push(price);
          }
        } else if (m.key === 'totals') {
          for (const out of m.outcomes ?? []) {
            const price = Number(out.price ?? 0);
            const point = Number(out.point ?? NaN);
            if (!Number.isFinite(price) || price <= 1 || !Number.isFinite(point)) continue;
            const bucket = totalsByPoint.get(point) ?? { over: [], under: [] };
            if (out.name?.toLowerCase() === 'over') bucket.over.push(price);
            else if (out.name?.toLowerCase() === 'under') bucket.under.push(price);
            totalsByPoint.set(point, bucket);
          }
        }
      }
    }

    const bestOrNull = (arr: number[]) =>
      arr.length > 0 ? Number(Math.max(...arr).toFixed(2)) : null;

    let totals: { point: number; overOdds: number | null; underOdds: number | null } | null = null;
    if (totalsByPoint.size > 0) {
      let bestPoint = 0;
      let maxCount = -1;
      for (const [pt, pair] of totalsByPoint.entries()) {
        const count = pair.over.length + pair.under.length;
        if (count > maxCount) {
          maxCount = count;
          bestPoint = pt;
        }
      }
      const chosen = totalsByPoint.get(bestPoint);
      if (chosen) {
        totals = {
          point: bestPoint,
          overOdds: bestOrNull(chosen.over),
          underOdds: bestOrNull(chosen.under),
        };
      }
    }

    return {
      id: ev.id,
      sportKey: ev.sport_key,
      sportTitle: ev.sport_title,
      commenceTime: ev.commence_time,
      homeTeam: ev.home_team,
      awayTeam: ev.away_team,
      homeOdds: bestOrNull(homePrices),
      drawOdds: bestOrNull(drawPrices),
      awayOdds: bestOrNull(awayPrices),
      totals,
    };
  });
}

async function fetchJsonWithMeta(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: unknown; creditsRemaining: string | null }> {
  const response = await fetch(url, { headers });
  const creditsRemaining = response.headers.get('x-requests-remaining');
  const text = await response.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { message: text };
  }
  return { status: response.status, data, creditsRemaining };
}

export interface SportsHandlerResult {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export async function handleSportsRequest(
  query: Record<string, string | string[] | undefined>,
  env: Record<string, string | undefined>,
): Promise<SportsHandlerResult> {
  const action = getQueryParam(query, 'action');
  const forceRefresh = getQueryParam(query, 'refresh') === '1';
  const oddsApiKey = env.ODDS_API_KEY || '';
  const cricketApiKey = env.CRICKETDATA_API_KEY || '';

  try {
    if (action === 'leagues') {
      const category = getQueryParam(query, 'category') || 'football';
      if (!oddsApiKey) {
        return {
          status: 500,
          headers: {},
          body: { ok: false, error: 'Missing ODDS_API_KEY on server.' },
        };
      }

      const cacheKey = `leagues:${category}`;
      const cached = !forceRefresh ? getCached<unknown[]>(cacheKey) : null;
      if (cached) {
        return {
          status: 200,
          headers: cached.creditsRemaining
            ? { 'x-requests-remaining': cached.creditsRemaining }
            : {},
          body: {
            ok: true,
            leagues: cached.data,
            creditsRemaining: cached.creditsRemaining,
            cached: true,
          },
        };
      }

      // 0 credits call for sports list
      const allSportsCache = !forceRefresh ? getCached<Array<Record<string, unknown>>>('all_sports') : null;
      let rawSports: Array<Record<string, unknown>> = [];
      let creditsRemaining: string | null = allSportsCache?.creditsRemaining ?? null;

      if (allSportsCache) {
        rawSports = allSportsCache.data;
      } else {
        const res = await fetchJsonWithMeta(
          `https://api.the-odds-api.com/v4/sports?apiKey=${encodeURIComponent(oddsApiKey)}`,
        );
        creditsRemaining = res.creditsRemaining;
        if (res.status >= 400 || !Array.isArray(res.data)) {
          return {
            status: res.status || 502,
            headers: {},
            body: { ok: false, error: 'Failed to load sports leagues.' },
          };
        }
        rawSports = res.data as Array<Record<string, unknown>>;
        setCached('all_sports', rawSports, creditsRemaining);
      }

      const mapped = rawSports
        .filter((s) => Boolean(s.active))
        .map((s) => ({
          key: String(s.key ?? ''),
          group: String(s.group ?? ''),
          title: String(s.title ?? ''),
          description: String(s.description ?? ''),
          active: Boolean(s.active),
          hasOutrights: Boolean(s.has_outrights),
        }));

      let filtered = mapped;
      if (category === 'cricket') {
        filtered = mapped.filter((s) => s.key.startsWith('cricket_'));
      } else if (category === 'football') {
        const soccer = mapped.filter((s) => s.key.startsWith('soccer_') && !s.hasOutrights);
        const topSet = new Set(TOP_FOOTBALL_KEYS);
        const prioritized = TOP_FOOTBALL_KEYS.map((k) => soccer.find((s) => s.key === k)).filter(
          (x): x is NonNullable<typeof x> => Boolean(x),
        );
        const rest = soccer.filter((s) => !topSet.has(s.key));
        filtered = [...prioritized, ...rest];
      } else if (category === 'ufc') {
        filtered = mapped.filter((s) => s.key === 'mma_mixed_martial_arts');
      }

      setCached(cacheKey, filtered, creditsRemaining);
      return {
        status: 200,
        headers: creditsRemaining ? { 'x-requests-remaining': creditsRemaining } : {},
        body: { ok: true, leagues: filtered, creditsRemaining, cached: false },
      };
    }

    if (action === 'odds') {
      const sportKey = getQueryParam(query, 'sportKey');
      if (!sportKey) {
        return { status: 400, headers: {}, body: { ok: false, error: 'Missing sportKey.' } };
      }
      if (!oddsApiKey) {
        return {
          status: 500,
          headers: {},
          body: { ok: false, error: 'Missing ODDS_API_KEY on server.' },
        };
      }

      const cacheKey = `odds:${sportKey}`;
      const cached = !forceRefresh ? getCached<unknown[]>(cacheKey) : null;
      if (cached) {
        return {
          status: 200,
          headers: {
            'Cache-Control': 's-maxage=300, stale-while-revalidate=60',
            ...(cached.creditsRemaining ? { 'x-requests-remaining': cached.creditsRemaining } : {}),
          },
          body: {
            ok: true,
            fixtures: cached.data,
            creditsRemaining: cached.creditsRemaining,
            cached: true,
          },
        };
      }

      // Quota saver: regions=eu&markets=h2h (1 credit), fallback to regions=uk ONLY if eu returns empty
      let res = await fetchJsonWithMeta(
        `https://api.the-odds-api.com/v4/sports/${encodeURIComponent(sportKey)}/odds?regions=eu&markets=h2h&oddsFormat=decimal&apiKey=${encodeURIComponent(oddsApiKey)}`,
      );
      let creditsRemaining = res.creditsRemaining;

      if (res.status < 400 && Array.isArray(res.data) && res.data.length === 0) {
        const ukRes = await fetchJsonWithMeta(
          `https://api.the-odds-api.com/v4/sports/${encodeURIComponent(sportKey)}/odds?regions=uk&markets=h2h&oddsFormat=decimal&apiKey=${encodeURIComponent(oddsApiKey)}`,
        );
        if (ukRes.creditsRemaining) creditsRemaining = ukRes.creditsRemaining;
        res = ukRes;
      }

      if (res.status >= 400 || !Array.isArray(res.data)) {
        const msg =
          res.data && typeof res.data === 'object' && 'message' in res.data
            ? String((res.data as { message?: unknown }).message)
            : 'Failed to fetch odds.';
        return { status: res.status || 502, headers: {}, body: { ok: false, error: msg } };
      }

      const normalized = normalizeOddsEvents(res.data as RawOddsEvent[]);
      setCached(cacheKey, normalized, creditsRemaining);

      return {
        status: 200,
        headers: {
          'Cache-Control': 's-maxage=300, stale-while-revalidate=60',
          ...(creditsRemaining ? { 'x-requests-remaining': creditsRemaining } : {}),
        },
        body: { ok: true, fixtures: normalized, creditsRemaining, cached: false },
      };
    }

    if (action === 'scores') {
      const sportKey = getQueryParam(query, 'sportKey');
      if (!sportKey) {
        return { status: 400, headers: {}, body: { ok: false, error: 'Missing sportKey.' } };
      }
      if (!oddsApiKey) {
        return {
          status: 500,
          headers: {},
          body: { ok: false, error: 'Missing ODDS_API_KEY on server.' },
        };
      }

      const res = await fetchJsonWithMeta(
        `https://api.the-odds-api.com/v4/sports/${encodeURIComponent(sportKey)}/scores?daysFrom=3&apiKey=${encodeURIComponent(oddsApiKey)}`,
      );
      if (res.status >= 400 || !Array.isArray(res.data)) {
        const msg =
          res.data && typeof res.data === 'object' && 'message' in res.data
            ? String((res.data as { message?: unknown }).message)
            : 'Failed to fetch scores.';
        return { status: res.status || 502, headers: {}, body: { ok: false, error: msg } };
      }

      const normalized = (res.data as Array<Record<string, unknown>>).map((ev) => ({
        id: String(ev.id ?? ''),
        sportKey: String(ev.sport_key ?? sportKey),
        sportTitle: String(ev.sport_title ?? ''),
        commenceTime: String(ev.commence_time ?? ''),
        completed: Boolean(ev.completed),
        homeTeam: String(ev.home_team ?? ''),
        awayTeam: String(ev.away_team ?? ''),
        scores: Array.isArray(ev.scores)
          ? ev.scores.map((s) => ({
              name: String((s as Record<string, unknown>).name ?? ''),
              score: String((s as Record<string, unknown>).score ?? '0'),
            }))
          : [],
        lastUpdate: ev.last_update ? String(ev.last_update) : null,
      }));

      return {
        status: 200,
        headers: res.creditsRemaining ? { 'x-requests-remaining': res.creditsRemaining } : {},
        body: { ok: true, scores: normalized, creditsRemaining: res.creditsRemaining },
      };
    }

    if (action === 'cricket_live') {
      if (!cricketApiKey) {
        return {
          status: 500,
          headers: {},
          body: { ok: false, error: 'Missing CRICKETDATA_API_KEY on server.' },
        };
      }

      const res = await fetchJsonWithMeta(
        `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(cricketApiKey)}&offset=0`,
      );
      const payload = (res.data ?? {}) as { status?: string; data?: Array<Record<string, unknown>>; reason?: string };
      if (res.status >= 400 || payload.status === 'failure') {
        return {
          status: 502,
          headers: {},
          body: { ok: false, error: payload.reason || 'Failed to fetch live cricket matches.' },
        };
      }

      const matches = Array.isArray(payload.data)
        ? payload.data.map((m) => ({
            id: String(m.id ?? ''),
            name: String(m.name ?? ''),
            matchType: String(m.matchType ?? ''),
            status: String(m.status ?? ''),
            venue: String(m.venue ?? ''),
            dateTimeGMT: String(m.dateTimeGMT ?? ''),
            teams: Array.isArray(m.teams) ? m.teams.map(String) : [],
            score: Array.isArray(m.score)
              ? m.score.map((s) => ({
                  r: Number((s as Record<string, unknown>).r ?? 0),
                  w: Number((s as Record<string, unknown>).w ?? 0),
                  o: Number((s as Record<string, unknown>).o ?? 0),
                  inning: String((s as Record<string, unknown>).inning ?? ''),
                }))
              : [],
            matchStarted: Boolean(m.matchStarted),
            matchEnded: Boolean(m.matchEnded),
          }))
        : [];

      return { status: 200, headers: {}, body: { ok: true, matches } };
    }

    if (action === 'cricket_scorecard') {
      const matchId = getQueryParam(query, 'matchId');
      if (!matchId) {
        return { status: 400, headers: {}, body: { ok: false, error: 'Missing matchId.' } };
      }
      if (!cricketApiKey) {
        return {
          status: 500,
          headers: {},
          body: { ok: false, error: 'Missing CRICKETDATA_API_KEY on server.' },
        };
      }

      let res = await fetchJsonWithMeta(
        `https://api.cricapi.com/v1/match_scorecard?apikey=${encodeURIComponent(cricketApiKey)}&id=${encodeURIComponent(matchId)}`,
      );
      let payload = (res.data ?? {}) as {
        status?: string;
        data?: Record<string, unknown>;
        reason?: string;
      };

      // Graceful fallback to match_info if full scorecard isn't unlocked
      if (
        res.status >= 400 ||
        payload.status === 'failure' ||
        !payload.data ||
        !Array.isArray(payload.data.scorecard) ||
        payload.data.scorecard.length === 0
      ) {
        const infoRes = await fetchJsonWithMeta(
          `https://api.cricapi.com/v1/match_info?apikey=${encodeURIComponent(cricketApiKey)}&id=${encodeURIComponent(matchId)}`,
        );
        const infoPayload = (infoRes.data ?? {}) as {
          status?: string;
          data?: Record<string, unknown>;
          reason?: string;
        };
        if (infoRes.status < 400 && infoPayload.status !== 'failure' && infoPayload.data) {
          res = infoRes;
          payload = infoPayload;
        }
      }

      if (res.status >= 400 || payload.status === 'failure' || !payload.data) {
        return {
          status: 502,
          headers: {},
          body: { ok: false, error: payload.reason || 'Failed to fetch cricket scorecard.' },
        };
      }

      const d = payload.data;
      const scorecardList = Array.isArray(d.scorecard)
        ? d.scorecard.map((inn) => {
            const innObj = inn as Record<string, unknown>;
            const batting = Array.isArray(innObj.batting)
              ? innObj.batting.map((b) => {
                  const row = b as Record<string, unknown>;
                  const batsmanObj = row.batsman as { name?: string } | string | undefined;
                  return {
                    batsman:
                      typeof batsmanObj === 'object' && batsmanObj !== null
                        ? String(batsmanObj.name ?? '')
                        : String(batsmanObj ?? ''),
                    dismissal: String(row['dismissal-text'] ?? row.dismissal ?? 'not out'),
                    r: Number(row.r ?? 0),
                    b: Number(row.b ?? 0),
                    fours: Number(row['4s'] ?? 0),
                    sixes: Number(row['6s'] ?? 0),
                    sr: Number(row.sr ?? 0),
                  };
                })
              : [];
            const bowling = Array.isArray(innObj.bowling)
              ? innObj.bowling.map((bw) => {
                  const row = bw as Record<string, unknown>;
                  const bowlerObj = row.bowler as { name?: string } | string | undefined;
                  return {
                    bowler:
                      typeof bowlerObj === 'object' && bowlerObj !== null
                        ? String(bowlerObj.name ?? '')
                        : String(bowlerObj ?? ''),
                    o: String(row.o ?? '0'),
                    m: Number(row.m ?? 0),
                    r: Number(row.r ?? 0),
                    w: Number(row.w ?? 0),
                    eco: String(row.eco ?? '0.0'),
                  };
                })
              : [];
            return {
              inning: String(innObj.inning ?? ''),
              batting,
              bowling,
            };
          })
        : [];

      const normalized = {
        id: String(d.id ?? matchId),
        name: String(d.name ?? ''),
        status: String(d.status ?? ''),
        venue: String(d.venue ?? ''),
        teams: Array.isArray(d.teams) ? d.teams.map(String) : [],
        score: Array.isArray(d.score)
          ? d.score.map((s) => ({
              r: Number((s as Record<string, unknown>).r ?? 0),
              w: Number((s as Record<string, unknown>).w ?? 0),
              o: Number((s as Record<string, unknown>).o ?? 0),
              inning: String((s as Record<string, unknown>).inning ?? ''),
            }))
          : [],
        scorecard: scorecardList,
        matchStarted: Boolean(d.matchStarted),
        matchEnded: Boolean(d.matchEnded),
      };

      return { status: 200, headers: {}, body: { ok: true, scorecard: normalized } };
    }

    if (action === 'f1_schedule') {
      const cacheKey = 'f1_schedule';
      const cached = !forceRefresh ? getCached<Record<string, unknown>>(cacheKey) : null;
      if (cached) {
        return { status: 200, headers: {}, body: { ok: true, ...cached.data, cached: true } };
      }

      const jolpicaHeaders = { 'User-Agent': 'SIKKA/1.0.0' };
      const [currentRes, nextRes, lastRes] = await Promise.all([
        fetchJsonWithMeta('https://api.jolpi.ca/ergast/f1/current.json', jolpicaHeaders),
        fetchJsonWithMeta('https://api.jolpi.ca/ergast/f1/current/next.json', jolpicaHeaders),
        fetchJsonWithMeta(
          'https://api.jolpi.ca/ergast/f1/current/last/results.json',
          jolpicaHeaders,
        ),
      ]);

      const extractRaces = (raw: unknown) => {
        const mr = (raw as { MRData?: { RaceTable?: { season?: string; Races?: unknown[] } } })
          ?.MRData;
        const racesRaw = mr?.RaceTable?.Races ?? [];
        const season = String(mr?.RaceTable?.season ?? new Date().getFullYear());
        const races = racesRaw.map((r) => {
          const race = r as Record<string, unknown>;
          const circuit = (race.Circuit ?? {}) as Record<string, unknown>;
          const location = (circuit.Location ?? {}) as Record<string, unknown>;
          const date = String(race.date ?? '');
          const time = String(race.time ?? '14:00:00Z');
          const commenceTimeIso = date ? `${date}T${time}` : '';
          return {
            season: String(race.season ?? season),
            round: String(race.round ?? ''),
            raceName: String(race.raceName ?? ''),
            circuitName: String(circuit.circuitName ?? ''),
            locality: String(location.locality ?? ''),
            country: String(location.country ?? ''),
            date,
            time,
            commenceTimeIso,
            Results: Array.isArray(race.Results) ? race.Results : [],
          };
        });
        return { season, races };
      };

      const curr = extractRaces(currentRes.data);
      const next = extractRaces(nextRes.data);
      const last = extractRaces(lastRes.data);

      const racesClean = curr.races.map(({ Results: _r, ...rest }) => rest);
      const nowMs = Date.now();
      const nextRaceRaw =
        next.races[0] ??
        curr.races.find((r) => r.commenceTimeIso && Date.parse(r.commenceTimeIso) > nowMs) ??
        null;
      const nextRace = nextRaceRaw
        ? (({ Results: _r, ...rest }) => rest)(nextRaceRaw)
        : null;

      const lastRaceRaw = last.races[0] ?? null;
      const lastResults = (lastRaceRaw?.Results ?? []).map((item) => {
        const row = item as Record<string, unknown>;
        const driver = (row.Driver ?? {}) as Record<string, unknown>;
        const constructorObj = (row.Constructor ?? {}) as Record<string, unknown>;
        const timeObj = (row.Time ?? {}) as Record<string, unknown>;
        return {
          position: Number(row.position ?? 0),
          driverName: `${String(driver.givenName ?? '')} ${String(driver.familyName ?? '')}`.trim(),
          driverCode: String(driver.code ?? ''),
          constructorName: String(constructorObj.name ?? ''),
          status: String(row.status ?? ''),
          timeText: String(timeObj.time ?? row.status ?? ''),
        };
      });

      const drivers = lastResults.map((r) => ({
        name: r.driverName,
        code: r.driverCode,
        constructorName: r.constructorName,
      }));

      const payload = {
        season: curr.season,
        races: racesClean,
        nextRace,
        lastResult: lastRaceRaw
          ? {
              raceName: lastRaceRaw.raceName,
              season: lastRaceRaw.season,
              round: lastRaceRaw.round,
              date: lastRaceRaw.date,
              results: lastResults,
            }
          : null,
        drivers,
      };

      setCached(cacheKey, payload);
      return { status: 200, headers: {}, body: { ok: true, ...payload, cached: false } };
    }

    return {
      status: 400,
      headers: {},
      body: { ok: false, error: `Unknown sports action "${action}".` },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      headers: {},
      body: {
        ok: false,
        error: err instanceof Error ? err.message : 'Internal sports proxy error.',
      },
    };
  }
}

interface VercelLikeRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelLikeResponse {
  status: (code: number) => VercelLikeResponse;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const result = await handleSportsRequest(req.query ?? {}, process.env);
  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.status(result.status).json(result.body);
}
