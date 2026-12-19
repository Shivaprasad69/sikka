import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, CopyPlus, Hand, Shield } from 'lucide-react';
import { BetAmountControl } from '../components/BetAmountControl';
import {
  EMPTY_SESSION_STATS,
  GameStageLayout,
  type SessionStats,
} from '../components/GameStageLayout';
import { CardBackArt, PlayingCard } from '../components/PlayingCard';
import { useToast } from '../components/Toast';
import { useWallet } from '../context/WalletContext';
import { useTurboMode } from '../hooks/useTurboMode';
import {
  canDoubleHand,
  canSplitHands,
  createShoe,
  evaluateHand,
  resolveHandAgainstDealer,
  SHOE_RESHUFFLE_THRESHOLD,
  type HandOutcome,
  type PlayerHandState,
  type PlayingCardData,
} from '../lib/blackjackEngine';
import { formatINR, MIN_BET, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';

interface BlackjackViewProps {
  onBack: () => void;
  onOpenVault: () => void;
}

type TablePhase =
  | 'idle'
  | 'dealing'
  | 'insurance'
  | 'playerTurn'
  | 'dealerTurn'
  | 'settled';

function getOutcomeBadge(outcome: HandOutcome, payout: number): {
  label: string;
  classes: string;
} {
  if (outcome === 'blackjack') {
    return {
      label: `BLACKJACK +${formatINR(payout)}`,
      classes: 'border-[#00E701]/60 bg-[#052E05]/90 text-[#00E701]',
    };
  }
  if (outcome === 'win') {
    return {
      label: `WIN +${formatINR(payout)}`,
      classes: 'border-[#00E701]/50 bg-[#052E05]/90 text-[#00E701]',
    };
  }
  if (outcome === 'push') {
    return {
      label: 'PUSH',
      classes: 'border-[#D4AF37]/60 bg-[#251E0C]/90 text-[#F5E6A8]',
    };
  }
  if (outcome === 'bust') {
    return {
      label: 'BUST',
      classes: 'border-[#EF4444]/60 bg-[#3B0D0D]/90 text-[#FCA5A5]',
    };
  }
  return {
    label: 'LOSE',
    classes: 'border-[#EF4444]/60 bg-[#3B0D0D]/90 text-[#FCA5A5]',
  };
}

export function BlackjackView({ onBack, onOpenVault }: BlackjackViewProps) {
  const { displayBalance, isInDebt, reserveBet, releaseUnsettledBet, settleBet } = useWallet();
  const { showToast } = useToast();
  const { turbo, toggleTurbo } = useTurboMode();

  const [betInput, setBetInput] = useState('10.00');
  const [phase, setPhase] = useState<TablePhase>('idle');
  const [shoeCount, setShoeCount] = useState(312);

  const [dealerCards, setDealerCards] = useState<PlayingCardData[]>([]);
  const [holeRevealed, setHoleRevealed] = useState(false);
  const [playerHands, setPlayerHands] = useState<PlayerHandState[]>([]);
  const [activeHandIndex, setActiveHandIndex] = useState(0);

  const [insuranceCost, setInsuranceCost] = useState(0);
  const [insured, setInsured] = useState(false);
  const [tableNotice, setTableNotice] = useState<string | null>(null);
  const [sessionStats, setSessionStats] = useState<SessionStats>(EMPTY_SESSION_STATS);

  // Refs for async sequencing, unmount cleanup, and rapid state consistency
  const shoeRef = useRef<PlayingCardData[]>(createShoe());
  const phaseRef = useRef<TablePhase>(phase);
  phaseRef.current = phase;
  const turboRef = useRef(turbo);
  turboRef.current = turbo;
  const roundIdRef = useRef(0);
  const timeoutsRef = useRef<number[]>([]);

  const handsRef = useRef<PlayerHandState[]>(playerHands);
  handsRef.current = playerHands;
  const activeHandIdxRef = useRef(activeHandIndex);
  activeHandIdxRef.current = activeHandIndex;
  const dealerCardsRef = useRef<PlayingCardData[]>(dealerCards);
  dealerCardsRef.current = dealerCards;
  const roundWageredRef = useRef(0);
  const insuranceStakeRef = useRef(0);
  const insuredRef = useRef(false);
  const displayBalanceRef = useRef(displayBalance);
  displayBalanceRef.current = displayBalance;

  const clearPendingTimeouts = useCallback(() => {
    for (const id of timeoutsRef.current) {
      window.clearTimeout(id);
    }
    timeoutsRef.current = [];
  }, []);

  const scheduleDelay = useCallback((ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current = timeoutsRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timeoutsRef.current.push(id);
  }, []);

  const getCadence = useCallback(() => (turboRef.current ? 80 : 240), []);

  const drawCard = useCallback((): PlayingCardData => {
    if (shoeRef.current.length === 0) {
      shoeRef.current = createShoe();
    }
    const [card, ...rest] = shoeRef.current;
    shoeRef.current = rest;
    setShoeCount(rest.length);
    return card;
  }, []);

  // Unmount cleanup so active unsettled reservations never leak
  useEffect(() => {
    return () => {
      roundIdRef.current += 1;
      clearPendingTimeouts();
      if (
        phaseRef.current !== 'idle' &&
        phaseRef.current !== 'settled' &&
        roundWageredRef.current > 0
      ) {
        releaseUnsettledBet(roundWageredRef.current);
        roundWageredRef.current = 0;
      }
    };
  }, [clearPendingTimeouts, releaseUnsettledBet]);

  const finalizeRound = useCallback(
    (
      finalHands: PlayerHandState[],
      finalDealerCards: PlayingCardData[],
      options: { insurancePayout?: number; notice?: string } = {},
    ) => {
      const insurancePayout = roundINR(options.insurancePayout ?? 0);
      const resolvedHands = finalHands.map((h) => {
        if (h.outcome !== undefined && h.payout !== undefined) {
          return h;
        }
        const res = resolveHandAgainstDealer(h, finalDealerCards);
        return { ...h, outcome: res.outcome, payout: res.payout };
      });

      const handsPayout = resolvedHands.reduce((sum, h) => sum + (h.payout ?? 0), 0);
      const totalPayout = roundINR(handsPayout + insurancePayout);
      const totalWagered = roundINR(roundWageredRef.current);
      const totalProfit = roundINR(totalPayout - totalWagered);
      const dealerEval = evaluateHand(finalDealerCards, { isSplit: false, collapsed: true });

      const summaryOutcome =
        resolvedHands.length > 1
          ? totalProfit > 0
            ? 'split_win'
            : totalProfit < 0
              ? 'split_lose'
              : 'split_push'
          : (resolvedHands[0]?.outcome ?? 'lose');

      setPlayerHands(resolvedHands);
      handsRef.current = resolvedHands;
      setPhase('settled');
      roundWageredRef.current = 0;

      if (options.notice) {
        setTableNotice(options.notice);
      }

      settleBet({
        game: 'blackjack',
        betAmount: totalWagered,
        multiplier: totalWagered > 0 ? roundINR(totalPayout / totalWagered) : 0,
        payout: totalPayout,
        profit: totalProfit,
        meta: {
          hands: resolvedHands.length,
          dealerScore: dealerEval.total,
          outcome: summaryOutcome,
          insured: insuredRef.current,
        },
      });

      setSessionStats((prev) => ({
        wagered: roundINR(prev.wagered + totalWagered),
        profit: roundINR(prev.profit + totalProfit),
        wins: prev.wins + (totalProfit > 0 ? 1 : 0),
        losses: prev.losses + (totalProfit < 0 ? 1 : 0),
      }));

      const hasNaturalBJ = resolvedHands.some((h) => h.outcome === 'blackjack');
      const allBusted = resolvedHands.every((h) => h.outcome === 'bust');
      if (hasNaturalBJ || (totalWagered > 0 && totalPayout / totalWagered >= 2.5)) {
        sfx.winBig();
      } else if (totalProfit > 0) {
        sfx.winSmall();
      } else if (totalProfit === 0) {
        sfx.click();
      } else if (!allBusted) {
        sfx.error();
      }
    },
    [settleBet],
  );

  const runDealerTurn = useCallback(
    (currentRoundId: number, currentHands: PlayerHandState[], initialDealer: PlayingCardData[]) => {
      if (roundIdRef.current !== currentRoundId) return;
      setPhase('dealerTurn');

      const allBusted = currentHands.every((h) =>
        evaluateHand(h.cards, { isSplit: h.isSplit, collapsed: true }).isBust,
      );

      setHoleRevealed(true);
      sfx.cardFlip();

      if (allBusted) {
        scheduleDelay(getCadence(), () => {
          if (roundIdRef.current !== currentRoundId) return;
          finalizeRound(currentHands, initialDealer);
        });
        return;
      }

      const stepDealerDraw = (cardsSoFar: PlayingCardData[]) => {
        if (roundIdRef.current !== currentRoundId) return;
        const evalDealer = evaluateHand(cardsSoFar, { isSplit: false, collapsed: true });
        // S17: Dealer stands on all 17s (including Soft 17)
        if (evalDealer.total >= 17) {
          finalizeRound(currentHands, cardsSoFar);
          return;
        }

        scheduleDelay(getCadence(), () => {
          if (roundIdRef.current !== currentRoundId) return;
          const nextCard = drawCard();
          const updatedDealer = [...cardsSoFar, nextCard];
          dealerCardsRef.current = updatedDealer;
          setDealerCards(updatedDealer);
          sfx.cardDeal();
          stepDealerDraw(updatedDealer);
        });
      };

      scheduleDelay(getCadence(), () => stepDealerDraw(initialDealer));
    },
    [drawCard, finalizeRound, getCadence, scheduleDelay],
  );

  const advanceToNextHandOrDealer = useCallback(
    (currentRoundId: number, updatedHands: PlayerHandState[], currentIdx: number) => {
      if (roundIdRef.current !== currentRoundId) return;

      // Find next hand that isn't stood/busted
      let nextIdx = currentIdx + 1;
      while (nextIdx < updatedHands.length) {
        const h = updatedHands[nextIdx];
        const ev = evaluateHand(h.cards, { isSplit: h.isSplit, collapsed: true });
        if (!h.stood && !ev.isBust && ev.total < 21) {
          break;
        }
        nextIdx += 1;
      }

      if (nextIdx < updatedHands.length) {
        activeHandIdxRef.current = nextIdx;
        setActiveHandIndex(nextIdx);
        setPhase('playerTurn');
      } else {
        runDealerTurn(currentRoundId, updatedHands, dealerCardsRef.current);
      }
    },
    [runDealerTurn],
  );

  const evaluateInitialDeal = useCallback(
    (currentRoundId: number, hand: PlayerHandState, dCards: PlayingCardData[]) => {
      if (roundIdRef.current !== currentRoundId) return;
      const pEval = evaluateHand(hand.cards, { isSplit: false });
      const dEval = evaluateHand(dCards, { isSplit: false, collapsed: true });
      const upcard = dCards[0];

      // 1. Player has Natural Blackjack -> peek hole card immediately
      if (pEval.isBlackjack) {
        setHoleRevealed(true);
        sfx.cardFlip();
        scheduleDelay(getCadence(), () => {
          if (roundIdRef.current !== currentRoundId) return;
          finalizeRound([hand], dCards);
        });
        return;
      }

      // 2. Dealer shows Ace & player doesn't have BJ -> offer 2:1 Insurance if affordable
      const insCost = roundINR(hand.bet / 2);
      if (upcard.rank === 'A' && displayBalanceRef.current >= insCost && insCost >= MIN_BET) {
        setInsuranceCost(insCost);
        setPhase('insurance');
        return;
      }

      // 3. Dealer peek (Ace when player couldn't afford insurance, or 10-value upcard)
      if ((upcard.rank === 'A' || [10].includes(evaluateHand([upcard]).total)) && dEval.isBlackjack) {
        setHoleRevealed(true);
        sfx.cardFlip();
        scheduleDelay(getCadence(), () => {
          if (roundIdRef.current !== currentRoundId) return;
          finalizeRound([hand], dCards, { notice: 'Dealer Blackjack' });
        });
        return;
      }

      setPhase('playerTurn');
    },
    [finalizeRound, getCadence, scheduleDelay],
  );

  const startNewRound = useCallback(() => {
    if (isInDebt) return;
    if (phaseRef.current !== 'idle' && phaseRef.current !== 'settled') return;

    const parsed = roundINR(Number(betInput));
    const bet = Number.isFinite(parsed) && parsed >= MIN_BET ? parsed : MIN_BET;
    setBetInput(bet.toFixed(2));

    if (displayBalanceRef.current < MIN_BET || bet > displayBalanceRef.current || !reserveBet(bet)) {
      sfx.error();
      showToast('Insufficient balance for this hand.', 'error');
      return;
    }

    clearPendingTimeouts();
    const currentRoundId = roundIdRef.current + 1;
    roundIdRef.current = currentRoundId;

    // Reshuffle shoe between rounds when < 60 cards remain
    if (shoeRef.current.length < SHOE_RESHUFFLE_THRESHOLD) {
      shoeRef.current = createShoe();
      setShoeCount(shoeRef.current.length);
      showToast('Shoe Reshuffled (6 Decks)', 'gold');
    }

    roundWageredRef.current = bet;
    insuranceStakeRef.current = 0;
    insuredRef.current = false;
    setInsured(false);
    setInsuranceCost(0);
    setTableNotice(null);
    setHoleRevealed(false);
    setActiveHandIndex(0);
    activeHandIdxRef.current = 0;
    setPhase('dealing');

    const pCard1 = drawCard();
    const dCard1 = drawCard();
    const pCard2 = drawCard();
    const dCard2 = drawCard();

    const baseHand: PlayerHandState = {
      id: `hand_${currentRoundId}_0`,
      cards: [pCard1],
      bet,
      isSplit: false,
      doubled: false,
      stood: false,
    };

    const cadence = getCadence();

    // Staggered 4-card deal: P1 -> D1 -> P2 -> D2 (hole)
    setPlayerHands([baseHand]);
    handsRef.current = [baseHand];
    setDealerCards([]);
    dealerCardsRef.current = [];
    sfx.cardDeal();

    scheduleDelay(cadence, () => {
      if (roundIdRef.current !== currentRoundId) return;
      const d1 = [dCard1];
      setDealerCards(d1);
      dealerCardsRef.current = d1;
      sfx.cardDeal();
    });

    scheduleDelay(cadence * 2, () => {
      if (roundIdRef.current !== currentRoundId) return;
      const pBoth: PlayerHandState = { ...baseHand, cards: [pCard1, pCard2] };
      setPlayerHands([pBoth]);
      handsRef.current = [pBoth];
      sfx.cardDeal();
    });

    scheduleDelay(cadence * 3, () => {
      if (roundIdRef.current !== currentRoundId) return;
      const dBoth = [dCard1, dCard2];
      setDealerCards(dBoth);
      dealerCardsRef.current = dBoth;
      sfx.cardDeal();

      const fullInitialHand: PlayerHandState = { ...baseHand, cards: [pCard1, pCard2] };
      scheduleDelay(cadence, () => {
        evaluateInitialDeal(currentRoundId, fullInitialHand, dBoth);
      });
    });
  }, [
    betInput,
    clearPendingTimeouts,
    drawCard,
    evaluateInitialDeal,
    getCadence,
    isInDebt,
    reserveBet,
    scheduleDelay,
    showToast,
  ]);

  const handleInsuranceDecision = (accept: boolean) => {
    if (phaseRef.current !== 'insurance') return;
    const currentRoundId = roundIdRef.current;
    const dCards = dealerCardsRef.current;
    const currentHands = handsRef.current;
    const dEval = evaluateHand(dCards, { isSplit: false, collapsed: true });

    if (accept) {
      if (!reserveBet(insuranceCost)) {
        sfx.error();
        showToast('Insufficient balance for Insurance.', 'error');
        return;
      }
      roundWageredRef.current = roundINR(roundWageredRef.current + insuranceCost);
      insuranceStakeRef.current = insuranceCost;
      insuredRef.current = true;
      setInsured(true);

      if (dEval.isBlackjack) {
        setHoleRevealed(true);
        sfx.cardFlip();
        const insPayout = roundINR(insuranceCost * 3);
        scheduleDelay(getCadence(), () => {
          if (roundIdRef.current !== currentRoundId) return;
          finalizeRound(currentHands, dCards, {
            insurancePayout: insPayout,
            notice: `Insurance Paid +${formatINR(insPayout)}`,
          });
        });
        return;
      }

      setTableNotice('No Dealer Blackjack');
      setPhase('playerTurn');
      return;
    }

    // Declined insurance
    sfx.click();
    if (dEval.isBlackjack) {
      setHoleRevealed(true);
      sfx.cardFlip();
      scheduleDelay(getCadence(), () => {
        if (roundIdRef.current !== currentRoundId) return;
        finalizeRound(currentHands, dCards, { notice: 'Dealer Blackjack' });
      });
      return;
    }

    setTableNotice('No Dealer Blackjack');
    setPhase('playerTurn');
  };

  const handleHit = useCallback(() => {
    if (phaseRef.current !== 'playerTurn') return;
    const currentRoundId = roundIdRef.current;
    const idx = activeHandIdxRef.current;
    const hands = [...handsRef.current];
    const target = hands[idx];
    if (!target || target.stood) return;

    const newCard = drawCard();
    sfx.cardDeal();

    const nextCards = [...target.cards, newCard];
    const ev = evaluateHand(nextCards, { isSplit: target.isSplit, collapsed: true });

    const updatedHand: PlayerHandState = {
      ...target,
      cards: nextCards,
      stood: ev.isBust || ev.total === 21,
      outcome: ev.isBust ? 'bust' : undefined,
      payout: ev.isBust ? 0 : undefined,
    };

    hands[idx] = updatedHand;
    handsRef.current = hands;
    setPlayerHands(hands);

    if (ev.isBust) {
      sfx.error();
      scheduleDelay(getCadence(), () => advanceToNextHandOrDealer(currentRoundId, hands, idx));
    } else if (ev.total === 21) {
      scheduleDelay(getCadence(), () => advanceToNextHandOrDealer(currentRoundId, hands, idx));
    }
  }, [advanceToNextHandOrDealer, drawCard, getCadence, scheduleDelay]);

  const handleStand = useCallback(() => {
    if (phaseRef.current !== 'playerTurn') return;
    sfx.click();
    const currentRoundId = roundIdRef.current;
    const idx = activeHandIdxRef.current;
    const hands = [...handsRef.current];
    const target = hands[idx];
    if (!target || target.stood) return;

    hands[idx] = { ...target, stood: true };
    handsRef.current = hands;
    setPlayerHands(hands);
    advanceToNextHandOrDealer(currentRoundId, hands, idx);
  }, [advanceToNextHandOrDealer]);

  const handleDouble = useCallback(() => {
    if (phaseRef.current !== 'playerTurn') return;
    const currentRoundId = roundIdRef.current;
    const idx = activeHandIdxRef.current;
    const hands = [...handsRef.current];
    const target = hands[idx];
    if (!canDoubleHand(target, displayBalanceRef.current)) {
      sfx.error();
      return;
    }

    if (!reserveBet(target.bet)) {
      sfx.error();
      showToast('Insufficient balance to Double Down.', 'error');
      return;
    }

    roundWageredRef.current = roundINR(roundWageredRef.current + target.bet);
    const newCard = drawCard();
    sfx.cardDeal();

    const nextCards = [...target.cards, newCard];
    const ev = evaluateHand(nextCards, { isSplit: target.isSplit, collapsed: true });

    hands[idx] = {
      ...target,
      cards: nextCards,
      bet: roundINR(target.bet * 2),
      doubled: true,
      stood: true,
      outcome: ev.isBust ? 'bust' : undefined,
      payout: ev.isBust ? 0 : undefined,
    };

    handsRef.current = hands;
    setPlayerHands(hands);

    if (ev.isBust) sfx.error();
    scheduleDelay(getCadence(), () => advanceToNextHandOrDealer(currentRoundId, hands, idx));
  }, [advanceToNextHandOrDealer, drawCard, getCadence, reserveBet, scheduleDelay, showToast]);

  const handleSplit = useCallback(() => {
    if (phaseRef.current !== 'playerTurn') return;
    const currentRoundId = roundIdRef.current;
    const idx = activeHandIdxRef.current;
    const hands = handsRef.current;
    if (!canSplitHands(hands, idx, displayBalanceRef.current)) {
      sfx.error();
      return;
    }

    const orig = hands[0];
    if (!reserveBet(orig.bet)) {
      sfx.error();
      showToast('Insufficient balance to Split.', 'error');
      return;
    }

    roundWageredRef.current = roundINR(roundWageredRef.current + orig.bet);
    setPhase('dealing');
    const c1 = drawCard();
    const c2 = drawCard();
    sfx.cardDeal();

    const handA: PlayerHandState = {
      id: `hand_${currentRoundId}_0`,
      cards: [orig.cards[0], c1],
      bet: orig.bet,
      isSplit: true,
      doubled: false,
      stood: evaluateHand([orig.cards[0], c1], { isSplit: true, collapsed: true }).total === 21,
    };

    const handBWaiting: PlayerHandState = {
      id: `hand_${currentRoundId}_1`,
      cards: [orig.cards[1]],
      bet: orig.bet,
      isSplit: true,
      doubled: false,
      stood: false,
    };

    handsRef.current = [handA, handBWaiting];
    setPlayerHands([handA, handBWaiting]);

    scheduleDelay(getCadence(), () => {
      if (roundIdRef.current !== currentRoundId) return;
      sfx.cardDeal();

      const handB: PlayerHandState = {
        ...handBWaiting,
        cards: [orig.cards[1], c2],
        stood: evaluateHand([orig.cards[1], c2], { isSplit: true, collapsed: true }).total === 21,
      };
      const splitHands = [handA, handB];
      handsRef.current = splitHands;
      setPlayerHands(splitHands);

      if (handA.stood && handB.stood) {
        runDealerTurn(currentRoundId, splitHands, dealerCardsRef.current);
      } else if (handA.stood) {
        activeHandIdxRef.current = 1;
        setActiveHandIndex(1);
        setPhase('playerTurn');
      } else {
        activeHandIdxRef.current = 0;
        setActiveHandIndex(0);
        setPhase('playerTurn');
      }
    });
  }, [drawCard, getCadence, reserveBet, runDealerTurn, scheduleDelay, showToast]);

  // Keyboard Shortcuts: Space/Enter -> Deal, H -> Hit, S -> Stand, D -> Double, P -> Split
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isInDebt) return;

      if (e.code === 'Space' || e.code === 'Enter') {
        if (tag === 'BUTTON') return;
        if (phaseRef.current === 'idle' || phaseRef.current === 'settled') {
          e.preventDefault();
          startNewRound();
        }
        return;
      }

      if (phaseRef.current !== 'playerTurn') return;

      const key = e.key.toLowerCase();
      if (key === 'h') {
        e.preventDefault();
        handleHit();
      } else if (key === 's') {
        e.preventDefault();
        handleStand();
      } else if (key === 'd') {
        e.preventDefault();
        handleDouble();
      } else if (key === 'p') {
        e.preventDefault();
        handleSplit();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDouble, handleHit, handleSplit, handleStand, isInDebt, startNewRound]);

  const activeHand = playerHands[activeHandIndex];
  const isPlayerTurn = phase === 'playerTurn';
  const canHit = isPlayerTurn && activeHand !== undefined && !activeHand.stood;
  const canStand = isPlayerTurn && activeHand !== undefined && !activeHand.stood;
  const canDouble = isPlayerTurn && canDoubleHand(activeHand, displayBalance);
  const canSplit = isPlayerTurn && canSplitHands(playerHands, activeHandIndex, displayBalance);

  const parsedBet = roundINR(Number(betInput));
  const displayBetAmount = Number.isFinite(parsedBet) && parsedBet >= MIN_BET ? parsedBet : MIN_BET;
  const hasInsufficientBalance = displayBalance < MIN_BET || displayBalance < displayBetAmount;

  const canBet =
    (phase === 'idle' || phase === 'settled') && !isInDebt && !hasInsufficientBalance;
  const betInputDisabled = phase !== 'idle' && phase !== 'settled';

  const dealerVisibleCards = holeRevealed ? dealerCards : dealerCards.slice(0, 1);
  const dealerEval = useMemo(
    () =>
      evaluateHand(dealerVisibleCards, {
        isSplit: false,
        collapsed: holeRevealed || phase === 'settled',
      }),
    [dealerVisibleCards, holeRevealed, phase],
  );

  const previewBet = displayBetAmount;

  const controls = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-4">
        <BetAmountControl
          value={betInput}
          onChange={setBetInput}
          maxBalance={displayBalance}
          disabled={betInputDisabled || isInDebt}
        />

        {/* 2x2 Stake Action Grid */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!canHit}
            onClick={handleHit}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F5E6A8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowDown className="h-4 w-4 text-[#00E701]" />
            <span>Hit</span>
          </button>

          <button
            type="button"
            disabled={!canStand}
            onClick={handleStand}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F5E6A8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Hand className="h-4 w-4 text-[#EF4444]" />
            <span>Stand</span>
          </button>

          <button
            type="button"
            disabled={!canSplit}
            onClick={handleSplit}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F5E6A8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <CopyPlus className="h-4 w-4 text-[#D4AF37]" />
            <span>Split</span>
          </button>

          <button
            type="button"
            disabled={!canDouble}
            onClick={handleDouble}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-xs font-bold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F5E6A8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <span className="font-heading text-xs font-extrabold text-[#F5E6A8]">×2</span>
            <span>Double</span>
          </button>
        </div>

        {/* Shortcut legend on desktop */}
        <p className="hidden text-center text-[11px] text-[#9A9A9A]/70 lg:block">
          Keys: <span className="text-[#F5E6A8]">Space</span> Deal ·{' '}
          <span className="text-[#F5E6A8]">H</span> Hit ·{' '}
          <span className="text-[#F5E6A8]">S</span> Stand ·{' '}
          <span className="text-[#F5E6A8]">D</span> Double ·{' '}
          <span className="text-[#F5E6A8]">P</span> Split
        </p>
      </div>

      {/* Primary Gold Bet Button */}
      <button
        type="button"
        disabled={!canBet}
        onClick={startNewRound}
        className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
      >
        <span>
          {phase !== 'idle' && phase !== 'settled'
            ? 'Hand in Progress'
            : hasInsufficientBalance
              ? 'Insufficient Balance'
              : `Bet ${formatINR(previewBet)}`}
        </span>
      </button>
    </div>
  );

  const isSplitView = playerHands.length > 1;

  const stage = (
    <div className="relative flex min-h-[420px] flex-1 flex-col justify-between gap-4 py-1 sm:min-h-[470px]">
      {/* Top-Right Decorative 6-Deck Card Shoe */}
      <div className="pointer-events-none absolute top-0 right-0 hidden items-center gap-2.5 sm:flex">
        <span className="tabular-nums rounded-full border border-[#262626] bg-[#121212] px-2.5 py-1 text-[10px] font-semibold text-[#9A9A9A]">
          Shoe {shoeCount}
        </span>
        <div className="relative h-14 w-10 -rotate-6">
          <div className="absolute inset-0 translate-x-1 translate-y-1 opacity-50">
            <CardBackArt />
          </div>
          <div className="absolute inset-0 translate-x-0.5 translate-y-0.5 opacity-75">
            <CardBackArt />
          </div>
          <div className="relative h-full w-full">
            <CardBackArt />
          </div>
        </div>
      </div>

      {/* Dealer Zone (Top Center) */}
      <div className="flex flex-col items-center gap-2.5 pt-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-[#9A9A9A] uppercase">
            Dealer
          </span>
          {dealerCards.length > 0 && (
            <span
              className={`tabular-nums rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${
                holeRevealed && dealerEval.isBust
                  ? 'border-[#EF4444]/60 bg-[#3B0D0D] text-[#FCA5A5]'
                  : holeRevealed && dealerEval.isBlackjack
                    ? 'border-[#D4AF37]/70 bg-[#251E0C] text-[#F5E6A8]'
                    : 'border-[#262626] bg-[#171717] text-[#F5F5F5]'
              }`}
            >
              {dealerEval.isBlackjack && holeRevealed ? 'BJ' : dealerEval.display}
            </span>
          )}
        </div>

        <div className="flex min-h-[104px] items-center justify-center sm:min-h-[126px]">
          {dealerCards.length === 0 ? (
            <div className="flex h-[100px] w-[70px] items-center justify-center rounded-xl border border-dashed border-[#262626] bg-[#121212]/40 text-[10px] font-semibold tracking-wider text-[#9A9A9A]/50 uppercase sm:h-[122px] sm:w-[86px]">
              Dealer
            </div>
          ) : (
            dealerCards.map((card, i) => (
              <PlayingCard
                key={card.id}
                card={card}
                faceDown={i === 1 && !holeRevealed}
                turbo={turbo}
                index={i}
              />
            ))
          )}
        </div>
      </div>

      {/* Center Table Felt Ribbon + Inline Insurance / Notices */}
      <div className="relative flex flex-col items-center justify-center gap-2.5 py-1">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="rounded-full border border-[#262626] bg-[#141414] px-3 py-1 text-[10px] font-bold tracking-[0.16em] text-[#9A9A9A]/85 uppercase">
            BLACKJACK PAYS 3 TO 2
          </span>
          <span className="rounded-full border border-[#262626] bg-[#141414] px-3 py-1 text-[10px] font-bold tracking-[0.16em] text-[#9A9A9A]/85 uppercase">
            INSURANCE PAYS 2 TO 1
          </span>
        </div>

        {tableNotice && phase !== 'insurance' && (
          <div className="animate-sikka-pop rounded-full border border-[#D4AF37]/45 bg-[#251E0C]/90 px-3.5 py-1 text-xs font-semibold text-[#F5E6A8]">
            {tableNotice}
          </div>
        )}

        {/* Inline Insurance Prompt */}
        {phase === 'insurance' && (
          <div className="animate-sikka-pop z-20 flex flex-col items-center gap-3 rounded-2xl border border-[#D4AF37]/55 bg-[#121212]/95 px-5 py-4 text-center shadow-[0_12px_36px_rgba(0,0,0,0.75)] backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs font-bold text-[#F5E6A8]">
              <Shield className="h-4 w-4 text-[#D4AF37]" />
              <span className="tabular-nums">
                Insurance? Costs {formatINR(insuranceCost)} — Pays 2:1
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleInsuranceDecision(true)}
                className="btn-gold h-9 rounded-xl px-4 text-xs font-bold"
              >
                Accept Insurance
              </button>
              <button
                type="button"
                onClick={() => handleInsuranceDecision(false)}
                className="h-9 rounded-xl border border-[#262626] bg-[#1F1F1F] px-4 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-[#D4AF37]/40"
              >
                No Insurance
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Player Zone (Bottom Center — 1 Hand or 2 Split Hands) */}
      <div className="flex flex-wrap items-end justify-center gap-4 pb-1 sm:gap-8">
        {playerHands.length === 0 ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-[100px] w-[70px] items-center justify-center rounded-xl border border-dashed border-[#262626] bg-[#121212]/40 text-[10px] font-semibold tracking-wider text-[#9A9A9A]/50 uppercase sm:h-[122px] sm:w-[86px]">
              Player
            </div>
            <span className="tabular-nums text-xs font-medium text-[#9A9A9A]">
              Place a bet to deal
            </span>
          </div>
        ) : (
          playerHands.map((hand, idx) => {
            const isActiveSplit = isSplitView && phase === 'playerTurn' && idx === activeHandIndex;
            const collapsed = hand.stood || hand.outcome !== undefined || phase === 'dealerTurn' || phase === 'settled';
            const handEval = evaluateHand(hand.cards, {
              isSplit: hand.isSplit,
              collapsed,
            });
            const badge =
              hand.outcome !== undefined && hand.payout !== undefined
                ? getOutcomeBadge(hand.outcome, hand.payout)
                : null;

            return (
              <div
                key={hand.id}
                className={`relative flex min-w-0 flex-col items-center gap-2 rounded-2xl p-2 transition-all ${
                  isActiveSplit
                    ? 'bg-[#D4AF37]/[0.06] ring-1 ring-[#D4AF37]/60 shadow-[0_0_24px_rgba(212,175,55,0.14)]'
                    : ''
                }`}
              >
                {/* Result Pill */}
                {badge && (
                  <div
                    className={`animate-sikka-pop tabular-nums rounded-full border px-3 py-0.5 text-[11px] font-extrabold tracking-wide ${badge.classes}`}
                  >
                    {badge.label}
                  </div>
                )}

                {/* Fanned Cards */}
                <div className="flex items-center justify-center">
                  {hand.cards.map((card, cIdx) => (
                    <PlayingCard
                      key={card.id}
                      card={card}
                      turbo={turbo}
                      outcome={hand.outcome}
                      index={cIdx}
                      compact={isSplitView}
                    />
                  ))}
                </div>

                {/* Live Score + Wager Pills */}
                <div className="flex items-center gap-1.5">
                  <span
                    className={`tabular-nums rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${
                      handEval.isBust
                        ? 'border-[#EF4444]/60 bg-[#3B0D0D] text-[#FCA5A5]'
                        : handEval.isBlackjack
                          ? 'border-[#00E701]/60 bg-[#052E05] text-[#00E701]'
                          : isActiveSplit
                            ? 'border-[#D4AF37] bg-[#251E0C] text-[#F5E6A8]'
                            : 'border-[#262626] bg-[#171717] text-[#F5F5F5]'
                    }`}
                  >
                    {handEval.isBlackjack ? 'BJ' : handEval.display}
                  </span>

                  <span className="tabular-nums rounded-full border border-[#262626] bg-[#121212] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A9A9A]">
                    {formatINR(hand.bet)}
                    {hand.doubled ? ' (2×)' : ''}
                  </span>

                  {insured && idx === 0 && (
                    <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold text-[#F5E6A8]">
                      Insured
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <GameStageLayout
      title="Blackjack"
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
