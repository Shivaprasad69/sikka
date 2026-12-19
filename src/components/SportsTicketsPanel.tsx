import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  RefreshCw,
  Ticket,
  Trophy,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useToast } from './Toast';
import { formatINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import { fetchCricketScorecard, formatMatchIST } from '../lib/sportsApi';
import {
  fetchSportsTickets,
  findMatchingCricketMatch,
  manualGradeSportsTicket,
  refreshScoresAndSettleTickets,
} from '../lib/sportsSettlement';
import type {
  CricketMatchSummary,
  CricketScorecardData,
  F1ScheduleResponse,
  SportsScoreEvent,
  SportsTicket,
} from '../types/sports';

type SlipFilter = 'open' | 'settled';

const FORTY_EIGHT_HOURS_MS = 48 * 3600 * 1000;

interface SportsTicketsPanelProps {
  refreshSignal: number;
}

export function SportsTicketsPanel({ refreshSignal }: SportsTicketsPanelProps) {
  const { user } = useWallet();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<SlipFilter>('open');
  const [tickets, setTickets] = useState<SportsTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [settling, setSettling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live score state populated ONLY when user clicks "Refresh Scores & Settle"
  const [scoresByEventId, setScoresByEventId] = useState<Map<string, SportsScoreEvent>>(
    () => new Map(),
  );
  const [cricketMatches, setCricketMatches] = useState<CricketMatchSummary[]>([]);
  const [f1Schedule, setF1Schedule] = useState<F1ScheduleResponse | null>(null);

  // Expandable scorecard drawer state
  const [expandedTicketIds, setExpandedTicketIds] = useState<Record<string, boolean>>({});
  const [scorecardByMatchId, setScorecardByMatchId] = useState<
    Record<string, CricketScorecardData>
  >({});
  const [loadingScorecardId, setLoadingScorecardId] = useState<string | null>(null);
  const [manualGradingId, setManualGradingId] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    if (!user) return;
    setLoadingTickets(true);
    setError(null);
    try {
      const list = await fetchSportsTickets(user.uid, 200);
      setTickets(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load sportsbook slips.');
    } finally {
      setLoadingTickets(false);
    }
  }, [user]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets, refreshSignal]);

  const openTickets = useMemo(() => tickets.filter((t) => t.status === 'pending'), [tickets]);
  const settledTickets = useMemo(() => tickets.filter((t) => t.status !== 'pending'), [tickets]);
  const displayedTickets = filter === 'open' ? openTickets : settledTickets;

  const handleRefreshAndSettle = async () => {
    if (!user || settling) return;
    sfx.click();
    setSettling(true);
    setError(null);
    try {
      const currentTickets = await fetchSportsTickets(user.uid, 200);
      setTickets(currentTickets);

      const pending = currentTickets.filter((t) => t.status === 'pending');
      if (pending.length === 0) {
        showToast('No open slips to settle.', 'info');
        return;
      }

      const result = await refreshScoresAndSettleTickets(user.uid, pending);
      setScoresByEventId(result.scoresByEventId);
      setCricketMatches(result.cricketMatches);
      if (result.f1Schedule) setF1Schedule(result.f1Schedule);

      const updatedTickets = await fetchSportsTickets(user.uid, 200);
      setTickets(updatedTickets);

      if (result.settledCount > 0) {
        if (result.wonCount > 0) {
          sfx.winBig();
          showToast(
            `Settled ${result.settledCount} slip(s) — Won +${formatINR(result.totalPayout)}!`,
            'win',
          );
        } else {
          sfx.click();
          showToast(`Settled ${result.settledCount} slip(s).`, 'info');
        }
      } else {
        showToast('Live scores refreshed. Waiting for events to complete.', 'gold');
      }
    } catch (err: unknown) {
      sfx.error();
      setError(err instanceof Error ? err.message : 'Score refresh failed.');
    } finally {
      setSettling(false);
    }
  };

  const handleLoadFullCricketScorecard = async (matchId: string) => {
    if (loadingScorecardId) return;
    sfx.click();
    setLoadingScorecardId(matchId);
    try {
      const card = await fetchCricketScorecard(matchId);
      setScorecardByMatchId((prev) => ({ ...prev, [matchId]: card }));
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Scorecard unavailable.', 'error');
    } finally {
      setLoadingScorecardId(null);
    }
  };

  const handleManualGrade = async (ticket: SportsTicket, grade: 'won' | 'lost' | 'void') => {
    if (!user || manualGradingId) return;
    sfx.click();
    setManualGradingId(ticket.id);
    try {
      const res = await manualGradeSportsTicket(user.uid, ticket, grade);
      if (grade === 'won') sfx.winBig();
      else if (grade === 'void') sfx.click();
      else sfx.error();

      await loadTickets();
      showToast(
        grade === 'won'
          ? `Slip graded WON (+${formatINR(res.totalPayout)})`
          : `Slip graded ${grade.toUpperCase()}`,
        grade === 'won' ? 'win' : 'info',
      );
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Manual grade failed.', 'error');
    } finally {
      setManualGradingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#262626] bg-[#171717] p-3.5">
        <div className="flex items-center gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
          <button
            type="button"
            onClick={() => {
              sfx.click();
              setFilter('open');
            }}
            className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-colors ${
              filter === 'open'
                ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
            }`}
          >
            Open ({openTickets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              sfx.click();
              setFilter('settled');
            }}
            className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-colors ${
              filter === 'settled'
                ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
            }`}
          >
            Settled ({settledTickets.length})
          </button>
        </div>

        <button
          type="button"
          disabled={settling}
          onClick={() => void handleRefreshAndSettle()}
          className="btn-gold inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${settling ? 'animate-spin' : ''}`} />
          <span>{settling ? 'Settling...' : 'Refresh Scores & Settle'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loadingTickets && tickets.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-10 text-xs text-[#9A9A9A]">
          <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
          <span>Loading your sports slips…</span>
        </div>
      ) : displayedTickets.length === 0 ? (
        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-8 text-center">
          <Ticket className="mx-auto mb-3 h-7 w-7 text-[#D4AF37]/60" />
          <p className="font-heading text-base font-bold text-[#F5F5F5]">
            {filter === 'open' ? 'No Open Sports Slips' : 'No Settled Sports Slips'}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-[#9A9A9A]">
            {filter === 'open'
              ? 'Select pre-match odds from Cricket, Football, UFC, or F1 to place a slip.'
              : 'Settled tickets will appear here once matches finish and you click Refresh Scores & Settle.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {displayedTickets.map((ticket) => {
            const expanded = Boolean(expandedTicketIds[ticket.id]);
            const latestCommenceMs = Math.max(
              ...ticket.legs.map((l) => Date.parse(l.commenceTime) || 0),
            );
            const isOver48hPast =
              ticket.status === 'pending' &&
              latestCommenceMs > 0 &&
              Date.now() - latestCommenceMs > FORTY_EIGHT_HOURS_MS;
            const hasF1Past =
              ticket.status === 'pending' &&
              ticket.legs.some((l) => l.sportCategory === 'f1' && Date.parse(l.commenceTime) < Date.now());

            const statusBadge =
              ticket.status === 'won'
                ? 'border-[#00E701]/45 bg-[#00E701]/10 text-[#00E701]'
                : ticket.status === 'lost'
                  ? 'border-[#EF4444]/45 bg-[#EF4444]/10 text-[#FCA5A5]'
                  : ticket.status === 'void'
                    ? 'border-[#9A9A9A]/40 bg-[#1F1F1F] text-[#F5F5F5]'
                    : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5E6A8]';

            return (
              <div
                key={ticket.id}
                className="overflow-hidden rounded-2xl border border-[#262626] bg-[#171717]"
              >
                {/* Ticket Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262626] bg-[#121212] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusBadge}`}
                    >
                      {ticket.status}
                    </span>
                    <span className="rounded-md border border-[#262626] bg-[#171717] px-2 py-0.5 text-[10px] font-semibold text-[#F5E6A8] uppercase">
                      {ticket.type === 'multi' ? `Multi (${ticket.legs.length} Legs)` : 'Single'}
                    </span>
                    <span className="tabular-nums text-[11px] text-[#9A9A9A]">
                      {new Date(ticket.createdAt).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-xs font-extrabold text-[#D4AF37]">
                      {ticket.totalOdds.toFixed(2)}×
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        sfx.click();
                        setExpandedTicketIds((prev) => ({
                          ...prev,
                          [ticket.id]: !prev[ticket.id],
                        }));
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#262626] bg-[#171717] px-2.5 text-[11px] font-semibold text-[#F5F5F5] hover:border-[#D4AF37]/40"
                    >
                      <span>{expanded ? 'Hide Scorecard' : 'Scorecard'}</span>
                      {expanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Ticket Legs */}
                <div className="divide-y divide-[#262626]/70 px-4">
                  {ticket.legs.map((leg) => {
                    const liveScore = scoresByEventId.get(leg.eventId);
                    const liveCricket =
                      leg.sportCategory === 'cricket'
                        ? findMatchingCricketMatch(leg.homeTeam, leg.awayTeam, cricketMatches)
                        : null;

                    return (
                      <div key={leg.id} className="space-y-2 py-3 text-xs">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-heading font-bold text-[#F5E6A8]">
                                {leg.selectionName}
                              </span>
                              <span className="text-[11px] text-[#9A9A9A]">
                                ({leg.market.toUpperCase()})
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[#F5F5F5]">
                              {leg.eventName}
                            </p>
                            <p className="tabular-nums mt-0.5 text-[10px] text-[#9A9A9A]">
                              {leg.leagueTitle} · {formatMatchIST(leg.commenceTime)} IST
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="tabular-nums rounded-lg border border-[#262626] bg-[#121212] px-2.5 py-1 text-xs font-extrabold text-[#F5E6A8]">
                              {leg.odds.toFixed(2)}
                            </span>
                            {leg.status === 'won' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#00E701]">
                                <CheckCircle2 className="h-3 w-3" /> Won
                              </span>
                            )}
                            {leg.status === 'lost' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#EF4444]">
                                <XCircle className="h-3 w-3" /> Lost
                              </span>
                            )}
                            {leg.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-[#9A9A9A]">
                                <Clock className="h-3 w-3" /> Pending
                              </span>
                            )}
                          </div>
                        </div>

                        {leg.resultText && (
                          <p className="text-[11px] font-medium text-[#9A9A9A]">
                            Result: <span className="text-[#F5F5F5]">{leg.resultText}</span>
                          </p>
                        )}

                        {/* Expanded Live Scorecard Drawer */}
                        {expanded && (
                          <div className="mt-2 space-y-2.5 rounded-xl border border-[#262626] bg-[#121212] p-3">
                            {/* Cricket Level 2 Scorecard */}
                            {leg.sportCategory === 'cricket' && liveCricket && (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-bold text-[#F5F5F5]">
                                      {liveCricket.name}
                                    </p>
                                    <p className="text-[11px] text-[#00E701]">
                                      {liveCricket.status}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={loadingScorecardId === liveCricket.id}
                                    onClick={() =>
                                      void handleLoadFullCricketScorecard(liveCricket.id)
                                    }
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 text-[11px] font-semibold text-[#F5E6A8] hover:bg-[#D4AF37]/20"
                                  >
                                    {loadingScorecardId === liveCricket.id && (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    )}
                                    <span>Full Scorecard</span>
                                  </button>
                                </div>

                                {liveCricket.score.length > 0 && (
                                  <div className="flex flex-wrap gap-2">
                                    {liveCricket.score.map((sc) => (
                                      <span
                                        key={sc.inning}
                                        className="tabular-nums rounded-lg border border-[#262626] bg-[#171717] px-2.5 py-1 text-[11px] font-semibold text-[#F5F5F5]"
                                      >
                                        {sc.inning}:{' '}
                                        <strong className="text-[#F5E6A8]">
                                          {sc.r}/{sc.w} ({sc.o} ov)
                                        </strong>
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Full Batting & Bowling Tables */}
                                {scorecardByMatchId[liveCricket.id]?.scorecard.map((inn) => (
                                  <div key={inn.inning} className="space-y-2 border-t border-[#262626] pt-2">
                                    <p className="text-[11px] font-bold text-[#F5E6A8]">
                                      {inn.inning}
                                    </p>
                                    {inn.batting.length > 0 && (
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[380px] text-left text-[11px]">
                                          <thead className="border-b border-[#262626] text-[#9A9A9A]">
                                            <tr>
                                              <th className="py-1 pr-2">Batter</th>
                                              <th className="px-1.5 py-1 text-right">R</th>
                                              <th className="px-1.5 py-1 text-right">B</th>
                                              <th className="px-1.5 py-1 text-right">4s</th>
                                              <th className="px-1.5 py-1 text-right">6s</th>
                                              <th className="py-1 pl-1.5 text-right">SR</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-[#262626]/50">
                                            {inn.batting.map((b, idx) => (
                                              <tr key={`${b.batsman}-${idx}`}>
                                                <td className="py-1 pr-2">
                                                  <p className="font-medium text-[#F5F5F5]">
                                                    {b.batsman}
                                                  </p>
                                                  <p className="text-[10px] text-[#9A9A9A]">
                                                    {b.dismissal}
                                                  </p>
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right font-bold text-[#F5E6A8]">
                                                  {b.r}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {b.b}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {b.fours}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {b.sixes}
                                                </td>
                                                <td className="tabular-nums py-1 pl-1.5 text-right text-[#9A9A9A]">
                                                  {b.sr}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}

                                    {inn.bowling.length > 0 && (
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[360px] text-left text-[11px]">
                                          <thead className="border-b border-[#262626] text-[#9A9A9A]">
                                            <tr>
                                              <th className="py-1 pr-2">Bowler</th>
                                              <th className="px-1.5 py-1 text-right">O</th>
                                              <th className="px-1.5 py-1 text-right">M</th>
                                              <th className="px-1.5 py-1 text-right">R</th>
                                              <th className="px-1.5 py-1 text-right">W</th>
                                              <th className="py-1 pl-1.5 text-right">ECON</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-[#262626]/50">
                                            {inn.bowling.map((bw, idx) => (
                                              <tr key={`${bw.bowler}-${idx}`}>
                                                <td className="py-1 pr-2 font-medium text-[#F5F5F5]">
                                                  {bw.bowler}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {bw.o}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {bw.m}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right text-[#9A9A9A]">
                                                  {bw.r}
                                                </td>
                                                <td className="tabular-nums px-1.5 py-1 text-right font-bold text-[#00E701]">
                                                  {bw.w}
                                                </td>
                                                <td className="tabular-nums py-1 pl-1.5 text-right text-[#9A9A9A]">
                                                  {bw.eco}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Football / UFC / Odds API Scoreline */}
                            {liveScore && (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[#F5F5F5]">
                                  {liveScore.scores.map((s) => `${s.name} ${s.score}`).join(' — ')}
                                </span>
                                <span className="text-[11px] font-semibold text-[#D4AF37]">
                                  {liveScore.completed ? 'Final' : 'Live / Active'}
                                </span>
                              </div>
                            )}

                            {/* F1 Podium */}
                            {leg.sportCategory === 'f1' && f1Schedule?.lastResult && (
                              <div className="space-y-1.5">
                                <p className="flex items-center gap-1.5 text-[11px] font-bold text-[#F5E6A8]">
                                  <Trophy className="h-3.5 w-3.5 text-[#D4AF37]" />
                                  <span>Latest F1 Podium: {f1Schedule.lastResult.raceName}</span>
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  {f1Schedule.lastResult.results.slice(0, 3).map((r) => (
                                    <span
                                      key={r.driverName}
                                      className="rounded-lg border border-[#262626] bg-[#171717] px-2.5 py-1 text-[11px] text-[#F5F5F5]"
                                    >
                                      P{r.position}: <strong>{r.driverName}</strong>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {!liveCricket && !liveScore && !(leg.sportCategory === 'f1' && f1Schedule?.lastResult) && (
                              <p className="text-[11px] text-[#9A9A9A]">
                                Click <strong>Refresh Scores &amp; Settle</strong> to fetch the
                                latest live scoreboard for this event.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Ticket Footer + Manual Grade Fallback */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262626] bg-[#121212] px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <span className="text-[#9A9A9A]">Stake: </span>
                      <strong className="tabular-nums text-[#F5F5F5]">
                        {formatINR(ticket.stake)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#9A9A9A]">
                        {ticket.status === 'pending' ? 'Est. Payout: ' : 'Payout: '}
                      </span>
                      <strong
                        className={`tabular-nums ${
                          ticket.status === 'won'
                            ? 'text-[#00E701]'
                            : ticket.status === 'lost'
                              ? 'text-[#EF4444]'
                              : 'text-[#F5E6A8]'
                        }`}
                      >
                        {formatINR(
                          ticket.status === 'pending' ? ticket.potentialPayout : ticket.payout,
                        )}
                      </strong>
                    </div>
                  </div>

                  {(isOver48hPast || hasF1Past) && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-[#9A9A9A]">Manual Grade:</span>
                      {(['won', 'void', 'lost'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          disabled={manualGradingId === ticket.id}
                          onClick={() => void handleManualGrade(ticket, g)}
                          className="h-7 rounded-md border border-[#262626] bg-[#171717] px-2 text-[10px] font-bold uppercase text-[#F5E6A8] hover:border-[#D4AF37]/50 disabled:opacity-45"
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
