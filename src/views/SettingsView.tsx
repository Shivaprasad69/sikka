import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useSync } from '../context/SyncContext';
import { useToast } from '../components/Toast';
import { useSfxState } from '../hooks/useSfxState';
import {
  exportBetsCsv,
  exportSikkaBackupJson,
  parseAndValidateBackup,
  restoreSikkaBackup,
  type SikkaBackupPayload,
} from '../lib/backupAndWipe';
import { formatINR } from '../lib/format';
import { sfx } from '../lib/sfx';

function formatResetHour(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const suffix = normalized >= 12 ? 'PM' : 'AM';
  const displayHour = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${displayHour}:00 ${suffix}`;
}

export function SettingsView() {
  const { user, flushPendingBets, clearLocalBetBuffers } = useWallet();
  const {
    syncState,
    vanaSnapshot,
    solaraUser,
    solaraLoading,
    connectSolara,
    disconnectSolaraAccount,
    refreshSolaraSync,
    refreshVanaSync,
    checkingPenalties,
    checkPenaltiesNow,
    wipeAllData,
  } = useSync();
  const { showToast } = useToast();
  const { muted, volume, toggleMute, setVolume } = useSfxState();

  const [gemStep, setGemStep] = useState(0);
  const [busyDataAction, setBusyDataAction] = useState<string | null>(null);

  // Restore confirmation modal state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingRestore, setPendingRestore] = useState<SikkaBackupPayload | null>(null);

  // Wipe confirmation modal state
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');

  const sfxTests = [
    { label: 'UI Click', run: () => sfx.click() },
    { label: 'Coin Claim', run: () => sfx.coinClaim() },
    { label: 'Vault Lock', run: () => sfx.vaultLock() },
    { label: 'Vault Unlock', run: () => sfx.vaultUnlock() },
    { label: 'Bet Place', run: () => sfx.betPlace() },
    { label: 'Win Small', run: () => sfx.winSmall() },
    { label: 'Win Big', run: () => sfx.winBig() },
    {
      label: `Gem Reveal (#${gemStep + 1})`,
      run: () => {
        sfx.gemReveal(gemStep);
        setGemStep((prev) => (prev + 1) % 10);
      },
    },
    { label: 'Mine Explode', run: () => sfx.mineExplode() },
    { label: 'Plinko Peg', run: () => sfx.plinkoPeg() },
    { label: 'Card Deal', run: () => sfx.cardDeal() },
    { label: 'Card Flip', run: () => sfx.cardFlip() },
    { label: 'Error Buzz', run: () => sfx.error() },
  ];

  const handleExportJson = async () => {
    if (!user || busyDataAction) return;
    sfx.click();
    setBusyDataAction('json');
    try {
      await flushPendingBets();
      const backup = await exportSikkaBackupJson(user.uid);
      sfx.winSmall();
      showToast(
        `Exported JSON backup (${backup.casinoBets.length} bets, ${backup.economyLedger.length} ledger entries)`,
        'gold',
      );
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'JSON export failed.', 'error');
    } finally {
      setBusyDataAction(null);
    }
  };

  const handleExportCsv = async () => {
    if (!user || busyDataAction) return;
    sfx.click();
    setBusyDataAction('csv');
    try {
      await flushPendingBets();
      const count = await exportBetsCsv(user.uid);
      sfx.winSmall();
      showToast(`Exported ${count} bets to CSV`, 'gold');
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'CSV export failed.', 'error');
    } finally {
      setBusyDataAction(null);
    }
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const validated = parseAndValidateBackup(text);
      sfx.click();
      setPendingRestore(validated);
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Invalid backup file.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!user || !pendingRestore || busyDataAction) return;
    setBusyDataAction('restore');
    try {
      await flushPendingBets();
      clearLocalBetBuffers();
      await restoreSikkaBackup(user.uid, pendingRestore);
      await refreshVanaSync(false);
      sfx.winBig();
      showToast('SIKKA backup restored successfully.', 'win');
      setPendingRestore(null);
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Failed to restore backup.', 'error');
    } finally {
      setBusyDataAction(null);
    }
  };

  const handleConfirmWipe = async () => {
    if (!user || wipeConfirmText.trim() !== 'RESET' || busyDataAction) return;
    setBusyDataAction('wipe');
    try {
      await flushPendingBets();
      await wipeAllData();
      sfx.click();
      showToast('All SIKKA data wiped. Clean ₹0.00 wallet ready.', 'gold');
      setWipeConfirmText('');
      setWipeModalOpen(false);
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Failed to wipe SIKKA data.', 'error');
    } finally {
      setBusyDataAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
          <Wrench className="h-5 w-5" />
        </div>
        <div>
          <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">Settings</h1>
          <p className="text-xs text-[#9A9A9A]">
            Connected apps, audio SFX, data backup &amp; reset controls
          </p>
        </div>
      </div>

      {/* Connected Apps & Sync Card */}
      <section className="space-y-4 rounded-2xl border border-[#262626] bg-[#171717] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262626] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#D4AF37]">
              <Link2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-base font-bold text-[#F5F5F5]">
                Connected Apps &amp; Sync
              </h2>
              <p className="text-xs text-[#9A9A9A]">
                100% read-only integration with Vana Clock &amp; Solara
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={checkingPenalties}
            onClick={() => void checkPenaltiesNow()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 text-xs font-semibold text-[#F5E6A8] transition-colors hover:bg-[#D4AF37]/20 disabled:opacity-50"
          >
            {checkingPenalties ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-[#D4AF37]" />
            )}
            <span>Check Penalties Now</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Vana Clock Connection Status */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#121212] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/vana-logo.png"
                  alt="Vana Clock"
                  className="h-8 w-8 rounded-lg border border-[#262626] bg-[#080808] object-contain p-1"
                />
                <div>
                  <p className="font-heading text-sm font-bold text-[#F5F5F5]">Vana Clock</p>
                  <p className="text-[11px] text-[#9A9A9A]">Hub — Active</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#00E701]/35 bg-[#00E701]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#00E701]">
                <CheckCircle2 className="h-3 w-3" />
                Active
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[#262626] pt-3 text-[11px]">
              <div>
                <span className="text-[#9A9A9A]">dayResetHour: </span>
                <strong className="tabular-nums text-[#F5F5F5]">
                  {formatResetHour(vanaSnapshot.preferences.dayResetHour)}
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">minGrowthMinutes: </span>
                <strong className="tabular-nums text-[#F5F5F5]">
                  {vanaSnapshot.preferences.minGrowthMinutes}m
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">Penalty Start: </span>
                <strong className="tabular-nums text-[#F5E6A8]">
                  {syncState.penaltyStartDate}
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">Missed Streak: </span>
                <strong
                  className={`tabular-nums ${
                    syncState.consecutiveMissedDays > 0 ? 'text-[#EF4444]' : 'text-[#00E701]'
                  }`}
                >
                  {syncState.consecutiveMissedDays}d
                </strong>
              </div>
            </div>
          </div>

          {/* Solara Connection Status */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#121212] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/solara-logo.png"
                  alt="Solara"
                  className="h-8 w-8 shrink-0 rounded-lg border border-[#262626] bg-[#080808] object-contain p-1"
                />
                <div className="min-w-0">
                  <p className="font-heading text-sm font-bold text-[#F5F5F5]">Solara</p>
                  <p className="truncate text-[11px] text-[#9A9A9A]">
                    {solaraUser
                      ? solaraUser.email || solaraUser.displayName || 'Connected'
                      : 'Secondary Read-Only Project'}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                  solaraUser
                    ? 'border-[#00E701]/35 bg-[#00E701]/10 text-[#00E701]'
                    : 'border-[#262626] bg-[#1F1F1F] text-[#9A9A9A]'
                }`}
              >
                {solaraUser ? 'Connected' : 'Not Linked'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[#262626] pt-3">
              {solaraUser ? (
                <>
                  <button
                    type="button"
                    disabled={solaraLoading}
                    onClick={() => void refreshSolaraSync()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-semibold text-[#F5F5F5] hover:border-[#D4AF37]/40"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${solaraLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void connectSolara()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-semibold text-[#F5E6A8] hover:border-[#D4AF37]/40"
                  >
                    <span>Reconnect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectSolaraAccount()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/20"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void connectSolara()}
                  className="btn-gold inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-bold"
                >
                  <span>Connect Solara</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Audio Controls & SFX Board */}
      <section className="rounded-2xl border border-[#262626] bg-[#171717] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#262626] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#D4AF37]">
              {muted ? <VolumeX className="h-5 w-5 text-[#9A9A9A]" /> : <Volume2 className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-heading text-base font-bold text-[#F5F5F5]">Audio &amp; SFX</h2>
              <p className="text-xs text-[#9A9A9A]">Zero-dependency synthesized casino sound effects</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const nextMuted = toggleMute();
              if (!nextMuted) sfx.click();
            }}
            className={`h-10 rounded-xl border px-4 text-xs font-semibold transition-colors ${
              muted
                ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5E6A8]'
            }`}
          >
            {muted ? 'Muted — Tap to Unmute' : 'Audio Active'}
          </button>
        </div>

        {/* Volume Slider */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <label htmlFor="sfx-volume" className="text-xs font-medium text-[#9A9A9A] sm:w-28">
            Master Volume
          </label>
          <div className="flex flex-1 items-center gap-3">
            <input
              id="sfx-volume"
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
              className="h-2 w-full cursor-pointer accent-[#D4AF37]"
            />
            <span className="tabular-nums w-12 text-right text-xs font-semibold text-[#F5F5F5]">
              {Math.round(volume * 100)}%
            </span>
          </div>
        </div>

        {/* SFX Test Matrix */}
        <div className="mt-5">
          <p className="mb-2.5 text-xs font-semibold tracking-wider text-[#9A9A9A] uppercase">
            SFX Soundboard
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {sfxTests.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.run}
                className="flex h-10 items-center justify-center rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F5E6A8] active:scale-[0.98]"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Data & Backup Card */}
      <section className="space-y-4 rounded-2xl border border-[#262626] bg-[#171717] p-5">
        <div className="flex items-center gap-3 border-b border-[#262626] pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-[#D4AF37]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-heading text-base font-bold text-[#F5F5F5]">Data &amp; Backup</h2>
            <p className="text-xs text-[#9A9A9A]">
              Export full SIKKA snapshots, restore backups, or download bet history CSV
            </p>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleBackupFileSelected}
          className="hidden"
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => void handleExportJson()}
            className="btn-gold flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold"
          >
            {busyDataAction === 'json' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#080808]" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>Export JSON Backup</span>
          </button>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => {
              sfx.click();
              fileInputRef.current?.click();
            }}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-4 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/45 hover:text-[#F5E6A8] disabled:opacity-50"
          >
            <Upload className="h-4 w-4 text-[#D4AF37]" />
            <span>Restore from JSON</span>
          </button>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => void handleExportCsv()}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-4 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/45 hover:text-[#F5E6A8] disabled:opacity-50"
          >
            {busyDataAction === 'csv' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
            ) : (
              <FileSpreadsheet className="h-4 w-4 text-[#D4AF37]" />
            )}
            <span>Export Bets CSV</span>
          </button>
        </div>
      </section>

      {/* Danger Zone */}
      <section className="rounded-2xl border border-[#EF4444]/35 bg-[#1B0E0E]/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-heading text-base font-bold text-[#FCA5A5]">Danger Zone</h2>
              <p className="mt-0.5 text-xs text-[#FECACA]/75">
                Permanently wipe SIKKA wallet, bets, ledger, and seasons for a clean fresh start.
                Vana Clock and Solara data are never touched.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => {
              sfx.click();
              setWipeConfirmText('');
              setWipeModalOpen(true);
            }}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/20 px-4 text-xs font-bold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/30 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            <span>Wipe All SIKKA Data (Fresh Start)</span>
          </button>
        </div>
      </section>

      {/* Restore Confirmation Modal */}
      {pendingRestore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#D4AF37]/40 bg-[#171717] p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-heading text-lg font-bold text-[#F5F5F5]">
                Confirm JSON Restore
              </h3>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="rounded-lg p-1 text-[#9A9A9A] hover:bg-[#1F1F1F]"
                aria-label="Close restore modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#9A9A9A]">
              This will restore SIKKA wallet, sync state, and collections from the selected backup.
              Vana Clock and Solara data are never touched.
            </p>

            <div className="my-4 grid grid-cols-2 gap-2 rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs">
              <div>
                <span className="text-[#9A9A9A]">Active Balance: </span>
                <strong className="tabular-nums text-[#F5F5F5]">
                  {formatINR(pendingRestore.wallet.activeBalance)}
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">Vault Balance: </span>
                <strong className="tabular-nums text-[#F5E6A8]">
                  {formatINR(pendingRestore.wallet.vaultBalance)}
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">Bets: </span>
                <strong className="tabular-nums text-[#F5F5F5]">
                  {pendingRestore.casinoBets.length}
                </strong>
              </div>
              <div>
                <span className="text-[#9A9A9A]">Ledger / Seasons: </span>
                <strong className="tabular-nums text-[#F5F5F5]">
                  {pendingRestore.economyLedger.length} / {pendingRestore.casinoSeasons.length}
                </strong>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busyDataAction === 'restore'}
                onClick={() => setPendingRestore(null)}
                className="h-11 flex-1 rounded-xl border border-[#262626] bg-[#1F1F1F] text-xs font-semibold text-[#F5F5F5]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyDataAction === 'restore'}
                onClick={() => void handleConfirmRestore()}
                className="btn-gold flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-xs font-bold"
              >
                {busyDataAction === 'restore' && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Restore Backup</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wipe Confirmation Modal */}
      {wipeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#EF4444]/50 bg-[#171717] p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-[#EF4444]">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="font-heading text-lg font-bold text-[#F5F5F5]">
                  Wipe All SIKKA Data
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWipeModalOpen(false)}
                className="rounded-lg p-1 text-[#9A9A9A] hover:bg-[#1F1F1F]"
                aria-label="Close wipe modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#9A9A9A]">
              This deletes all SIKKA documents under your account (<code className="text-[#F5E6A8]">casino/wallet</code>,{' '}
              <code className="text-[#F5E6A8]">casino/syncState</code>, <code className="text-[#F5E6A8]">casinoBets</code>,{' '}
              <code className="text-[#F5E6A8]">economyLedger</code>, and <code className="text-[#F5E6A8]">casinoSeasons</code>) and re-initializes a fresh ₹0.00 wallet.
            </p>

            <div className="my-3 rounded-xl border border-[#00E701]/30 bg-[#00E701]/10 px-3 py-2 text-xs font-semibold text-[#6EE7B7]">
              Vana Clock and Solara data are never touched.
            </div>

            <div className="my-4">
              <label htmlFor="wipe-confirm-input" className="mb-1.5 block text-xs text-[#9A9A9A]">
                Type <strong className="text-[#EF4444]">RESET</strong> to confirm
              </label>
              <input
                id="wipe-confirm-input"
                type="text"
                value={wipeConfirmText}
                onChange={(e) => setWipeConfirmText(e.target.value)}
                placeholder="RESET"
                className="h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 font-mono text-[#F5F5F5] focus:border-[#EF4444] focus:outline-none"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busyDataAction === 'wipe'}
                onClick={() => setWipeModalOpen(false)}
                className="h-11 flex-1 rounded-xl border border-[#262626] bg-[#1F1F1F] text-xs font-semibold text-[#F5F5F5]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wipeConfirmText.trim() !== 'RESET' || busyDataAction === 'wipe'}
                onClick={() => void handleConfirmWipe()}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#EF4444] text-xs font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busyDataAction === 'wipe' && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Confirm Wipe</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
