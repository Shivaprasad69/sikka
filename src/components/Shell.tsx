import React, { useState } from 'react';
import {
  BarChart3,
  Bomb,
  Crown,
  Gamepad2,
  History,
  Home,
  Lock,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Spade,
  Triangle,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { signOutUser } from '../lib/firebase';
import { formatINR } from '../lib/format';
import { sfx } from '../lib/sfx';
import { useSfxState } from '../hooks/useSfxState';
import type { AppRoute } from '../types/casino';

interface ShellProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenVault: () => void;
  children: React.ReactNode;
}

const GAME_ITEMS: Array<{ id: AppRoute; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'mines', label: 'Mines', icon: Bomb },
  { id: 'blackjack', label: 'Blackjack', icon: Spade },
  { id: 'plinko', label: 'Plinko', icon: Triangle },
];

const SECONDARY_ITEMS: Array<{ id: AppRoute; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'bets', label: 'My Bets', icon: History },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'prestige', label: 'Prestige', icon: Crown },
  { id: 'store', label: 'Store', icon: ShoppingBag },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Shell({ route, onNavigate, onOpenVault, children }: ShellProps) {
  const { user, wallet, displayBalance, isInDebt, flushPendingBets } = useWallet();
  const { muted, toggleMute } = useSfxState();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileGamesOpen, setMobileGamesOpen] = useState(false);

  const navigate = (next: AppRoute) => {
    sfx.click();
    onNavigate(next);
    setMobileDrawerOpen(false);
    setMobileGamesOpen(false);
  };

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Player';
  const initials = displayName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const isGameActive = route === 'mines' || route === 'blackjack' || route === 'plinko';

  return (
    <div className="flex min-h-dvh w-full min-w-0 bg-[#080808] text-[#F5F5F5]">
      {/* Desktop Fixed Collapsible Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[#262626] bg-[#121212] transition-all duration-200 lg:flex ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[#262626] ${
            collapsed ? 'justify-center px-2' : 'gap-3 px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex min-w-0 items-center gap-3 text-left"
            title="SIKKA Home"
          >
            <img
              src="/sikka-logo.png"
              alt="SIKKA"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#D4AF37]/30 bg-[#080808] object-contain p-0.5"
            />
            {!collapsed && (
              <span className="font-heading truncate text-lg font-extrabold tracking-[0.2em] text-[#F5F5F5]">
                SIKKA
              </span>
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4" aria-label="Primary">
          <div>
            <button
              type="button"
              onClick={() => navigate('home')}
              title="Casino Home"
              className={`flex h-10 w-full items-center rounded-xl transition-colors ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-3'
              } ${
                route === 'home'
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                  : 'text-[#9A9A9A] hover:bg-[#1A1A1A] hover:text-[#F5F5F5]'
              }`}
            >
              <Home className={`h-4 w-4 shrink-0 ${route === 'home' ? 'text-[#D4AF37]' : ''}`} />
              {!collapsed && <span className="truncate text-sm font-semibold">Casino Home</span>}
            </button>
          </div>

          {/* Games Group */}
          <div>
            {!collapsed && (
              <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                Games
              </p>
            )}
            <div className="space-y-1">
              {GAME_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = route === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    title={label}
                    className={`flex h-10 w-full items-center rounded-xl transition-colors ${
                      collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                    } ${
                      active
                        ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                        : 'text-[#9A9A9A] hover:bg-[#1A1A1A] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#D4AF37]' : ''}`} />
                    {!collapsed && <span className="truncate text-sm font-medium">{label}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sports Group */}
          <div>
            {!collapsed && (
              <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                Sports
              </p>
            )}
            <button
              type="button"
              onClick={() => navigate('sports')}
              title="Sportsbook"
              className={`flex h-10 w-full items-center rounded-xl transition-colors ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-3'
              } ${
                route === 'sports'
                  ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                  : 'text-[#9A9A9A] hover:bg-[#1A1A1A] hover:text-[#F5F5F5]'
              }`}
            >
              <Trophy className={`h-4 w-4 shrink-0 ${route === 'sports' ? 'text-[#D4AF37]' : ''}`} />
              {!collapsed && <span className="truncate text-sm font-medium">Sportsbook</span>}
            </button>
          </div>

          {/* Secondary Group */}
          <div>
            {!collapsed && (
              <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                Account
              </p>
            )}
            <div className="space-y-1">
              {SECONDARY_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = route === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigate(id)}
                    title={label}
                    className={`flex h-10 w-full items-center rounded-xl transition-colors ${
                      collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                    } ${
                      active
                        ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                        : 'text-[#9A9A9A] hover:bg-[#1A1A1A] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#D4AF37]' : ''}`} />
                    {!collapsed && <span className="truncate text-sm font-medium">{label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Bottom User Profile & Sign Out */}
        <div className="shrink-0 border-t border-[#262626] p-2.5">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full border border-[#262626] object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#D4AF37]/30 bg-[#1F1F1F] text-xs font-bold text-[#F5E6A8]">
                  {initials}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  sfx.click();
                  void flushPendingBets().finally(() => signOutUser());
                }}
                title="Sign Out"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#EF4444]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#171717] p-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 shrink-0 rounded-full border border-[#262626] object-cover"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/30 bg-[#1F1F1F] text-xs font-bold text-[#F5E6A8]">
                    {initials}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#F5F5F5]">{displayName}</p>
                  <p className="truncate text-[10px] text-[#9A9A9A]">Google Connected</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  sfx.click();
                  void flushPendingBets().finally(() => signOutUser());
                }}
                title="Sign Out"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9A9A9A] transition-colors hover:bg-[#1F1F1F] hover:text-[#EF4444]"
                aria-label="Sign Out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-all duration-200 ${
          collapsed ? 'lg:pl-16' : 'lg:pl-60'
        }`}
      >
        {/* Sticky Top Bar (h-16) */}
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#262626] bg-[#121212]/95 px-3 backdrop-blur-md sm:px-5">
          {/* Left: Mobile Logo/Menu or Desktop Sidebar Collapse */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                sfx.click();
                setCollapsed((prev) => !prev);
              }}
              className="hidden h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5F5F5] lg:flex"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.click();
                setMobileDrawerOpen(true);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#9A9A9A] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex items-center gap-2 lg:hidden"
            >
              <img
                src="/sikka-logo.png"
                alt="SIKKA"
                className="h-8 w-8 rounded-lg border border-[#D4AF37]/30 bg-[#080808] object-contain p-0.5"
              />
              <span className="font-heading hidden text-sm font-extrabold tracking-[0.18em] text-[#F5F5F5] sm:inline">
                SIKKA
              </span>
            </button>
          </div>

          {/* Center Stake-style Wallet Pill */}
          <div className="flex min-w-0 items-center overflow-hidden rounded-xl border border-[#262626] bg-[#080808] p-1 shadow-inner">
            <div className="flex min-w-0 items-center gap-1.5 px-2.5 sm:px-3.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D4AF37]/15 text-xs font-extrabold text-[#D4AF37]">
                ₹
              </span>
              <span
                className={`tabular-nums truncate text-sm font-bold ${
                  isInDebt ? 'text-[#EF4444]' : 'text-[#F5F5F5]'
                }`}
              >
                {formatINR(displayBalance)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                sfx.click();
                onOpenVault();
              }}
              className="btn-gold flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold sm:px-3.5"
              aria-label="Open Vault"
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Vault</span>
            </button>
          </div>

          {/* Right Controls: Sound Toggle + Store Quick Icon + Vault Quick Badge */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('store')}
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors lg:hidden ${
                route === 'store'
                  ? 'border-[#D4AF37]/50 bg-[#1F1F1F] text-[#D4AF37]'
                  : 'border-[#262626] bg-[#171717] text-[#9A9A9A] hover:border-[#D4AF37]/40 hover:text-[#F5F5F5]'
              }`}
              aria-label="Open SIKKA Store"
              title="SIKKA Store"
            >
              <ShoppingBag className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                sfx.click();
                onOpenVault();
              }}
              className="hidden h-9 items-center gap-2 rounded-xl border border-[#262626] bg-[#171717] px-3 text-xs font-semibold text-[#F5E6A8] transition-colors hover:border-[#D4AF37]/40 md:flex"
              title="Vault Protected Balance"
            >
              <Lock className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span className="tabular-nums">{formatINR(wallet.vaultBalance)}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMuted = toggleMute();
                if (!nextMuted) sfx.click();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#9A9A9A] transition-colors hover:border-[#D4AF37]/40 hover:text-[#F5F5F5]"
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              title={muted ? 'Unmute SFX' : 'Mute SFX'}
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[#EF4444]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#D4AF37]" />
              )}
            </button>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-5 pb-24 sm:px-6 lg:py-7 lg:pb-10">
          {/* Debt Lockout Banner */}
          {isInDebt && (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EF4444]/45 bg-gradient-to-r from-[#EF4444]/20 via-[#EF4444]/10 to-[#171717] px-4 py-3.5 shadow-lg"
            >
              <div className="flex min-w-0 items-start gap-3 sm:items-center">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EF4444]/20 text-[#EF4444]">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <p className="min-w-0 text-xs font-medium leading-relaxed text-[#FEE2E2] sm:text-sm">
                  <strong className="font-bold text-[#EF4444]">
                    Account in Debt ({formatINR(displayBalance)})
                  </strong>{' '}
                  — All tables are locked until you earn back to ₹0.00 or withdraw from Vault.
                </p>
              </div>

              {wallet.vaultBalance > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    sfx.click();
                    onOpenVault();
                  }}
                  className="h-9 shrink-0 rounded-xl border border-[#EF4444]/40 bg-[#171717] px-3.5 text-xs font-bold text-[#F5E6A8] transition-colors hover:border-[#D4AF37]"
                >
                  Clear via Vault ({formatINR(wallet.vaultBalance)})
                </button>
              )}
            </div>
          )}

          {children}
        </main>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="flex h-full w-72 max-w-[82vw] flex-col border-r border-[#262626] bg-[#121212]">
            <div className="flex h-16 items-center justify-between border-b border-[#262626] px-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/sikka-logo.png"
                  alt="SIKKA"
                  className="h-8 w-8 rounded-lg border border-[#D4AF37]/30 bg-[#080808] object-contain p-0.5"
                />
                <span className="font-heading text-base font-extrabold tracking-[0.18em] text-[#F5F5F5]">
                  SIKKA
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9A9A9A] hover:bg-[#1F1F1F]"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-3">
              <button
                type="button"
                onClick={() => navigate('home')}
                className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold ${
                  route === 'home'
                    ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                    : 'text-[#9A9A9A]'
                }`}
              >
                <Home className="h-4 w-4" />
                <span>Casino Home</span>
              </button>

              <div>
                <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                  Games
                </p>
                <div className="space-y-1">
                  {GAME_ITEMS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                        route === id
                          ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                          : 'text-[#9A9A9A]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                  Sports
                </p>
                <button
                  type="button"
                  onClick={() => navigate('sports')}
                  className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                    route === 'sports'
                      ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                      : 'text-[#9A9A9A]'
                  }`}
                >
                  <Trophy className="h-4 w-4" />
                  <span>Sportsbook</span>
                </button>
              </div>

              <div>
                <p className="mb-1.5 px-3 text-[10px] font-bold tracking-widest text-[#9A9A9A]/70 uppercase">
                  Account
                </p>
                <div className="space-y-1">
                  {SECONDARY_ITEMS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                        route === id
                          ? 'bg-[#1F1F1F] text-[#F5E6A8] ring-1 ring-[#D4AF37]/35'
                          : 'text-[#9A9A9A]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-[#262626] p-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#171717] p-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1F1F1F] text-xs font-bold text-[#F5E6A8]">
                      {initials}
                    </div>
                  )}
                  <span className="truncate text-xs font-semibold text-[#F5F5F5]">
                    {displayName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sfx.click();
                    void flushPendingBets().finally(() => signOutUser());
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9A9A9A] hover:text-[#EF4444]"
                  aria-label="Sign Out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Games Quick Picker Sheet */}
      {mobileGamesOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/65 backdrop-blur-xs lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileGamesOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl border-t border-[#262626] bg-[#121212] p-4 pb-24">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-heading text-sm font-bold tracking-wider text-[#F5F5F5] uppercase">
                SIKKA Originals
              </span>
              <button
                type="button"
                onClick={() => setMobileGamesOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9A9A9A]"
                aria-label="Close games menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {GAME_ITEMS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  className={`flex min-h-[72px] flex-col items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold ${
                    route === id
                      ? 'border-[#D4AF37]/50 bg-[#1F1F1F] text-[#F5E6A8]'
                      : 'border-[#262626] bg-[#171717] text-[#F5F5F5]'
                  }`}
                >
                  <Icon className="h-5 w-5 text-[#D4AF37]" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[#262626] bg-[#121212]/95 px-2 pt-1 backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-6 gap-0.5">
          <button
            type="button"
            onClick={() => navigate('home')}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              route === 'home' ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfx.click();
              setMobileGamesOpen((prev) => !prev);
            }}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              isGameActive || mobileGamesOpen ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            <span>Games</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('sports')}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              route === 'sports' ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <Trophy className="h-4 w-4" />
            <span>Sports</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('bets')}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              route === 'bets' ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <History className="h-4 w-4" />
            <span>Bets</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('insights')}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              route === 'insights' ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            <span>Insights</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('settings')}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium ${
              route === 'settings' ? 'text-[#D4AF37]' : 'text-[#9A9A9A]'
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
