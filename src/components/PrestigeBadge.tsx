import { useId } from 'react';
import { getPrestigeTierById } from '../lib/prestige';
import type { PrestigeTierId } from '../types/casino';

interface PrestigeBadgeProps {
  tierId: PrestigeTierId;
  size?: 'sm' | 'md' | 'lg';
  locked?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: 44,
  md: 68,
  lg: 108,
} as const;

export function PrestigeBadge({
  tierId,
  size = 'md',
  locked = false,
  className = '',
}: PrestigeBadgeProps) {
  const uid = useId().replace(/:/g, '');
  const tier = getPrestigeTierById(tierId);
  const px = SIZE_MAP[size];

  const rimGradId = `rim_${tier.id}_${uid}`;
  const faceGradId = `face_${tier.id}_${uid}`;
  const haloGradId = `halo_${tier.id}_${uid}`;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${
        locked ? 'opacity-35 grayscale' : ''
      } ${className}`}
      style={{ width: px, height: px }}
      title={tier.name}
    >
      <svg
        viewBox="0 0 120 120"
        width={px}
        height={px}
        className="overflow-visible"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={`${tier.name} Prestige Coin Badge`}
      >
        <defs>
          <linearGradient id={rimGradId} x1="12" y1="12" x2="108" y2="108" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={tier.rimStops[0]} />
            <stop offset="50%" stopColor={tier.rimStops[1]} />
            <stop offset="100%" stopColor={tier.rimStops[2]} />
          </linearGradient>

          <radialGradient id={faceGradId} cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor={tier.faceStops[0]} />
            <stop offset="100%" stopColor={tier.faceStops[1]} />
          </radialGradient>

          <radialGradient id={haloGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={tier.accentHex} stopOpacity="0.34" />
            <stop offset="100%" stopColor={tier.accentHex} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Apex / Ruby / Diamond ambient halo */}
        {!locked && (tier.id === 'emerald' || tier.id === 'ruby' || tier.id === 'diamond' || tier.id === 'gold') && (
          <circle cx="60" cy="60" r="58" fill={`url(#${haloGradId})`} />
        )}

        {/* Outer metallic coin body */}
        <circle cx="60" cy="60" r="52" fill={`url(#${rimGradId})`} />

        {/* Notched outer coin rim grooves */}
        <circle
          cx="60"
          cy="60"
          r="48.5"
          stroke="#080808"
          strokeOpacity="0.45"
          strokeWidth="2.5"
          strokeDasharray="3.2 4.4"
        />

        {/* Inner recessed coin face */}
        <circle
          cx="60"
          cy="60"
          r="42"
          fill={`url(#${faceGradId})`}
          stroke={`url(#${rimGradId})`}
          strokeWidth="1.6"
        />

        {/* Concentric grooved hairline ring */}
        <circle
          cx="60"
          cy="60"
          r="35.5"
          stroke={tier.rimStops[0]}
          strokeOpacity="0.28"
          strokeWidth="1"
        />

        {/* Diamond facet highlights */}
        {tier.id === 'diamond' && (
          <g opacity="0.25">
            <polygon points="60,18 76,34 60,44 44,34" fill="#E0F2FE" />
            <polygon points="24,60 40,48 44,60 40,72" fill="#BAE6FD" />
            <polygon points="96,60 80,48 76,60 80,72" fill="#BAE6FD" />
          </g>
        )}

        {/* Ruby inner glow */}
        {tier.id === 'ruby' && (
          <circle cx="60" cy="60" r="28" fill="#E11D48" fillOpacity="0.16" />
        )}

        {/* Centered Hexagonal SIKKA S Emblem */}
        <g opacity={tier.id === 'broken_stone' ? 0.5 : 1}>
          <polygon
            points="60,31 85,45.5 85,74.5 60,89 35,74.5 35,45.5"
            fill="#0A0A0A"
            fillOpacity="0.55"
            stroke={`url(#${rimGradId})`}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <polygon
            points="60,36.5 80,48 80,72 60,83.5 40,72 40,48"
            stroke={tier.emblemColor}
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <text
            x="60"
            y="69"
            textAnchor="middle"
            fill={tier.emblemColor}
            fontSize="26"
            fontWeight="800"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            S
          </text>
        </g>

        {/* Broken Stone jagged fracture cracks */}
        {tier.id === 'broken_stone' && (
          <g stroke="#080808" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M26 28 L46 46 L42 56 L58 64 L54 78 L72 95" />
            <path d="M46 46 L63 40 L76 26" strokeWidth="1.8" />
            <path d="M58 64 L78 68 L94 82" strokeWidth="1.6" />
          </g>
        )}
      </svg>
    </div>
  );
}
