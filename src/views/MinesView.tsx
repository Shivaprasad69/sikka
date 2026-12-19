import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Eraser, Play, Shuffle, Square } from 'lucide-react';
import { BetAmountControl } from '../components/BetAmountControl';
import {
  EMPTY_SESSION_STATS,
  GameStageLayout,
  type SessionStats,
} from '../components/GameStageLayout';
import { useToast } from '../components/Toast';
import { useWallet } from '../context/WalletContext';
import { useTurboMode } from '../hooks/useTurboMode';
import { formatINR, MIN_BET, roundINR } from '../lib/format';
import {
  calculateMinesMultiplier,
  calculateMinesPayout,
  formatMultiplier,
  generateMineIndices,
  getSecureRandomInt,
  MINES_GRID_SIZE,
} from '../lib/minesMath';
import { sfx } from '../lib/sfx';

interface MinesViewProps {
  onBack: () => void;
  onOpenVault: () => void;
}

type MinesMode = 'manual' | 'auto';
type RoundPhase = 'idle' | 'active' | 'won' | 'lost';
type AdjustStrategy = 'reset' | 'increase';

function SikkaGemIcon({ dimmed = false }: { dimmed?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`h-8 w-8 sm:h-10 sm:w-10 ${dimmed ? 'opacity-40' : 'drop-shadow-[0_0_12px_rgba(212,175,55,0.45)]'}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sikkaGemFace" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF3C4" />
          <stop offset="45%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#9A6B06" />
        </linearGradient>
      </defs>
      <polygon
        points="32,6 54,22 45,56 19,56 10,22"
        fill="url(#sikkaGemFace)"
        stroke="#F5E6A8"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <polygon points="32,6 54,22 32,27 10,22" fill="#FFF7D6" fillOpacity="0.45" />
      <polygon points="32,27 54,22 45,56 32,56" fill="#8C6205" fillOpacity="0.32" />
      <circle cx="32" cy="36" r="7" fill="#080808" fillOpacity="0.28" stroke="#F5E6A8" strokeWidth="1.4" />
      <text
        x="32"
        y="40"
        textAnchor="middle"
        fill="#FFF7D6"
        fontSize="11"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        ₹
      </text>
    </svg>
  );
}

function NavalMineIcon({ dimmed = false }: { dimmed?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`h-8 w-8 sm:h-10 sm:w-10 ${dimmed ? 'opacity-45' : 'drop-shadow-[0_0_14px_rgba(239,68,68,0.55)]'}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Spikes */}
      <g stroke="#EF4444" strokeWidth="3.2" strokeLinecap="round">
        <line x1="32" y1="7" x2="32" y2="16" />
        <line x1="32" y1="48" x2="32" y2="57" />
        <line x1="7" y1="32" x2="16" y2="32" />
        <line x1="48" y1="32" x2="57" y2="32" />
        <line x1="14.5" y1="14.5" x2="21" y2="21" />
        <line x1="43" y1="43" x2="49.5" y2="49.5" />
        <line x1="49.5" y1="14.5" x2="43" y2="21" />
        <line x1="21" y1="43" x2="14.5" y2="49.5" />
      </g>
      <circle cx="32" cy="32" r="15" fill="#7F1D1D" stroke="#EF4444" strokeWidth="2.2" />
      <circle cx="27" cy="27" r="4.5" fill="#FCA5A5" fillOpacity="0.45" />
      <circle cx="32" cy="32" r="4" fill="#EF4444" />
    </svg>
  );
}

