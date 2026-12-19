import { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  Snowflake,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { MinesArtwork, BlackjackArtwork, PlinkoArtwork } from '../components/GameArtwork';
import { useSync } from '../context/SyncContext';
import { formatINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import { formatStudyDuration, getNextVanaMilestone } from '../lib/vanaSync';
import type { AppRoute } from '../types/casino';

interface HomeViewProps {
  onNavigate: (route: AppRoute) => void;
  isInDebt: boolean;
}

const ORIGINALS = [
  {
    id: 'mines' as const,
    name: 'MINES',
    tag: 'Live',
    subtitle: '5×5 grid • Escalating gem multipliers',
    Artwork: MinesArtwork,
  },
  {
    id: 'blackjack' as const,
    name: 'BLACKJACK',
    tag: 'Live',
    subtitle: 'Classic 21 • Instant crisp table action',
    Artwork: BlackjackArtwork,
  },
  {
    id: 'plinko' as const,
    name: 'PLINKO',
    tag: 'Live',
    subtitle: 'Precision peg drop • High-variance buckets',
    Artwork: PlinkoArtwork,
  },
];

export function HomeView({ onNavigate, isInDebt }: HomeViewProps) {
  const {
    syncState,
    vanaSnapshot,
    vanaLoading,
    vanaError,
    vanaClaimables,
    vanaTotalUnclaimed,
    claimingVana,
    refreshVanaSync,
    claimVanaDeltas,
    solaraUser,
    solaraLoading,
    solaraError,
    solaraClaimables,
    solaraTotalUnclaimed,
    solaraLatestDay,
    claimingSolara,
    connectSolara,
    refreshSolaraSync,
    claimSolaraDeltas,
  } = useSync();

  const [vanaBreakdownOpen, setVanaBreakdownOpen] = useState(false);
  const [solaraBreakdownOpen, setSolaraBreakdownOpen] = useState(false);

  const todaySeconds = vanaSnapshot.secondsByDate[vanaSnapshot.currentStudyDate] ?? 0;
  const nextMilestone = getNextVanaMilestone(todaySeconds);
  const vanaUnclaimedDays = vanaClaimables.filter((d) => d.unclaimedDelta > 0);
  const solaraUnclaimedDays = solaraClaimables.filter((d) => d.unclaimedDelta > 0);

  return (
    <div className="space-y-8">
      {/* Live Habit Faucet Strip */}
      <section aria-labelledby="faucets-heading">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            <h2
              id="faucets-heading"
              className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
            >
              Habit Faucets
            </h2>
          </div>
          <span className="text-xs text-[#9A9A9A]">Live Delta Sync • 100% Read-Only</span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Vana Clock Faucet Card */}
          <div className="group relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] p-5 transition-colors hover:border-[#D4AF37]/35">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#262626] bg-[#080808] p-1.5">
                    <img
                      src="/vana-logo.png"
                      alt="Vana Clock logo"
                      className="h-full w-full rounded-lg object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-heading truncate text-base font-bold text-[#F5F5F5]">
                        Vana Clock
                      </h3>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#00E701]/30 bg-[#00E701]/10 px-2 py-0.5 text-[10px] font-semibold text-[#00E701]">
                        <Clock className="h-2.5 w-2.5" />
                        Live
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          sfx.click();
                          onNavigate('store');
                        }}
                        className="tabular-nums inline-flex items-center gap-1 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2 py-0.5 text-[10px] font-bold text-[#BAE6FD] transition-colors hover:border-[#38BDF8]"
                        title="Vana Clock 1-Day Freeze Passes (Visit Store)"
                      >
                        <Snowflake className="h-2.5 w-2.5 text-[#38BDF8]" />
                        <span>{syncState.freezePasses}/3</span>
                      </button>
                    </div>
                    <p className="tabular-nums mt-0.5 text-xs text-[#9A9A9A]">
                      Study Date {vanaSnapshot.currentStudyDate} • Today:{' '}
                      <strong className="text-[#F5F5F5]">
                        {formatStudyDuration(todaySeconds)}
                      </strong>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={vanaLoading}
                  onClick={() => {
                    sfx.click();
                    void refreshVanaSync(false);
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
                  title="Refresh Vana Clock"
                  aria-label="Refresh Vana Clock"
                >
                  <RefreshCw className={`h-4 w-4 ${vanaLoading ? 'animate-spin text-[#D4AF37]' : ''}`} />
                </button>
              </div>

              {/* Next Milestone Progress */}
              <div className="rounded-xl border border-[#262626] bg-[#121212] p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="text-[#9A9A9A]">
                    {nextMilestone ? `Next: ${nextMilestone.label}` : 'All Daily Milestones Cleared!'}
                  </span>
                  <span className="tabular-nums font-semibold text-[#F5E6A8]">
                    {nextMilestone
                      ? `${formatStudyDuration(nextMilestone.remainingSeconds)} left`
                      : '+₹950.00'}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1F1F1F]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#D4AF37] to-[#F5E6A8] transition-all duration-300"
                    style={{ width: `${nextMilestone ? nextMilestone.progressPct : 100}%` }}
                  />
                </div>
              </div>

              {vanaError && <p className="text-xs text-[#EF4444]">{vanaError}</p>}

              {vanaBreakdownOpen && vanaUnclaimedDays.length > 0 && (
                <div className="max-h-32 space-y-1.5 overflow-y-auto rounded-xl border border-[#262626] bg-[#121212] p-2.5 text-[11px]">
                  {vanaUnclaimedDays.map((day) => (
                    <div key={day.dateKey} className="flex items-center justify-between gap-2">
                      <span className="tabular-nums text-[#9A9A9A]">
                        {day.dateKey} ({formatStudyDuration(day.totalSeconds)})
                      </span>
                      <span className="tabular-nums font-bold text-[#00E701]">
                        +{formatINR(day.unclaimedDelta)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262626] pt-4">
              <button
                type="button"
                disabled={vanaUnclaimedDays.length === 0}
                onClick={() => setVanaBreakdownOpen((prev) => !prev)}
                className="flex items-center gap-1.5 text-left text-xs text-[#9A9A9A] hover:text-[#F5F5F5] disabled:opacity-70"
              >
                <span>
                  Unclaimed:{' '}
                  <strong
                    className={`tabular-nums ${
                      vanaTotalUnclaimed > 0 ? 'text-[#00E701]' : 'text-[#F5F5F5]'
                    }`}
                  >
                    {formatINR(vanaTotalUnclaimed)}
                  </strong>
                </span>
                {vanaUnclaimedDays.length > 0 &&
                  (vanaBreakdownOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ))}
              </button>

              <button
                type="button"
                disabled={claimingVana || vanaTotalUnclaimed <= 0}
                onClick={() => void claimVanaDeltas()}
                className="btn-gold inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold"
              >
                {claimingVana ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#080808]" />
                ) : (
                  <img
                    src="/vana-logo.png"
                    alt=""
                    className="h-4 w-4 rounded-sm object-contain"
                  />
                )}
                <span className="tabular-nums">
                  {vanaTotalUnclaimed > 0
                    ? `Claim ${formatINR(vanaTotalUnclaimed)}`
                    : 'All Claimed'}
                </span>
              </button>
            </div>
          </div>

          {/* Solara Faucet Card */}
          <div className="group relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] p-5 transition-colors hover:border-[#D4AF37]/35">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#262626] bg-[#080808] p-1.5">
                    <img
                      src="/solara-logo.png"
                      alt="Solara logo"
                      className="h-full w-full rounded-lg object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-heading truncate text-base font-bold text-[#F5F5F5]">
                        Solara
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          solaraUser
                            ? 'border-[#00E701]/30 bg-[#00E701]/10 text-[#00E701]'
                            : 'border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#F5E6A8]'
                        }`}
                      >
                        <Flame className="h-2.5 w-2.5" />
                        {solaraUser ? 'Connected' : 'Link Account'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#9A9A9A]">
                      {solaraUser
                        ? solaraLatestDay
                          ? `${solaraLatestDay.tier.name} · Score ${solaraLatestDay.solaraScore} (${solaraLatestDay.dateKey})`
                          : 'Connected — No workouts logged yet'
                        : 'Beast Sanctuary Faucet'}
                    </p>
                  </div>
                </div>

                {solaraUser && (
                  <button
                    type="button"
                    disabled={solaraLoading}
                    onClick={() => {
                      sfx.click();
                      void refreshSolaraSync();
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
                    title="Refresh Solara Workouts"
                    aria-label="Refresh Solara Workouts"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${solaraLoading ? 'animate-spin text-[#D4AF37]' : ''}`}
                    />
                  </button>
                )}
              </div>

              {solaraUser ? (
                <div className="rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9A9A9A]">Latest Beast Tier</span>
                    <span
                      className="font-heading font-bold"
                      style={{ color: solaraLatestDay?.tier.badgeColor ?? '#9A9A9A' }}
                    >
                      {solaraLatestDay
                        ? `${solaraLatestDay.tier.name} · ${solaraLatestDay.solaraScore} pts`
                        : 'Dormant'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs text-[#9A9A9A]">
                  Sign in with your Solara Google account (read-only) to sync workout Beast Scores
                  at ₹1.00/pt.
                </div>
              )}

              {solaraError && <p className="text-xs text-[#EF4444]">{solaraError}</p>}

              {solaraBreakdownOpen && solaraUnclaimedDays.length > 0 && (
                <div className="max-h-32 space-y-1.5 overflow-y-auto rounded-xl border border-[#262626] bg-[#121212] p-2.5 text-[11px]">
                  {solaraUnclaimedDays.map((day) => (
                    <div key={day.dateKey} className="flex items-center justify-between gap-2">
                      <span className="tabular-nums text-[#9A9A9A]">
                        {day.dateKey} ({day.tier.name} · {day.solaraScore} pts)
                      </span>
                      <span className="tabular-nums font-bold text-[#00E701]">
                        +{formatINR(day.unclaimedDelta)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262626] pt-4">
              {solaraUser ? (
                <>
                  <button
                    type="button"
                    disabled={solaraUnclaimedDays.length === 0}
                    onClick={() => setSolaraBreakdownOpen((prev) => !prev)}
                    className="flex items-center gap-1.5 text-left text-xs text-[#9A9A9A] hover:text-[#F5F5F5] disabled:opacity-70"
                  >
                    <span>
                      Unclaimed:{' '}
                      <strong
                        className={`tabular-nums ${
                          solaraTotalUnclaimed > 0 ? 'text-[#00E701]' : 'text-[#F5F5F5]'
                        }`}
                      >
                        {formatINR(solaraTotalUnclaimed)}
                      </strong>
                    </span>
                    {solaraUnclaimedDays.length > 0 &&
                      (solaraBreakdownOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ))}
                  </button>

                  <button
                    type="button"
                    disabled={claimingSolara || solaraTotalUnclaimed <= 0}
                    onClick={() => void claimSolaraDeltas()}
                    className="btn-gold inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold"
                  >
                    {claimingSolara ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#080808]" />
                    ) : (
                      <img
                        src="/solara-logo.png"
                        alt=""
                        className="h-4 w-4 rounded-sm object-contain"
                      />
                    )}
                    <span className="tabular-nums">
                      {solaraTotalUnclaimed > 0
                        ? `Claim ${formatINR(solaraTotalUnclaimed)}`
                        : 'All Claimed'}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <span className="text-xs text-[#9A9A9A]">Gym rest days are never penalized.</span>
                  <button
                    type="button"
                    onClick={() => void connectSolara()}
                    className="btn-gold inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold"
                  >
                    <img
                      src="/solara-logo.png"
                      alt=""
                      className="h-4 w-4 rounded-sm object-contain"
                    />
                    <span>Connect Solara</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SIKKA Sportsbook Banner */}
      <section aria-labelledby="sportsbook-banner-heading">
        <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-gradient-to-r from-[#1D180A] via-[#171717] to-[#121212] p-5 shadow-xl">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#D4AF37]">
              <Trophy className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="sportsbook-banner-heading"
                  className="font-heading text-base font-extrabold tracking-wide text-[#F5F5F5]"
                >
                  SIKKA Sportsbook
                </h2>
                <span className="rounded-full border border-[#00E701]/35 bg-[#00E701]/10 px-2 py-0.5 text-[10px] font-bold text-[#00E701]">
                  Pre-Match
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#9A9A9A]">
                Cricket · Football · UFC · Formula 1 — Single &amp; Multi slips with live scorecards
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              sfx.click();
              onNavigate('sports');
            }}
            className="btn-gold inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold"
          >
            <span>Open Sportsbook</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* SIKKA Originals Grid */}
      <section aria-labelledby="originals-heading">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#D4AF37] shadow-[0_0_8px_#D4AF37]" />
            <h2
              id="originals-heading"
              className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
            >
              SIKKA Originals
            </h2>
          </div>
          <span className="text-xs text-[#9A9A9A]">
            {isInDebt ? 'Tables locked while in debt' : '3 house-built tables'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ORIGINALS.map(({ id, name, tag, subtitle, Artwork }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                sfx.click();
                onNavigate(id);
              }}
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D4AF37]/50 hover:shadow-[0_12px_32px_rgba(0,0,0,0.6)] active:scale-[0.99]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[#262626] bg-[#0E0E0E]">
                <Artwork />
                <span
                  className={`absolute top-3 right-3 rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-wide backdrop-blur-sm ${
                    tag === 'Live'
                      ? 'border-[#00E701]/40 bg-[#080808]/85 text-[#00E701]'
                      : 'border-[#262626] bg-[#080808]/85 text-[#F5E6A8]'
                  }`}
                >
                  {tag}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <h3 className="font-heading text-base font-extrabold tracking-wider text-[#F5F5F5] group-hover:text-[#F5E6A8]">
                    {name}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[#9A9A9A]">{subtitle}</p>
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#262626] bg-[#1F1F1F] text-[#9A9A9A] transition-colors group-hover:border-[#D4AF37]/40 group-hover:text-[#D4AF37]">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
