import { Sparkles } from 'lucide-react';
import { PrestigeBadge } from './PrestigeBadge';
import { formatINR, roundINR } from '../lib/format';
import { formatSeasonLabel, getPrestigeTierById } from '../lib/prestige';
import { sfx } from '../lib/sfx';
import type { SeasonArchiveDoc } from '../types/casino';

interface SeasonCompleteModalProps {
  archive: SeasonArchiveDoc | null;
  onClose: () => void;
}

export function SeasonCompleteModal({ archive, onClose }: SeasonCompleteModalProps) {
  if (!archive) return null;

  const tier = getPrestigeTierById(archive.badgeTier);
  const habitTotal = roundINR(archive.totalClaimedVana + archive.totalClaimedSolara);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="season-complete-title"
    >
      <div className="animate-sikka-pop w-full max-w-md overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-[#121212] p-6 text-center shadow-[0_24px_64px_rgba(0,0,0,0.85)]">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3 py-1 text-[11px] font-bold tracking-wider text-[#F5E6A8] uppercase">
          <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
          <span>Season Complete · {formatSeasonLabel(archive.season)}</span>
        </div>

        <h2 id="season-complete-title" className="font-heading mt-2 text-2xl font-extrabold text-[#F5F5F5]">
          {tier.name} Minted
        </h2>
        <p className="mt-1 text-xs text-[#9A9A9A]">{tier.description}</p>

        <div className="my-6 flex justify-center">
          <PrestigeBadge tierId={archive.badgeTier} size="lg" />
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#171717] p-3 text-xs">
          <div>
            <p className="text-[11px] text-[#9A9A9A]">Net Worth</p>
            <p
              className={`tabular-nums mt-1 font-bold ${
                archive.endingNetWorth < 0 ? 'text-[#EF4444]' : 'text-[#F5E6A8]'
              }`}
            >
              {formatINR(archive.endingNetWorth)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#9A9A9A]">Gambling PnL</p>
            <p
              className={`tabular-nums mt-1 font-bold ${
                archive.gamblingPnL >= 0 ? 'text-[#00E701]' : 'text-[#EF4444]'
              }`}
            >
              {archive.gamblingPnL >= 0
                ? `+${formatINR(archive.gamblingPnL)}`
                : formatINR(archive.gamblingPnL)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#9A9A9A]">Habit Income</p>
            <p className="tabular-nums mt-1 font-bold text-[#00E701]">
              +{formatINR(habitTotal)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            sfx.click();
            onClose();
          }}
          className="btn-gold mt-6 flex h-12 w-full items-center justify-center rounded-xl text-sm font-bold"
        >
          Start New Season
        </button>
      </div>
    </div>
  );
}
