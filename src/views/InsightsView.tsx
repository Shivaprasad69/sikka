import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bomb,
  Flame,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Spade,
  TrendingUp,
  Triangle,
  Trophy,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useWallet } from '../context/WalletContext';
import { fetchAnalyticsBets, fetchEconomyLedger } from '../lib/analyticsData';
import { fetchSportsTickets } from '../lib/sportsSettlement';
import { formatINR, getCurrentSeasonKey, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import type { BetRecord, CasinoGame, EconomyLedgerEntry } from '../types/casino';
import type { SportsTicket } from '../types/sports';

type Timeframe = 'month' | 'all';

interface PnlChartPoint {
  index: number;
  label: string;
  cumulativePnl: number;
  profit: number;
  game: string;
}

interface EconomyBarPoint {
  name: string;
  amount: number;
  color: string;
}

interface GameStatsCard {
  game: CasinoGame | 'sports';
  label: string;
  betsPlayed: number;
  totalWagered: number;
  netProfit: number;
  winRatePct: number;
  bestMultiplier: number;
  biggestWin: number;
}

function PnlTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: PnlChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const positive = pt.cumulativePnl >= 0;
  return (
    <div className="rounded-xl border border-[#D4AF37]/45 bg-[#121212]/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md">
      <p className="font-heading font-bold text-[#F5E6A8]">
        Bet #{pt.index} · <span className="capitalize">{pt.game}</span>
      </p>
      <p className="tabular-nums mt-1 text-[#9A9A9A]">
        Cumulative PnL:{' '}
        <strong className={positive ? 'text-[#00E701]' : 'text-[#EF4444]'}>
          {positive ? `+${formatINR(pt.cumulativePnl)}` : formatINR(pt.cumulativePnl)}
        </strong>
      </p>
      <p className="tabular-nums mt-0.5 text-[11px] text-[#9A9A9A]">
        Round:{' '}
        <span className={pt.profit >= 0 ? 'text-[#00E701]' : 'text-[#EF4444]'}>
          {pt.profit >= 0 ? `+${formatINR(pt.profit)}` : formatINR(pt.profit)}
        </span>
      </p>
    </div>
  );
}

function EconomyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: EconomyBarPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const positive = pt.amount >= 0;
  return (
    <div className="rounded-xl border border-[#D4AF37]/45 bg-[#121212]/95 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md">
      <p className="font-heading font-bold text-[#F5E6A8]">{pt.name}</p>
      <p className="tabular-nums mt-1 text-[#F5F5F5]">
        Net:{' '}
        <strong className={positive ? 'text-[#00E701]' : 'text-[#EF4444]'}>
          {positive ? `+${formatINR(pt.amount)}` : formatINR(pt.amount)}
        </strong>
      </p>
    </div>
  );
}

