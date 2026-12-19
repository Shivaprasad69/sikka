import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Car,
  ChevronRight,
  Clock,
  Flame,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Swords,
  Ticket,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { SportsTicketsPanel } from '../components/SportsTicketsPanel';
import { useToast } from '../components/Toast';
import { useWallet } from '../context/WalletContext';
import { formatINR, MIN_BET, roundINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import {
  fetchF1Schedule,
  fetchSportsLeagues,
  fetchSportsOdds,
  formatMatchIST,
  getLatestCreditsRemaining,
  getMatchCountdown,
} from '../lib/sportsApi';
import type {
  BetSlipSelection,
  F1ScheduleResponse,
  NewSportsTicketInput,
  SportCategory,
  SportsFixture,
  SportsLeague,
  SportsTicketLeg,
} from '../types/sports';

type SportsTab = SportCategory | 'slips';
type SlipMode = 'single' | 'multi';

const SPORT_TABS: Array<{
  id: SportsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'cricket', label: 'Cricket', icon: Trophy },
  { id: 'football', label: 'Football', icon: Globe },
  { id: 'ufc', label: 'UFC', icon: Swords },
  { id: 'f1', label: 'F1', icon: Car },
  { id: 'slips', label: 'My Slips', icon: Ticket },
];

const DEFAULT_F1_DRIVERS = [
  'Max Verstappen',
  'Lando Norris',
  'Charles Leclerc',
  'Lewis Hamilton',
  'Oscar Piastri',
  'George Russell',
  'Carlos Sainz',
  'Fernando Alonso',
];

