import type { HandOutcome, PlayingCardData, Suit } from '../lib/blackjackEngine';

interface PlayingCardProps {
  card?: PlayingCardData;
  faceDown?: boolean;
  turbo?: boolean;
  outcome?: HandOutcome;
  index?: number;
  compact?: boolean;
}

function SuitSvg({ suit, className = 'h-4 w-4' }: { suit: Suit; className?: string }) {
  if (suit === 'spades') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M12 2C9.2 6.2 4 10 4 14.3c0 2.6 2 4.5 4.4 4.5 1.3 0 2.4-.6 3-1.5-.2 1.8-.9 3.4-2.4 4.7h6c-1.5-1.3-2.2-2.9-2.4-4.7.6.9 1.7 1.5 3 1.5 2.4 0 4.4-1.9 4.4-4.5C20 10 14.8 6.2 12 2z" />
      </svg>
    );
  }
  if (suit === 'hearts') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
    );
  }
  if (suit === 'diamonds') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M12 2L4.5 12 12 22l7.5-10L12 2z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 2.5a4.2 4.2 0 0 0-4.2 4.2c0 1.4.7 2.7 1.8 3.4a4.4 4.4 0 0 0-6.1 4c0 2.4 2 4.4 4.4 4.4 1.5 0 2.8-.7 3.6-1.9-.2 1.7-.9 3.2-2.2 4.4h5.4c-1.3-1.2-2-2.7-2.2-4.4.8 1.2 2.1 1.9 3.6 1.9 2.4 0 4.4-2 4.4-4.4a4.4 4.4 0 0 0-6.1-4c1.1-.7 1.8-2 1.8-3.4A4.2 4.2 0 0 0 12 2.5z" />
    </svg>
  );
}

export function CardBackArt() {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border border-[#D4AF37]/65 bg-[#111111] p-1.5 shadow-xl">
      {/* Outer geometric gold hairline frame */}
      <div className="flex h-full w-full items-center justify-center rounded-lg border border-[#D4AF37]/35 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.12)_0%,transparent_72%)] p-1">
        <div className="flex h-full w-full items-center justify-center rounded-md border border-[#D4AF37]/20">
          {/* Hexagonal SIKKA S Emblem */}
          <svg viewBox="0 0 48 48" className="h-9 w-9 sm:h-10 sm:w-10" fill="none" aria-hidden="true">
            <polygon
              points="24,3 42,13.5 42,34.5 24,45 6,34.5 6,13.5"
              fill="#171717"
              stroke="#D4AF37"
              strokeWidth="1.8"
            />
            <polygon
              points="24,7.5 38,15.6 38,32.4 24,40.5 10,32.4 10,15.6"
              stroke="#F5E6A8"
              strokeOpacity="0.35"
              strokeWidth="1"
            />
            <text
              x="24"
              y="29.5"
              textAnchor="middle"
              fill="#D4AF37"
              fontSize="17"
              fontWeight="800"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              S
            </text>
          </svg>
        </div>
      </div>
    </div>
  );
}

function getOutcomeBorderClass(outcome?: HandOutcome): string {
  if (outcome === 'blackjack' || outcome === 'win') {
    return 'ring-2 ring-[#00E701] shadow-[0_0_22px_rgba(0,231,1,0.32)]';
  }
  if (outcome === 'bust' || outcome === 'lose') {
    return 'ring-2 ring-[#EF4444] shadow-[0_0_20px_rgba(239,68,68,0.28)]';
  }
  if (outcome === 'push') {
    return 'ring-2 ring-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.28)]';
  }
  return 'ring-1 ring-black/15 shadow-[0_10px_24px_rgba(0,0,0,0.55)]';
}

export function PlayingCard({
  card,
  faceDown = false,
  turbo = false,
  outcome,
  index = 0,
  compact = false,
}: PlayingCardProps) {
  const isRed = card ? card.suit === 'hearts' || card.suit === 'diamonds' : false;
  const inkColor = isRed ? 'text-[#DC2626]' : 'text-[#111111]';

  const sizeClass = compact
    ? 'h-[88px] w-[62px] sm:h-[106px] sm:w-[74px]'
    : 'h-[100px] w-[70px] sm:h-[122px] sm:w-[86px]';

  const overlapMargin =
    index === 0 ? '' : compact ? '-ml-6 sm:-ml-7' : '-ml-7 sm:-ml-8';

  const dealAnim = turbo ? 'animate-sikka-deal-turbo' : 'animate-sikka-deal';
  const flipDuration = turbo ? 'duration-150' : 'duration-450';
  const outcomeBorder = !faceDown ? getOutcomeBorderClass(outcome) : 'ring-1 ring-[#D4AF37]/40 shadow-[0_10px_24px_rgba(0,0,0,0.6)]';

  return (
    <div
      className={`relative shrink-0 select-none ${sizeClass} ${overlapMargin} ${dealAnim}`}
      style={{ perspective: '900px', zIndex: index + 1 }}
    >
      <div
        className={`relative h-full w-full transition-transform ${flipDuration} ease-out`}
        style={{
          transformStyle: 'preserve-3d',
          transform: faceDown ? 'rotateY(180deg)' : 'rotateY(0deg)',
        }}
      >
        {/* Front Face */}
        <div
          className={`absolute inset-0 flex flex-col justify-between overflow-hidden rounded-xl bg-[#F8F8F8] p-1.5 sm:p-2 ${outcomeBorder}`}
          style={{ backfaceVisibility: 'hidden' }}
        >
          {card && (
            <>
              {/* Top-left rank & suit */}
              <div className={`flex flex-col items-center self-start leading-none ${inkColor}`}>
                <span className="font-heading text-xs font-extrabold tracking-tight sm:text-sm">
                  {card.rank}
                </span>
                <SuitSvg suit={card.suit} className="mt-0.5 h-2.5 w-2.5 sm:h-3 sm:w-3" />
              </div>

              {/* Center large suit */}
              <div className={`flex items-center justify-center ${inkColor}`}>
                <SuitSvg
                  suit={card.suit}
                  className={compact ? 'h-6 w-6 sm:h-7 sm:w-7' : 'h-7 w-7 sm:h-9 sm:w-9'}
                />
              </div>

              {/* Bottom-right mirrored rank & suit */}
              <div
                className={`flex rotate-180 flex-col items-center self-end leading-none ${inkColor}`}
              >
                <span className="font-heading text-xs font-extrabold tracking-tight sm:text-sm">
                  {card.rank}
                </span>
                <SuitSvg suit={card.suit} className="mt-0.5 h-2.5 w-2.5 sm:h-3 sm:w-3" />
              </div>
            </>
          )}
        </div>

        {/* Back Face */}
        <div
          className="absolute inset-0 rounded-xl"
          style={{
            backfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
          }}
        >
          <CardBackArt />
        </div>
      </div>
    </div>
  );
}
