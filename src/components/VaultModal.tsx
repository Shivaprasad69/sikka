import { useEffect, useState } from 'react';
import { Lock, Unlock, X, ArrowRight, ShieldAlert, Loader2 } from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useToast } from './Toast';
import { formatINR, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';

interface VaultModalProps {
  open: boolean;
  onClose: () => void;
}

type VaultTab = 'deposit' | 'withdraw';

export function VaultModal({ open, onClose }: VaultModalProps) {
  const { wallet, displayBalance, isInDebt, depositToVault, withdrawFromVault } = useWallet();
  const { showToast } = useToast();
  const [tab, setTab] = useState<VaultTab>('deposit');
  const [amountInput, setAmountInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setAmountInput('');
    setTab(isInDebt && wallet.vaultBalance > 0 ? 'withdraw' : 'deposit');
  }, [open, isInDebt, wallet.vaultBalance]);

  if (!open) return null;

  const availableSource =
    tab === 'deposit' ? Math.max(0, displayBalance) : wallet.vaultBalance;
  const parsedAmount = roundINR(Number(amountInput));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= availableSource;

  const previewActive =
    tab === 'deposit'
      ? roundINR(displayBalance - (validAmount ? parsedAmount : 0))
      : roundINR(displayBalance + (validAmount ? parsedAmount : 0));

  const previewVault =
    tab === 'deposit'
      ? roundINR(wallet.vaultBalance + (validAmount ? parsedAmount : 0))
      : roundINR(wallet.vaultBalance - (validAmount ? parsedAmount : 0));

  const setFraction = (ratio: number) => {
    sfx.click();
    setError(null);
    const val = ratio === 1 ? availableSource : roundINR(availableSource * ratio);
    setAmountInput(val > 0 ? val.toFixed(2) : '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      sfx.error();
      setError('Enter an amount greater than ₹0.00.');
      return;
    }

    if (parsedAmount > availableSource) {
      sfx.error();
      setError(
        tab === 'deposit'
          ? 'Amount exceeds your available Active Balance.'
          : 'Amount exceeds your Vault Balance.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'deposit') {
        await depositToVault(parsedAmount);
        showToast(`Locked ${formatINR(parsedAmount)} in Vault`, 'gold');
      } else {
        await withdrawFromVault(parsedAmount);
        showToast(`Withdrew ${formatINR(parsedAmount)} to Active Wallet`, 'win');
      }
      setAmountInput('');
      onClose();
    } catch (err: unknown) {
      sfx.error();
      setError(err instanceof Error ? err.message : 'Vault transaction failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          sfx.click();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#262626] bg-[#171717] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#262626] bg-[#121212] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37]">
              {tab === 'deposit' ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            </div>
            <div>
              <h2 id="vault-modal-title" className="font-heading text-base font-bold text-[#F5F5F5]">
                SIKKA Vault
              </h2>
              <p className="text-xs text-[#9A9A9A]">Protected savings — immune to penalties</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              sfx.click();
              onClose();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#F5F5F5]"
            aria-label="Close Vault"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 border-b border-[#262626] bg-[#121212] p-2">
          <button
            type="button"
            onClick={() => {
              sfx.click();
              setTab('deposit');
              setError(null);
              setAmountInput('');
            }}
            className={`flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === 'deposit'
                ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sfx.click();
              setTab('withdraw');
              setError(null);
              setAmountInput('');
            }}
            className={`flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === 'withdraw'
                ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
            }`}
          >
            <Unlock className="h-3.5 w-3.5" />
            <span>Withdraw</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {isInDebt && tab === 'withdraw' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>
                Your Active Wallet is in debt ({formatINR(displayBalance)}). Withdrawing from
                Vault automatically pays down debt first.
              </span>
            </div>
          )}

          {/* Amount input */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label htmlFor="vault-amount-input" className="font-medium text-[#9A9A9A]">
                {tab === 'deposit' ? 'Amount to Lock' : 'Amount to Withdraw'}
              </label>
              <span className="tabular-nums text-[#9A9A9A]">
                Available:{' '}
                <strong className="text-[#F5F5F5]">{formatINR(availableSource)}</strong>
              </span>
            </div>

            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3.5 text-sm font-semibold text-[#D4AF37]">
                ₹
              </span>
              <input
                id="vault-amount-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setError(null);
                }}
                className="tabular-nums h-12 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] pr-4 pl-8 font-medium text-[#F5F5F5] placeholder-[#9A9A9A]/50 focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {[
                { label: '25%', ratio: 0.25 },
                { label: '50%', ratio: 0.5 },
                { label: 'Max', ratio: 1 },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  disabled={availableSource <= 0}
                  onClick={() => setFraction(btn.ratio)}
                  className="h-9 rounded-lg border border-[#262626] bg-[#1F1F1F] text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8] disabled:opacity-40"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Preview */}
          <div className="rounded-xl border border-[#262626] bg-[#121212] p-3.5">
            <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
              Balance Preview
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9A9A9A]">Active Wallet</span>
                <div className="tabular-nums flex items-center gap-2 font-semibold">
                  <span className={displayBalance < 0 ? 'text-[#EF4444]' : 'text-[#9A9A9A]'}>
                    {formatINR(displayBalance)}
                  </span>
                  <ArrowRight className="h-3 w-3 text-[#9A9A9A]" />
                  <span
                    className={
                      previewActive < 0
                        ? 'text-[#EF4444]'
                        : tab === 'withdraw' && validAmount
                          ? 'text-[#00E701]'
                          : 'text-[#F5F5F5]'
                    }
                  >
                    {formatINR(previewActive)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[#9A9A9A]">Vault Balance</span>
                <div className="tabular-nums flex items-center gap-2 font-semibold">
                  <span className="text-[#9A9A9A]">{formatINR(wallet.vaultBalance)}</span>
                  <ArrowRight className="h-3 w-3 text-[#9A9A9A]" />
                  <span className="text-[#F5E6A8]">{formatINR(previewVault)}</span>
                </div>
              </div>
            </div>
          </div>

          {error && <p className="text-xs font-medium text-[#EF4444]">{error}</p>}

          <button
            type="submit"
            disabled={submitting || availableSource <= 0 || !validAmount}
            className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#080808]" />
                <span>Processing Transaction...</span>
              </>
            ) : tab === 'deposit' ? (
              <>
                <Lock className="h-4 w-4" />
                <span>Deposit to Vault</span>
              </>
            ) : (
              <>
                <Unlock className="h-4 w-4" />
                <span>Withdraw to Active Wallet</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
