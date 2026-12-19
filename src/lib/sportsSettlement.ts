import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
} from 'firebase/firestore';
import { stripUndefined } from './betSettlement';
import { db } from './firebase';
import { DEFAULT_DEBT_FLOOR, getCurrentSeasonKey, roundINR } from './format';
import { fetchCricketLive, fetchF1Schedule, fetchSportsScores } from './sportsApi';
import type { WalletDoc } from '../types/casino';
import type {
  CricketMatchSummary,
  F1ScheduleResponse,
  SportsScoreEvent,
  SportsTicket,
  SportsTicketLeg,
  SportsTicketStatus,
} from '../types/sports';

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function teamMatches(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;

  const tokensA = na.split(' ').filter((t) => t.length >= 3);
  const tokensB = nb.split(' ').filter((t) => t.length >= 3);
  return tokensA.some((t) => tokensB.includes(t));
}

export function findMatchingCricketMatch(
  homeTeam: string,
  awayTeam: string,
  matches: CricketMatchSummary[],
): CricketMatchSummary | null {
  for (const m of matches) {
    const teamList = m.teams.length >= 2 ? m.teams : [m.name];
    const hasHome = teamList.some((t) => teamMatches(t, homeTeam)) || teamMatches(m.name, homeTeam);
    const hasAway = teamList.some((t) => teamMatches(t, awayTeam)) || teamMatches(m.name, awayTeam);
    if (hasHome && hasAway) return m;
  }
  return null;
}

export async function fetchSportsTickets(uid: string, maxCount = 200): Promise<SportsTicket[]> {
  const colRef = collection(db, 'users', uid, 'sportsBets');
  const q = query(colRef, orderBy('createdAt', 'desc'), limit(maxCount));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as Partial<SportsTicket>;
    return {
      id: d.id,
      type: data.type === 'multi' ? 'multi' : 'single',
      status: data.status || 'pending',
      legs: Array.isArray(data.legs) ? data.legs : [],
      stake: roundINR(Number(data.stake ?? 0)),
      totalOdds: Number(data.totalOdds ?? 1),
      potentialPayout: roundINR(Number(data.potentialPayout ?? 0)),
      payout: roundINR(Number(data.payout ?? 0)),
      profit: roundINR(Number(data.profit ?? 0)),
      season: String(data.season ?? getCurrentSeasonKey()),
      createdAt: Number(data.createdAt ?? 0),
      ...(data.settledAt ? { settledAt: Number(data.settledAt) } : {}),
    };
  });
}

function gradeLeg(
  leg: SportsTicketLeg,
  scoresByEventId: Map<string, SportsScoreEvent>,
  cricketMatches: CricketMatchSummary[],
  f1Schedule: F1ScheduleResponse | null,
): SportsTicketLeg {
  if (leg.status !== 'pending') return leg;
  const commenceMs = Date.parse(leg.commenceTime);
  if (Number.isFinite(commenceMs) && Date.now() < commenceMs) {
    return leg;
  }

  // 1. Check The Odds API /scores
  const scoreEvent = scoresByEventId.get(leg.eventId);
  if (scoreEvent && scoreEvent.completed && scoreEvent.scores.length >= 2) {
    const homeRow =
      scoreEvent.scores.find((s) => teamMatches(s.name, leg.homeTeam)) ?? scoreEvent.scores[0];
    const awayRow =
      scoreEvent.scores.find((s) => teamMatches(s.name, leg.awayTeam)) ?? scoreEvent.scores[1];

    const homeNum = parseFloat(homeRow.score);
    const awayNum = parseFloat(awayRow.score);
    const resultText = `${homeRow.score} - ${awayRow.score}`;

    if (Number.isFinite(homeNum) && Number.isFinite(awayNum)) {
      if (leg.market === 'h2h') {
        if (homeNum === awayNum) {
          const pickedDraw = normalizeName(leg.selectionName) === 'draw';
          return {
            ...leg,
            status: pickedDraw ? 'won' : leg.sportCategory === 'ufc' ? 'void' : 'lost',
            resultText,
          };
        }
        const winnerName = homeNum > awayNum ? leg.homeTeam : leg.awayTeam;
        return {
          ...leg,
          status: teamMatches(leg.selectionName, winnerName) ? 'won' : 'lost',
          resultText,
        };
      }

      if (leg.market === 'totals' && leg.point !== undefined) {
        const total = homeNum + awayNum;
        if (total === leg.point) {
          return { ...leg, status: 'void', resultText };
        }
        const isOver = normalizeName(leg.selectionName).startsWith('over');
        const won = isOver ? total > leg.point : total < leg.point;
        return { ...leg, status: won ? 'won' : 'lost', resultText };
      }
    }
  }

  // 2. CricketData live/ended match fallback
  if (leg.sportCategory === 'cricket') {
    const match = findMatchingCricketMatch(leg.homeTeam, leg.awayTeam, cricketMatches);
    if (match && match.matchEnded) {
      const statusLower = match.status.toLowerCase();
      if (/no result|abandoned|cancelled|draw|tie/.test(statusLower)) {
        const pickedDraw = normalizeName(leg.selectionName) === 'draw';
        return {
          ...leg,
          status:
            statusLower.includes('draw') && pickedDraw
              ? 'won'
              : /no result|abandoned|cancelled/.test(statusLower)
                ? 'void'
                : 'lost',
          resultText: match.status,
        };
      }
      if (statusLower.includes('won')) {
        const winnerPrefix = match.status.split(/won/i)[0]?.trim() ?? '';
        const won = winnerPrefix ? teamMatches(leg.selectionName, winnerPrefix) : false;
        return {
          ...leg,
          status: won ? 'won' : 'lost',
          resultText: match.status,
        };
      }
    }
  }

  // 3. F1 via Jolpica F1 lastResult
  if (leg.sportCategory === 'f1' && f1Schedule?.lastResult) {
    const last = f1Schedule.lastResult;
    if (teamMatches(leg.eventName, last.raceName) && last.results.length > 0) {
      const driverRow = last.results.find((r) => teamMatches(r.driverName, leg.selectionName));
      if (driverRow) {
        const won =
          leg.market === 'f1_podium'
            ? driverRow.position >= 1 && driverRow.position <= 3
            : driverRow.position === 1;
        return {
          ...leg,
          status: won ? 'won' : 'lost',
          resultText: `P${driverRow.position} · ${last.raceName}`,
        };
      }
    }
  }

  return leg;
}

