import { useCallback, useEffect, useState } from 'react';
import { Calendar, Crown, Loader2, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import { PrestigeBadge } from '../components/PrestigeBadge';
import { useWallet } from '../context/WalletContext';
import { db } from '../lib/firebase';
import { formatINR, getCurrentSeasonKey, roundINR } from '../lib/format';
import {
  formatSeasonLabel,
  getDaysRemainingInMonth,
  getNextPrestigeProgress,
  getNextResetLabel,
  getPrestigeTierById,
  PRESTIGE_TIERS,
} from '../lib/prestige';
import { fetchArchivedSeasons } from '../lib/seasonReset';
import { sfx } from '../lib/sfx';
import type { SeasonArchiveDoc } from '../types/casino';

export function PrestigeView() {
  const { user, wallet, displayBalance } = useWallet();
  const [archives, setArchives] = useState<SeasonArchiveDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentSeason = wallet.currentSeason || getCurrentSeasonKey();
  const netWorth = roundINR(displayBalance + wallet.vaultBalance);
  const progress = getNextPrestigeProgress(netWorth);
  const daysLeft = getDaysRemainingInMonth();

  const loadSeasons = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchArchivedSeasons(db, user.uid);
      setArchives(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load archived seasons.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadSeasons();
  }, [loadSeasons]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">Prestige</h1>
            <p className="text-xs text-[#9A9A9A]">
              Monthly Prestige Coin Badges &amp; Hall of Fame
            </p>
          </div>
        </div>

        <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3 py-1 text-xs font-semibold text-[#F5E6A8]">
          <Calendar className="h-3.5 w-3.5 text-[#D4AF37]" />
          <span>Season {currentSeason}</span>
        </span>
      </div>

      {/* Current Season Card */}
      <section className="relative overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] p-5 sm:p-6">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
          <div className="flex flex-col items-center">
            <PrestigeBadge tierId={progress.currentTier.id} size="lg" />
          </div>

          <div className="w-full min-w-0 flex-1 space-y-4 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-between">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
                  Projected Rank · {formatSeasonLabel(currentSeason)}
                </p>
                <h2
                  className="font-heading mt-0.5 text-2xl font-extrabold"
                  style={{ color: progress.currentTier.emblemColor }}
                >
                  {progress.currentTier.name}
                </h2>
              </div>

              <div className="rounded-xl border border-[#262626] bg-[#121212] px-3.5 py-2 text-right">
                <p className="text-[10px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
                  Reset Countdown
                </p>
                <p className="tabular-nums mt-0.5 text-xs font-bold text-[#F5E6A8]">
                  {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs">
              <div>
                <p className="text-[11px] text-[#9A9A9A]">Net Worth</p>
                <p
                  className={`tabular-nums mt-0.5 font-bold ${
                    netWorth < 0 ? 'text-[#EF4444]' : 'text-[#F5E6A8]'
                  }`}
                >
                  {formatINR(netWorth)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#9A9A9A]">Active</p>
                <p
                  className={`tabular-nums mt-0.5 font-bold ${
                    displayBalance < 0 ? 'text-[#EF4444]' : 'text-[#F5F5F5]'
                  }`}
                >
                  {formatINR(displayBalance)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#9A9A9A]">Vault</p>
                <p className="tabular-nums mt-0.5 font-bold text-[#F5E6A8]">
                  {formatINR(wallet.vaultBalance)}
                </p>
              </div>
            </div>

            {/* Next Tier Progress Bar */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                {progress.nextTier ? (
                  <>
                    <span className="text-[#9A9A9A]">
                      Next Tier:{' '}
                      <strong className="text-[#F5F5F5]">{progress.nextTier.name}</strong>
                    </span>
                    <span className="tabular-nums font-semibold text-[#F5E6A8]">
                      {formatINR(progress.remainingAmount)} needed
                    </span>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1.5 font-semibold text-[#10B981]">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Apex Emerald Unlocked</span>
                    </span>
                    <span className="tabular-nums font-semibold text-[#A7F3D0]">100%</span>
                  </>
                )}
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#121212] ring-1 ring-[#262626]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#F5E6A8] transition-all duration-300"
                  style={{ width: `${progress.progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tier Ladder (7-Badge Showcase) */}
      <section aria-labelledby="tier-ladder-heading" className="space-y-3">
        <h2
          id="tier-ladder-heading"
          className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
        >
          Prestige Tier Ladder
        </h2>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {PRESTIGE_TIERS.map((tier) => {
            const isCurrent = tier.id === progress.currentTier.id;
            return (
              <div
                key={tier.id}
                className={`flex flex-col items-center rounded-2xl border p-3.5 text-center transition-colors ${
                  isCurrent
                    ? 'border-[#D4AF37] bg-[#1E1A0E] shadow-[0_0_24px_rgba(212,175,55,0.16)]'
                    : 'border-[#262626] bg-[#171717]'
                }`}
              >
                <PrestigeBadge tierId={tier.id} size="md" />
                <p
                  className="font-heading mt-2.5 text-xs font-extrabold"
                  style={{ color: tier.emblemColor }}
                >
                  {tier.name}
                </p>
                <p className="tabular-nums mt-1 text-[10px] font-medium text-[#9A9A9A]">
                  {tier.rangeLabel}
                </p>
                {isCurrent && (
                  <span className="mt-2 rounded-full border border-[#D4AF37]/45 bg-[#D4AF37]/15 px-2 py-0.5 text-[9px] font-bold tracking-wider text-[#F5E6A8] uppercase">
                    Current
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Hall of Fame (Archived Seasons) */}
      <section aria-labelledby="hall-of-fame-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[#D4AF37]" />
            <h2
              id="hall-of-fame-heading"
              className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
            >
              Hall of Fame
            </h2>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => {
              sfx.click();
              void loadSeasons();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-50"
            title="Refresh Hall of Fame"
            aria-label="Refresh Hall of Fame"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-[#D4AF37]' : ''}`} />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}

        {loading && archives.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-8 text-xs text-[#9A9A9A]">
            <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
            <span>Loading archived seasons…</span>
          </div>
        ) : archives.length === 0 ? (
          <div className="rounded-2xl border border-[#262626] bg-[#171717] p-8 text-center">
            <div className="mb-3 flex justify-center">
              <PrestigeBadge tierId="gold" size="md" locked />
            </div>
            <p className="font-heading text-base font-bold text-[#F5F5F5]">No Archived Seasons Yet</p>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-[#9A9A9A]">
              Your first Prestige Badge mints on{' '}
              <strong className="text-[#F5E6A8]">{getNextResetLabel(currentSeason)}</strong>.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {archives.map((season) => {
              const tier = getPrestigeTierById(season.badgeTier);
              const habitIncome = roundINR(season.totalClaimedVana + season.totalClaimedSolara);
              return (
                <div
                  key={season.season}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#262626] bg-[#171717] p-5"
                >
                  <div className="flex items-center gap-4">
                    <PrestigeBadge tierId={season.badgeTier} size="md" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
                        {formatSeasonLabel(season.season)}
                      </p>
                      <h3
                        className="font-heading truncate text-lg font-extrabold"
                        style={{ color: tier.emblemColor }}
                      >
                        {tier.name}
                      </h3>
                      <p className="tabular-nums text-xs font-bold text-[#F5E6A8]">
                        {formatINR(season.endingNetWorth)} Net Worth
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[#262626] pt-3 text-xs">
                    <div>
                      <p className="text-[11px] text-[#9A9A9A]">Gambling PnL</p>
                      <p
                        className={`tabular-nums mt-0.5 font-bold ${
                          season.gamblingPnL >= 0 ? 'text-[#00E701]' : 'text-[#EF4444]'
                        }`}
                      >
                        {season.gamblingPnL >= 0
                          ? `+${formatINR(season.gamblingPnL)}`
                          : formatINR(season.gamblingPnL)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#9A9A9A]">Habit Income</p>
                      <p className="tabular-nums mt-0.5 font-bold text-[#00E701]">
                        +{formatINR(habitIncome)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
