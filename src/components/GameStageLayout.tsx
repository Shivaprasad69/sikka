import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Lock,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useSfxState } from '../hooks/useSfxState';
import { formatINR, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';

export interface SessionStats {
  wagered: number;
  profit: number;
  wins: number;
  losses: number;
}

export const EMPTY_SESSION_STATS: SessionStats = {
  wagered: 0,
  profit: 0,
  wins: 0,
  losses: 0,
};

interface GameStageLayoutProps {
  title: string;
  onBack: () => void;
  onOpenVault: () => void;
  controls: React.ReactNode;
  stage: React.ReactNode;
  turbo: boolean;
  onToggleTurbo: () => void;
  sessionStats: SessionStats;
  onResetSessionStats: () => void;
}

export function GameStageLayout({
  title,
  onBack,
  onOpenVault,
  controls,
  stage,
  turbo,
  onToggleTurbo,
  sessionStats,
  onResetSessionStats,
}: GameStageLayoutProps) {
  const { displayBalance, isInDebt } = useWallet();
  const { muted, toggleMute } = useSfxState();
  const [statsOpen, setStatsOpen] = useState(false);

  const netProfit = roundINR(sessionStats.profit);

  return (
    <div className="space-y-3">
      {/* Top breadcrumb bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            sfx.click();
            onBack();
          }}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#262626] bg-[#171717] px-3.5 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Casino</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="font-heading text-xs font-extrabold tracking-[0.2em] text-[#F5E6A8] uppercase">
            {title}
          </span>
        </div>
      </div>

      {/* Main Split Stage Container + Bottom Utility Bar */}
      <div className="relative overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] shadow-2xl">
        <div className="grid min-w-0 grid-cols-1 lg:grid-cols-[320px_1fr]">
          {/* Controls Panel: Bottom on mobile, Left on desktop */}
          <div className="order-2 min-w-0 border-t border-[#262626] bg-[#171717] p-4 sm:p-5 lg:order-1 lg:border-t-0 lg:border-r">
            {controls}
          </div>

          {/* Interactive Game Stage: Top on mobile, Right on desktop */}
          <div className="relative order-1 flex min-w-0 flex-col justify-between bg-[#0D0D0D] p-3.5 sm:p-6 lg:order-2">
            {stage}

            {/* Debt Lockout Overlay */}
            {isInDebt && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#080808]/85 p-6 text-center backdrop-blur-sm">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]">
                  <Lock className="h-5 w-5" />
                </div>
                <h2 className="font-heading text-lg font-bold text-[#F5F5F5]">
                  Tables Locked — Account in Debt
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#9A9A9A]">
                  Your Active Balance is{' '}
                  <span className="tabular-nums font-semibold text-[#EF4444]">
                    {formatINR(displayBalance)}
                  </span>
                  . Earn back to ₹0.00 or withdraw from your Vault to unlock tables.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    sfx.click();
                    onOpenVault();
                  }}
                  className="btn-gold mt-4 h-11 rounded-xl px-5 text-xs font-bold"
                >
                  Open Vault
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Shared Bottom Utility Bar */}
        <div className="relative flex h-12 items-center justify-between border-t border-[#262626] bg-[#121212] px-3 sm:px-5">
          <div className="flex items-center gap-1.5">
            {/* Sound Mute Toggle */}
            <button
              type="button"
              onClick={() => {
                const nextMuted = toggleMute();
                if (!nextMuted) sfx.click();
              }}
              className="flex h-9 min-w-[38px] items-center justify-center rounded-lg border border-transparent px-2 text-[#9A9A9A] transition-colors hover:border-[#262626] hover:bg-[#1F1F1F] hover:text-[#F5F5F5]"
              aria-label={muted ? 'Unmute SFX' : 'Mute SFX'}
              title={muted ? 'Unmute SFX' : 'Mute SFX'}
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[#EF4444]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#D4AF37]" />
              )}
            </button>

            {/* Turbo / Instant Animations Toggle */}
            <button
              type="button"
              onClick={() => {
                sfx.click();
                onToggleTurbo();
              }}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                turbo
                  ? 'border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F5E6A8]'
                  : 'border-transparent text-[#9A9A9A] hover:border-[#262626] hover:bg-[#1F1F1F] hover:text-[#F5F5F5]'
              }`}
              title="Toggle Turbo / Instant Animations"
              aria-pressed={turbo}
            >
              <Zap className={`h-3.5 w-3.5 ${turbo ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
              <span className="hidden sm:inline">Turbo</span>
            </button>

            {/* Live Session Stats Toggle */}
            <button
              type="button"
              onClick={() => {
                sfx.click();
                setStatsOpen((prev) => !prev);
              }}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                statsOpen
                  ? 'border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#F5E6A8]'
                  : 'border-transparent text-[#9A9A9A] hover:border-[#262626] hover:bg-[#1F1F1F] hover:text-[#F5F5F5]'
              }`}
              title="Live Session Stats"
              aria-expanded={statsOpen}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Live Stats</span>
            </button>
          </div>

          {/* Centered Subtle SIKKA Wordmark */}
          <span className="font-heading pointer-events-none absolute left-1/2 -translate-x-1/2 text-[11px] font-extrabold tracking-[0.28em] text-[#9A9A9A]/45 uppercase">
            SIKKA
          </span>

          {/* Right compact net indicator */}
          <div className="tabular-nums text-xs font-semibold">
            <span className="hidden text-[#9A9A9A] sm:inline">Session: </span>
            <span
              className={
                netProfit > 0
                  ? 'text-[#00E701]'
                  : netProfit < 0
                    ? 'text-[#EF4444]'
                    : 'text-[#9A9A9A]'
              }
            >
              {netProfit > 0 ? `+${formatINR(netProfit)}` : formatINR(netProfit)}
            </span>
          </div>
        </div>

        {/* Floating Live Session Stats Card */}
        {statsOpen && (
          <div className="absolute bottom-14 left-3 z-30 w-[calc(100%-1.5rem)] max-w-xs rounded-2xl border border-[#262626] bg-[#121212]/95 p-4 shadow-2xl backdrop-blur-md sm:left-4">
            <div className="mb-3 flex items-center justify-between border-b border-[#262626] pb-2.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#D4AF37]" />
                <span className="font-heading text-xs font-bold tracking-wider text-[#F5F5F5] uppercase">
                  Live Session
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    sfx.click();
                    onResetSessionStats();
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#F5E6A8]"
                  title="Reset session stats"
                  aria-label="Reset session stats"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sfx.click();
                    setStatsOpen(false);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#F5F5F5]"
                  aria-label="Close session stats"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-[#262626] bg-[#171717] p-2.5">
                <p className="text-[11px] text-[#9A9A9A]">Wagered</p>
                <p className="tabular-nums mt-1 font-bold text-[#F5F5F5]">
                  {formatINR(sessionStats.wagered)}
                </p>
              </div>
              <div className="rounded-xl border border-[#262626] bg-[#171717] p-2.5">
                <p className="text-[11px] text-[#9A9A9A]">Profit</p>
                <p
                  className={`tabular-nums mt-1 font-bold ${
                    netProfit > 0
                      ? 'text-[#00E701]'
                      : netProfit < 0
                        ? 'text-[#EF4444]'
                        : 'text-[#F5F5F5]'
                  }`}
                >
                  {netProfit > 0 ? `+${formatINR(netProfit)}` : formatINR(netProfit)}
                </p>
              </div>
              <div className="rounded-xl border border-[#262626] bg-[#171717] p-2.5">
                <p className="text-[11px] text-[#9A9A9A]">Wins</p>
                <p className="tabular-nums mt-1 font-bold text-[#00E701]">{sessionStats.wins}</p>
              </div>
              <div className="rounded-xl border border-[#262626] bg-[#171717] p-2.5">
                <p className="text-[11px] text-[#9A9A9A]">Losses</p>
                <p className="tabular-nums mt-1 font-bold text-[#EF4444]">{sessionStats.losses}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
