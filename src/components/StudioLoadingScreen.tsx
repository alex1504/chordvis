import React from 'react';

interface StudioLoadingScreenProps {
  message: string;
  subtitle?: string;
  fullScreen?: boolean;
}

interface ArpeggioLane {
  /** White-key index 0..6 (C, D, E, F, G, A, B) */
  keyIndex: number;
  /** Animation delay in seconds */
  delaySec: number;
  /** Bar height in px */
  heightPx: number;
  /** Left hand warm coral vs right hand luminous gold */
  hand: 'left' | 'right';
}

// Synchronized C-major-9 arpeggio: C -> G -> D -> E -> B
const ARPEGGIO_NOTES: ArpeggioLane[] = [
  { keyIndex: 0, delaySec: -2.0, heightPx: 34, hand: 'left' },
  { keyIndex: 2, delaySec: -1.52, heightPx: 26, hand: 'right' },
  { keyIndex: 4, delaySec: -1.04, heightPx: 30, hand: 'right' },
  { keyIndex: 6, delaySec: -0.56, heightPx: 24, hand: 'right' },
  { keyIndex: 1, delaySec: -0.08, heightPx: 28, hand: 'left' },
];

const WHITE_KEYS = [0, 1, 2, 3, 4, 5, 6]; // C D E F G A B
// Black key horizontal center offsets (percentage of 7-key octave width)
const BLACK_KEY_OFFSETS = [14.28, 28.57, 57.14, 71.42, 85.71];

export const StudioLoadingScreen: React.FC<StudioLoadingScreenProps> = ({
  message,
  subtitle,
  fullScreen = true,
}) => {
  const laneByKey = new Map<number, ArpeggioLane>(
    ARPEGGIO_NOTES.map((item) => [item.keyIndex, item])
  );

  return (
    <div
      role="status"
      aria-live="polite"
      className={`${
        fullScreen ? 'min-h-screen' : 'min-h-[260px]'
      } w-full bg-[#08090D] flex flex-col items-center justify-center px-6 select-none`}
    >
      {/* Signature Mini Piano Waterfall Stage */}
      <div className="relative w-[224px] rounded-2xl bg-[#0D1018] border border-white/[0.1] shadow-2xl shadow-black/70 overflow-hidden">
        {/* Falling MIDI Notes Well */}
        <div className="relative h-[84px] bg-gradient-to-b from-[#08090D] via-[#0B0D14] to-[#111420] overflow-hidden">
          {/* Subtle vertical pitch guide lines */}
          <div className="absolute inset-0 grid grid-cols-7 pointer-events-none">
            {WHITE_KEYS.map((k) => (
              <div
                key={k}
                className="border-r border-white/[0.03] last:border-r-0"
              />
            ))}
          </div>

          {/* Cascading Luminous Note Bars */}
          {ARPEGGIO_NOTES.map((lane) => {
            const leftPct = (lane.keyIndex + 0.5) * (100 / 7);
            const isLeft = lane.hand === 'left';
            return (
              <React.Fragment key={lane.keyIndex}>
                <div
                  className="chordvis-note-fall absolute top-0 w-[14px] -ml-[7px] rounded-md"
                  style={{
                    left: `${leftPct}%`,
                    height: `${lane.heightPx}px`,
                    animationDelay: `${lane.delaySec}s`,
                    background: isLeft
                      ? 'linear-gradient(180deg, rgba(251,146,60,0.35) 0%, #F97316 58%, #FFF7ED 100%)'
                      : 'linear-gradient(180deg, rgba(242,183,5,0.3) 0%, #F2B705 58%, #FEF9C3 100%)',
                    boxShadow: isLeft
                      ? '0 0 14px rgba(249, 115, 22, 0.65)'
                      : '0 0 14px rgba(242, 183, 5, 0.7)',
                  }}
                />
                {/* Strike-line particle spark */}
                <span
                  className="chordvis-spark-rise absolute bottom-[2px] w-2 h-2 rounded-full pointer-events-none"
                  style={{
                    left: `${leftPct}%`,
                    animationDelay: `${lane.delaySec}s`,
                    backgroundColor: isLeft ? '#FDBA74' : '#FDE047',
                    boxShadow: isLeft
                      ? '0 0 10px 2px rgba(249, 115, 22, 0.85)'
                      : '0 0 10px 2px rgba(242, 183, 5, 0.9)',
                  }}
                />
              </React.Fragment>
            );
          })}

          {/* Top subtle fade mask */}
          <div className="absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-[#08090D] to-transparent pointer-events-none" />
          {/* Luminous Gold Strike Line */}
          <div className="absolute inset-x-0 bottom-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#F2B705]/70 to-transparent" />
        </div>

        {/* Synchronized 1-Octave Piano Keybed */}
        <div className="relative h-[44px] bg-[#07080C] px-[3px] pb-[3px] pt-[1px]">
          <div className="grid grid-cols-7 gap-[2px] h-full">
            {WHITE_KEYS.map((keyIdx) => {
              const lane = laneByKey.get(keyIdx);
              const hitClass = lane
                ? lane.hand === 'left'
                  ? 'chordvis-key-hit-coral'
                  : 'chordvis-key-hit-gold'
                : '';
              return (
                <div
                  key={keyIdx}
                  className={`h-full rounded-b-[4px] bg-[#E7E9EE] shadow-[inset_0_-2px_0_rgba(0,0,0,0.16)] ${hitClass}`}
                  style={lane ? { animationDelay: `${lane.delaySec}s` } : undefined}
                />
              );
            })}
          </div>

          {/* 5 Obsidian Black Keys */}
          {BLACK_KEY_OFFSETS.map((pct, i) => (
            <div
              key={i}
              className="absolute top-[1px] w-[18px] -ml-[9px] h-[26px] rounded-b-[3px] bg-gradient-to-b from-[#1E2230] to-[#0B0D14] border-x border-b border-black/80 shadow-md pointer-events-none"
              style={{ left: `${pct}%` }}
            />
          ))}
        </div>
      </div>

      {/* Brand + Contextual Status Text */}
      <div className="mt-5 flex flex-col items-center gap-2 text-center">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#F2B705] shadow-[0_0_8px_rgba(242,183,5,0.85)]" />
          <span className="text-[11px] font-display font-semibold tracking-[0.24em] uppercase text-zinc-300">
            Chordvis Studio
          </span>
        </div>

        <p className="text-sm font-medium text-zinc-200">{message}</p>

        {subtitle && (
          <p className="text-xs text-zinc-500 max-w-xs">{subtitle}</p>
        )}

        {/* Slim Golden Shimmer Progress Rail */}
        <div className="mt-1 w-40 h-[2px] rounded-full bg-white/[0.08] overflow-hidden">
          <div className="chordvis-shimmer-rail w-16 h-full rounded-full bg-gradient-to-r from-transparent via-[#F2B705] to-transparent" />
        </div>
      </div>
    </div>
  );
};
