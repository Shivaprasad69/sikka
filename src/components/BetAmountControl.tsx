import { formatINR, MIN_BET, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';

interface BetAmountControlProps {
  value: string;
  onChange: (next: string) => void;
  maxBalance: number;
  disabled?: boolean;
  label?: string;
}

export function clampBetAmount(raw: number, maxBalance: number): number {
  const cleanMax = Math.max(0, roundINR(maxBalance));
  if (!Number.isFinite(raw) || raw <= 0) return MIN_BET;
  if (cleanMax < MIN_BET) return MIN_BET;
  return Math.max(MIN_BET, Math.min(cleanMax, roundINR(raw)));
}

export function BetAmountControl({
  value,
  onChange,
  maxBalance,
  disabled = false,
  label = 'Bet Amount',
}: BetAmountControlProps) {
  const cleanMax = Math.max(0, roundINR(maxBalance));

  const adjust = (factor: number) => {
    if (disabled) return;
    sfx.click();
    const parsed = roundINR(Number(value));
    const base = Number.isFinite(parsed) && parsed > 0 ? parsed : MIN_BET;
    const next = clampBetAmount(roundINR(base * factor), cleanMax);
    onChange(next.toFixed(2));
  };

  const setMax = () => {
    if (disabled) return;
    sfx.click();
    const next = cleanMax >= MIN_BET ? cleanMax : MIN_BET;
    onChange(next.toFixed(2));
  };

  const handleBlur = () => {
    const parsed = roundINR(Number(value));
    if (!Number.isFinite(parsed) || parsed < MIN_BET) {
      onChange(MIN_BET.toFixed(2));
      return;
    }
    const clamped = cleanMax >= MIN_BET ? Math.min(cleanMax, parsed) : parsed;
    onChange(clamped.toFixed(2));
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs text-[#9A9A9A]">
        <label htmlFor="sikka-bet-amount" className="font-medium">
          {label}
        </label>
        <span className="tabular-nums">{formatINR(cleanMax)} avail</span>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-semibold text-[#D4AF37]">
            ₹
          </span>
          <input
            id="sikka-bet-amount"
            type="number"
            inputMode="decimal"
            step="0.10"
            min={MIN_BET}
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={handleBlur}
            className="tabular-nums h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] pr-2.5 pl-7 font-medium text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none disabled:opacity-45"
          />
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => adjust(0.5)}
          className="h-11 min-w-[44px] rounded-xl border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40 disabled:opacity-40"
          title="Halve bet"
        >
          ½
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => adjust(2)}
          className="h-11 min-w-[44px] rounded-xl border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40 disabled:opacity-40"
          title="Double bet"
        >
          2×
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={setMax}
          className="h-11 min-w-[46px] rounded-xl border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs font-bold text-[#F5E6A8] transition-colors hover:border-[#D4AF37]/40 disabled:opacity-40"
          title="Max bet"
        >
          Max
        </button>
      </div>
    </div>
  );
}
