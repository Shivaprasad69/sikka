import { useCallback, useEffect, useState } from 'react';
import { Loader2, AlertTriangle, X, ShieldAlert } from 'lucide-react';
import { WalletProvider, useWallet } from './context/WalletContext';
import { SyncProvider, useSync } from './context/SyncContext';
import { ToastProvider } from './components/Toast';
import { SignInScreen } from './components/SignInScreen';
import { Shell } from './components/Shell';
import { VaultModal } from './components/VaultModal';
import { SeasonCompleteModal } from './components/SeasonCompleteModal';
import { HomeView } from './views/HomeView';
import { MinesView } from './views/MinesView';
import { PlinkoView } from './views/PlinkoView';
import { BlackjackView } from './views/BlackjackView';
import { SportsView } from './views/SportsView';
import { InsightsView } from './views/InsightsView';
import { MyBetsView } from './views/MyBetsView';
import { PrestigeView } from './views/PrestigeView';
import { StoreView } from './views/StoreView';
import { SettingsView } from './views/SettingsView';
import { formatINR } from './lib/format';
import type { AppRoute } from './types/casino';

const ROUTE_TO_PATH: Record<AppRoute, string> = {
  home: '/',
  mines: '/mines',
  blackjack: '/blackjack',
  plinko: '/plinko',
  sports: '/sports',
  bets: '/bets',
  insights: '/insights',
  prestige: '/prestige',
  store: '/store',
  settings: '/settings',
};

function parseRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const match = (Object.entries(ROUTE_TO_PATH) as Array<[AppRoute, string]>).find(
    ([, p]) => p === path,
  );
  return match ? match[0] : 'home';
}

function SikkaAppContent() {
  const { user, authLoading, walletError, isInDebt, flushPendingBets } = useWallet();
  const {
    recentPenalties,
    dismissPenalties,
    completedSeasonArchive,
    dismissSeasonModal,
  } = useSync();
  const [route, setRouteState] = useState<AppRoute>(parseRouteFromLocation);
  const [vaultOpen, setVaultOpen] = useState(false);

  const navigate = useCallback((next: AppRoute) => {
    setRouteState(next);
    const targetPath = ROUTE_TO_PATH[next];
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setRouteState(parseRouteFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openVault = useCallback(() => {
    void flushPendingBets();
    setVaultOpen(true);
  }, [flushPendingBets]);

  if (authLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#080808] text-[#F5F5F5]">
        <img
          src="/sikka-logo.png"
          alt="SIKKA"
          className="h-14 w-14 animate-pulse rounded-2xl border border-[#D4AF37]/30 bg-[#121212] object-contain p-1.5"
        />
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9A9A9A] uppercase">
          <Loader2 className="h-4 w-4 animate-spin text-[#D4AF37]" />
          <span>Loading SIKKA</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <SignInScreen />;
  }

  return (
    <>
      <Shell route={route} onNavigate={navigate} onOpenVault={openVault}>
        {walletError && (
          <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>Firestore sync notice: {walletError}</span>
          </div>
        )}

        {recentPenalties.length > 0 && (
          <div
            role="status"
            className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-[#EF4444]/45 bg-[#2A0E0E]/90 px-4 py-3 text-xs text-[#FEE2E2] shadow-lg"
          >
            <div className="flex min-w-0 items-start gap-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <div className="min-w-0 space-y-1">
                <p className="font-bold text-[#FCA5A5]">
                  Missed-Day Study Penalties Applied ({recentPenalties.length} day
                  {recentPenalties.length === 1 ? '' : 's'})
                </p>
                <p className="tabular-nums text-[11px] text-[#FECACA]/90">
                  {recentPenalties
                    .map(
                      (p) =>
                        `${p.dateKey}: -${formatINR(p.amount)} (${p.reason === 'missed' ? '0m studied' : 'withered <25m'})`,
                    )
                    .join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissPenalties}
              className="rounded-lg p-1 text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/20"
              aria-label="Dismiss penalty alert"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {route === 'home' && <HomeView onNavigate={navigate} isInDebt={isInDebt} />}

        {route === 'mines' && (
          <MinesView onBack={() => navigate('home')} onOpenVault={openVault} />
        )}

        {route === 'plinko' && (
          <PlinkoView onBack={() => navigate('home')} onOpenVault={openVault} />
        )}

        {route === 'blackjack' && (
          <BlackjackView onBack={() => navigate('home')} onOpenVault={openVault} />
        )}

        {route === 'sports' && <SportsView />}

        {route === 'bets' && <MyBetsView />}
        {route === 'insights' && <InsightsView />}
        {route === 'prestige' && <PrestigeView />}
        {route === 'store' && <StoreView />}
        {route === 'settings' && <SettingsView />}
      </Shell>

      <VaultModal open={vaultOpen} onClose={() => setVaultOpen(false)} />
      <SeasonCompleteModal
        archive={completedSeasonArchive}
        onClose={dismissSeasonModal}
      />
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <WalletProvider>
        <SyncProvider>
          <SikkaAppContent />
        </SyncProvider>
      </WalletProvider>
    </ToastProvider>
  );
}