export function MinesView({ onBack, onOpenVault }: MinesViewProps) {
  const { displayBalance, isInDebt, reserveBet, releaseUnsettledBet, settleBet } = useWallet();
  const { showToast } = useToast();
  const { turbo, toggleTurbo } = useTurboMode();

  const [mode, setMode] = useState<MinesMode>('manual');
  const [betInput, setBetInput] = useState('10.00');
  const [minesCount, setMinesCount] = useState(3);

  // Round state
  const [phase, setPhase] = useState<RoundPhase>('idle');
  const [activeBetAmount, setActiveBetAmount] = useState(0);
  const [minePositions, setMinePositions] = useState<Set<number>>(() => new Set());
  const [revealedTiles, setRevealedTiles] = useState<number[]>([]);
  const [explodedTile, setExplodedTile] = useState<number | null>(null);
  const [boardShake, setBoardShake] = useState(false);
  const [winPopup, setWinPopup] = useState<{ multiplier: number; payout: number } | null>(null);

  // Auto mode state
  const [autoPattern, setAutoPattern] = useState<number[]>([6, 7, 12, 17]);
  const [autoBetsTotal, setAutoBetsTotal] = useState('10');
  const [onWinStrategy, setOnWinStrategy] = useState<AdjustStrategy>('reset');
  const [onWinPercent, setOnWinPercent] = useState('0');
  const [onLossStrategy, setOnLossStrategy] = useState<AdjustStrategy>('reset');
  const [onLossPercent, setOnLossPercent] = useState('0');
  const [stopOnProfit, setStopOnProfit] = useState('');
  const [stopOnLoss, setStopOnLoss] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoStatusLabel, setAutoStatusLabel] = useState<string | null>(null);

  // Session stats
  const [sessionStats, setSessionStats] = useState<SessionStats>(EMPTY_SESSION_STATS);

  // Refs for unmount cleanup & async auto loop
  const phaseRef = useRef<RoundPhase>(phase);
  phaseRef.current = phase;
  const activeBetRef = useRef(activeBetAmount);
  activeBetRef.current = activeBetAmount;
  const revealedRef = useRef(revealedTiles);
  revealedRef.current = revealedTiles;
  const minesCountRef = useRef(minesCount);
  minesCountRef.current = minesCount;
  const displayBalanceRef = useRef(displayBalance);
  displayBalanceRef.current = displayBalance;
  const turboRef = useRef(turbo);
  turboRef.current = turbo;

  const autoRunIdRef = useRef(0);
  const autoRunningRef = useRef(false);
  const autoTimeoutRef = useRef<number | null>(null);

  const maxGems = MINES_GRID_SIZE - minesCount;
  const gemsFound = phase === 'lost' ? Math.max(0, revealedTiles.length - 1) : revealedTiles.length;
  const currentMultiplier = useMemo(
    () => (gemsFound > 0 ? calculateMinesMultiplier(minesCount, gemsFound) : 1),
    [gemsFound, minesCount],
  );
  const nextMultiplier = useMemo(() => {
    const nextGems = Math.min(maxGems, gemsFound + 1);
    return calculateMinesMultiplier(minesCount, nextGems);
  }, [gemsFound, maxGems, minesCount]);
  const maxMultiplier = useMemo(
    () => calculateMinesMultiplier(minesCount, maxGems),
    [maxGems, minesCount],
  );

  const liveBetForPreview =
    phase === 'active'
      ? activeBetAmount
      : roundINR(Number(betInput)) > 0
        ? roundINR(Number(betInput))
        : MIN_BET;
  const currentPayoutPreview =
    gemsFound > 0 ? calculateMinesPayout(activeBetAmount, currentMultiplier) : 0;
  const currentProfitPreview =
    gemsFound > 0 ? roundINR(currentPayoutPreview - activeBetAmount) : 0;

  // Clean up any unsettled manual reservation or auto timer on unmount
  useEffect(() => {
    return () => {
      autoRunIdRef.current += 1;
      autoRunningRef.current = false;
      if (autoTimeoutRef.current !== null) {
        window.clearTimeout(autoTimeoutRef.current);
      }
      if (phaseRef.current === 'active' && activeBetRef.current > 0) {
        if (revealedRef.current.length > 0) {
          const mult = calculateMinesMultiplier(minesCountRef.current, revealedRef.current.length);
          const payout = calculateMinesPayout(activeBetRef.current, mult);
          settleBet({
            game: 'mines',
            betAmount: activeBetRef.current,
            multiplier: Number(mult.toFixed(4)),
            payout,
            profit: roundINR(payout - activeBetRef.current),
            meta: {
              mines: minesCountRef.current,
              gemsFound: revealedRef.current.length,
              mode: 'manual',
            },
          });
        } else {
          releaseUnsettledBet(activeBetRef.current);
        }
      }
    };
  }, [releaseUnsettledBet, settleBet]);

  // Trim auto pattern if mines count reduces maxGems
  useEffect(() => {
    setAutoPattern((prev) => (prev.length > maxGems ? prev.slice(0, maxGems) : prev));
  }, [maxGems]);

  const recordSessionOutcome = useCallback((betAmount: number, payout: number) => {
    const profit = roundINR(payout - betAmount);
    setSessionStats((prev) => ({
      wagered: roundINR(prev.wagered + betAmount),
      profit: roundINR(prev.profit + profit),
      wins: prev.wins + (payout > 0 ? 1 : 0),
      losses: prev.losses + (payout === 0 ? 1 : 0),
    }));
  }, []);

  const triggerShake = useCallback(() => {
    if (turboRef.current) return;
    setBoardShake(true);
    window.setTimeout(() => setBoardShake(false), 360);
  }, []);

  const finalizeCashout = useCallback(
    (gemsCount: number, betAmt: number, roundMode: MinesMode) => {
      const mult = calculateMinesMultiplier(minesCount, gemsCount);
      const payout = calculateMinesPayout(betAmt, mult);

      settleBet({
        game: 'mines',
        betAmount: betAmt,
        multiplier: Number(mult.toFixed(4)),
        payout,
        profit: roundINR(payout - betAmt),
        meta: {
          mines: minesCount,
          gemsFound: gemsCount,
          mode: roundMode,
        },
      });

      recordSessionOutcome(betAmt, payout);
      setPhase('won');
      setWinPopup({ multiplier: mult, payout });
      if (mult >= 3) {
        sfx.winBig();
      } else {
        sfx.winSmall();
      }
    },
    [minesCount, recordSessionOutcome, settleBet],
  );

  const startManualBet = useCallback(() => {
    if (phase === 'active' || autoRunning || isInDebt) return;
    const parsed = roundINR(Number(betInput));
    const bet = Number.isFinite(parsed) && parsed >= MIN_BET ? parsed : MIN_BET;
    setBetInput(bet.toFixed(2));

    if (displayBalance < MIN_BET || bet > displayBalance || !reserveBet(bet)) {
      sfx.error();
      showToast('Insufficient balance for this bet.', 'error');
      return;
    }

    setWinPopup(null);
    setExplodedTile(null);
    setRevealedTiles([]);
    setMinePositions(generateMineIndices(minesCount));
    setActiveBetAmount(bet);
    setPhase('active');
  }, [autoRunning, betInput, displayBalance, isInDebt, minesCount, phase, reserveBet, showToast]);

  const handleTileClick = (idx: number) => {
    if (isInDebt) return;

    // Auto mode pattern toggle when not running
    if (mode === 'auto') {
      if (autoRunning) return;
      sfx.click();
      setPhase('idle');
      setWinPopup(null);
      setExplodedTile(null);
      setRevealedTiles([]);
      setAutoPattern((prev) => {
        if (prev.includes(idx)) {
          return prev.filter((item) => item !== idx);
        }
        if (prev.length >= maxGems) {
          sfx.error();
          showToast(`Max ${maxGems} tiles allowed with ${minesCount} mines.`, 'info');
          return prev;
        }
        return [...prev, idx];
      });
      return;
    }

    // Manual mode tile reveal
    if (phase !== 'active') return;
    if (revealedTiles.includes(idx)) return;

    if (minePositions.has(idx)) {
      const nextRevealed = [...revealedTiles, idx];
      setRevealedTiles(nextRevealed);
      setExplodedTile(idx);
      setPhase('lost');
      sfx.mineExplode();
      triggerShake();

      settleBet({
        game: 'mines',
        betAmount: activeBetAmount,
        multiplier: 0,
        payout: 0,
        profit: -activeBetAmount,
        meta: {
          mines: minesCount,
          gemsFound: revealedTiles.length,
          mode: 'manual',
        },
      });
      recordSessionOutcome(activeBetAmount, 0);
      return;
    }

    const nextRevealed = [...revealedTiles, idx];
    setRevealedTiles(nextRevealed);
    sfx.gemReveal(nextRevealed.length - 1);

    if (nextRevealed.length >= maxGems) {
      finalizeCashout(nextRevealed.length, activeBetAmount, 'manual');
    }
  };

  const handleRandomPick = () => {
    if (phase !== 'active') return;
    const unrevealed: number[] = [];
    for (let i = 0; i < MINES_GRID_SIZE; i++) {
      if (!revealedTiles.includes(i)) unrevealed.push(i);
    }
    if (unrevealed.length === 0) return;
    const pick = unrevealed[getSecureRandomInt(unrevealed.length)];
    handleTileClick(pick);
  };

  const handleCashout = useCallback(() => {
    if (phase !== 'active' || revealedTiles.length === 0) return;
    finalizeCashout(revealedTiles.length, activeBetAmount, 'manual');
  }, [activeBetAmount, finalizeCashout, phase, revealedTiles.length]);

  // Keyboard shortcut: Space to Bet when idle in manual mode, or Cashout when active with >= 1 gem
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (mode !== 'manual' || isInDebt) return;

      e.preventDefault();
      if (phase === 'active' && revealedTiles.length > 0) {
        handleCashout();
      } else if (phase !== 'active') {
        startManualBet();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCashout, isInDebt, mode, phase, revealedTiles.length, startManualBet]);

  // Auto mode helpers
  const generateRandomPattern = () => {
    sfx.click();
    const targetCount = Math.min(maxGems, Math.max(1, autoPattern.length || Math.min(4, maxGems)));
    const pool = Array.from({ length: MINES_GRID_SIZE }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = getSecureRandomInt(i + 1);
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    setPhase('idle');
    setWinPopup(null);
    setRevealedTiles([]);
    setAutoPattern(pool.slice(0, targetCount));
  };

  const stopAuto = useCallback((reason?: string) => {
    autoRunIdRef.current += 1;
    autoRunningRef.current = false;
    if (autoTimeoutRef.current !== null) {
      window.clearTimeout(autoTimeoutRef.current);
      autoTimeoutRef.current = null;
    }
    setAutoRunning(false);
    setAutoStatusLabel(reason ?? null);
  }, []);

  const startAuto = () => {
    if (autoRunning || isInDebt) return;
    if (autoPattern.length === 0) {
      sfx.error();
      showToast('Select at least 1 tile on the grid for Auto mode.', 'error');
      return;
    }

    const parsed = roundINR(Number(betInput));
    const baseBet = Number.isFinite(parsed) && parsed >= MIN_BET ? parsed : MIN_BET;
    if (baseBet > displayBalance || displayBalance < MIN_BET) {
      sfx.error();
      showToast('Insufficient balance to start Auto-Bet.', 'error');
      return;
    }

    setBetInput(baseBet.toFixed(2));
    const runId = autoRunIdRef.current + 1;
    autoRunIdRef.current = runId;
    autoRunningRef.current = true;
    setAutoRunning(true);
    setWinPopup(null);

    const maxRounds = Math.max(0, Math.floor(Number(autoBetsTotal) || 0));
    const profitLimit = roundINR(Number(stopOnProfit));
    const lossLimit = roundINR(Number(stopOnLoss));
    const winPct = Math.max(0, Number(onWinPercent) || 0);
    const lossPct = Math.max(0, Number(onLossPercent) || 0);

    let roundsDone = 0;
    let currentBet = baseBet;
    let autoNetProfit = 0;

    const runStep = () => {
      if (autoRunIdRef.current !== runId || !autoRunningRef.current) return;

      if (maxRounds > 0 && roundsDone >= maxRounds) {
        stopAuto(`Completed ${roundsDone} auto bets`);
        showToast(`Auto-Bet finished (${roundsDone} bets)`, 'gold');
        return;
      }

      if (currentBet > displayBalanceRef.current || displayBalanceRef.current < MIN_BET) {
        sfx.error();
        stopAuto('Stopped: Insufficient balance');
        showToast('Auto-Bet stopped: Insufficient balance', 'error');
        return;
      }

      if (!reserveBet(currentBet)) {
        sfx.error();
        stopAuto('Stopped: Unable to reserve bet');
        return;
      }

      roundsDone += 1;
      setAutoStatusLabel(
        maxRounds > 0 ? `Running bet ${roundsDone} / ${maxRounds}` : `Running bet #${roundsDone}`,
      );

      const roundMines = generateMineIndices(minesCount);
      setMinePositions(roundMines);
      setActiveBetAmount(currentBet);
      setWinPopup(null);
      setExplodedTile(null);

      // Evaluate pattern
      let hitMineAt: number | null = null;
      const revealedOrder: number[] = [];
      for (const tileIdx of autoPattern) {
        revealedOrder.push(tileIdx);
        if (roundMines.has(tileIdx)) {
          hitMineAt = tileIdx;
          break;
        }
      }

      setRevealedTiles(revealedOrder);

      if (hitMineAt !== null) {
        setExplodedTile(hitMineAt);
        setPhase('lost');
        sfx.mineExplode();
        triggerShake();

        settleBet({
          game: 'mines',
          betAmount: currentBet,
          multiplier: 0,
          payout: 0,
          profit: -currentBet,
          meta: {
            mines: minesCount,
            gemsFound: revealedOrder.length - 1,
            mode: 'auto',
          },
        });
        recordSessionOutcome(currentBet, 0);
        autoNetProfit = roundINR(autoNetProfit - currentBet);

        if (onLossStrategy === 'increase' && lossPct > 0) {
          currentBet = roundINR(currentBet * (1 + lossPct / 100));
        } else {
          currentBet = baseBet;
        }
      } else {
        const mult = calculateMinesMultiplier(minesCount, revealedOrder.length);
        const payout = calculateMinesPayout(currentBet, mult);
        const roundProfit = roundINR(payout - currentBet);

        setPhase('won');
        setWinPopup({ multiplier: mult, payout });
        if (mult >= 3) {
          sfx.winBig();
        } else {
          sfx.winSmall();
        }

        settleBet({
          game: 'mines',
          betAmount: currentBet,
          multiplier: Number(mult.toFixed(4)),
          payout,
          profit: roundProfit,
          meta: {
            mines: minesCount,
            gemsFound: revealedOrder.length,
            mode: 'auto',
          },
        });
        recordSessionOutcome(currentBet, payout);
        autoNetProfit = roundINR(autoNetProfit + roundProfit);

        if (onWinStrategy === 'increase' && winPct > 0) {
          currentBet = roundINR(currentBet * (1 + winPct / 100));
        } else {
          currentBet = baseBet;
        }
      }

      // Check Stop on Profit / Stop on Loss
      if (profitLimit > 0 && autoNetProfit >= profitLimit) {
        stopAuto(`Stopped: Profit target (${formatINR(profitLimit)}) reached`);
        showToast(`Auto-Bet hit profit target +${formatINR(autoNetProfit)}`, 'win');
        return;
      }
      if (lossLimit > 0 && autoNetProfit <= -lossLimit) {
        stopAuto(`Stopped: Loss limit (${formatINR(lossLimit)}) reached`);
        showToast(`Auto-Bet hit loss limit ${formatINR(autoNetProfit)}`, 'info');
        return;
      }

      const delay = turboRef.current ? 180 : 520;
      autoTimeoutRef.current = window.setTimeout(runStep, delay);
    };

    runStep();
  };

  const controlsDisabled = phase === 'active' || autoRunning || isInDebt;
  const roundSettled = phase === 'won' || phase === 'lost';
  const parsedBet = roundINR(Number(betInput));
  const displayBetAmount = Number.isFinite(parsedBet) && parsedBet >= MIN_BET ? parsedBet : MIN_BET;
  const hasInsufficientBalance = displayBalance < MIN_BET || displayBalance < displayBetAmount;

  const controls = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* Manual / Auto Tabs */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
          {(['manual', 'auto'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={phase === 'active' || autoRunning}
              onClick={() => {
                sfx.click();
                setMode(m);
                setPhase('idle');
                setWinPopup(null);
                setExplodedTile(null);
                setRevealedTiles([]);
              }}
              className={`h-9 rounded-lg text-xs font-bold capitalize transition-colors ${
                mode === m
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                  : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
              } disabled:opacity-50`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Bet Amount */}
        <BetAmountControl
          value={betInput}
          onChange={setBetInput}
          maxBalance={displayBalance}
          disabled={controlsDisabled}
        />

        {/* Mines Count Slider + Gems Pill */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor="mines-count-range" className="font-medium text-[#9A9A9A]">
              Mines
            </label>
            <div className="flex items-center gap-1.5">
              <span className="tabular-nums rounded-md border border-[#262626] bg-[#1F1F1F] px-2 py-0.5 text-[11px] font-bold text-[#EF4444]">
                {minesCount} {minesCount === 1 ? 'Mine' : 'Mines'}
              </span>
              <span className="tabular-nums rounded-md border border-[#262626] bg-[#1F1F1F] px-2 py-0.5 text-[11px] font-bold text-[#F5E6A8]">
                {maxGems} {maxGems === 1 ? 'Gem' : 'Gems'}
              </span>
            </div>
          </div>
          <input
            id="mines-count-range"
            type="range"
            min={1}
            max={24}
            disabled={controlsDisabled}
            value={minesCount}
            onChange={(e) => {
              sfx.click();
              setMinesCount(Number(e.target.value));
              if (phase !== 'active') {
                setPhase('idle');
                setWinPopup(null);
                setRevealedTiles([]);
              }
            }}
            className="h-2 w-full cursor-pointer accent-[#D4AF37] disabled:opacity-45"
          />
        </div>

        {/* Live Multiplier / Profit readouts during Manual mode */}
        {mode === 'manual' && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs">
            <div>
              <p className="text-[11px] text-[#9A9A9A]">Current</p>
              <p className="tabular-nums mt-0.5 font-bold text-[#F5E6A8]">
                {gemsFound > 0 ? formatMultiplier(currentMultiplier) : '1.00×'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#9A9A9A]">Next Tile</p>
              <p className="tabular-nums mt-0.5 font-bold text-[#00E701]">
                {formatMultiplier(nextMultiplier)}
              </p>
            </div>
            <div className="col-span-2 flex items-center justify-between border-t border-[#262626] pt-2">
              <span className="text-[11px] text-[#9A9A9A]">Total Profit</span>
              <span
                className={`tabular-nums font-bold ${
                  currentProfitPreview > 0 ? 'text-[#00E701]' : 'text-[#F5F5F5]'
                }`}
              >
                {formatINR(currentProfitPreview)}
              </span>
            </div>
          </div>
        )}

        {/* Auto Mode Controls */}
        {mode === 'auto' && (
          <div className="space-y-3">
            {/* Pattern Helpers */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#121212] px-3 py-2 text-xs">
              <span className="tabular-nums text-[#9A9A9A]">
                Pattern: <strong className="text-[#F5E6A8]">{autoPattern.length}</strong>/{maxGems}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={autoRunning}
                  onClick={generateRandomPattern}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#262626] bg-[#1F1F1F] px-2.5 text-[11px] font-semibold text-[#F5F5F5] hover:border-[#D4AF37]/40 disabled:opacity-45"
                >
                  <Shuffle className="h-3 w-3 text-[#D4AF37]" />
                  <span>Random</span>
                </button>
                <button
                  type="button"
                  disabled={autoRunning || autoPattern.length === 0}
                  onClick={() => {
                    sfx.click();
                    setAutoPattern([]);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#262626] bg-[#1F1F1F] px-2.5 text-[11px] font-semibold text-[#9A9A9A] hover:text-[#F5F5F5] disabled:opacity-45"
                >
                  <Eraser className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Number of Bets */}
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-[#9A9A9A]">
                <label htmlFor="mines-auto-count">Number of Bets</label>
                <span>0 = ∞</span>
              </div>
              <input
                id="mines-auto-count"
                type="number"
                min={0}
                disabled={autoRunning}
                value={autoBetsTotal}
                onChange={(e) => setAutoBetsTotal(e.target.value)}
                className="tabular-nums h-10 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none disabled:opacity-45"
              />
            </div>

            {/* On Win / On Loss */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-[11px] text-[#9A9A9A]">On Win</span>
                <div className="flex rounded-lg border border-[#262626] bg-[#121212] p-0.5 text-[11px]">
                  <button
                    type="button"
                    disabled={autoRunning}
                    onClick={() => setOnWinStrategy('reset')}
                    className={`h-7 flex-1 rounded-md font-semibold ${
                      onWinStrategy === 'reset' ? 'bg-[#1F1F1F] text-[#F5E6A8]' : 'text-[#9A9A9A]'
                    }`}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    disabled={autoRunning}
                    onClick={() => setOnWinStrategy('increase')}
                    className={`h-7 flex-1 rounded-md font-semibold ${
                      onWinStrategy === 'increase' ? 'bg-[#1F1F1F] text-[#F5E6A8]' : 'text-[#9A9A9A]'
                    }`}
                  >
                    +%
                  </button>
                </div>
                {onWinStrategy === 'increase' && (
                  <input
                    type="number"
                    min={0}
                    step="1"
                    disabled={autoRunning}
                    value={onWinPercent}
                    onChange={(e) => setOnWinPercent(e.target.value)}
                    placeholder="%"
                    className="tabular-nums h-9 w-full rounded-lg border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                  />
                )}
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-[#9A9A9A]">On Loss</span>
                <div className="flex rounded-lg border border-[#262626] bg-[#121212] p-0.5 text-[11px]">
                  <button
                    type="button"
                    disabled={autoRunning}
                    onClick={() => setOnLossStrategy('reset')}
                    className={`h-7 flex-1 rounded-md font-semibold ${
                      onLossStrategy === 'reset' ? 'bg-[#1F1F1F] text-[#F5E6A8]' : 'text-[#9A9A9A]'
                    }`}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    disabled={autoRunning}
                    onClick={() => setOnLossStrategy('increase')}
                    className={`h-7 flex-1 rounded-md font-semibold ${
                      onLossStrategy === 'increase' ? 'bg-[#1F1F1F] text-[#F5E6A8]' : 'text-[#9A9A9A]'
                    }`}
                  >
                    +%
                  </button>
                </div>
                {onLossStrategy === 'increase' && (
                  <input
                    type="number"
                    min={0}
                    step="1"
                    disabled={autoRunning}
                    value={onLossPercent}
                    onChange={(e) => setOnLossPercent(e.target.value)}
                    placeholder="%"
                    className="tabular-nums h-9 w-full rounded-lg border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                  />
                )}
              </div>
            </div>

            {/* Stop on Profit / Loss */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="mines-stop-profit" className="mb-1 block text-[11px] text-[#9A9A9A]">
                  Stop on Profit (₹)
                </label>
                <input
                  id="mines-stop-profit"
                  type="number"
                  min={0}
                  step="1"
                  disabled={autoRunning}
                  placeholder="Optional"
                  value={stopOnProfit}
                  onChange={(e) => setStopOnProfit(e.target.value)}
                  className="tabular-nums h-10 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs text-[#F5F5F5] placeholder-[#9A9A9A]/50 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="mines-stop-loss" className="mb-1 block text-[11px] text-[#9A9A9A]">
                  Stop on Loss (₹)
                </label>
                <input
                  id="mines-stop-loss"
                  type="number"
                  min={0}
                  step="1"
                  disabled={autoRunning}
                  placeholder="Optional"
                  value={stopOnLoss}
                  onChange={(e) => setStopOnLoss(e.target.value)}
                  className="tabular-nums h-10 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-2.5 text-xs text-[#F5F5F5] placeholder-[#9A9A9A]/50 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Primary Action CTA(s) */}
      <div className="space-y-2 pt-2">
        {mode === 'manual' ? (
          phase === 'active' ? (
            <>
              <button
                type="button"
                onClick={handleRandomPick}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5E6A8]"
              >
                <Dices className="h-4 w-4 text-[#D4AF37]" />
                <span>Random Pick</span>
              </button>

              <button
                type="button"
                disabled={gemsFound === 0}
                onClick={handleCashout}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00E701] to-[#00C401] px-4 font-heading text-sm font-extrabold text-[#080808] shadow-[0_4px_18px_rgba(0,231,1,0.28)] transition-all hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="tabular-nums">
                  {gemsFound > 0
                    ? `Cashout ${formatINR(currentPayoutPreview)}`
                    : 'Pick a Tile'}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isInDebt || hasInsufficientBalance}
              onClick={startManualBet}
              className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
            >
              <span>
                {hasInsufficientBalance
                  ? 'Insufficient Balance'
                  : `Bet ${formatINR(displayBetAmount)}`}
              </span>
            </button>
          )
        ) : autoRunning ? (
          <button
            type="button"
            onClick={() => {
              sfx.click();
              stopAuto('Stopped by player');
            }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/20 font-heading text-sm font-bold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/30"
          >
            <Square className="h-4 w-4 fill-current" />
            <span>Stop Auto</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isInDebt || hasInsufficientBalance || autoPattern.length === 0}
            onClick={startAuto}
            className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>{hasInsufficientBalance ? 'Insufficient Balance' : 'Start Auto'}</span>
          </button>
        )}

        {autoStatusLabel && mode === 'auto' && (
          <p className="text-center text-[11px] font-medium text-[#9A9A9A]">{autoStatusLabel}</p>
        )}
      </div>
    </div>
  );

  const stage = (
    <div className="relative flex flex-1 flex-col items-center justify-center gap-4 py-2">
      {/* 5x5 Tile Grid */}
      <div
        className={`relative grid w-full max-w-[440px] grid-cols-5 gap-2 sm:gap-2.5 ${
          boardShake ? 'animate-sikka-shake' : ''
        }`}
      >
        {Array.from({ length: MINES_GRID_SIZE }, (_, idx) => {
          const isRevealed = revealedTiles.includes(idx);
          const isMine = minePositions.has(idx);
          const isSelectedForAuto = mode === 'auto' && autoPattern.includes(idx);
          const showDimmedReveal = roundSettled && !isRevealed;

          let tileClasses =
            'border-[#262626] bg-[#1B1B1B] shadow-[inset_0_-3px_0_rgba(0,0,0,0.45)] hover:border-[#D4AF37]/45 hover:bg-[#222222]';

          if (isRevealed && !isMine) {
            tileClasses =
              'border-[#D4AF37]/60 bg-[#1B170C] shadow-[inset_0_0_18px_rgba(212,175,55,0.18)]';
          } else if (isRevealed && isMine) {
            tileClasses =
              explodedTile === idx
                ? 'border-[#EF4444] bg-[#311212] shadow-[0_0_22px_rgba(239,68,68,0.35)]'
                : 'border-[#EF4444]/60 bg-[#251212]';
          } else if (showDimmedReveal) {
            tileClasses = isMine
              ? 'border-[#EF4444]/25 bg-[#191111]'
              : 'border-[#262626]/60 bg-[#141414]';
          } else if (isSelectedForAuto) {
            tileClasses =
              'border-[#D4AF37] bg-[#211C0E] shadow-[inset_0_0_16px_rgba(212,175,55,0.22)]';
          }

          const clickable =
            !isInDebt &&
            ((mode === 'manual' && phase === 'active' && !isRevealed) ||
              (mode === 'auto' && !autoRunning));

          return (
            <button
              key={idx}
              type="button"
              disabled={!clickable}
              onClick={() => handleTileClick(idx)}
              aria-label={`Tile ${idx + 1}`}
              className={`relative flex aspect-square min-h-[48px] items-center justify-center rounded-xl border transition-all duration-150 ${tileClasses} ${
                clickable ? 'cursor-pointer active:scale-95' : 'cursor-default'
              }`}
            >
              {isRevealed && !isMine && (
                <div className={turbo ? '' : 'animate-sikka-pop'}>
                  <SikkaGemIcon />
                </div>
              )}

              {isRevealed && isMine && (
                <div className={turbo ? '' : 'animate-sikka-pop'}>
                  <NavalMineIcon />
                </div>
              )}

              {showDimmedReveal && !isMine && <SikkaGemIcon dimmed />}
              {showDimmedReveal && isMine && <NavalMineIcon dimmed />}

              {!isRevealed && !showDimmedReveal && isSelectedForAuto && (
                <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37] shadow-[0_0_10px_#D4AF37]" />
              )}
            </button>
          );
        })}

        {/* Centered Stake-Style Floating Win Popup */}
        {winPopup && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
            <div className="animate-sikka-pop flex flex-col items-center rounded-2xl border-2 border-[#00E701] bg-[#121212]/95 px-7 py-5 text-center shadow-[0_0_45px_rgba(0,231,1,0.28)] backdrop-blur-md">
              <span className="tabular-nums font-heading text-2xl font-extrabold text-[#00E701] sm:text-3xl">
                {formatMultiplier(winPopup.multiplier)}
              </span>
              <div className="my-2 h-px w-16 bg-[#262626]" />
              <span className="tabular-nums text-base font-bold text-[#F5F5F5]">
                {formatINR(winPopup.payout)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Max Multiplier Pill */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#262626] bg-[#121212] px-4 py-1.5">
          <span className="text-[#9A9A9A]">Max Multiplier:</span>
          <span className="tabular-nums font-bold text-[#F5E6A8]">
            {formatMultiplier(maxMultiplier)}
          </span>
        </div>

        {phase === 'active' && (
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-4 py-1.5">
            <span className="text-[#F5E6A8]">Active Bet:</span>
            <span className="tabular-nums font-bold text-[#F5F5F5]">
              {formatINR(liveBetForPreview)}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <GameStageLayout
      title="Mines"
      onBack={onBack}
      onOpenVault={onOpenVault}
      controls={controls}
      stage={stage}
      turbo={turbo}
      onToggleTurbo={toggleTurbo}
      sessionStats={sessionStats}
      onResetSessionStats={() => setSessionStats(EMPTY_SESSION_STATS)}
    />
  );
}