function evaluateTicketFromLegs(
  ticket: SportsTicket,
  updatedLegs: SportsTicketLeg[],
): {
  status: SportsTicketStatus;
  payout: number;
  profit: number;
  changed: boolean;
} {
  const legsChanged = updatedLegs.some((l, i) => l.status !== ticket.legs[i]?.status);

  if (ticket.type === 'single') {
    const leg = updatedLegs[0];
    if (!leg || leg.status === 'pending') {
      return { status: 'pending', payout: 0, profit: 0, changed: legsChanged };
    }
    const payout =
      leg.status === 'won'
        ? roundINR(ticket.stake * leg.odds)
        : leg.status === 'void'
          ? ticket.stake
          : 0;
    return {
      status: leg.status,
      payout,
      profit: roundINR(payout - ticket.stake),
      changed: true,
    };
  }

  // Multi / Parlay
  if (updatedLegs.some((l) => l.status === 'lost')) {
    return {
      status: 'lost',
      payout: 0,
      profit: -ticket.stake,
      changed: true,
    };
  }

  if (updatedLegs.every((l) => l.status === 'won' || l.status === 'void')) {
    const wonLegs = updatedLegs.filter((l) => l.status === 'won');
    if (wonLegs.length === 0) {
      return {
        status: 'void',
        payout: ticket.stake,
        profit: 0,
        changed: true,
      };
    }
    const effectiveOdds = wonLegs.reduce((acc, l) => acc * l.odds, 1);
    const payout = roundINR(ticket.stake * effectiveOdds);
    return {
      status: 'won',
      payout,
      profit: roundINR(payout - ticket.stake),
      changed: true,
    };
  }

  return { status: 'pending', payout: 0, profit: 0, changed: legsChanged };
}