export function SportsView() {
  const { displayBalance, isInDebt, placeSportsTickets } = useWallet();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<SportsTab>('cricket');
  const [creditsRemaining, setCreditsRemaining] = useState<string | null>(() =>
    getLatestCreditsRemaining(),
  );

  // Leagues & Odds state (per category/league)
  const [leaguesByCat, setLeaguesByCat] = useState<Record<string, SportsLeague[]>>({});
  const [selectedLeagueKeyByCat, setSelectedLeagueKeyByCat] = useState<Record<string, string>>({});
  const [fixturesByLeague, setFixturesByLeague] = useState<Record<string, SportsFixture[]>>({});
  const [loadingLeagues, setLoadingLeagues] = useState(false);
  const [loadingOdds, setLoadingOdds] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // F1 state
  const [f1Data, setF1Data] = useState<F1ScheduleResponse | null>(null);
  const [loadingF1, setLoadingF1] = useState(false);
  const [f1Error, setF1Error] = useState<string | null>(null);
  const [f1SelectedRound, setF1SelectedRound] = useState<string>('');
  const [f1Market, setF1Market] = useState<'f1_winner' | 'f1_podium'>('f1_winner');
  const [f1Driver, setF1Driver] = useState<string>('Max Verstappen');
  const [f1OddsInput, setF1OddsInput] = useState<string>('2.50');

  // Bet Slip state
  const [slipMode, setSlipMode] = useState<SlipMode>('single');
  const [slipSelections, setSlipSelections] = useState<BetSlipSelection[]>([]);
  const [singleStakes, setSingleStakes] = useState<Record<string, string>>({});
  const [multiStake, setMultiStake] = useState<string>('25.00');
  const [submittingSlip, setSubmittingSlip] = useState(false);
  const [mobileSlipOpen, setMobileSlipOpen] = useState(false);
  const [slipsRefreshSignal, setSlipsRefreshSignal] = useState(0);

  const loadCategoryData = useCallback(
    async (category: Exclude<SportCategory, 'f1'>, forceRefresh = false) => {
      setFeedError(null);
      setLoadingLeagues(true);
      try {
        const leagueRes = await fetchSportsLeagues(category, forceRefresh);
        if (leagueRes.creditsRemaining) setCreditsRemaining(leagueRes.creditsRemaining);
        setLeaguesByCat((prev) => ({ ...prev, [category]: leagueRes.leagues }));

        const chosenKey =
          selectedLeagueKeyByCat[category] &&
          leagueRes.leagues.some((l) => l.key === selectedLeagueKeyByCat[category])
            ? selectedLeagueKeyByCat[category]
            : leagueRes.leagues[0]?.key ?? '';

        if (chosenKey) {
          setSelectedLeagueKeyByCat((prev) => ({ ...prev, [category]: chosenKey }));
          setLoadingOdds(true);
          const oddsRes = await fetchSportsOdds(chosenKey, forceRefresh);
          if (oddsRes.creditsRemaining) setCreditsRemaining(oddsRes.creditsRemaining);
          setFixturesByLeague((prev) => ({ ...prev, [chosenKey]: oddsRes.fixtures }));
        }
      } catch (err: unknown) {
        setFeedError(err instanceof Error ? err.message : 'Failed to load sports feed.');
      } finally {
        setLoadingLeagues(false);
        setLoadingOdds(false);
      }
    },
    [selectedLeagueKeyByCat],
  );

  const loadLeagueOdds = useCallback(async (sportKey: string, forceRefresh = false) => {
    setFeedError(null);
    setLoadingOdds(true);
    try {
      const oddsRes = await fetchSportsOdds(sportKey, forceRefresh);
      if (oddsRes.creditsRemaining) setCreditsRemaining(oddsRes.creditsRemaining);
      setFixturesByLeague((prev) => ({ ...prev, [sportKey]: oddsRes.fixtures }));
    } catch (err: unknown) {
      setFeedError(err instanceof Error ? err.message : 'Failed to load fixture odds.');
    } finally {
      setLoadingOdds(false);
    }
  }, []);

  const loadF1Data = useCallback(async (forceRefresh = false) => {
    setF1Error(null);
    setLoadingF1(true);
    try {
      const data = await fetchF1Schedule(forceRefresh);
      setF1Data(data);
      const defaultRace = data.nextRace ?? data.races[data.races.length - 1];
      if (defaultRace) {
        setF1SelectedRound((prev) => prev || defaultRace.round);
      }
      if (data.drivers.length > 0) {
        setF1Driver((prev) =>
          data.drivers.some((d) => d.name === prev) ? prev : data.drivers[0].name,
        );
      }
    } catch (err: unknown) {
      setF1Error(err instanceof Error ? err.message : 'Failed to fetch F1 schedule.');
    } finally {
      setLoadingF1(false);
    }
  }, []);

  // Load ONLY on tab open (relies on 10-min cache, ZERO auto-polling)
  useEffect(() => {
    if (activeTab === 'cricket' || activeTab === 'football' || activeTab === 'ufc') {
      if (!leaguesByCat[activeTab]) {
        void loadCategoryData(activeTab, false);
      }
    } else if (activeTab === 'f1') {
      if (!f1Data) {
        void loadF1Data(false);
      }
    }
  }, [activeTab, f1Data, leaguesByCat, loadCategoryData, loadF1Data]);

  const toggleSelection = (sel: BetSlipSelection) => {
    const commenceMs = Date.parse(sel.commenceTime);
    if (Number.isFinite(commenceMs) && Date.now() >= commenceMs) {
      sfx.error();
      showToast('Event already started — pre-match betting is closed.', 'error');
      return;
    }

    sfx.click();
    setSlipSelections((prev) => {
      const exactExists = prev.some((item) => item.id === sel.id);
      if (exactExists) {
        return prev.filter((item) => item.id !== sel.id);
      }

      if (slipMode === 'multi') {
        const sameEvent = prev.find((item) => item.eventId === sel.eventId);
        if (sameEvent) {
          if (sameEvent.market === sel.market) {
            // Swap outcome cleanly on same market
            return prev.map((item) => (item.eventId === sel.eventId ? sel : item));
          }
          sfx.error();
          showToast('Multi slip cannot combine multiple legs from the same event.', 'info');
          return prev;
        }
      }

      setSingleStakes((st) => (st[sel.id] ? st : { ...st, [sel.id]: '10.00' }));
      return [...prev, sel];
    });
  };

  const removeSelection = (id: string) => {
    sfx.click();
    setSlipSelections((prev) => prev.filter((s) => s.id !== id));
  };

  const handleAddF1Selection = () => {
    if (!f1Data) return;
    const race =
      f1Data.races.find((r) => r.round === f1SelectedRound) ??
      f1Data.nextRace ??
      f1Data.races[f1Data.races.length - 1];

    if (!race) {
      sfx.error();
      showToast('No F1 Grand Prix selected.', 'error');
      return;
    }

    const commenceMs = Date.parse(race.commenceTimeIso);
    if (Number.isFinite(commenceMs) && Date.now() >= commenceMs) {
      sfx.error();
      showToast('Race has already started — pre-match betting is closed.', 'error');
      return;
    }

    const parsedOdds = Number(Number(f1OddsInput).toFixed(2));
    if (!Number.isFinite(parsedOdds) || parsedOdds < 1.01) {
      sfx.error();
      showToast('Enter valid decimal odds (>= 1.01).', 'error');
      return;
    }

    const cleanDriver = f1Driver.trim();
    if (!cleanDriver) {
      sfx.error();
      showToast('Select or enter a driver name.', 'error');
      return;
    }

    const marketLabel = f1Market === 'f1_winner' ? 'Race Winner' : 'Podium Top 3';
    const sel: BetSlipSelection = {
      id: `f1_${race.season}_${race.round}_${f1Market}_${cleanDriver}`,
      sportCategory: 'f1',
      sportKey: 'f1_jolpica',
      leagueTitle: `Formula 1 · ${race.season} R${race.round}`,
      eventId: `f1_${race.season}_${race.round}`,
      eventName: race.raceName,
      homeTeam: race.raceName,
      awayTeam: cleanDriver,
      commenceTime: race.commenceTimeIso,
      market: f1Market,
      selectionName: `${cleanDriver} (${marketLabel})`,
      odds: parsedOdds,
    };

    toggleSelection(sel);
  };

  // Multi conflict detection (if user added two legs from same event in Single mode then switched to Multi)
  const multiHasConflict = useMemo(() => {
    const seen = new Set<string>();
    for (const s of slipSelections) {
      if (seen.has(s.eventId)) return true;
      seen.add(s.eventId);
    }
    return false;
  }, [slipSelections]);

  const multiTotalOdds = useMemo(
    () =>
      slipSelections.length > 0
        ? Number(slipSelections.reduce((acc, s) => acc * s.odds, 1).toFixed(2))
        : 1,
    [slipSelections],
  );

  const singleTotalStake = useMemo(
    () =>
      roundINR(
        slipSelections.reduce((sum, s) => {
          const val = roundINR(Number(singleStakes[s.id] ?? 0));
          return sum + (val > 0 ? val : 0);
        }, 0),
      ),
    [singleStakes, slipSelections],
  );

  const singleTotalEstPayout = useMemo(
    () =>
      roundINR(
        slipSelections.reduce((sum, s) => {
          const val = roundINR(Number(singleStakes[s.id] ?? 0));
          return sum + (val > 0 ? roundINR(val * s.odds) : 0);
        }, 0),
      ),
    [singleStakes, slipSelections],
  );

  const parsedMultiStake = roundINR(Number(multiStake));
  const validMultiStake = Number.isFinite(parsedMultiStake) && parsedMultiStake >= MIN_BET;
  const multiEstPayout = validMultiStake ? roundINR(parsedMultiStake * multiTotalOdds) : 0;

  const activeTotalStake = slipMode === 'single' ? singleTotalStake : parsedMultiStake;
  const hasInsufficientBalance =
    displayBalance < MIN_BET || activeTotalStake > displayBalance || activeTotalStake < MIN_BET;

  const canPlaceBet =
    !isInDebt &&
    !submittingSlip &&
    slipSelections.length > 0 &&
    !hasInsufficientBalance &&
    (slipMode === 'single'
      ? slipSelections.every((s) => roundINR(Number(singleStakes[s.id] ?? 0)) >= MIN_BET)
      : slipSelections.length >= 2 && validMultiStake && !multiHasConflict);

  const handlePlaceSportsBet = async () => {
    if (!canPlaceBet) return;

    // Re-check every leg's commenceTime right before submission
    const now = Date.now();
    for (const leg of slipSelections) {
      const startMs = Date.parse(leg.commenceTime);
      if (Number.isFinite(startMs) && now >= startMs) {
        sfx.error();
        showToast(`${leg.eventName} has started — remove closed leg to place bet.`, 'error');
        return;
      }
    }

    setSubmittingSlip(true);
    try {
      const ticketsToCreate: NewSportsTicketInput[] =
        slipMode === 'single'
          ? slipSelections.map((sel) => {
              const stake = roundINR(Number(singleStakes[sel.id] ?? 0));
              const leg: SportsTicketLeg = { ...sel, status: 'pending' };
              return {
                type: 'single',
                status: 'pending',
                legs: [leg],
                stake,
                totalOdds: sel.odds,
                potentialPayout: roundINR(stake * sel.odds),
                payout: 0,
                profit: 0,
              };
            })
          : [
              {
                type: 'multi',
                status: 'pending',
                legs: slipSelections.map((sel) => ({ ...sel, status: 'pending' })),
                stake: parsedMultiStake,
                totalOdds: multiTotalOdds,
                potentialPayout: multiEstPayout,
                payout: 0,
                profit: 0,
              },
            ];

      await placeSportsTickets(ticketsToCreate);
      sfx.winSmall();
      showToast(
        slipMode === 'single'
          ? `Placed ${ticketsToCreate.length} single sports slip(s)!`
          : `Placed ${slipSelections.length}-Leg Multi (${multiTotalOdds.toFixed(2)}×)!`,
        'win',
      );
      setSlipSelections([]);
      setMobileSlipOpen(false);
      setSlipsRefreshSignal((prev) => prev + 1);
    } catch (err: unknown) {
      sfx.error();
      showToast(err instanceof Error ? err.message : 'Failed to place sports bet.', 'error');
    } finally {
      setSubmittingSlip(false);
    }
  };

  const currentLeagues =
    activeTab === 'cricket' || activeTab === 'football' || activeTab === 'ufc'
      ? leaguesByCat[activeTab] ?? []
      : [];
  const currentLeagueKey =
    activeTab === 'cricket' || activeTab === 'football' || activeTab === 'ufc'
      ? selectedLeagueKeyByCat[activeTab] ?? currentLeagues[0]?.key ?? ''
      : '';
  const currentFixtures = currentLeagueKey ? fixturesByLeague[currentLeagueKey] ?? [] : [];

  const renderBetSlipContent = () => (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-3.5">
        {/* Header + Single / Multi Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="font-heading text-sm font-bold text-[#F5F5F5]">Bet Slip</h2>
            {slipSelections.length > 0 && (
              <span className="tabular-nums rounded-full bg-[#D4AF37] px-2 py-0.5 text-[10px] font-extrabold text-[#080808]">
                {slipSelections.length}
              </span>
            )}
          </div>
          {slipSelections.length > 0 && (
            <button
              type="button"
              onClick={() => {
                sfx.click();
                setSlipSelections([]);
              }}
              className="text-[11px] font-semibold text-[#9A9A9A] hover:text-[#EF4444]"
            >
              Clear All
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
          {(['single', 'multi'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                sfx.click();
                setSlipMode(m);
              }}
              className={`h-9 rounded-lg text-xs font-bold capitalize transition-colors ${
                slipMode === m
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                  : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {slipSelections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#262626] bg-[#121212] p-6 text-center">
            <p className="text-xs font-semibold text-[#F5F5F5]">Your Bet Slip is Empty</p>
            <p className="mt-1 text-[11px] text-[#9A9A9A]">
              Tap any pre-match odds button to add a selection.
            </p>
          </div>
        ) : (
          <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-0.5">
            {slipSelections.map((sel) => {
              const singleVal = singleStakes[sel.id] ?? '10.00';
              const parsedSingle = roundINR(Number(singleVal));
              const singleEst =
                Number.isFinite(parsedSingle) && parsedSingle > 0
                  ? roundINR(parsedSingle * sel.odds)
                  : 0;

              return (
                <div
                  key={sel.id}
                  className="space-y-2.5 rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-[#F5E6A8]">{sel.selectionName}</p>
                      <p className="truncate text-[11px] text-[#F5F5F5]">{sel.eventName}</p>
                      <p className="text-[10px] text-[#9A9A9A]">{sel.leagueTitle}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums rounded-md border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2 py-0.5 font-extrabold text-[#F5E6A8]">
                        {sel.odds.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSelection(sel.id)}
                        className="rounded-md p-1 text-[#9A9A9A] hover:bg-[#1F1F1F] hover:text-[#EF4444]"
                        aria-label="Remove selection"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {slipMode === 'single' && (
                    <div className="space-y-1.5 border-t border-[#262626] pt-2">
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-bold text-[#D4AF37]">
                            ₹
                          </span>
                          <input
                            type="number"
                            step="0.10"
                            min={MIN_BET}
                            value={singleVal}
                            onChange={(e) =>
                              setSingleStakes((prev) => ({
                                ...prev,
                                [sel.id]: e.target.value,
                              }))
                            }
                            className="tabular-nums h-9 w-full rounded-lg border border-[#262626] bg-[#1F1F1F] pr-2 pl-6 text-sm font-medium text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>
                        <span className="tabular-nums text-[11px] font-semibold text-[#00E701]">
                          → {formatINR(singleEst)}
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-1">
                        {[
                          { label: '₹10', val: 10 },
                          { label: '₹50', val: 50 },
                          { label: '₹100', val: 100 },
                          { label: 'Max', val: Math.max(MIN_BET, displayBalance) },
                        ].map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() => {
                              sfx.click();
                              setSingleStakes((prev) => ({
                                ...prev,
                                [sel.id]: roundINR(q.val).toFixed(2),
                              }));
                            }}
                            className="h-7 rounded-md border border-[#262626] bg-[#171717] text-[10px] font-semibold text-[#9A9A9A] hover:border-[#D4AF37]/40 hover:text-[#F5E6A8]"
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Multi Stake Input & Total Odds */}
        {slipMode === 'multi' && slipSelections.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#121212] p-3">
            {multiHasConflict && (
              <div className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-2 text-[11px] text-[#FCA5A5]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                <span>Multi requires legs from different events. Remove duplicate event legs.</span>
              </div>
            )}

            {slipSelections.length < 2 && (
              <p className="text-[11px] text-[#D4AF37]">
                Add at least 2 selections from different events for a Multi bet.
              </p>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9A9A9A]">Total Multi Odds</span>
              <span className="tabular-nums font-heading text-sm font-extrabold text-[#D4AF37]">
                {multiTotalOdds.toFixed(2)}×
              </span>
            </div>

            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-bold text-[#D4AF37]">
                ₹
              </span>
              <input
                type="number"
                step="0.10"
                min={MIN_BET}
                value={multiStake}
                onChange={(e) => setMultiStake(e.target.value)}
                className="tabular-nums h-10 w-full rounded-lg border border-[#262626] bg-[#1F1F1F] pr-3 pl-7 text-sm font-medium text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1">
              {[
                { label: '₹10', val: 10 },
                { label: '₹50', val: 50 },
                { label: '₹100', val: 100 },
                { label: 'Max', val: Math.max(MIN_BET, displayBalance) },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => {
                    sfx.click();
                    setMultiStake(roundINR(q.val).toFixed(2));
                  }}
                  className="h-7 rounded-md border border-[#262626] bg-[#171717] text-[10px] font-semibold text-[#9A9A9A] hover:border-[#D4AF37]/40 hover:text-[#F5E6A8]"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Totals + Place Bet CTA */}
      <div className="space-y-3 border-t border-[#262626] pt-3">
        {slipSelections.length > 0 && (
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-[#9A9A9A]">
              <span>Total Stake</span>
              <span className="tabular-nums font-bold text-[#F5F5F5]">
                {formatINR(activeTotalStake)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#9A9A9A]">
              <span>Est. Payout</span>
              <span className="tabular-nums font-bold text-[#00E701]">
                {formatINR(slipMode === 'single' ? singleTotalEstPayout : multiEstPayout)}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={!canPlaceBet}
          onClick={() => void handlePlaceSportsBet()}
          className="btn-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm"
        >
          {submittingSlip && <Loader2 className="h-4 w-4 animate-spin text-[#080808]" />}
          <span>
            {isInDebt
              ? 'Locked (In Debt)'
              : slipSelections.length === 0
                ? 'Select Odds to Bet'
                : hasInsufficientBalance
                  ? 'Insufficient Balance'
                  : `Place Bet ${formatINR(activeTotalStake)}`}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header + Credits Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#D4AF37]">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#F5F5F5]">Sportsbook</h1>
            <p className="text-xs text-[#9A9A9A]">Pre-match odds only · Zero background polling</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="tabular-nums rounded-full border border-[#262626] bg-[#171717] px-3 py-1.5 text-xs font-semibold text-[#F5E6A8]">
            Credits: {creditsRemaining ?? '—'} left
          </span>
        </div>
      </div>

      {/* Top Sport Tabs (Cricket | Football | UFC | F1 | My Slips) */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#262626] bg-[#121212] p-1.5">
        {SPORT_TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                sfx.click();
                setActiveTab(id);
              }}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors ${
                active
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                  : 'text-[#9A9A9A] hover:text-[#F5F5F5]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#D4AF37]' : ''}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'slips' ? (
        <SportsTicketsPanel refreshSignal={slipsRefreshSignal} />
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[1fr_340px]">
          {/* Left / Main Fixtures Column */}
          <div className="min-w-0 space-y-4">
            {activeTab === 'f1' ? (
              /* F1 Tab */
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-2xl border border-[#262626] bg-[#171717] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Car className="h-4 w-4 text-[#D4AF37]" />
                    <span className="font-heading text-sm font-bold text-[#F5F5F5]">
                      Formula 1 · {f1Data?.season ?? 'Current'} Season
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={loadingF1}
                    onClick={() => {
                      sfx.click();
                      void loadF1Data(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#262626] bg-[#121212] px-3 text-xs font-semibold text-[#F5F5F5] hover:border-[#D4AF37]/40"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingF1 ? 'animate-spin text-[#D4AF37]' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {f1Error && (
                  <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
                    {f1Error}
                  </div>
                )}

                {loadingF1 && !f1Data ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-10 text-xs text-[#9A9A9A]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                    <span>Loading Jolpica F1 schedule…</span>
                  </div>
                ) : f1Data ? (
                  <>
                    {/* Next GP or Off-season Banner */}
                    {f1Data.nextRace ? (
                      <div className="rounded-2xl border border-[#D4AF37]/35 bg-[#171717] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="rounded-full border border-[#00E701]/35 bg-[#00E701]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#00E701]">
                              Next Grand Prix · Round {f1Data.nextRace.round}
                            </span>
                            <h2 className="font-heading mt-2 text-lg font-extrabold text-[#F5F5F5]">
                              {f1Data.nextRace.raceName}
                            </h2>
                            <p className="text-xs text-[#9A9A9A]">
                              {f1Data.nextRace.circuitName} · {f1Data.nextRace.locality},{' '}
                              {f1Data.nextRace.country}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="tabular-nums text-xs font-bold text-[#F5E6A8]">
                              {formatMatchIST(f1Data.nextRace.commenceTimeIso)} IST
                            </p>
                            <p className="tabular-nums mt-0.5 text-[11px] text-[#00E701]">
                              {getMatchCountdown(f1Data.nextRace.commenceTimeIso).label}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[#262626] bg-[#171717] p-5">
                        <p className="font-heading text-sm font-bold text-[#F5E6A8]">
                          F1 Off-Season / Between Seasons
                        </p>
                        <p className="mt-1 text-xs text-[#9A9A9A]">
                          All {f1Data.season} Grands Prix have completed. Latest podium results are
                          shown below.
                        </p>
                      </div>
                    )}

                    {/* Pre-Match F1 Race Slip Builder */}
                    <div className="space-y-4 rounded-2xl border border-[#262626] bg-[#171717] p-5">
                      <div className="flex items-center justify-between border-b border-[#262626] pb-3">
                        <h3 className="font-heading text-sm font-bold text-[#F5F5F5]">
                          Pre-Match F1 Race Slip Builder
                        </h3>
                        <span className="text-[11px] text-[#9A9A9A]">Jolpica F1 Auto-Settle</span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor="f1-gp-select" className="mb-1 block text-xs text-[#9A9A9A]">
                            Grand Prix
                          </label>
                          <select
                            id="f1-gp-select"
                            value={f1SelectedRound}
                            onChange={(e) => setF1SelectedRound(e.target.value)}
                            className="h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm font-medium text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                          >
                            {f1Data.races.map((r) => (
                              <option key={r.round} value={r.round}>
                                R{r.round}: {r.raceName} ({r.date})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <span className="mb-1 block text-xs text-[#9A9A9A]">Market</span>
                          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#262626] bg-[#121212] p-1">
                            {[
                              { id: 'f1_winner' as const, label: 'Race Winner' },
                              { id: 'f1_podium' as const, label: 'Podium Top 3' },
                            ].map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  sfx.click();
                                  setF1Market(m.id);
                                }}
                                className={`h-9 rounded-lg text-xs font-bold ${
                                  f1Market === m.id
                                    ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                                    : 'text-[#9A9A9A]'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="f1-driver-select" className="mb-1 block text-xs text-[#9A9A9A]">
                            Driver
                          </label>
                          <select
                            id="f1-driver-select"
                            value={f1Driver}
                            onChange={(e) => setF1Driver(e.target.value)}
                            className="h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm font-medium text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                          >
                            {(f1Data.drivers.length > 0
                              ? f1Data.drivers.map((d) => d.name)
                              : DEFAULT_F1_DRIVERS
                            ).map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="f1-odds-input" className="mb-1 block text-xs text-[#9A9A9A]">
                            Pre-Match Decimal Odds
                          </label>
                          <input
                            id="f1-odds-input"
                            type="number"
                            step="0.05"
                            min="1.01"
                            value={f1OddsInput}
                            onChange={(e) => setF1OddsInput(e.target.value)}
                            className="tabular-nums h-11 w-full rounded-xl border border-[#262626] bg-[#1F1F1F] px-3 text-sm font-semibold text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>
                      </div>

                      {(() => {
                        const chosenRace = f1Data.races.find((r) => r.round === f1SelectedRound);
                        const locked = chosenRace
                          ? getMatchCountdown(chosenRace.commenceTimeIso).isStarted
                          : true;
                        return (
                          <button
                            type="button"
                            disabled={locked}
                            onClick={handleAddF1Selection}
                            className="btn-gold flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs font-bold"
                          >
                            {locked ? (
                              <>
                                <Lock className="h-3.5 w-3.5" />
                                <span>Race Started — Betting Closed</span>
                              </>
                            ) : (
                              <>
                                <Plus className="h-4 w-4" />
                                <span>Add to Bet Slip</span>
                              </>
                            )}
                          </button>
                        );
                      })()}
                    </div>

                    {/* Latest Finished F1 Podium */}
                    {f1Data.lastResult && (
                      <div className="rounded-2xl border border-[#262626] bg-[#171717] p-5">
                        <h3 className="font-heading mb-3 text-sm font-bold text-[#F5F5F5]">
                          Latest Result: {f1Data.lastResult.raceName} ({f1Data.lastResult.date})
                        </h3>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {f1Data.lastResult.results.slice(0, 3).map((r) => (
                            <div
                              key={r.driverName}
                              className="rounded-xl border border-[#262626] bg-[#121212] p-3 text-xs"
                            >
                              <span className="font-heading text-sm font-extrabold text-[#D4AF37]">
                                P{r.position}
                              </span>
                              <p className="mt-1 font-bold text-[#F5F5F5]">{r.driverName}</p>
                              <p className="text-[11px] text-[#9A9A9A]">
                                {r.constructorName} · {r.timeText}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            ) : (
              /* Cricket / Football / UFC Fixtures */
              <>
                {/* League Pills + Manual Refresh Odds */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {loadingLeagues && currentLeagues.length === 0 ? (
                      <span className="flex items-center gap-1.5 px-2 text-xs text-[#9A9A9A]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4AF37]" />
                        Loading leagues…
                      </span>
                    ) : currentLeagues.length === 0 ? (
                      <span className="px-2 text-xs text-[#9A9A9A]">
                        No active leagues found right now.
                      </span>
                    ) : (
                      currentLeagues.map((lg) => {
                        const active = lg.key === currentLeagueKey;
                        return (
                          <button
                            key={lg.key}
                            type="button"
                            onClick={() => {
                              sfx.click();
                              setSelectedLeagueKeyByCat((prev) => ({
                                ...prev,
                                [activeTab]: lg.key,
                              }));
                              if (!fixturesByLeague[lg.key]) {
                                void loadLeagueOdds(lg.key, false);
                              }
                            }}
                            className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/40'
                                : 'bg-[#121212] text-[#9A9A9A] hover:text-[#F5F5F5]'
                            }`}
                          >
                            {lg.title}
                          </button>
                        );
                      })
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={loadingOdds || loadingLeagues}
                    onClick={() => {
                      sfx.click();
                      if (currentLeagueKey) {
                        void loadLeagueOdds(currentLeagueKey, true);
                      } else {
                        void loadCategoryData(activeTab, true);
                      }
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#262626] bg-[#121212] px-3 text-xs font-semibold text-[#F5F5F5] hover:border-[#D4AF37]/40 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingOdds ? 'animate-spin text-[#D4AF37]' : ''}`}
                    />
                    <span>Refresh Odds</span>
                  </button>
                </div>

                {feedError && (
                  <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
                    {feedError}
                  </div>
                )}

                {loadingOdds && currentFixtures.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262626] bg-[#171717] p-10 text-xs text-[#9A9A9A]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
                    <span>Fetching pre-match odds…</span>
                  </div>
                ) : currentFixtures.length === 0 ? (
                  <div className="rounded-2xl border border-[#262626] bg-[#171717] p-8 text-center">
                    <Flame className="mx-auto mb-2.5 h-6 w-6 text-[#D4AF37]/60" />
                    <p className="font-heading text-sm font-bold text-[#F5F5F5]">
                      No Upcoming Fixtures Available
                    </p>
                    <p className="mt-1 text-xs text-[#9A9A9A]">
                      Try selecting another league above or click Refresh Odds.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {currentFixtures.map((fix) => {
                      const countdown = getMatchCountdown(fix.commenceTime);
                      const eventTitle = `${fix.homeTeam} vs ${fix.awayTeam}`;

                      const buildSel = (
                        market: 'h2h' | 'totals',
                        selectionName: string,
                        odds: number,
                        point?: number,
                      ): BetSlipSelection => ({
                        id: `${fix.id}_${market}_${selectionName}`,
                        sportCategory: activeTab,
                        sportKey: fix.sportKey,
                        leagueTitle: fix.sportTitle,
                        eventId: fix.id,
                        eventName: eventTitle,
                        homeTeam: fix.homeTeam,
                        awayTeam: fix.awayTeam,
                        commenceTime: fix.commenceTime,
                        market,
                        selectionName,
                        odds,
                        ...(point !== undefined ? { point } : {}),
                      });

                      const h2hOptions: Array<{ label: string; odds: number | null }> = [
                        { label: fix.homeTeam, odds: fix.homeOdds },
                        ...(fix.drawOdds !== null ? [{ label: 'Draw', odds: fix.drawOdds }] : []),
                        { label: fix.awayTeam, odds: fix.awayOdds },
                      ];

                      return (
                        <div
                          key={fix.id}
                          className="rounded-2xl border border-[#262626] bg-[#171717] p-4 transition-colors hover:border-[#2F2F2F]"
                        >
                          {/* Match Top Bar */}
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-2 text-[#9A9A9A]">
                              <Clock className="h-3.5 w-3.5 text-[#D4AF37]" />
                              <span className="tabular-nums font-medium text-[#F5F5F5]">
                                {formatMatchIST(fix.commenceTime)} IST
                              </span>
                              <span>·</span>
                              <span>{fix.sportTitle}</span>
                            </div>

                            {countdown.isStarted ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#FCA5A5]">
                                <Lock className="h-2.5 w-2.5" />
                                {countdown.label}
                              </span>
                            ) : (
                              <span className="tabular-nums rounded-full border border-[#00E701]/30 bg-[#00E701]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#00E701]">
                                {countdown.label}
                              </span>
                            )}
                          </div>

                          {/* Matchup Title */}
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <p className="font-heading text-sm font-bold text-[#F5F5F5]">
                              {fix.homeTeam}{' '}
                              <span className="mx-1 text-xs font-normal text-[#9A9A9A]">vs</span>{' '}
                              {fix.awayTeam}
                            </p>
                          </div>

                          {/* Odds Buttons */}
                          {countdown.isStarted ? (
                            <div className="flex h-11 items-center justify-center gap-2 rounded-xl border border-[#262626] bg-[#121212] text-xs font-semibold text-[#9A9A9A]">
                              <Lock className="h-3.5 w-3.5 text-[#EF4444]" />
                              <span>Pre-Match Window Closed</span>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div
                                className={`grid gap-2 ${
                                  h2hOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                                }`}
                              >
                                {h2hOptions.map((opt) => {
                                  if (opt.odds === null) {
                                    return (
                                      <div
                                        key={opt.label}
                                        className="flex h-12 items-center justify-center rounded-xl border border-[#262626] bg-[#121212] text-xs text-[#9A9A9A]/50"
                                      >
                                        —
                                      </div>
                                    );
                                  }

                                  const sel = buildSel('h2h', opt.label, opt.odds);
                                  const isSelected = slipSelections.some((s) => s.id === sel.id);
                                  return (
                                    <button
                                      key={opt.label}
                                      type="button"
                                      onClick={() => toggleSelection(sel)}
                                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 transition-all active:scale-[0.98] ${
                                        isSelected
                                          ? 'border-[#F5E6A8] bg-[#D4AF37] text-[#080808] shadow-[0_0_18px_rgba(212,175,55,0.28)]'
                                          : 'border-[#262626] bg-[#1F1F1F] text-[#F5F5F5] hover:border-[#D4AF37]/50'
                                      }`}
                                    >
                                      <span
                                        className={`max-w-full truncate text-[10px] font-semibold ${
                                          isSelected ? 'text-[#080808]/80' : 'text-[#9A9A9A]'
                                        }`}
                                      >
                                        {opt.label}
                                      </span>
                                      <span className="tabular-nums text-sm font-extrabold">
                                        {opt.odds.toFixed(2)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Totals Row if available */}
                              {fix.totals &&
                                (fix.totals.overOdds !== null || fix.totals.underOdds !== null) && (
                                  <div className="grid grid-cols-2 gap-2">
                                    {fix.totals.overOdds !== null &&
                                      (() => {
                                        const label = `Over ${fix.totals!.point}`;
                                        const sel = buildSel(
                                          'totals',
                                          label,
                                          fix.totals!.overOdds!,
                                          fix.totals!.point,
                                        );
                                        const isSelected = slipSelections.some(
                                          (s) => s.id === sel.id,
                                        );
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => toggleSelection(sel)}
                                            className={`flex h-10 items-center justify-between rounded-xl border px-3 text-xs font-bold transition-all ${
                                              isSelected
                                                ? 'border-[#F5E6A8] bg-[#D4AF37] text-[#080808]'
                                                : 'border-[#262626] bg-[#1A1A1A] text-[#F5F5F5] hover:border-[#D4AF37]/45'
                                            }`}
                                          >
                                            <span>{label}</span>
                                            <span className="tabular-nums">
                                              {fix.totals!.overOdds!.toFixed(2)}
                                            </span>
                                          </button>
                                        );
                                      })()}

                                    {fix.totals.underOdds !== null &&
                                      (() => {
                                        const label = `Under ${fix.totals!.point}`;
                                        const sel = buildSel(
                                          'totals',
                                          label,
                                          fix.totals!.underOdds!,
                                          fix.totals!.point,
                                        );
                                        const isSelected = slipSelections.some(
                                          (s) => s.id === sel.id,
                                        );
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => toggleSelection(sel)}
                                            className={`flex h-10 items-center justify-between rounded-xl border px-3 text-xs font-bold transition-all ${
                                              isSelected
                                                ? 'border-[#F5E6A8] bg-[#D4AF37] text-[#080808]'
                                                : 'border-[#262626] bg-[#1A1A1A] text-[#F5F5F5] hover:border-[#D4AF37]/45'
                                            }`}
                                          >
                                            <span>{label}</span>
                                            <span className="tabular-nums">
                                              {fix.totals!.underOdds!.toFixed(2)}
                                            </span>
                                          </button>
                                        );
                                      })()}
                                  </div>
                                )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right Sticky Bet Slip (Desktop >= 1024px) */}
          <aside className="hidden lg:block">
            <div className="sticky top-20 rounded-2xl border border-[#262626] bg-[#171717] p-4 shadow-2xl">
              {renderBetSlipContent()}
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Floating Bet Slip Pill */}
      {activeTab !== 'slips' && slipSelections.length > 0 && !mobileSlipOpen && (
        <div className="fixed right-4 bottom-20 left-4 z-30 lg:hidden">
          <button
            type="button"
            onClick={() => {
              sfx.click();
              setMobileSlipOpen(true);
            }}
            className="btn-gold flex h-12 w-full items-center justify-between rounded-2xl px-4 text-xs font-extrabold shadow-2xl"
          >
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4" />
              <span>
                Bet Slip ({slipSelections.length}{' '}
                {slipSelections.length === 1 ? 'Pick' : 'Picks'})
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="tabular-nums">
                {slipMode === 'multi' ? `${multiTotalOdds.toFixed(2)}×` : 'Open'}
              </span>
              <ChevronRight className="h-4 w-4" />
            </div>
          </button>
        </div>
      )}

      {/* Mobile Slide-Up Bet Slip Drawer */}
      {mobileSlipOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/75 backdrop-blur-xs lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSlipOpen(false);
          }}
        >
          <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border-t border-[#262626] bg-[#171717] p-4 pb-8">
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileSlipOpen(false)}
                className="rounded-lg p-1.5 text-[#9A9A9A] hover:bg-[#1F1F1F]"
                aria-label="Close Bet Slip"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderBetSlipContent()}
          </div>
        </div>
      )}
    </div>
  );
}
