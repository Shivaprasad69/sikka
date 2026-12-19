import { roundINR } from './format';
import { getSecureRandomInt } from './minesMath';

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

export interface PlayingCardData {
  id: string;
  suit: Suit;
  rank: Rank;
}

export interface HandEvaluation {
  total: number;
  hardTotal: number;
  softTotal: number | null;
  isSoft: boolean;
  isBust: boolean;
  isBlackjack: boolean;
  display: string;
}

export type HandOutcome = 'blackjack' | 'win' | 'push' | 'bust' | 'lose';

export interface PlayerHandState {
  id: string;
  cards: PlayingCardData[];
  bet: number;
  isSplit: boolean;
  doubled: boolean;
  stood: boolean;
  outcome?: HandOutcome;
  payout?: number;
}

export const BLACKJACK_DECKS = 6;
export const SHOE_TOTAL_CARDS = BLACKJACK_DECKS * 52; // 312
export const SHOE_RESHUFFLE_THRESHOLD = 60;

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

let cardUidCounter = 0;

export function createShoe(decks = BLACKJACK_DECKS): PlayingCardData[] {
  const shoe: PlayingCardData[] = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cardUidCounter += 1;
        shoe.push({
          id: `c_${d}_${suit}_${rank}_${cardUidCounter}`,
          suit,
          rank,
        });
      }
    }
  }

  for (let i = shoe.length - 1; i > 0; i--) {
    const j = getSecureRandomInt(i + 1);
    const tmp = shoe[i];
    shoe[i] = shoe[j];
    shoe[j] = tmp;
  }

  return shoe;
}

export function getCardBlackjackValue(rank: Rank): number {
  if (rank === 'A') return 11;
  if (rank === '10' || rank === 'J' || rank === 'Q' || rank === 'K') return 10;
  return Number(rank);
}

export function evaluateHand(
  cards: PlayingCardData[],
  options: { isSplit?: boolean; collapsed?: boolean } = {},
): HandEvaluation {
  let nonAceSum = 0;
  let aces = 0;

  for (const card of cards) {
    if (card.rank === 'A') {
      aces += 1;
    } else {
      nonAceSum += getCardBlackjackValue(card.rank);
    }
  }

  const hardTotal = nonAceSum + aces;
  const canUseSoftAce = aces > 0 && hardTotal + 10 <= 21;
  const softTotal = canUseSoftAce ? hardTotal + 10 : null;
  const total = softTotal ?? hardTotal;
  const isSoft = softTotal !== null;
  const isBust = total > 21;
  const isBlackjack = !options.isSplit && cards.length === 2 && total === 21;

  let display = String(total);
  if (isSoft && softTotal !== null && !options.collapsed && softTotal < 21) {
    display = `${hardTotal} / ${softTotal}`;
  }

  return {
    total,
    hardTotal,
    softTotal,
    isSoft,
    isBust,
    isBlackjack,
    display,
  };
}

export function canDoubleHand(hand: PlayerHandState | undefined, displayBalance: number): boolean {
  if (!hand) return false;
  if (hand.stood || hand.doubled || hand.outcome !== undefined) return false;
  if (hand.cards.length !== 2) return false;
  return displayBalance >= hand.bet;
}

export function canSplitHands(
  hands: PlayerHandState[],
  activeHandIndex: number,
  displayBalance: number,
): boolean {
  if (hands.length !== 1 || activeHandIndex !== 0) return false;
  const hand = hands[0];
  if (!hand || hand.isSplit || hand.stood || hand.doubled || hand.outcome !== undefined) {
    return false;
  }
  if (hand.cards.length !== 2) return false;
  if (getCardBlackjackValue(hand.cards[0].rank) !== getCardBlackjackValue(hand.cards[1].rank)) {
    return false;
  }
  return displayBalance >= hand.bet;
}

export function resolveHandAgainstDealer(
  hand: PlayerHandState,
  dealerCards: PlayingCardData[],
): { outcome: HandOutcome; payout: number } {
  const playerEval = evaluateHand(hand.cards, { isSplit: hand.isSplit, collapsed: true });
  const dealerEval = evaluateHand(dealerCards, { isSplit: false, collapsed: true });

  if (playerEval.isBust) {
    return { outcome: 'bust', payout: 0 };
  }

  if (playerEval.isBlackjack && !dealerEval.isBlackjack) {
    return { outcome: 'blackjack', payout: roundINR(hand.bet * 2.5) };
  }

  if (dealerEval.isBlackjack && !playerEval.isBlackjack) {
    return { outcome: 'lose', payout: 0 };
  }

  if (playerEval.isBlackjack && dealerEval.isBlackjack) {
    return { outcome: 'push', payout: roundINR(hand.bet) };
  }

  if (dealerEval.isBust) {
    return { outcome: 'win', payout: roundINR(hand.bet * 2) };
  }

  if (playerEval.total > dealerEval.total) {
    return { outcome: 'win', payout: roundINR(hand.bet * 2) };
  }

  if (playerEval.total === dealerEval.total) {
    return { outcome: 'push', payout: roundINR(hand.bet) };
  }

  return { outcome: 'lose', payout: 0 };
}
