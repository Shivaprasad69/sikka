import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bomb,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  RefreshCw,
  Snowflake,
  Spade,
  Terminal,
  Triangle,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { useWallet } from '../context/WalletContext';
import {
  fetchBetsPage,
  fetchEconomyLedger,
  type BetGameFilter,
} from '../lib/analyticsData';
import { formatINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import type { BetRecord, CasinoGame, EconomyLedgerEntry, LedgerSource } from '../types/casino';

type HistoryTab = 'bets' | 'ledger';
type OutcomeFilter = 'all' | 'wins' | 'losses';

const GAME_FILTERS: Array<{ id: BetGameFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'mines', label: 'Mines' },
  { id: 'blackjack', label: 'Blackjack' },
  { id: 'plinko', label: 'Plinko' },
];

const OUTCOME_FILTERS: Array<{ id: OutcomeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'wins', label: 'Wins' },
  { id: 'losses', label: 'Losses' },
];

function formatBetTimestamp(ms: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
}

function GameBadgeIcon({ game }: { game: CasinoGame }) {
  if (game === 'mines') return <Bomb className="h-3.5 w-3.5 text-[#D4AF37]" />;
  if (game === 'blackjack') return <Spade className="h-3.5 w-3.5 text-[#F5E6A8]" />;
  return <Triangle className="h-3.5 w-3.5 text-[#D4AF37]" />;
}

function formatBetMetaSummary(bet: BetRecord): string[] {
  const m = bet.meta || {};
  const parts: string[] = [];

  if (bet.game === 'mines') {
    if (m.mines !== undefined) parts.push(`${m.mines} Mines`);
    if (m.gemsFound !== undefined) parts.push(`${m.gemsFound} Gems`);
    if (m.mode !== undefined) parts.push(`Mode: ${String(m.mode).toUpperCase()}`);
  } else if (bet.game === 'plinko') {
    if (m.rows !== undefined) parts.push(`${m.rows} Rows`);
    if (m.risk !== undefined) parts.push(`${String(m.risk).toUpperCase()} Risk`);
    if (m.bucket !== undefined) parts.push(`Bucket #${Number(m.bucket) + 1}`);
  } else if (bet.game === 'blackjack') {
    if (m.dealerScore !== undefined) parts.push(`Dealer ${m.dealerScore}`);
    if (m.hands !== undefined) {
      const h = Number(m.hands);
      parts.push(`${h} ${h === 1 ? 'Hand' : 'Hands'}`);
    }
    if (m.outcome !== undefined) parts.push(`Result: ${String(m.outcome).toUpperCase()}`);
    if (m.insured === true) parts.push('Insured');
  }

  if (parts.length === 0) {
    for (const [k, v] of Object.entries(m)) {
      parts.push(`${k}: ${String(v)}`);
    }
  }
  return parts;
}

function LedgerSourceBadge({ source }: { source: LedgerSource }) {
  if (source === 'vana') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#6EE7B7]">
        <img src="/vana-logo.png" alt="" className="h-3.5 w-3.5 rounded-sm object-contain" />
        <span>Vana Clock</span>
      </span>
    );
  }
  if (source === 'solara') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E11D48]/40 bg-[#E11D48]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#FDA4AF]">
        <img src="/solara-logo.png" alt="" className="h-3.5 w-3.5 rounded-sm object-contain" />
        <span>Solara</span>
      </span>
    );
  }
  if (source === 'penalty') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EF4444]/45 bg-[#EF4444]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#FCA5A5]">
        <AlertTriangle className="h-3 w-3 text-[#EF4444]" />
        <span>Penalty</span>
      </span>
    );
  }
  if (source === 'store') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#BAE6FD]">
        <Snowflake className="h-3 w-3 text-[#38BDF8]" />
        <span>Store / Freeze</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#262626] bg-[#1F1F1F] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A9A9A]">
      <Terminal className="h-3 w-3" />
      <span className="capitalize">{source}</span>
    </span>
  );
}

