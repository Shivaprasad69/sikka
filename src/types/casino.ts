export type LedgerSource =
  | 'vana'
  | 'solara'
  | 'penalty'
  | 'attendance'
  | 'calories'
  | 'dev'
  | 'store';

export type CasinoGame = 'mines' | 'plinko' | 'blackjack';

export interface WalletDoc {
  activeBalance: number;
  vaultBalance: number;
  debtFloor: number;
  totalWagered: number;
  totalWon: number;
  totalClaimedVana: number;
  totalClaimedSolara: number;
  totalPenalties: number;
  currentSeason: string;
  updatedAt: number;
  lastFlushId?: string;
}

export interface BetRecord {
  id: string;
  game: CasinoGame;
  betAmount: number;
  multiplier: number;
  payout: number;
  profit: number;
  meta: Record<string, string | number | boolean>;
  season: string;
  createdAt: number;
}

export type NewBetInput = Omit<BetRecord, 'id' | 'season' | 'createdAt'>;

export interface EconomyLedgerEntry {
  id: string;
  source: LedgerSource;
  amount: number;
  label: string;
  dateKey: string;
  createdAt: number;
}

export interface ApplyLedgerInput {
  entryId: string;
  source: LedgerSource;
  amount: number;
  label: string;
  dateKey: string;
}

export interface CasinoSyncState {
  claimedVanaByDate: Record<string, number>;
  claimedSolaraByDate: Record<string, number>;
  penaltyStartDate: string;
  penalizedDates: Record<string, number>;
  consecutiveMissedDays: number;
  freezePasses: number;
  frozenDates: Record<string, boolean>;
  lastSyncAt: number;
}

export interface AppliedPenaltyInfo {
  dateKey: string;
  amount: number;
  reason: 'missed' | 'withered';
}

export type PrestigeTierId =
  | 'broken_stone'
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'diamond'
  | 'ruby'
  | 'emerald';

export interface SeasonArchiveDoc {
  season: string;
  endingActive: number;
  endingVault: number;
  endingNetWorth: number;
  totalWagered: number;
  totalWon: number;
  gamblingPnL: number;
  totalClaimedVana: number;
  totalClaimedSolara: number;
  totalPenalties: number;
  badgeTier: PrestigeTierId;
  archivedAt: number;
}

export type AppRoute =
  | 'home'
  | 'mines'
  | 'blackjack'
  | 'plinko'
  | 'sports'
  | 'bets'
  | 'insights'
  | 'prestige'
  | 'store'
  | 'settings';