async function applyTicketSettlementsTx(
  uid: string,
  updates: Array<{
    ticket: SportsTicket;
    nextStatus: SportsTicketStatus;
    nextLegs: SportsTicketLeg[];
    nextPayout: number;
    nextProfit: number;
  }>,
): Promise<{ settledCount: number; wonCount: number; totalPayout: number }> {
  if (updates.length === 0) {
    return { settledCount: 0, wonCount: 0, totalPayout: 0 };
  }

  const walletRef = doc(db, 'users', uid, 'casino', 'wallet');
  return runTransaction(db, async (tx) => {
    const walletSnap = await tx.get(walletRef);
    const ticketRefs = updates.map((u) => doc(db, 'users', uid, 'sportsBets', u.ticket.id));
    const ticketSnaps = await Promise.all(ticketRefs.map((ref) => tx.get(ref)));

    const now = Date.now();
    let totalPayout = 0;
    let settledCount = 0;
    let wonCount = 0;

    updates.forEach((u, idx) => {
      const snap = ticketSnaps[idx];
      if (!snap?.exists()) return;
      const currentData = snap.data() as Partial<SportsTicket>;
      if (currentData.status !== 'pending') return;

      const isFinal = u.nextStatus !== 'pending';
      const cleanedLegs = u.nextLegs.map((l) => stripUndefined(l as unknown as Record<string, unknown>));

      tx.set(
        ticketRefs[idx],
        stripUndefined({
          ...currentData,
          status: u.nextStatus,
          legs: cleanedLegs,
          payout: isFinal ? u.nextPayout : 0,
          profit: isFinal ? u.nextProfit : 0,
          ...(isFinal ? { settledAt: now } : {}),
        }),
        { merge: true },
      );

      if (isFinal) {
        settledCount += 1;
        if (u.nextStatus === 'won') wonCount += 1;
        totalPayout = roundINR(totalPayout + u.nextPayout);
      }
    });

    if (totalPayout > 0) {
      const raw = walletSnap.exists() ? (walletSnap.data() as Partial<WalletDoc>) : {};
      const currentActive = roundINR(Number(raw.activeBalance ?? 0));
      const currentWon = roundINR(Number(raw.totalWon ?? 0));

      tx.set(
        walletRef,
        stripUndefined({
          activeBalance: roundINR(currentActive + totalPayout),
          totalWon: roundINR(currentWon + totalPayout),
          debtFloor: Number(raw.debtFloor ?? DEFAULT_DEBT_FLOOR),
          updatedAt: now,
        }),
        { merge: true },
      );
    }

    return { settledCount, wonCount, totalPayout };
  });
}

export async function refreshScoresAndSettleTickets(
  uid: string,
  pendingTickets: SportsTicket[],
): Promise<{
  scoresByEventId: Map<string, SportsScoreEvent>;
  cricketMatches: CricketMatchSummary[];
  f1Schedule: F1ScheduleResponse | null;
  settledCount: number;
  wonCount: number;
  totalPayout: number;
}> {
  const sportKeysToFetch = new Set<string>();
  let needsCricket = false;
  let needsF1 = false;

  for (const ticket of pendingTickets) {
    for (const leg of ticket.legs) {
      if (leg.sportCategory === 'cricket') needsCricket = true;
      if (leg.sportCategory === 'f1') {
        needsF1 = true;
      } else if (leg.sportKey) {
        sportKeysToFetch.add(leg.sportKey);
      }
    }
  }

  const scoresByEventId = new Map<string, SportsScoreEvent>();
  const scorePromises = Array.from(sportKeysToFetch).map(async (sk) => {
    try {
      const res = await fetchSportsScores(sk);
      for (const ev of res.scores) {
        scoresByEventId.set(ev.id, ev);
      }
    } catch {
      // Non-fatal if a particular league has no score feed
    }
  });

  const [cricketMatches, f1Schedule] = await Promise.all([
    needsCricket ? fetchCricketLive().catch(() => [] as CricketMatchSummary[]) : Promise.resolve([]),
    needsF1 ? fetchF1Schedule(true).catch(() => null) : Promise.resolve(null),
    ...scorePromises,
  ]);

  const updates: Array<{
    ticket: SportsTicket;
    nextStatus: SportsTicketStatus;
    nextLegs: SportsTicketLeg[];
    nextPayout: number;
    nextProfit: number;
  }> = [];

  for (const ticket of pendingTickets) {
    const nextLegs = ticket.legs.map((leg) =>
      gradeLeg(leg, scoresByEventId, cricketMatches, f1Schedule),
    );
    const evalRes = evaluateTicketFromLegs(ticket, nextLegs);
    if (evalRes.changed) {
      updates.push({
        ticket,
        nextStatus: evalRes.status,
        nextLegs,
        nextPayout: evalRes.payout,
        nextProfit: evalRes.profit,
      });
    }
  }

  const settleSummary = await applyTicketSettlementsTx(uid, updates);

  return {
    scoresByEventId,
    cricketMatches,
    f1Schedule,
    ...settleSummary,
  };
}

export async function manualGradeSportsTicket(
  uid: string,
  ticket: SportsTicket,
  grade: 'won' | 'lost' | 'void',
): Promise<{ totalPayout: number }> {
  const payout =
    grade === 'won'
      ? roundINR(ticket.stake * ticket.totalOdds)
      : grade === 'void'
        ? ticket.stake
        : 0;
  const profit = roundINR(payout - ticket.stake);
  const nextLegs: SportsTicketLeg[] = ticket.legs.map((l) => ({
    ...l,
    status: grade,
    resultText: `Manual grade: ${grade.toUpperCase()}`,
  }));

  const res = await applyTicketSettlementsTx(uid, [
    {
      ticket,
      nextStatus: grade,
      nextLegs,
      nextPayout: payout,
      nextProfit: profit,
    },
  ]);

  return { totalPayout: res.totalPayout };
}
