import { Loader2, ShieldCheck, ShoppingBag, Snowflake } from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { useWallet } from '../context/WalletContext';
import { formatINR } from '../lib/format';
import { FREEZE_PASS_PRICE, MAX_FREEZE_PASSES } from '../lib/penaltyEngine';

function FreezePassArtwork() {
  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-[#38BDF8]/40 bg-gradient-to-br from-[#0E2433] via-[#121212] to-[#1D180A] p-3 shadow-[0_0_28px_rgba(56,189,248,0.18)]">
      <svg viewBox="0 0 80 80" className="h-full w-full" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="freezeShieldRim" x1="12" y1="8" x2="68" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="45%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#D4AF37" />
          </linearGradient>
        </defs>
        {/* Outer Shield */}
        <path
          d="M40 6 L68 18 V38 C68 56 55 69 40 74 C25 69 12 56 12 38 V18 L40 6 Z"
          fill="#0B1620"
          stroke="url(#freezeShieldRim)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Snowflake crystal inside */}
        <g stroke="#E0F2FE" strokeWidth="2.2" strokeLinecap="round">
          <line x1="40" y1="22" x2="40" y2="56" />
          <line x1="25" y1="30.5" x2="55" y2="47.5" />
          <line x1="55" y1="30.5" x2="25" y2="47.5" />
          <path d="M35 26 L40 31 L45 26" />
          <path d="M35 52 L40 47 L45 52" />
          <path d="M27 36 L33 35 L31 29" />
          <path d="M47 43 L53 42 L49 49" />
        </g>
        <circle cx="40" cy="39" r="4" fill="#D4AF37" stroke="#F5E6A8" strokeWidth="1.2" />
      </svg>

      {/* Vana Clock micro badge */}
      <img
        src="/vana-logo.png"
        alt="Vana Clock"
        className="absolute -right-2 -bottom-2 h-8 w-8 rounded-xl border border-[#D4AF37]/50 bg-[#080808] object-contain p-1 shadow-lg"
      />
    </div>
  );
}

export function StoreView() {
  const { displayBalance, isInDebt } = useWallet();
  const { syncState, buyingFreezePass, buyFreezePass } = useSync();

  const heldPasses = syncState.freezePasses;
  const atMaxLimit = heldPasses >= MAX_FREEZE_PASSES;
  const insufficientBalance = displayBalance < FREEZE_PASS_PRICE;
  const disabled = buyingFreezePass || atMaxLimit || isInDebt || insufficientBalance;

  const frozenDatesList = Object.entries(syncState.frozenDates)
    .filter(([, used]) => used === true)
    .map(([dateKey]) => dateKey)
    .sort((a, b) => (a < b ? 1 : -1));

  const buttonLabel = atMaxLimit
    ? `Max Limit Reached (${MAX_FREEZE_PASSES}/${MAX_FREEZE_PASSES})`
    : isInDebt
      ? 'Locked — Account in Debt'
      : insufficientBalance
        ? 'Insufficient Balance'
        : `Buy Pass · ${formatINR(FREEZE_PASS_PRICE)}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">SIKKA Store</h1>
            <p className="text-xs text-[#9A9A9A]">
              Spend earned chips on tactical habit-protection perks
            </p>
          </div>
        </div>

        <div className="tabular-nums rounded-full border border-[#262626] bg-[#171717] px-3.5 py-1.5 text-xs font-semibold text-[#F5E6A8]">
          Active: {formatINR(displayBalance)}
        </div>
      </div>

      {/* Store Item Grid */}
      <section aria-labelledby="store-items-heading">
        <h2
          id="store-items-heading"
          className="font-heading mb-3 text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
        >
          Habit Protection
        </h2>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Vana Clock 1-Day Freeze Pass Card */}
          <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[#262626] bg-[#171717] p-5 transition-colors hover:border-[#38BDF8]/40">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <FreezePassArtwork />

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-heading text-lg font-extrabold text-[#F5F5F5]">
                    Vana Clock 1-Day Freeze Pass
                  </h3>
                  <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#BAE6FD]">
                    <Snowflake className="h-3 w-3 text-[#38BDF8]" />
                    <span>
                      Held: {heldPasses} / {MAX_FREEZE_PASSES}
                    </span>
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[#9A9A9A]">
                  Automatically activates if you miss or wither a Vana Clock study day (after 4:00
                  AM reset), blocking the daily penalty and pausing your missed streak.
                </p>

                <div className="flex items-center gap-2 pt-1 text-xs">
                  <span className="text-[#9A9A9A]">Price:</span>
                  <strong className="tabular-nums font-heading text-sm font-extrabold text-[#F5E6A8]">
                    {formatINR(FREEZE_PASS_PRICE)}
                  </strong>
                  <span className="text-[11px] text-[#9A9A9A]">(Active Balance burn)</span>
                </div>
              </div>
            </div>

            <div className="border-t border-[#262626] pt-4">
              <button
                type="button"
                disabled={disabled}
                onClick={() => void buyFreezePass()}
                className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
              >
                {buyingFreezePass ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#080808]" />
                    <span>Purchasing Pass…</span>
                  </>
                ) : (
                  <>
                    <Snowflake className="h-4 w-4" />
                    <span>{buttonLabel}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Protected Days History Strip */}
      <section aria-labelledby="protected-days-heading" className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#38BDF8]" />
          <h2
            id="protected-days-heading"
            className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase"
          >
            Protected Days History
          </h2>
        </div>

        <div className="rounded-2xl border border-[#262626] bg-[#171717] p-4">
          {frozenDatesList.length === 0 ? (
            <p className="text-xs text-[#9A9A9A]">
              No Freeze Passes consumed yet. Held passes trigger automatically on missed or withered
              Vana Clock study days.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {frozenDatesList.map((dateKey) => (
                <span
                  key={dateKey}
                  className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-3 py-1 text-xs font-semibold text-[#E0F2FE]"
                >
                  <Snowflake className="h-3.5 w-3.5 text-[#38BDF8]" />
                  <span>{dateKey} · Penalty Blocked</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
