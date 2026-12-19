import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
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
  formatPlinkoMultiplier,
  generatePlinkoPath,
  getPlinkoWinChancePercent,
  PLINKO_MULTIPLIERS,
  PLINKO_ROWS_OPTIONS,
  type PlinkoRisk,
  type PlinkoRows,
} from '../lib/plinkoMath';
import { sfx } from '../lib/sfx';

interface PlinkoViewProps {
  onBack: () => void;
  onOpenVault: () => void;
}

type PlinkoMode = 'manual' | 'auto';

interface ActiveBall {
  id: string;
  betAmount: number;
  rows: PlinkoRows;
  risk: PlinkoRisk;
  directions: Array<-1 | 1>;
  bucketIndex: number;
  multiplier: number;
  stepIndex: number; // -1 = dropping from top to row 0, 0..rows-1 = between pegs
  stepProgress: number; // 0..1
  stepDurationMs: number;
  bounceOffset: number; // subtle horizontal curve per peg bounce
  trail: Array<{ x: number; y: number }>;
  settled: boolean;
}

interface PegRing {
  row: number;
  col: number;
  progress: number; // 0..1
}

interface RecentHit {
  id: string;
  multiplier: number;
  payout: number;
  betAmount: number;
}

function getBucketTier(mult: number, isOuter: boolean): string {
  if (isOuter || mult >= 20) {
    return 'border-[#EF4444]/70 bg-gradient-to-b from-[#991B1B] to-[#450A0A] text-[#F5E6A8] shadow-[0_2px_10px_rgba(239,68,68,0.25)]';
  }
  if (mult >= 3) {
    return 'border-[#D4AF37]/80 bg-gradient-to-b from-[#D4AF37] to-[#9A6B06] text-[#080808] shadow-[0_2px_10px_rgba(212,175,55,0.25)]';
  }
  if (mult >= 1) {
    return 'border-[#D4AF37]/40 bg-[#251E0C] text-[#F5E6A8]';
  }
  return 'border-[#2E2E2E] bg-[#181818] text-[#9A9A9A]';
}