export function InsightsView() {
  const { user, wallet, displayBalance, recentBets, flushPendingBets } = useWallet();
  const currentSeason = wallet.currentSeason || getCurrentSeasonKey();

  const [timeframe, setTimeframe] = useState<Timeframe>('month');
  const [bets, setBets] = useState<BetRecord[]>([]);
  const [sportsTickets, setSportsTickets] = useState<SportsTicket[]>([]);
  const [ledger, setLedger] = useState<EconomyLedgerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (flushFirst = false) => {
      if (!user) return;
      setLoading(true);
      setError(null);
      try {
        if (flushFirst) {
          await flushPendingBets();
        }
        const seasonArg = timeframe === 'month' ? currentSeason : undefined;
        const [loadedBets, loadedLedger, loadedSports] = await Promise.all([
          fetchAnalyticsBets(user.uid, seasonArg, recentBets),
          fetchEconomyLedger(user.uid, 200),
          fetchSportsTickets(user.uid, 200).catch(() => [] as SportsTicket[]),
        ]);
        const settledSports = loadedSports.filter(
          (t) => t.status !== 'pending' && (!seasonArg || t.season === seasonArg),
        );
        setBets(loadedBets);
        setSportsTickets(settledSports);
        setLedger(loadedLedger);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load analytics.');
      } finally {
        setLoading(false);
      }
    },
    [currentSeason, flushPendingBets, recentBets, timeframe, user],
  );

  useEffect(() => {
    void loadAnalytics(false);
  }, [loadAnalytics]);

  const netWorth = roundINR(displayBalance + wallet.vaultBalance);

  // Scoped metrics (This Month uses fetched season data; All Time uses wallet totals where applicable)
  const scopedSummary = useMemo(() => {
    const ledgerScoped =
      timeframe === 'month'
        ? ledger.filter((e) => e.dateKey.startsWith(currentSeason))
        : ledger;

    const betWagered = roundINR(
      bets.reduce((sum, b) => sum + b.betAmount, 0) +
        sportsTickets.reduce((sum, t) => sum + t.stake, 0),
    );
    const betWon = roundINR(
      bets.reduce((sum, b) => sum + b.payout, 0) +
        sportsTickets.reduce((sum, t) => sum + t.payout, 0),
    );

    const totalWagered = timeframe === 'all' ? Math.max(wallet.totalWagered, betWagered) : betWagered;
    const totalWon = timeframe === 'all' ? Math.max(wallet.totalWon, betWon) : betWon;
    const gamblingPnl = roundINR(totalWon - totalWagered);
    const rtpPct = totalWagered > 0 ? (totalWon / totalWagered) * 100 : 0;

    let vanaEarned = 0;
    let solaraEarned = 0;
    let penaltiesTotal = 0;

    if (timeframe === 'all') {
      vanaEarned = wallet.totalClaimedVana;
      solaraEarned = wallet.totalClaimedSolara;
      penaltiesTotal = wallet.totalPenalties;
    } else {
      for (const entry of ledgerScoped) {
        if (entry.source === 'vana' && entry.amount > 0) {
          vanaEarned = roundINR(vanaEarned + entry.amount);
        } else if (entry.source === 'solara' && entry.amount > 0) {
          solaraEarned = roundINR(solaraEarned + entry.amount);
        } else if (entry.source === 'penalty' || entry.amount < 0) {
          penaltiesTotal = roundINR(penaltiesTotal + Math.abs(entry.amount));
        }
      }
    }

    const habitIncome = roundINR(vanaEarned + solaraEarned);

    return {
      totalWagered,
      totalWon,
      gamblingPnl,
      rtpPct,
      vanaEarned,
      solaraEarned,
      habitIncome,
      penaltiesTotal,
    };
  }, [
    bets,
    currentSeason,
    ledger,
    sportsTickets,
    timeframe,
    wallet.totalClaimedSolara,
    wallet.totalClaimedVana,
    wallet.totalPenalties,
    wallet.totalWagered,
    wallet.totalWon,
  ]);

  // Cumulative PnL Curve data (Casino + Settled Sportsbook)
  const pnlSeries = useMemo<PnlChartPoint[]>(() => {
    const merged = [
      ...bets.map((b) => ({ ts: b.createdAt, profit: b.profit, game: b.game as string })),
      ...sportsTickets.map((t) => ({
        ts: t.settledAt || t.createdAt,
        profit: t.profit,
        game: 'sportsbook',
      })),
    ].sort((a, b) => a.ts - b.ts);

    let running = 0;
    return merged.map((b, idx) => {
      running = roundINR(running + b.profit);
      return {
        index: idx + 1,
        label: `#${idx + 1}`,
        cumulativePnl: running,
        profit: b.profit,
        game: b.game,
      };
    });
  }, [bets, sportsTickets]);

  const pnlZeroOffset = useMemo(() => {
    if (pnlSeries.length === 0) return 0.5;
    const vals = pnlSeries.map((p) => p.cumulativePnl);
    const maxVal = Math.max(...vals, 0);
    const minVal = Math.min(...vals, 0);
    if (maxVal === minVal) return 0.5;
    return Math.max(0, Math.min(1, maxVal / (maxVal - minVal)));
  }, [pnlSeries]);

  // Economy Breakdown BarChart data
  const economySeries = useMemo<EconomyBarPoint[]>(
    () => [
      { name: 'Vana Clock', amount: scopedSummary.vanaEarned, color: '#3CA36B' },
      { name: 'Solara', amount: scopedSummary.solaraEarned, color: '#E11D48' },
      { name: 'Gambling PnL', amount: scopedSummary.gamblingPnl, color: '#D4AF37' },
      { name: 'Penalties', amount: -scopedSummary.penaltiesTotal, color: '#EF4444' },
    ],
    [scopedSummary],
  );

  // Per-Game Breakdown (Mines, Blackjack, Plinko, Sportsbook)
  const perGameStats = useMemo<GameStatsCard[]>(() => {
    const games: Array<{ game: CasinoGame; label: string }> = [
      { game: 'mines', label: 'Mines' },
      { game: 'blackjack', label: 'Blackjack' },
      { game: 'plinko', label: 'Plinko' },
    ];

    const casinoCards: GameStatsCard[] = games.map(({ game, label }) => {
      const subset = bets.filter((b) => b.game === game);
      const betsPlayed = subset.length;
      const totalWagered = roundINR(subset.reduce((s, b) => s + b.betAmount, 0));
      const netProfit = roundINR(subset.reduce((s, b) => s + b.profit, 0));
      const wins = subset.filter((b) => b.profit > 0).length;
      const winRatePct = betsPlayed > 0 ? (wins / betsPlayed) * 100 : 0;
      const bestMultiplier = subset.reduce((max, b) => Math.max(max, b.multiplier), 0);
      const biggestWin = subset.reduce((max, b) => Math.max(max, b.profit), 0);

      return {
        game,
        label,
        betsPlayed,
        totalWagered,
        netProfit,
        winRatePct,
        bestMultiplier,
        biggestWin: roundINR(biggestWin),
      };
    });

    const sbCount = sportsTickets.length;
    const sbWagered = roundINR(sportsTickets.reduce((s, t) => s + t.stake, 0));
    const sbProfit = roundINR(sportsTickets.reduce((s, t) => s + t.profit, 0));
    const sbWins = sportsTickets.filter((t) => t.profit > 0).length;
    const sbBestMult = sportsTickets.reduce(
      (max, t) => (t.status === 'won' ? Math.max(max, t.totalOdds) : max),
      0,
    );
    const sbBiggestWin = sportsTickets.reduce((max, t) => Math.max(max, t.profit), 0);

    return [
      ...casinoCards,
      {
        game: 'sports',
        label: 'Sportsbook',
        betsPlayed: sbCount,
        totalWagered: sbWagered,
        netProfit: sbProfit,
        winRatePct: sbCount > 0 ? (sbWins / sbCount) * 100 : 0,
        bestMultiplier: sbBestMult,
        biggestWin: roundINR(sbBiggestWin),
      },
    ];
  }, [bets, sportsTickets]);

  return (
    <div className="space-y-6">
      {/* Header + Timeframe Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">Insights</h1>
            <p className="text-xs text-[#9A9A9A]">
              PnL performance, habit income &amp; per-game telemetry
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
            <button
              type="button"
              onClick={() => {
                sfx.click();
                setTimeframe('month');
              }}
              className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                timeframe === 'month'
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                  : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
              }`}
            >
              This Month ({currentSeason})
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.click();
                setTimeframe('all');
              }}
              className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                timeframe === 'all'
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                  : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
              }`}
            >
              All Time
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => {
              sfx.click();
              void loadAnalytics(true);
            }}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
            title="Refresh analytics"
            aria-label="Refresh analytics"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-[#D4AF37]' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Top 4 KPI Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Net Worth */}
        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-4">
          <div className="flex items-center justify-between text-xs text-[#9A9A9A]">
            <span>Net Worth</span>
            <Wallet className="h-4 w-4 text-[#D4AF37]" />
          </div>
          <p
            className={`tabular-nums font-heading mt-2 text-2xl font-extrabold ${
              netWorth < 0 ? 'text-[#EF4444]' : 'text-[#F5E6A8]'
            }`}
          >
            {formatINR(netWorth)}
          </p>
          <p className="tabular-nums mt-1.5 text-[11px] text-[#9A9A9A]">
            Active {formatINR(displayBalance)} · Vault {formatINR(wallet.vaultBalance)}
          </p>
        </div>

        {/* 2. Gambling PnL */}
        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-4">
          <div className="flex items-center justify-between text-xs text-[#9A9A9A]">
            <span>Gambling PnL</span>
            <TrendingUp className="h-4 w-4 text-[#D4AF37]" />
          </div>
          <p
            className={`tabular-nums font-heading mt-2 text-2xl font-extrabold ${
              scopedSummary.gamblingPnl >= 0 ? 'text-[#00E701]' : 'text-[#EF4444]'
            }`}
          >
            {scopedSummary.gamblingPnl > 0
              ? `+${formatINR(scopedSummary.gamblingPnl)}`
              : formatINR(scopedSummary.gamblingPnl)}
          </p>
          <p className="tabular-nums mt-1.5 text-[11px] text-[#9A9A9A]">
            Wagered {formatINR(scopedSummary.totalWagered)} · RTP{' '}
            {scopedSummary.rtpPct.toFixed(1)}%
          </p>
        </div>

        {/* 3. Habit Income */}
        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-4">
          <div className="flex items-center justify-between text-xs text-[#9A9A9A]">
            <span>Habit Income</span>
            <Flame className="h-4 w-4 text-[#00E701]" />
          </div>
          <p className="tabular-nums font-heading mt-2 text-2xl font-extrabold text-[#00E701]">
            +{formatINR(scopedSummary.habitIncome)}
          </p>
          <p className="tabular-nums mt-1.5 text-[11px] text-[#9A9A9A]">
            Vana {formatINR(scopedSummary.vanaEarned)} · Solara{' '}
            {formatINR(scopedSummary.solaraEarned)}
          </p>
        </div>

        {/* 4. Missed-Day Penalties */}
        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-4">
          <div className="flex items-center justify-between text-xs text-[#9A9A9A]">
            <span>Missed-Day Penalties</span>
            <ShieldAlert className="h-4 w-4 text-[#EF4444]" />
          </div>
          <p className="tabular-nums font-heading mt-2 text-2xl font-extrabold text-[#EF4444]">
            {scopedSummary.penaltiesTotal > 0
              ? `-${formatINR(scopedSummary.penaltiesTotal)}`
              : formatINR(0)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#9A9A9A]">
            Deducted from Active Wallet only
          </p>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 1. Cumulative Gambling PnL Curve */}
        <div className="min-w-0 rounded-2xl border border-[#262626] bg-[#171717] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-heading text-sm font-bold text-[#F5F5F5]">
                Cumulative Gambling PnL
              </h2>
              <p className="text-[11px] text-[#9A9A9A]">
                Chronological profit curve ({pnlSeries.length} settled wagers)
              </p>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />}
          </div>

          {pnlSeries.length === 0 ? (
            <div className="flex h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[#262626] bg-[#121212] p-6 text-center">
              <p className="font-heading text-sm font-bold text-[#F5F5F5]">No Bets Placed Yet</p>
              <p className="mt-1 max-w-xs text-xs text-[#9A9A9A]">
                Play Mines, Blackjack, or Plinko to plot your cumulative profit curve.
              </p>
            </div>
          ) : (
            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={pnlSeries} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="pnlFillGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#00E701" stopOpacity={0.35} />
                      <stop
                        offset={`${pnlZeroOffset * 100}%`}
                        stopColor="#D4AF37"
                        stopOpacity={0.12}
                      />
                      <stop
                        offset={`${pnlZeroOffset * 100}%`}
                        stopColor="#EF4444"
                        stopOpacity={0.14}
                      />
                      <stop offset="100%" stopColor="#EF4444" stopOpacity={0.38} />
                    </linearGradient>
                    <linearGradient id="pnlStrokeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#00E701" />
                      <stop offset={`${pnlZeroOffset * 100}%`} stopColor="#D4AF37" />
                      <stop offset={`${pnlZeroOffset * 100}%`} stopColor="#EF4444" />
                      <stop offset="100%" stopColor="#EF4444" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#9A9A9A', fontSize: 10 }}
                    axisLine={{ stroke: '#262626' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fill: '#9A9A9A', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tickFormatter={(v: number) => `₹${v}`}
                  />
                  <ReferenceLine
                    y={0}
                    stroke="#D4AF37"
                    strokeDasharray="4 4"
                    strokeOpacity={0.5}
                  />
                  <Tooltip content={<PnlTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="cumulativePnl"
                    stroke="url(#pnlStrokeGrad)"
                    strokeWidth={2.2}
                    fill="url(#pnlFillGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* 2. Economy Breakdown BarChart */}
        <div className="min-w-0 rounded-2xl border border-[#262626] bg-[#171717] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-heading text-sm font-bold text-[#F5F5F5]">Economy Breakdown</h2>
              <p className="text-[11px] text-[#9A9A9A]">
                Vana Clock vs Solara vs Gambling PnL vs Penalties
              </p>
            </div>
          </div>

          {economySeries.every((item) => Math.abs(item.amount) === 0) ? (
            <div className="flex h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[#262626] bg-[#121212] p-6 text-center">
              <p className="font-heading text-sm font-bold text-[#F5F5F5]">
                No Economy Activity Yet
              </p>
              <p className="mt-1 max-w-xs text-xs text-[#9A9A9A]">
                Claim habit chips or place a bet to see your breakdown
              </p>
            </div>
          ) : (
            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={economySeries} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#262626" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#9A9A9A', fontSize: 11 }}
                    axisLine={{ stroke: '#262626' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#9A9A9A', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tickFormatter={(v: number) => `₹${v}`}
                  />
                  <ReferenceLine y={0} stroke="#262626" />
                  <Tooltip content={<EconomyTooltip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    {economySeries.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Per-Game Breakdown (Mines, Blackjack, Plinko) */}
      <section aria-labelledby="per-game-heading">
        <h2
          id="per-game-heading"
          className="font-heading mb-3 text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
        >
          Per-Game Breakdown
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {perGameStats.map((item) => {
            const Icon =
              item.game === 'mines'
                ? Bomb
                : item.game === 'blackjack'
                  ? Spade
                  : item.game === 'plinko'
                    ? Triangle
                    : Trophy;
            const positive = item.netProfit > 0;
            const negative = item.netProfit < 0;

            return (
              <div
                key={item.game}
                className="rounded-2xl border border-[#262626] bg-[#171717] p-5"
              >
                <div className="mb-4 flex items-center justify-between border-b border-[#262626] pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="font-heading text-sm font-extrabold tracking-wide text-[#F5F5F5]">
                      {item.label}
                    </h3>
                  </div>
                  <span className="tabular-nums text-xs font-semibold text-[#9A9A9A]">
                    {item.betsPlayed} {item.betsPlayed === 1 ? 'bet' : 'bets'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-[11px] text-[#9A9A9A]">Total Wagered</p>
                    <p className="tabular-nums mt-0.5 font-bold text-[#F5F5F5]">
                      {formatINR(item.totalWagered)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#9A9A9A]">Net Profit</p>
                    <p
                      className={`tabular-nums mt-0.5 font-bold ${
                        positive
                          ? 'text-[#00E701]'
                          : negative
                            ? 'text-[#EF4444]'
                            : 'text-[#F5F5F5]'
                      }`}
                    >
                      {positive ? `+${formatINR(item.netProfit)}` : formatINR(item.netProfit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#9A9A9A]">Win Rate</p>
                    <p className="tabular-nums mt-0.5 font-bold text-[#F5F5F5]">
                      {item.winRatePct.toFixed(1)}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#9A9A9A]">Best Multiplier</p>
                    <p className="tabular-nums mt-0.5 font-bold text-[#F5E6A8]">
                      {item.bestMultiplier > 0 ? `${item.bestMultiplier.toFixed(2)}×` : '0.00×'}
                    </p>
                  </div>
                  <div className="col-span-2 flex items-center justify-between border-t border-[#262626] pt-2.5">
                    <span className="text-[11px] text-[#9A9A9A]">Biggest Win</span>
                    <span className="tabular-nums font-bold text-[#00E701]">
                      {item.biggestWin > 0 ? `+${formatINR(item.biggestWin)}` : formatINR(0)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
