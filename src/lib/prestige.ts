import { roundINR } from './format';
import type { PrestigeTierId } from '../types/casino';

export interface PrestigeTierDef {
  id: PrestigeTierId;
  name: string;
  minNetWorth: number;
  rangeLabel: string;
  accentHex: string;
  rimStops: [string, string, string];
  faceStops: [string, string];
  emblemColor: string;
  description: string;
}

export const PRESTIGE_TIERS: PrestigeTierDef[] = [
  {
    id: 'broken_stone',
    name: 'Broken Stone',
    minNetWorth: -Infinity,
    rangeLabel: '< ₹0.00',
    accentHex: '#71717A',
    rimStops: ['#52525B', '#3F3F46', '#27272A'],
    faceStops: ['#27272A', '#18181B'],
    emblemColor: '#71717A',
    description: 'Ended the month in debt.',
  },
  {
    id: 'bronze',
    name: 'Bronze',
    minNetWorth: 0,
    rangeLabel: '₹0.00 – ₹1,499.99',
    accentHex: '#CD7F32',
    rimStops: ['#E5A96D', '#CD7F32', '#7C4A1D'],
    faceStops: ['#3A2310', '#1C1108'],
    emblemColor: '#E5A96D',
    description: 'Debt-free foundation.',
  },
  {
    id: 'silver',
    name: 'Silver',
    minNetWorth: 1500,
    rangeLabel: '₹1,500.00 – ₹3,499.99',
    accentHex: '#D1D5DB',
    rimStops: ['#F3F4F6', '#D1D5DB', '#6B7280'],
    faceStops: ['#2B2F36', '#14161A'],
    emblemColor: '#F3F4F6',
    description: 'Consistent weekly discipline.',
  },
  {
    id: 'gold',
    name: 'Gold',
    minNetWorth: 3500,
    rangeLabel: '₹3,500.00 – ₹6,999.99',
    accentHex: '#D4AF37',
    rimStops: ['#F5E6A8', '#D4AF37', '#B8860B'],
    faceStops: ['#2A220A', '#120E04'],
    emblemColor: '#F5E6A8',
    description: 'Signature SIKKA standard.',
  },
  {
    id: 'diamond',
    name: 'Diamond',
    minNetWorth: 7000,
    rangeLabel: '₹7,000.00 – ₹12,499.99',
    accentHex: '#38BDF8',
    rimStops: ['#E0F2FE', '#38BDF8', '#0284C7'],
    faceStops: ['#0E2433', '#07131C'],
    emblemColor: '#E0F2FE',
    description: 'Crystalline precision & bankroll control.',
  },
  {
    id: 'ruby',
    name: 'Ruby',
    minNetWorth: 12500,
    rangeLabel: '₹12,500.00 – ₹24,999.99',
    accentHex: '#E11D48',
    rimStops: ['#FDA4AF', '#E11D48', '#881337'],
    faceStops: ['#2E0B16', '#14050A'],
    emblemColor: '#FDA4AF',
    description: 'Royal high-roller discipline.',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    minNetWorth: 25000,
    rangeLabel: '₹25,000.00+',
    accentHex: '#10B981',
    rimStops: ['#A7F3D0', '#10B981', '#065F46'],
    faceStops: ['#0A291E', '#04140E'],
    emblemColor: '#A7F3D0',
    description: 'Apex habit & casino mastery.',
  },
];

export function getPrestigeTier(netWorth: number): PrestigeTierDef {
  const clean = roundINR(netWorth);
  for (let i = PRESTIGE_TIERS.length - 1; i >= 0; i--) {
    if (clean >= PRESTIGE_TIERS[i].minNetWorth) {
      return PRESTIGE_TIERS[i];
    }
  }
  return PRESTIGE_TIERS[0];
}

export function getPrestigeTierById(id: PrestigeTierId): PrestigeTierDef {
  return PRESTIGE_TIERS.find((t) => t.id === id) ?? PRESTIGE_TIERS[1];
}

export function getNextPrestigeProgress(netWorth: number): {
  currentTier: PrestigeTierDef;
  nextTier: PrestigeTierDef | null;
  remainingAmount: number;
  progressPct: number;
} {
  const clean = roundINR(netWorth);
  const currentTier = getPrestigeTier(clean);
  const idx = PRESTIGE_TIERS.findIndex((t) => t.id === currentTier.id);
  const nextTier = idx >= 0 && idx < PRESTIGE_TIERS.length - 1 ? PRESTIGE_TIERS[idx + 1] : null;

  if (!nextTier) {
    return {
      currentTier,
      nextTier: null,
      remainingAmount: 0,
      progressPct: 100,
    };
  }

  const floor = currentTier.minNetWorth === -Infinity ? -2000 : currentTier.minNetWorth;
  const span = nextTier.minNetWorth - floor;
  const gained = Math.max(0, clean - floor);
  const progressPct = span > 0 ? Math.min(100, Math.round((gained / span) * 100)) : 0;
  const remainingAmount = Math.max(0, roundINR(nextTier.minNetWorth - clean));

  return {
    currentTier,
    nextTier,
    remainingAmount,
    progressPct,
  };
}

export function getDaysRemainingInMonth(now = new Date()): number {
  const year = now.getFullYear();
  const month = now.getMonth();
  const nextFirst = new Date(year, month + 1, 1);
  const todayStart = new Date(year, month, now.getDate());
  return Math.max(1, Math.round((nextFirst.getTime() - todayStart.getTime()) / 86_400_000));
}

export function getNextResetLabel(seasonKey: string): string {
  const [yStr, mStr] = seasonKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return '1st of next month';
  }
  const nextMonthDate = new Date(y, m, 1); // m is 1-based, so Date(y, m, 1) is 1st of next month
  return nextMonthDate.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatSeasonLabel(seasonKey: string): string {
  const [yStr, mStr] = seasonKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return seasonKey;
  }
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}