export function PlinkoView({ onBack, onOpenVault }: PlinkoViewProps) {
  const { displayBalance, isInDebt, reserveBet, settleBet } = useWallet();
  const { showToast } = useToast();
  const { turbo, toggleTurbo } = useTurboMode();

  const [mode, setMode] = useState<PlinkoMode>('manual');
  const [betInput, setBetInput] = useState('10.00');
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [rows, setRows] = useState<PlinkoRows>(16);

  // Active balls count for UI locking
  const [activeBallsCount, setActiveBallsCount] = useState(0);
  const [bouncingBuckets, setBouncingBuckets] = useState<Record<number, number>>({});
  const [hoveredBucket, setHoveredBucket] = useState<number | null>(null);
  const [recentHits, setRecentHits] = useState<RecentHit[]>([]);

  // Auto mode controls
  const [autoBetsTotal, setAutoBetsTotal] = useState('15');
  const [stopOnProfit, setStopOnProfit] = useState('');
  const [stopOnLoss, setStopOnLoss] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoStatusLabel, setAutoStatusLabel] = useState<string | null>(null);

  // Session stats
  const [sessionStats, setSessionStats] = useState<SessionStats>(EMPTY_SESSION_STATS);

  // Canvas & simulation refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const activeBallsRef = useRef<ActiveBall[]>([]);
  const pegGlowMapRef = useRef<Map<string, number>>(new Map());
  const pegRingsRef = useRef<PegRing[]>([]);
  const lastPegSfxRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const riskRef = useRef(risk);
  riskRef.current = risk;
  const turboRef = useRef(turbo);
  turboRef.current = turbo;
  const displayBalanceRef = useRef(displayBalance);
  displayBalanceRef.current = displayBalance;

  const autoRunningRef = useRef(false);
  const autoRunIdRef = useRef(0);
  const autoTimerRef = useRef<number | null>(null);
  const autoNetProfitRef = useRef(0);
  const autoProfitLimitRef = useRef(0);
  const autoLossLimitRef = useRef(0);

  const multipliers = useMemo(() => PLINKO_MULTIPLIERS[risk][rows], [risk, rows]);

  const stopAuto = useCallback((reason?: string) => {
    autoRunIdRef.current += 1;
    autoRunningRef.current = false;
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    setAutoRunning(false);
    setAutoStatusLabel(reason ?? null);
  }, []);

  const settleSingleBall = useCallback(
    (ball: ActiveBall) => {
      if (ball.settled) return;
      ball.settled = true;

      const payout = roundINR(ball.betAmount * ball.multiplier);
      const profit = roundINR(payout - ball.betAmount);

      settleBet({
        game: 'plinko',
        betAmount: ball.betAmount,
        multiplier: ball.multiplier,
        payout,
        profit,
        meta: {
          rows: ball.rows,
          risk: ball.risk,
          bucket: ball.bucketIndex,
        },
      });

      setSessionStats((prev) => ({
        wagered: roundINR(prev.wagered + ball.betAmount),
        profit: roundINR(prev.profit + profit),
        wins: prev.wins + (ball.multiplier >= 1 ? 1 : 0),
        losses: prev.losses + (ball.multiplier < 1 ? 1 : 0),
      }));

      setRecentHits((prev) =>
        [
          {
            id: ball.id,
            multiplier: ball.multiplier,
            payout,
            betAmount: ball.betAmount,
          },
          ...prev,
        ].slice(0, 7),
      );

      // Bucket bounce trigger
      setBouncingBuckets((prev) => ({ ...prev, [ball.bucketIndex]: Date.now() }));
      window.setTimeout(() => {
        setBouncingBuckets((prev) => {
          const next = { ...prev };
          if (next[ball.bucketIndex] && Date.now() - next[ball.bucketIndex] >= 230) {
            delete next[ball.bucketIndex];
          }
          return next;
        });
      }, 250);

      if (ball.multiplier >= 10) {
        sfx.winBig();
      } else if (ball.multiplier >= 1) {
        sfx.winSmall();
      }

      if (autoRunningRef.current) {
        autoNetProfitRef.current = roundINR(autoNetProfitRef.current + profit);
        if (
          autoProfitLimitRef.current > 0 &&
          autoNetProfitRef.current >= autoProfitLimitRef.current
        ) {
          stopAuto(`Stopped: Profit target (${formatINR(autoProfitLimitRef.current)}) reached`);
          showToast(`Plinko Auto reached profit target`, 'win');
        } else if (
          autoLossLimitRef.current > 0 &&
          autoNetProfitRef.current <= -autoLossLimitRef.current
        ) {
          stopAuto(`Stopped: Loss limit (${formatINR(autoLossLimitRef.current)}) reached`);
          showToast(`Plinko Auto reached loss limit`, 'info');
        }
      }
    },
    [settleBet, showToast, stopAuto],
  );

  // Settle any in-flight balls if user navigates away so no reservation leaks
  useEffect(() => {
    return () => {
      autoRunIdRef.current += 1;
      autoRunningRef.current = false;
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      for (const ball of activeBallsRef.current) {
        if (!ball.settled) {
          ball.settled = true;
          const payout = roundINR(ball.betAmount * ball.multiplier);
          settleBet({
            game: 'plinko',
            betAmount: ball.betAmount,
            multiplier: ball.multiplier,
            payout,
            profit: roundINR(payout - ball.betAmount),
            meta: {
              rows: ball.rows,
              risk: ball.risk,
              bucket: ball.bucketIndex,
            },
          });
        }
      }
      activeBallsRef.current = [];
    };
  }, [settleBet]);

  // Compute responsive geometry for a given canvas CSS width/height & row count
  const getPyramidMetrics = useCallback((width: number, height: number, rowCount: PlinkoRows) => {
    const topPad = Math.max(18, height * 0.08);
    const bottomPad = Math.max(14, height * 0.06);
    const usableH = height - topPad - bottomPad;
    const rowStepY = usableH / rowCount;

    // Max bottom pegs = rowCount + 2; ensure comfortable horizontal margins
    const maxCols = rowCount + 2;
    const sidePad = Math.max(16, width * 0.05);
    const usableW = width - sidePad * 2;
    const spacingX = Math.min(usableW / (maxCols - 1), rowStepY * 1.18);
    const pegRadius = Math.max(2.6, Math.min(4.8, spacingX * 0.135));
    const ballRadius = Math.max(4.5, Math.min(8.2, spacingX * 0.25));

    return {
      centerX: width / 2,
      topY: topPad,
      rowStepY,
      spacingX,
      pegRadius,
      ballRadius,
      bottomWidth: (rowCount + 1) * spacingX,
    };
  }, []);

  const dropBall = useCallback(
    (explicitBet?: number): boolean => {
      if (isInDebt) return false;
      const parsed = roundINR(Number(betInput));
      const inputBet = Number.isFinite(parsed) && parsed >= MIN_BET ? parsed : MIN_BET;
      const bet = explicitBet ?? inputBet;
      if (explicitBet === undefined) {
        setBetInput(bet.toFixed(2));
      }

      if (displayBalanceRef.current < MIN_BET || bet > displayBalanceRef.current || !reserveBet(bet)) {
        sfx.error();
        if (!autoRunningRef.current) {
          showToast('Insufficient balance for this drop.', 'error');
        }
        return false;
      }

      const currentRows = rowsRef.current;
      const currentRisk = riskRef.current;
      const { directions, bucketIndex } = generatePlinkoPath(currentRows);
      const mult = PLINKO_MULTIPLIERS[currentRisk][currentRows][bucketIndex];

      const stepMs = turboRef.current ? 46 : 98;

      const ball: ActiveBall = {
        id: `ball_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        betAmount: bet,
        rows: currentRows,
        risk: currentRisk,
        directions,
        bucketIndex,
        multiplier: mult,
        stepIndex: -1,
        stepProgress: 0,
        stepDurationMs: stepMs,
        bounceOffset: (Math.random() - 0.5) * 0.16,
        trail: [],
        settled: false,
      };

      activeBallsRef.current.push(ball);
      setActiveBallsCount(activeBallsRef.current.length);
      return true;
    },
    [betInput, isInDebt, reserveBet, showToast],
  );

  // Keyboard shortcut: Space to drop ball in manual mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (mode !== 'manual' || isInDebt) return;
      e.preventDefault();
      dropBall();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dropBall, isInDebt, mode]);

  // 60fps Canvas loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderFrame = (timestamp: number) => {
      const dt = lastFrameTimeRef.current
        ? Math.min(48, timestamp - lastFrameTimeRef.current)
        : 16.67;
      lastFrameTimeRef.current = timestamp;

      const rect = canvas.getBoundingClientRect();
      const cssWidth = Math.max(260, rect.width);
      const cssHeight = Math.max(220, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const targetW = Math.round(cssWidth * dpr);
      const targetH = Math.round(cssHeight * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafRef.current = requestAnimationFrame(renderFrame);
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const currentRows = rowsRef.current;
      const m = getPyramidMetrics(cssWidth, cssHeight, currentRows);

      // Subtle radial glow behind pyramid
      const bgGrad = ctx.createRadialGradient(
        m.centerX,
        cssHeight * 0.45,
        12,
        m.centerX,
        cssHeight * 0.45,
        cssWidth * 0.48,
      );
      bgGrad.addColorStop(0, 'rgba(212, 175, 55, 0.055)');
      bgGrad.addColorStop(1, 'rgba(8, 8, 8, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      // Decay peg glows
      pegGlowMapRef.current.forEach((val, key) => {
        const next = val - dt / 280;
        if (next <= 0) {
          pegGlowMapRef.current.delete(key);
        } else {
          pegGlowMapRef.current.set(key, next);
        }
      });

      // Draw expanding peg hit rings
      const nextRings: PegRing[] = [];
      for (const ring of pegRingsRef.current) {
        ring.progress += dt / 320;
        if (ring.progress < 1) {
          nextRings.push(ring);
          const count = ring.row + 3;
          const startX = m.centerX - ((count - 1) * m.spacingX) / 2;
          const px = startX + ring.col * m.spacingX;
          const py = m.topY + ring.row * m.rowStepY;
          const r = m.pegRadius + ring.progress * m.pegRadius * 2.5;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(245, 230, 168, ${(1 - ring.progress) * 0.65})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      pegRingsRef.current = nextRings;

      // Draw pegs (Row r has r+3 pegs)
      for (let r = 0; r < currentRows; r++) {
        const count = r + 3;
        const startX = m.centerX - ((count - 1) * m.spacingX) / 2;
        const py = m.topY + r * m.rowStepY;
        for (let c = 0; c < count; c++) {
          const px = startX + c * m.spacingX;
          const glow = pegGlowMapRef.current.get(`${r}-${c}`) ?? 0;

          if (glow > 0) {
            ctx.beginPath();
            ctx.arc(px, py, m.pegRadius * 1.9, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(212, 175, 55, ${glow * 0.35})`;
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(px, py, m.pegRadius, 0, Math.PI * 2);
          ctx.fillStyle = glow > 0.15 ? '#FFF3C4' : '#E5E5E5';
          ctx.fill();
        }
      }

      // Advance & draw active balls
      const survivingBalls: ActiveBall[] = [];
      let countChanged = false;

      for (const ball of activeBallsRef.current) {
        const stepMs = turboRef.current ? 46 : ball.stepDurationMs;
        ball.stepProgress += dt / stepMs;

        while (ball.stepProgress >= 1 && !ball.settled) {
          ball.stepProgress -= 1;
          ball.stepIndex += 1;

          // Peg hit occurred at row = ball.stepIndex (0 .. rows - 1)
          if (ball.stepIndex >= 0 && ball.stepIndex < ball.rows) {
            let rightsSoFar = 0;
            for (let k = 0; k < ball.stepIndex; k++) {
              if (ball.directions[k] === 1) rightsSoFar += 1;
            }
            // In row r (r+3 pegs), center peg is index 1 + rightsSoFar
            const hitCol = 1 + rightsSoFar;
            pegGlowMapRef.current.set(`${ball.stepIndex}-${hitCol}`, 1);
            pegRingsRef.current.push({ row: ball.stepIndex, col: hitCol, progress: 0 });

            const now = performance.now();
            if (now - lastPegSfxRef.current >= 45) {
              lastPegSfxRef.current = now;
              sfx.plinkoPeg();
            }
          }

          if (ball.stepIndex >= ball.rows) {
            settleSingleBall(ball);
            countChanged = true;
            break;
          }
        }

        if (ball.settled) continue;

        // Compute current (x, y) along smooth parabolic bounce arc
        let bx = m.centerX;
        let by = m.topY;

        if (ball.stepIndex < 0) {
          // Initial drop from top funnel to row 0 center peg
          const t = Math.max(0, Math.min(1, ball.stepProgress));
          const easeY = t * t;
          bx = m.centerX;
          by = m.topY - m.rowStepY * 0.72 * (1 - easeY) - m.ballRadius * 0.4;
        } else {
          // From row `s` to row `s + 1` (or bucket floor when s === rows - 1)
          const s = ball.stepIndex;
          const t = Math.max(0, Math.min(1, ball.stepProgress));

          let netStepsBefore = 0;
          for (let k = 0; k < s; k++) {
            netStepsBefore += ball.directions[k];
          }
          const dir = ball.directions[s];
          const startX = m.centerX + netStepsBefore * (m.spacingX * 0.5);
          const endX = startX + dir * (m.spacingX * 0.5);
          const startY = m.topY + s * m.rowStepY - m.pegRadius - m.ballRadius * 0.55;
          const endY = m.topY + (s + 1) * m.rowStepY - m.pegRadius - m.ballRadius * 0.55;

          // Smooth ease-out X with slight parabolic bounce arc on Y
          const xEase = 1 - Math.pow(1 - t, 1.35);
          const arcLift = Math.sin(t * Math.PI) * (m.rowStepY * 0.26);
          const wobble = Math.sin(t * Math.PI) * ball.bounceOffset * m.spacingX;

          bx = startX + (endX - startX) * xEase + wobble;
          by = startY + (endY - startY) * (t * t * 0.65 + t * 0.35) - arcLift;
        }

        ball.trail.push({ x: bx, y: by });
        if (ball.trail.length > 8) {
          ball.trail.shift();
        }

        // Draw tapering gold comet trail
        for (let i = 0; i < ball.trail.length - 1; i++) {
          const pt = ball.trail[i];
          const alpha = ((i + 1) / ball.trail.length) * 0.35;
          const r = m.ballRadius * ((i + 1) / ball.trail.length) * 0.85;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(212, 175, 55, ${alpha})`;
          ctx.fill();
        }

        // Draw glowing champagne-gold ball
        const ballGrad = ctx.createRadialGradient(
          bx - m.ballRadius * 0.3,
          by - m.ballRadius * 0.3,
          m.ballRadius * 0.15,
          bx,
          by,
          m.ballRadius,
        );
        ballGrad.addColorStop(0, '#FFF7D6');
        ballGrad.addColorStop(0.55, '#D4AF37');
        ballGrad.addColorStop(1, '#9A6B06');

        ctx.beginPath();
        ctx.arc(bx, by, m.ballRadius, 0, Math.PI * 2);
        ctx.fillStyle = ballGrad;
        ctx.shadowColor = 'rgba(212, 175, 55, 0.55)';
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.shadowBlur = 0;

        survivingBalls.push(ball);
      }

      activeBallsRef.current = survivingBalls;
      if (countChanged) {
        setActiveBallsCount(survivingBalls.length);
      }

      ctx.restore();
      rafRef.current = requestAnimationFrame(renderFrame);
    };

    rafRef.current = requestAnimationFrame(renderFrame);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [getPyramidMetrics, settleSingleBall]);

  // Auto mode runner
  const startAuto = () => {
    if (autoRunning || isInDebt) return;

    const parsed = roundINR(Number(betInput));
    const bet = Number.isFinite(parsed) && parsed >= MIN_BET ? parsed : MIN_BET;
    if (bet > displayBalance || displayBalance < MIN_BET) {
      sfx.error();
      showToast('Insufficient balance to start Auto-Bet.', 'error');
      return;
    }

    setBetInput(bet.toFixed(2));
    const runId = autoRunIdRef.current + 1;
    autoRunIdRef.current = runId;
    autoRunningRef.current = true;
    autoNetProfitRef.current = 0;
    autoProfitLimitRef.current = roundINR(Number(stopOnProfit));
    autoLossLimitRef.current = roundINR(Number(stopOnLoss));
    setAutoRunning(true);

    const maxDrops = Math.max(0, Math.floor(Number(autoBetsTotal) || 0));
    let dropsDone = 0;

    const tick = () => {
      if (autoRunIdRef.current !== runId || !autoRunningRef.current) return;

      if (maxDrops > 0 && dropsDone >= maxDrops) {
        stopAuto(`Completed ${dropsDone} drops`);
        showToast(`Plinko Auto finished (${dropsDone} balls)`, 'gold');
        return;
      }

      if (bet > displayBalanceRef.current || displayBalanceRef.current < MIN_BET) {
        sfx.error();
        stopAuto('Stopped: Insufficient balance');
        showToast('Plinko Auto stopped: Insufficient balance', 'error');
        return;
      }

      if (!dropBall(bet)) {
        stopAuto('Stopped: Unable to drop ball');
        return;
      }

      dropsDone += 1;
      setAutoStatusLabel(
        maxDrops > 0 ? `Dropping ${dropsDone} / ${maxDrops}` : `Dropping #${dropsDone}`,
      );

      const interval = turboRef.current ? 140 : 320;
      autoTimerRef.current = window.setTimeout(tick, interval);
    };

    tick();
  };

  const lockBoardConfig = activeBallsCount > 0 || autoRunning || isInDebt;
  const parsedBet = roundINR(Number(betInput));
  const displayBetAmount = Number.isFinite(parsedBet) && parsedBet >= MIN_BET ? parsedBet : MIN_BET;
  const hasInsufficientBalance = displayBalance < MIN_BET || displayBalance < displayBetAmount;
  const previewBet = displayBetAmount;

  const controls = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* Manual / Auto Toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
          {(['manual', 'auto'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={autoRunning}
              onClick={() => {
                sfx.click();
                setMode(m);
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
          disabled={autoRunning || isInDebt}
        />

        {/* Difficulty / Risk */}
        <div>
          <span className="mb-1.5 block text-xs font-medium text-[#9A9A9A]">Risk</span>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#262626] bg-[#121212] p-1">
            {(['low', 'medium', 'high'] as const).map((level) => (
              <button
                key={level}
                type="button"
                disabled={lockBoardConfig}
                onClick={() => {
                  sfx.click();
                  setRisk(level);
                }}
                className={`h-9 rounded-lg text-xs font-bold capitalize transition-colors ${
                  risk === level
                    ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                    : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
                } disabled:opacity-45`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>

        {/* Rows Selector (8..16) */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor="plinko-rows" className="font-medium text-[#9A9A9A]">
              Rows
            </label>
            <span className="tabular-nums rounded-md border border-[#262626] bg-[#1F1F1F] px-2 py-0.5 text-[11px] font-bold text-[#F5E6A8]">
              {rows} Rows
            </span>
          </div>
          <select
            id="plinko-rows"
            disabled={lockBoardConfig}
            value={rows}
            onChange={(e) => {
              sfx.click();
              setRows(Number(e.target.value) as PlinkoRows);
              setHoveredBucket(null);
            }}
            className="h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm font-semibold text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none disabled:opacity-45"
          >
            {PLINKO_ROWS_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r} Rows
              </option>
            ))}
          </select>
        </div>

        {/* Auto Mode Controls */}
        {mode === 'auto' && (
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-[#9A9A9A]">
                <label htmlFor="plinko-auto-count">Number of Bets</label>
                <span>0 = ∞</span>
              </div>
              <input
                id="plinko-auto-count"
                type="number"
                min={0}
                disabled={autoRunning}
                value={autoBetsTotal}
                onChange={(e) => setAutoBetsTotal(e.target.value)}
                className="tabular-nums h-10 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none disabled:opacity-45"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="plinko-stop-profit"
                  className="mb-1 block text-[11px] text-[#9A9A9A]"
                >
                  Stop on Profit (₹)
                </label>
                <input
                  id="plinko-stop-profit"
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
                <label
                  htmlFor="plinko-stop-loss"
                  className="mb-1 block text-[11px] text-[#9A9A9A]"
                >
                  Stop on Loss (₹)
                </label>
                <input
                  id="plinko-stop-loss"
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

      {/* Primary Action CTA */}
      <div className="space-y-2 pt-2">
        {mode === 'manual' ? (
          <button
            type="button"
            disabled={isInDebt || hasInsufficientBalance}
            onClick={() => dropBall()}
            className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            <span>
              {hasInsufficientBalance ? 'Insufficient Balance' : `Bet ${formatINR(previewBet)}`}
            </span>
          </button>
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
            disabled={isInDebt || hasInsufficientBalance}
            onClick={startAuto}
            className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>{hasInsufficientBalance ? 'Insufficient Balance' : 'Start Auto'}</span>
          </button>
        )}

        {activeBallsCount > 0 && (
          <p className="tabular-nums text-center text-[11px] font-medium text-[#D4AF37]">
            {activeBallsCount} {activeBallsCount === 1 ? 'ball' : 'balls'} in flight
          </p>
        )}
        {autoStatusLabel && mode === 'auto' && (
          <p className="text-center text-[11px] font-medium text-[#9A9A9A]">{autoStatusLabel}</p>
        )}
      </div>
    </div>
  );

  const hoveredMult = hoveredBucket !== null ? multipliers[hoveredBucket] : null;
  const hoveredChance =
    hoveredBucket !== null ? getPlinkoWinChancePercent(rows, hoveredBucket) : null;
  const hoveredProfit =
    hoveredMult !== null ? roundINR(previewBet * hoveredMult - previewBet) : null;

  const stage = (
    <div className="relative flex min-w-0 flex-1 flex-col justify-between gap-3">
      {/* Main Canvas + Right Recent Hits Rail */}
      <div className="relative flex min-w-0 flex-1 items-stretch gap-2 sm:gap-3">
        <div
          ref={stageBoxRef}
          className="relative flex min-w-0 flex-1 flex-col items-center justify-between"
        >
          {/* Hovered / Tapped Bucket Info Tooltip */}
          {hoveredBucket !== null && hoveredMult !== null && hoveredChance !== null && hoveredProfit !== null && (
            <div className="pointer-events-none absolute top-1 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 rounded-xl border border-[#D4AF37]/40 bg-[#121212]/95 px-3.5 py-2 text-xs shadow-xl backdrop-blur-md">
              <div>
                <span className="text-[#9A9A9A]">Win Chance: </span>
                <strong className="tabular-nums text-[#F5E6A8]">
                  {hoveredChance < 0.01 ? hoveredChance.toFixed(4) : hoveredChance.toFixed(2)}%
                </strong>
              </div>
              <div className="h-3.5 w-px bg-[#262626]" />
              <div>
                <span className="text-[#9A9A9A]">Profit on Win: </span>
                <strong
                  className={`tabular-nums ${
                    hoveredProfit >= 0 ? 'text-[#00E701]' : 'text-[#EF4444]'
                  }`}
                >
                  {hoveredProfit >= 0
                    ? `+${formatINR(hoveredProfit)}`
                    : formatINR(hoveredProfit)}
                </strong>
              </div>
            </div>
          )}

          {/* High-DPI Canvas Pyramid */}
          <div className="relative aspect-[4/3] max-h-[430px] w-full min-w-0">
            <canvas ref={canvasRef} className="h-full w-full" />
          </div>

          {/* Bottom Multiplier Buckets */}
          <div
            className="mx-auto flex w-full max-w-[98%] items-center justify-center gap-0.5 sm:max-w-[94%] sm:gap-1"
            onMouseLeave={() => setHoveredBucket(null)}
          >
            {multipliers.map((mult, idx) => {
              const isOuter = idx === 0 || idx === multipliers.length - 1;
              const isBouncing = Boolean(bouncingBuckets[idx]);
              const tierClass = getBucketTier(mult, isOuter);
              const sizeClass =
                rows >= 15
                  ? 'text-[8.5px] sm:text-[10px]'
                  : 'text-[9.5px] sm:text-[11px]';
              return (
                <button
                  key={`${rows}-${risk}-${idx}`}
                  type="button"
                  onMouseEnter={() => setHoveredBucket(idx)}
                  onFocus={() => setHoveredBucket(idx)}
                  onClick={() => setHoveredBucket((prev) => (prev === idx ? null : idx))}
                  className={`tabular-nums flex h-8 min-w-0 flex-1 items-center justify-center rounded-md border px-0 font-extrabold tracking-tight transition-transform duration-150 sm:h-9 sm:rounded-lg ${sizeClass} ${tierClass} ${
                    isBouncing ? 'translate-y-1.5 brightness-125' : ''
                  }`}
                >
                  <span>{mult}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right-Side Vertical Recent Hits Rail */}
        <div
          aria-label="Recent Plinko hits"
          className="hidden w-16 shrink-0 flex-col gap-1.5 self-center sm:flex"
        >
          {recentHits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#262626] px-2 py-4 text-center text-[10px] text-[#9A9A9A]/60">
              Hits
            </div>
          ) : (
            recentHits.map((hit) => {
              const isBig = hit.multiplier >= 10;
              const isWin = hit.multiplier >= 1;
              return (
                <div
                  key={hit.id}
                  className={`animate-sikka-pop tabular-nums flex h-9 items-center justify-center rounded-lg border px-1.5 text-xs font-extrabold ${
                    isBig
                      ? 'border-[#EF4444]/60 bg-[#3B0D0D] text-[#F5E6A8]'
                      : isWin
                        ? 'border-[#D4AF37]/50 bg-[#251E0C] text-[#F5E6A8]'
                        : 'border-[#262626] bg-[#171717] text-[#9A9A9A]'
                  }`}
                >
                  {formatPlinkoMultiplier(hit.multiplier)}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Mobile Compact Recent Hits Strip */}
      {recentHits.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:hidden">
          {recentHits.map((hit) => (
            <span
              key={hit.id}
              className={`tabular-nums shrink-0 rounded-md border px-2 py-1 text-[11px] font-bold ${
                hit.multiplier >= 10
                  ? 'border-[#EF4444]/60 bg-[#3B0D0D] text-[#F5E6A8]'
                  : hit.multiplier >= 1
                    ? 'border-[#D4AF37]/50 bg-[#251E0C] text-[#F5E6A8]'
                    : 'border-[#262626] bg-[#171717] text-[#9A9A9A]'
              }`}
            >
              {formatPlinkoMultiplier(hit.multiplier)}
            </span>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <GameStageLayout
      title="Plinko"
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