export function MyBetsView() {
  const { user, recentBets, pendingBetsCount, flushPendingBets } = useWallet();
  const [tab, setTab] = useState<HistoryTab>('bets');

  // Casino Bets state
  const [gameFilter, setGameFilter] = useState<BetGameFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [fetchedBets, setFetchedBets] = useState<BetRecord[]>([]);
  const [cursorDoc, setCursorDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingBets, setLoadingBets] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [betsError, setBetsError] = useState<string | null>(null);
  const [expandedBetId, setExpandedBetId] = useState<string | null>(null);

  // Habit & Penalty Ledger state
  const [ledgerRows, setLedgerRows] = useState<EconomyLedgerEntry[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const loadFirstBetsPage = useCallback(
    async (filter: BetGameFilter, flushFirst = false) => {
      if (!user) return;
      setLoadingBets(true);
      setBetsError(null);
      try {
        if (flushFirst) {
          await flushPendingBets();
        }
        const res = await fetchBetsPage(user.uid, {
          gameFilter: filter,
          pageSize: 50,
          lastDoc: null,
        });
        setFetchedBets(res.bets);
        setCursorDoc(res.lastDoc);
        setHasMore(res.hasMore);
      } catch (err: unknown) {
        setBetsError(err instanceof Error ? err.message : 'Failed to load bet history.');
      } finally {
        setLoadingBets(false);
      }
    },
    [flushPendingBets, user],
  );

  const loadMoreBets = async () => {
    if (!user || !cursorDoc || loadingMore) return;
    sfx.click();
    setLoadingMore(true);
    try {
      const res = await fetchBetsPage(user.uid, {
        gameFilter,
        pageSize: 50,
        lastDoc: cursorDoc,
      });
      setFetchedBets((prev) => {
        const map = new Map<string, BetRecord>();
        for (const b of prev) map.set(b.id, b);
        for (const b of res.bets) map.set(b.id, b);
        return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
      });
      setCursorDoc(res.lastDoc);
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setBetsError(err instanceof Error ? err.message : 'Failed to load more bets.');
    } finally {
      setLoadingMore(false);
    }
  };

  const loadLedger = useCallback(async () => {
    if (!user) return;
    setLoadingLedger(true);
    setLedgerError(null);
    try {
      const entries = await fetchEconomyLedger(user.uid, 100);
      setLedgerRows(entries);
    } catch (err: unknown) {
      setLedgerError(err instanceof Error ? err.message : 'Failed to load habit ledger.');
    } finally {
      setLoadingLedger(false);
    }
  }, [user]);

  useEffect(() => {
    void loadFirstBetsPage(gameFilter);
  }, [gameFilter, loadFirstBetsPage]);

  useEffect(() => {
    if (tab === 'ledger') {
      void loadLedger();
    }
  }, [loadLedger, tab]);

  // Merge local recentBets with paginated Firestore bets for instant display of fresh rounds
  const visibleBets = useMemo(() => {
    const map = new Map<string, BetRecord>();
    for (const b of fetchedBets) {
      map.set(b.id, b);
    }
    for (const b of recentBets) {
      if (gameFilter === 'all' || b.game === gameFilter) {
        map.set(b.id, b);
      }
    }

    const merged = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
    if (outcomeFilter === 'wins') {
      return merged.filter((b) => b.profit > 0);
    }
    if (outcomeFilter === 'losses') {
      return merged.filter((b) => b.profit < 0);
    }
    return merged;
  }, [fetchedBets, gameFilter, outcomeFilter, recentBets]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">My Bets</h1>
            <p className="text-xs text-[#9A9A9A]">
              Paginated wager log &amp; universal habit economy ledger
            </p>
          </div>
        </div>

        {pendingBetsCount > 0 && (
          <span className="tabular-nums rounded-full border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3 py-1 text-xs font-semibold text-[#F5E6A8]">
            Syncing {pendingBetsCount} queued…
          </span>
        )}
      </div>

      {/* Top 2 Tabs */}
      <div className="inline-grid w-full max-w-md grid-cols-2 gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
        <button
          type="button"
          onClick={() => {
            sfx.click();
            setTab('bets');
          }}
          className={`h-10 rounded-lg text-xs font-bold transition-colors ${
            tab === 'bets'
              ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
              : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
          }`}
        >
          Casino Bets
        </button>
        <button
          type="button"
          onClick={() => {
            sfx.click();
            setTab('ledger');
          }}
          className={`h-10 rounded-lg text-xs font-bold transition-colors ${
            tab === 'ledger'
              ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
              : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
          }`}
        >
          Habit &amp; Penalty Ledger
        </button>
      </div>

      {tab === 'bets' ? (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#262626] bg-[#171717] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
                {GAME_FILTERS.map((gf) => (
                  <button
                    key={gf.id}
                    type="button"
                    onClick={() => {
                      sfx.click();
                      setExpandedBetId(null);
                      setGameFilter(gf.id);
                    }}
                    className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      gameFilter === gf.id
                        ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                        : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {gf.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
                {OUTCOME_FILTERS.map((of) => (
                  <button
                    key={of.id}
                    type="button"
                    onClick={() => {
                      sfx.click();
                      setOutcomeFilter(of.id);
                    }}
                    className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      outcomeFilter === of.id
                        ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                        : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {of.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={loadingBets}
              onClick={() => {
                sfx.click();
                void loadFirstBetsPage(gameFilter, true);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
              title="Refresh bets"
              aria-label="Refresh bets"
            >
              <RefreshCw className={`h-4 w-4 ${loadingBets ? 'animate-spin text-[#D4AF37]' : ''}`} />
            </button>
          </div>

          {betsError && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {betsError}
            </div>
          )}

          {loadingBets && visibleBets.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-10 text-xs text-[#9A9A9A]">
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
              <span>Loading wager history…</span>
            </div>
          ) : visibleBets.length === 0 ? (
            <div className="rounded-2xl border border-[#262626] bg-[#171717] p-8 text-center">
              <p className="font-heading text-base font-bold text-[#F5F5F5]">No Matching Bets</p>
              <p className="mx-auto mt-2 max-w-md text-xs text-[#9A9A9A]">
                Play Mines, Plinko, or Blackjack—or adjust your active filters—to see wagers here.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#262626] bg-[#121212] text-[11px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
                    <tr>
                      <th className="px-4 py-3">Game</th>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Bet (₹)</th>
                      <th className="px-4 py-3">Multiplier</th>
                      <th className="px-4 py-3">Payout (₹)</th>
                      <th className="px-4 py-3 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626]">
                    {visibleBets.map((bet) => {
                      const isExpanded = expandedBetId === bet.id;
                      const isProfit = bet.profit > 0;
                      const isLoss = bet.profit < 0;
                      const metaParts = formatBetMetaSummary(bet);
                      return (
                        <React.Fragment key={bet.id}>
                          <tr
                            onClick={() => {
                              sfx.click();
                              setExpandedBetId(isExpanded ? null : bet.id);
                            }}
                            className="cursor-pointer transition-colors hover:bg-[#1E1E1E]"
                          >
                            <td className="px-4 py-3 font-semibold text-[#F5F5F5] capitalize">
                              <div className="flex items-center gap-2">
                                <GameBadgeIcon game={bet.game} />
                                <span>{bet.game}</span>
                              </div>
                            </td>
                            <td className="tabular-nums px-4 py-3 text-[#9A9A9A]">
                              {formatBetTimestamp(bet.createdAt)}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-[#F5F5F5]">
                              {formatINR(bet.betAmount)}
                            </td>
                            <td className="tabular-nums px-4 py-3 font-semibold text-[#F5E6A8]">
                              {bet.multiplier.toFixed(2)}×
                            </td>
                            <td className="tabular-nums px-4 py-3 text-[#F5F5F5]">
                              {formatINR(bet.payout)}
                            </td>
                            <td
                              className={`tabular-nums px-4 py-3 text-right font-bold ${
                                isProfit
                                  ? 'text-[#00E701]'
                                  : isLoss
                                    ? 'text-[#EF4444]'
                                    : 'text-[#9A9A9A]'
                              }`}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <span>
                                  {isProfit ? `+${formatINR(bet.profit)}` : formatINR(bet.profit)}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5 text-[#9A9A9A]" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5 text-[#9A9A9A]" />
                                )}
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-[#121212]">
                              <td colSpan={6} className="px-4 py-2.5 text-[11px] text-[#9A9A9A]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {metaParts.map((p) => (
                                      <span
                                        key={p}
                                        className="rounded-md border border-[#262626] bg-[#171717] px-2 py-0.5 font-medium text-[#F5E6A8]"
                                      >
                                        {p}
                                      </span>
                                    ))}
                                  </div>
                                  <span className="tabular-nums text-[10px] text-[#9A9A9A]/70">
                                    Season {bet.season || '—'} · ID {bet.id.slice(0, 8)}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (zero horizontal overflow) */}
              <div className="space-y-2.5 md:hidden">
                {visibleBets.map((bet) => {
                  const isExpanded = expandedBetId === bet.id;
                  const isProfit = bet.profit > 0;
                  const isLoss = bet.profit < 0;
                  const metaParts = formatBetMetaSummary(bet);
                  return (
                    <button
                      key={bet.id}
                      type="button"
                      onClick={() => {
                        sfx.click();
                        setExpandedBetId(isExpanded ? null : bet.id);
                      }}
                      className="w-full min-w-0 rounded-2xl border border-[#262626] bg-[#171717] p-3.5 text-left transition-colors active:bg-[#1F1F1F]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <GameBadgeIcon game={bet.game} />
                          <span className="font-heading truncate text-sm font-bold text-[#F5F5F5] capitalize">
                            {bet.game}
                          </span>
                          <span className="tabular-nums text-[11px] text-[#9A9A9A]">
                            {bet.multiplier.toFixed(2)}×
                          </span>
                        </div>
                        <span
                          className={`tabular-nums shrink-0 text-sm font-extrabold ${
                            isProfit
                              ? 'text-[#00E701]'
                              : isLoss
                                ? 'text-[#EF4444]'
                                : 'text-[#9A9A9A]'
                          }`}
                        >
                          {isProfit ? `+${formatINR(bet.profit)}` : formatINR(bet.profit)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-[11px] text-[#9A9A9A]">
                        <span className="tabular-nums">
                          Bet {formatINR(bet.betAmount)} → {formatINR(bet.payout)}
                        </span>
                        <span className="tabular-nums">{formatBetTimestamp(bet.createdAt)}</span>
                      </div>

                      {isExpanded && metaParts.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#262626] pt-2.5 text-[11px]">
                          {metaParts.map((p) => (
                            <span
                              key={p}
                              className="rounded-md border border-[#262626] bg-[#121212] px-2 py-0.5 font-medium text-[#F5E6A8]"
                            >
                              {p}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreBets()}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#171717] px-5 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/45 hover:text-[#F5E6A8] disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Load More</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* Tab 2: Habit & Penalty Ledger */
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#171717] px-4 py-3">
            <span className="text-xs font-medium text-[#9A9A9A]">
              Showing latest {ledgerRows.length} entries from{' '}
              <code className="text-[#F5E6A8]">economyLedger</code>
            </span>
            <button
              type="button"
              disabled={loadingLedger}
              onClick={() => {
                sfx.click();
                void loadLedger();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
              title="Refresh ledger"
              aria-label="Refresh ledger"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingLedger ? 'animate-spin text-[#D4AF37]' : ''}`}
              />
            </button>
          </div>

          {ledgerError && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              {ledgerError}
            </div>
          )}

          {loadingLedger && ledgerRows.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-10 text-xs text-[#9A9A9A]">
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
              <span>Loading habit &amp; penalty ledger…</span>
            </div>
          ) : ledgerRows.length === 0 ? (
            <div className="rounded-2xl border border-[#262626] bg-[#171717] p-8 text-center">
              <p className="font-heading text-base font-bold text-[#F5F5F5]">
                No Ledger Entries Yet
              </p>
              <p className="mx-auto mt-2 max-w-md text-xs text-[#9A9A9A]">
                Claim study chips from Vana Clock or workout chips from Solara to populate your
                habit ledger.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#262626] bg-[#171717]">
              <div className="divide-y divide-[#262626]">
                {ledgerRows.map((entry) => {
                  const positive = entry.amount >= 0;
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs sm:px-5"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <LedgerSourceBadge source={entry.source} />
                          <span className="tabular-nums text-[11px] text-[#9A9A9A]">
                            {entry.dateKey} · {formatBetTimestamp(entry.createdAt)}
                          </span>
                        </div>
                        <p className="truncate font-medium text-[#F5F5F5]">{entry.label}</p>
                      </div>

                      <span
                        className={`tabular-nums shrink-0 text-sm font-extrabold ${
                          positive ? 'text-[#00E701]' : 'text-[#EF4444]'
                        }`}
                      >
                        {positive ? `+${formatINR(entry.amount)}` : formatINR(entry.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
