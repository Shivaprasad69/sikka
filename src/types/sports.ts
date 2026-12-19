export type SportCategory = 'cricket' | 'football' | 'ufc' | 'f1';

export interface SportsLeague {
  key: string;
  group: string;
  title: string;
  description: string;
  active: boolean;
  hasOutrights: boolean;
}

export interface SportsTotalMarket {
  point: number;
  overOdds: number | null;
  underOdds: number | null;
}

export interface SportsFixture {
  id: string;
  sportKey: string;
  sportTitle: string;
  commenceTime: string;
  homeTeam: string;
  awayTeam: string;
  homeOdds: number | null;
  drawOdds: number | null;
  awayOdds: number | null;
  totals: SportsTotalMarket | null;
}

export interface SportsScoreTeam {
  name: string;
  score: string;
}

export interface SportsScoreEvent {
  id: string;
  sportKey: string;
  sportTitle: string;
  commenceTime: string;
  completed: boolean;
  homeTeam: string;
  awayTeam: string;
  scores: SportsScoreTeam[];
  lastUpdate: string | null;
}

export interface CricketInningScore {
  r: number;
  w: number;
  o: number;
  inning: string;
}

export interface CricketMatchSummary {
  id: string;
  name: string;
  matchType: string;
  status: string;
  venue: string;
  dateTimeGMT: string;
  teams: string[];
  score: CricketInningScore[];
  matchStarted: boolean;
  matchEnded: boolean;
}

export interface CricketBattingRow {
  batsman: string;
  dismissal: string;
  r: number;
  b: number;
  fours: number;
  sixes: number;
  sr: number;
}

export interface CricketBowlingRow {
  bowler: string;
  o: string;
  m: number;
  r: number;
  w: number;
  eco: string;
}

export interface CricketScorecardInning {
  inning: string;
  batting: CricketBattingRow[];
  bowling: CricketBowlingRow[];
}

export interface CricketScorecardData {
  id: string;
  name: string;
  status: string;
  venue: string;
  teams: string[];
  score: CricketInningScore[];
  scorecard: CricketScorecardInning[];
  matchStarted: boolean;
  matchEnded: boolean;
}

export interface F1RaceResultRow {
  position: number;
  driverName: string;
  driverCode: string;
  constructorName: string;
  status: string;
  timeText: string;
}

export interface F1RaceInfo {
  season: string;
  round: string;
  raceName: string;
  circuitName: string;
  locality: string;
  country: string;
  date: string;
  time: string;
  commenceTimeIso: string;
}

export interface F1ScheduleResponse {
  season: string;
  races: F1RaceInfo[];
  nextRace: F1RaceInfo | null;
  lastResult: {
    raceName: string;
    season: string;
    round: string;
    date: string;
    results: F1RaceResultRow[];
  } | null;
  drivers: Array<{ name: string; code: string; constructorName: string }>;
}

export type SportsMarketType = 'h2h' | 'totals' | 'f1_winner' | 'f1_podium';

export interface BetSlipSelection {
  id: string;
  sportCategory: SportCategory;
  sportKey: string;
  leagueTitle: string;
  eventId: string;
  eventName: string;
  homeTeam: string;
  awayTeam: string;
  commenceTime: string;
  market: SportsMarketType;
  selectionName: string;
  odds: number;
  point?: number;
}

export type SportsTicketStatus = 'pending' | 'won' | 'lost' | 'void';

export interface SportsTicketLeg extends BetSlipSelection {
  status: SportsTicketStatus;
  resultText?: string;
}

export interface SportsTicket {
  id: string;
  type: 'single' | 'multi';
  status: SportsTicketStatus;
  legs: SportsTicketLeg[];
  stake: number;
  totalOdds: number;
  potentialPayout: number;
  payout: number;
  profit: number;
  season: string;
  createdAt: number;
  settledAt?: number;
}

export type NewSportsTicketInput = Omit<SportsTicket, 'id' | 'season' | 'createdAt'>;
