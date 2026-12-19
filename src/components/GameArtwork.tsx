export function MinesArtwork() {
  return (
    <svg
      viewBox="0 0 320 200"
      className="h-full w-full"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="minesGlow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#080808" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="goldGem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F5E6A8" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#B8860B" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="#101010" />
      <rect width="320" height="200" fill="url(#minesGlow)" />

      {/* Subtle 5x3 geometric tile grid */}
      {[0, 1, 2, 3, 4].map((col) =>
        [0, 1, 2].map((row) => {
          const x = 44 + col * 48;
          const y = 30 + row * 48;
          const isCenter = col === 2 && row === 1;
          const isDanger = col === 4 && row === 0;
          return (
            <g key={`${col}-${row}`}>
              <rect
                x={x}
                y={y}
                width="40"
                height="40"
                rx="8"
                fill={isCenter ? '#1E1A10' : isDanger ? '#1D1111' : '#171717'}
                stroke={isCenter ? '#D4AF37' : isDanger ? '#EF4444' : '#262626'}
                strokeOpacity={isCenter ? 0.9 : isDanger ? 0.55 : 1}
                strokeWidth="1.2"
              />
            </g>
          );
        }),
      )}

      {/* Highlighted Gold Gem in center tile */}
      <g transform="translate(160 98)">
        <polygon points="0,-16 14,-4 9,14 -9,14 -14,-4" fill="url(#goldGem)" />
        <polygon points="0,-16 14,-4 0,0 -14,-4" fill="#F5E6A8" fillOpacity="0.45" />
        <polygon points="0,0 14,-4 9,14 0,14" fill="#B8860B" fillOpacity="0.45" />
      </g>

      {/* Secondary revealed gem */}
      <g transform="translate(112 50) scale(0.7)">
        <polygon points="0,-15 13,-3 8,13 -8,13 -13,-3" fill="url(#goldGem)" fillOpacity="0.8" />
      </g>

      {/* Danger Mine emblem top-right */}
      <g transform="translate(256 50)">
        <circle cx="0" cy="0" r="8" fill="#EF4444" fillOpacity="0.22" stroke="#EF4444" strokeWidth="1.4" />
        <line x1="-11" y1="0" x2="11" y2="0" stroke="#EF4444" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="0" y1="-11" x2="0" y2="11" stroke="#EF4444" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="0" cy="0" r="3" fill="#EF4444" />
      </g>
    </svg>
  );
}

export function BlackjackArtwork() {
  return (
    <svg
      viewBox="0 0 320 200"
      className="h-full w-full"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="bjGlow" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#080808" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="cardEdge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F5E6A8" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#8C6505" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="#101010" />
      <rect width="320" height="200" fill="url(#bjGlow)" />

      {/* Table arc */}
      <path
        d="M36 168 C90 132, 230 132, 284 168"
        stroke="#D4AF37"
        strokeOpacity="0.25"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />

      {/* Back card */}
      <g transform="translate(115 44) rotate(-11)">
        <rect
          x="0"
          y="0"
          width="74"
          height="104"
          rx="10"
          fill="#171717"
          stroke="#2E2E2E"
          strokeWidth="1.5"
        />
        <rect
          x="8"
          y="8"
          width="58"
          height="88"
          rx="6"
          stroke="#D4AF37"
          strokeOpacity="0.3"
          strokeWidth="1"
        />
        <text
          x="16"
          y="28"
          fill="#9A9A9A"
          fontSize="14"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          K
        </text>
      </g>

      {/* Front Ace of Spades card */}
      <g transform="translate(142 36) rotate(8)">
        <rect
          x="0"
          y="0"
          width="78"
          height="108"
          rx="10"
          fill="#141414"
          stroke="url(#cardEdge)"
          strokeWidth="1.8"
        />
        <text
          x="11"
          y="25"
          fill="#F5E6A8"
          fontSize="16"
          fontWeight="800"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          A
        </text>
        {/* Center gold spade */}
        <path
          d="M39 36 C39 36 22 52 22 63 C22 70 28 74 34 72 C36 71 38 69 39 67 C40 69 42 71 44 72 C50 74 56 70 56 63 C56 52 39 36 39 36 Z"
          fill="url(#cardEdge)"
        />
        <path d="M36 69 L34 80 L44 80 L42 69 Z" fill="url(#cardEdge)" />
      </g>

      {/* 21 Chip Badge */}
      <g transform="translate(232 138)">
        <circle cx="0" cy="0" r="18" fill="#171717" stroke="#D4AF37" strokeWidth="1.6" />
        <circle cx="0" cy="0" r="13" stroke="#D4AF37" strokeOpacity="0.4" strokeDasharray="3 2" />
        <text
          x="0"
          y="5"
          textAnchor="middle"
          fill="#F5E6A8"
          fontSize="12"
          fontWeight="800"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          21
        </text>
      </g>
    </svg>
  );
}

export function PlinkoArtwork() {
  const rows = [3, 4, 5, 6, 7];
  return (
    <svg
      viewBox="0 0 320 200"
      className="h-full w-full"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="plinkoGlow" cx="50%" cy="35%" r="55%">
          <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#080808" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="goldBall" cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#FFF4C7" />
          <stop offset="55%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#8C6505" />
        </radialGradient>
      </defs>
      <rect width="320" height="200" fill="#101010" />
      <rect width="320" height="200" fill="url(#plinkoGlow)" />

      {/* Dropping path hint */}
      <path
        d="M160 22 L150 56 L170 80 L158 104 L172 128"
        stroke="#D4AF37"
        strokeOpacity="0.35"
        strokeWidth="1.5"
        strokeDasharray="3 3"
      />

      {/* Peg pyramid */}
      {rows.map((count, rowIdx) => {
        const y = 44 + rowIdx * 23;
        const spacing = 26;
        const startX = 160 - ((count - 1) * spacing) / 2;
        return Array.from({ length: count }).map((_, pegIdx) => (
          <circle
            key={`${rowIdx}-${pegIdx}`}
            cx={startX + pegIdx * spacing}
            cy={y}
            r="3"
            fill={rowIdx === 2 && pegIdx === 2 ? '#F5E6A8' : '#D4AF37'}
            fillOpacity={rowIdx === 2 && pegIdx === 2 ? 0.95 : 0.6}
          />
        ));
      })}

      {/* Gold Ball */}
      <circle cx="160" cy="24" r="7" fill="url(#goldBall)" />

      {/* Multiplier buckets at bottom */}
      {['16x', '4x', '1.4x', '0.5x', '1.4x', '4x', '16x'].map((mult, idx) => {
        const x = 57 + idx * 30;
        const isEdge = idx === 0 || idx === 6;
        const isMid = idx === 1 || idx === 5;
        return (
          <g key={idx}>
            <rect
              x={x}
              y="156"
              width="25"
              height="20"
              rx="4"
              fill={isEdge ? '#D4AF37' : isMid ? '#29220F' : '#1B1B1B'}
              stroke={isEdge ? '#F5E6A8' : '#2E2E2E'}
              strokeWidth="1"
            />
            <text
              x={x + 12.5}
              y="169"
              textAnchor="middle"
              fill={isEdge ? '#080808' : '#F5E6A8'}
              fontSize="7.5"
              fontWeight="800"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {mult}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
