import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  CheckCircle2,
  Eye,
  Flame,
  HelpCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Target,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { LivePianoAudioEngine } from '../lib/audioEngine';
import {
  INTERVAL_SPECS,
  IntervalQuestion,
  SightFlashQuestion,
  SightPhrase,
  describeIntervalSemitones,
  formatIntervalPromptText,
  generateIntervalQuestion,
  generateSightFlashQuestion,
  generateSightPhrase,
  getAllowedIntervalSpecs,
  getIntervalName,
  getIntervalSpec,
  getKeySignatureSpec,
  midiToKeySigStaffNote,
  playIntervalAudioPrompt,
} from '../lib/drillEngine';
import { useI18n } from '../lib/i18n';
import { midiToNoteName } from '../lib/midiInput';
import { getKeySignatureLabel } from '../lib/presetI18n';
import {
  DrillAttemptUpdate,
  clearAllDrillStats,
  getAllDrillStats,
  recordDrillAttemptsBatch,
} from '../lib/storage';
import { VisualizerEngine, resolveKeyboardMidiRange } from '../lib/visualizerEngine';
import {
  DrillWeakStat,
  IntervalDrillConfig,
  ParsedMidi,
  PracticeRenderOverlay,
  SightClefMode,
  SightReadingDrillConfig,
  VisualizerConfig,
} from '../types/visualizer';

const DUMMY_PARSED_MIDI: ParsedMidi = {
  name: 'Drill Practice',
  duration: 0,
  bpm: 80,
  timeSignature: [4, 4],
  notes: [],
  sustainEvents: [],
  tracks: 0,
  minNote: 21,
  maxNote: 108,
};

interface DrillPracticeStageProps {
  mode: 'intervals' | 'sight-reading';
  config: VisualizerConfig;
  intervalConfig: IntervalDrillConfig;
  sightConfig: SightReadingDrillConfig;
  onUpdateIntervalConfig: React.Dispatch<React.SetStateAction<IntervalDrillConfig>>;
  onUpdateSightConfig: React.Dispatch<React.SetStateAction<SightReadingDrillConfig>>;
  liveAudioEngine: LivePianoAudioEngine | null;
  userHeldMidisMap: Map<number, boolean>;
  userHeldMidisList: number[];
  drillInputHandlerRef: React.MutableRefObject<((midi: number, velocity: number) => boolean) | null>;
  drillSpaceActionRef: React.MutableRefObject<(() => void) | null>;
  onKeyboardPointerDown: (midi: number, pointerId?: number) => void;
  onKeyboardPointerMove: (midi: number | null, pointerId?: number) => void;
  onKeyboardPointerUp: (pointerId?: number) => void;
  onChangeKeyboardHeight?: (ratio: number) => void;
}

interface StaffDrawableNote {
  midi: number;
  x: number;
  color: string;
  hollow?: boolean;
  durationBeats?: number;
  labelBelow?: string;
}

interface DrillStaffSvgProps {
  clef: SightClefMode;
  keyTonicPc: number;
  mode: 'intervals' | 'sight-reading';
  isPhrase?: boolean;
  phrase?: SightPhrase | null;
  activeStepIndex?: number;
  stepOutcomes?: ('pending' | 'hit' | 'miss')[];
  metroCursorRef?: React.RefObject<SVGLineElement | null>;
  singleGroupNotes?: { midi: number; color: string; hollow?: boolean }[];
  hideTargetHint?: boolean;
  userWrongMidis?: number[];
  showNoteNames?: boolean;
  headerSlot?: React.ReactNode;
}

const DrillStaffSvg: React.FC<DrillStaffSvgProps> = ({
  clef,
  keyTonicPc,
  isPhrase = false,
  phrase = null,
  activeStepIndex = 0,
  stepOutcomes = [],
  metroCursorRef,
  singleGroupNotes = [],
  hideTargetHint = false,
  userWrongMidis = [],
  showNoteNames = false,
  headerSlot,
}) => {
  const { L } = useI18n();
  const showTreble = clef === 'grand' || clef === 'treble';
  const showBass = clef === 'grand' || clef === 'bass';
  const keySig = useMemo(() => getKeySignatureSpec(keyTonicPc), [keyTonicPc]);

  const svgW = isPhrase ? 940 : 620;
  const svgH = showTreble && showBass ? 236 : 138;
  const stepPx = 5.5;
  const trebleBottomY = 92; // E4 (step 2)
  const bassBottomY = showTreble ? 196 : 92; // G2 (step -10)

  const yForTrebleStep = (s: number) => trebleBottomY - (s - 2) * stepPx;
  const yForBassStep = (s: number) => bassBottomY - (s - -10) * stepPx;

  const computeLedgerYs = (step: number, c: 'treble' | 'bass'): number[] => {
    const ys: number[] = [];
    if (c === 'treble') {
      if (step <= 0) {
        for (let s = 0; s >= step; s -= 2) ys.push(yForTrebleStep(s));
      } else if (step >= 12) {
        for (let s = 12; s <= step; s += 2) ys.push(yForTrebleStep(s));
      }
    } else {
      if (step >= 0) {
        for (let s = 0; s <= step; s += 2) ys.push(yForBassStep(s));
      } else if (step <= -12) {
        for (let s = -12; s >= step; s -= 2) ys.push(yForBassStep(s));
      }
    }
    return ys;
  };

  const sigWidth = keySig.sigCount * 11;
  const leftStart = 64 + sigWidth + (isPhrase ? 26 : 12);
  const rightPad = 26;
  const plotW = Math.max(180, svgW - leftStart - rightPad);

  const pickClefForMidi = (midi: number): 'treble' | 'bass' => {
    if (clef === 'treble') return 'treble';
    if (clef === 'bass') return 'bass';
    return midi >= 60 ? 'treble' : 'bass';
  };

  const renderNoteToken = (
    n: StaffDrawableNote,
    keyId: string,
    drawStem = true
  ) => {
    const staffInfo = midiToKeySigStaffNote(n.midi, keyTonicPc);
    const noteClef = pickClefForMidi(n.midi);
    const ny =
      noteClef === 'treble'
        ? yForTrebleStep(staffInfo.diatonicStep)
        : yForBassStep(staffInfo.diatonicStep);
    const ledgerYs = computeLedgerYs(staffInfo.diatonicStep, noteClef);
    const stemUp =
      noteClef === 'treble' ? staffInfo.diatonicStep < 6 : staffInfo.diatonicStep < -6;
    const isHalf = (n.durationBeats ?? 1) >= 2 || Boolean(n.hollow);
    const isEighth = (n.durationBeats ?? 1) < 0.75;

    return (
      <g key={keyId}>
        {ledgerYs.map((ly, li) => (
          <line
            key={li}
            x1={n.x - 11}
            y1={ly}
            x2={n.x + 11}
            y2={ly}
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="1.25"
          />
        ))}
        {drawStem && (
          <line
            x1={stemUp ? n.x + 5.8 : n.x - 5.8}
            y1={ny}
            x2={stemUp ? n.x + 5.8 : n.x - 5.8}
            y2={stemUp ? ny - 28 : ny + 28}
            stroke={n.color}
            strokeWidth="1.5"
          />
        )}
        {drawStem && isEighth && (
          <path
            d={
              stemUp
                ? `M ${n.x + 5.8} ${ny - 28} Q ${n.x + 15} ${ny - 21} ${n.x + 13} ${ny - 12}`
                : `M ${n.x - 5.8} ${ny + 28} Q ${n.x + 4} ${ny + 21} ${n.x + 2} ${ny + 12}`
            }
            fill="none"
            stroke={n.color}
            strokeWidth="1.6"
          />
        )}
        {staffInfo.inlineAccidental && (
          <text
            x={n.x - 16}
            y={ny + 4.5}
            fill={n.color}
            fontSize="14"
            fontWeight="700"
          >
            {staffInfo.inlineAccidental === '#'
              ? '♯'
              : staffInfo.inlineAccidental === 'b'
              ? '♭'
              : '♮'}
          </text>
        )}
        <ellipse
          cx={n.x}
          cy={ny}
          rx={6.4}
          ry={4.7}
          transform={`rotate(-18 ${n.x} ${ny})`}
          fill={isHalf ? '#08090D' : n.color}
          stroke={n.color}
          strokeWidth="2"
        />
        {n.labelBelow && (
          <text
            x={n.x}
            y={ny + 20}
            textAnchor="middle"
            fill={n.color}
            fontSize="10.5"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
          >
            {n.labelBelow}
          </text>
        )}
      </g>
    );
  };

  return (
    <div className="w-full rounded-xl bg-[#08090D] border border-white/[0.08] overflow-hidden">
      {headerSlot && (
        <div className="px-3.5 py-2 bg-[#0D1018] border-b border-white/[0.06]">
          {headerSlot}
        </div>
      )}
      <div className="px-3 py-1.5 [@media(max-height:820px)]:py-1">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-auto max-h-[210px] [@media(max-height:820px)]:max-h-[164px] [@media(max-height:720px)]:max-h-[140px] select-none"
        aria-label={L('五线谱训练谱面', 'Staff sight-reading sheet')}
      >
        {/* Treble 5 lines */}
        {showTreble &&
          [2, 4, 6, 8, 10].map((s) => {
            const y = yForTrebleStep(s);
            return (
              <line
                key={`tl-${s}`}
                x1={22}
                y1={y}
                x2={svgW - 14}
                y2={y}
                stroke="rgba(255,255,255,0.24)"
                strokeWidth="1.1"
              />
            );
          })}

        {/* Bass 5 lines */}
        {showBass &&
          [-10, -8, -6, -4, -2].map((s) => {
            const y = yForBassStep(s);
            return (
              <line
                key={`bl-${s}`}
                x1={22}
                y1={y}
                x2={svgW - 14}
                y2={y}
                stroke="rgba(255,255,255,0.24)"
                strokeWidth="1.1"
              />
            );
          })}

        {/* System left barline & Grand brace */}
        <line
          x1={22}
          y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
          x2={22}
          y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
          stroke="rgba(255,255,255,0.48)"
          strokeWidth="2.2"
        />
        {showTreble && showBass && (
          <path
            d={`M 18 ${yForTrebleStep(10)} C 8 ${yForTrebleStep(4)}, 14 ${(yForTrebleStep(2) + yForBassStep(-2)) / 2 - 4}, 8 ${(yForTrebleStep(2) + yForBassStep(-2)) / 2} C 14 ${(yForTrebleStep(2) + yForBassStep(-2)) / 2 + 4}, 8 ${yForBassStep(-4)}, 18 ${yForBassStep(-10)}`}
            fill="none"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="1.8"
          />
        )}

        {/* Right double barline */}
        <line
          x1={svgW - 18}
          y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
          x2={svgW - 18}
          y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
          stroke="rgba(255,255,255,0.3)"
          strokeWidth="1.2"
        />
        <line
          x1={svgW - 14}
          y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
          x2={svgW - 14}
          y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="2.5"
        />

        {/* Clef symbols */}
        {showTreble && (
          <text
            x={28}
            y={yForTrebleStep(3) + 8}
            fill="#E2E8F0"
            fontSize="44"
            fontFamily="serif"
          >
            𝄞
          </text>
        )}
        {showBass && (
          <text
            x={28}
            y={yForBassStep(-5) + 5}
            fill="#E2E8F0"
            fontSize="34"
            fontFamily="serif"
          >
            𝄢
          </text>
        )}

        {/* Key Signature Accidentals */}
        {showTreble &&
          keySig.trebleSigSteps.map((step, i) => (
            <text
              key={`tsig-${i}`}
              x={62 + i * 11}
              y={yForTrebleStep(step) + 4.5}
              fill="#CBD5E1"
              fontSize="14"
              fontWeight="700"
            >
              {keySig.sigType === 'sharp' ? '♯' : '♭'}
            </text>
          ))}
        {showBass &&
          keySig.bassSigSteps.map((step, i) => (
            <text
              key={`bsig-${i}`}
              x={62 + i * 11}
              y={yForBassStep(step) + 4.5}
              fill="#CBD5E1"
              fontSize="14"
              fontWeight="700"
            >
              {keySig.sigType === 'sharp' ? '♯' : '♭'}
            </text>
          ))}

        {/* 4/4 Time Signature in phrase mode */}
        {isPhrase && showTreble && (
          <g fill="#94A3B8" fontFamily="serif" fontWeight="700" fontSize="16">
            <text x={64 + sigWidth + 2} y={yForTrebleStep(8) + 5}>
              4
            </text>
            <text x={64 + sigWidth + 2} y={yForTrebleStep(4) + 5}>
              4
            </text>
          </g>
        )}
        {isPhrase && showBass && (
          <g fill="#94A3B8" fontFamily="serif" fontWeight="700" fontSize="16">
            <text x={64 + sigWidth + 2} y={yForBassStep(-4) + 5}>
              4
            </text>
            <text x={64 + sigWidth + 2} y={yForBassStep(-8) + 5}>
              4
            </text>
          </g>
        )}

        {/* Phrase Measure Barlines + Notes + Playhead */}
        {isPhrase && phrase ? (
          <>
            {Array.from({ length: phrase.bars }).map((_, barIdx) => {
              const bx = leftStart + ((barIdx * phrase.beatsPerBar) / phrase.totalBeats) * plotW;
              return (
                <g key={`bar-${barIdx}`}>
                  {barIdx > 0 && (
                    <line
                      x1={bx}
                      y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
                      x2={bx}
                      y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
                      stroke="rgba(255,255,255,0.28)"
                      strokeWidth="1.4"
                    />
                  )}
                  <text
                    x={bx + 6}
                    y={(showTreble ? yForTrebleStep(10) : yForBassStep(-2)) - 10}
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {L(`第 ${barIdx + 1} 小节`, `Bar ${barIdx + 1}`)}
                  </text>
                </g>
              );
            })}

            {/* Active step highlight column */}
            {phrase.steps[activeStepIndex] && (
              <rect
                x={
                  leftStart +
                  ((phrase.steps[activeStepIndex].barIndex * phrase.beatsPerBar +
                    phrase.steps[activeStepIndex].beatOffset +
                    0.2) /
                    phrase.totalBeats) *
                    plotW -
                  14
                }
                y={10}
                width={28}
                height={svgH - 20}
                rx={6}
                fill="rgba(242,183,5,0.09)"
                stroke="rgba(242,183,5,0.25)"
                strokeWidth="1"
              />
            )}

            {/* Metronome beat cursor line (imperatively moved via ref for zero-jank 60fps) */}
            <line
              ref={metroCursorRef}
              data-left-start={leftStart}
              data-plot-w={plotW}
              x1={leftStart}
              y1={12}
              x2={leftStart}
              y2={svgH - 12}
              stroke="#F2B705"
              strokeWidth="2"
              strokeOpacity="0.85"
              style={{ display: 'none' }}
            />

            {/* All phrase steps */}
            {phrase.steps.map((st) => {
              const globalBeat = st.barIndex * phrase.beatsPerBar + st.beatOffset + 0.2;
              const nx = leftStart + (globalBeat / phrase.totalBeats) * plotW;
              const outcome = stepOutcomes[st.stepIndex] ?? 'pending';
              const isCurrent = st.stepIndex === activeStepIndex;
              const color = isCurrent
                ? '#F2B705'
                : outcome === 'hit'
                ? '#10B981'
                : outcome === 'miss'
                ? '#FB7185'
                : '#E2E8F0';

              return st.midis.map((m, mi) =>
                renderNoteToken(
                  {
                    midi: m,
                    x: nx,
                    color,
                    durationBeats: st.durationBeats,
                  },
                  `p-${st.stepIndex}-${mi}`,
                  true
                )
              );
            })}

            {/* Live wrong notes at active column */}
            {phrase.steps[activeStepIndex] &&
              userWrongMidis.map((wm, wi) => {
                const st = phrase.steps[activeStepIndex];
                const globalBeat = st.barIndex * phrase.beatsPerBar + st.beatOffset + 0.2;
                const nx = leftStart + (globalBeat / phrase.totalBeats) * plotW;
                return renderNoteToken(
                  {
                    midi: wm,
                    x: nx + 18,
                    color: '#F43F5E',
                    labelBelow: midiToNoteName(wm),
                  },
                  `pw-${wi}`,
                  false
                );
              })}
          </>
        ) : (
          /* Single Flash Card or Interval Mode */
          <>
            {singleGroupNotes.map((sn, idx) => {
              const spread =
                singleGroupNotes.length === 2
                  ? idx === 0
                    ? -28
                    : 28
                  : 0;
              const nx = leftStart + plotW * 0.44 + spread;
              return renderNoteToken(
                {
                  midi: sn.midi,
                  x: nx,
                  color: sn.color,
                  hollow: sn.hollow,
                  labelBelow: showNoteNames ? midiToNoteName(sn.midi) : undefined,
                },
                `sg-${idx}-${sn.midi}`,
                true
              );
            })}

            {hideTargetHint && (
              <g>
                <rect
                  x={leftStart + plotW * 0.44 + 14}
                  y={(showTreble ? yForTrebleStep(8) : yForBassStep(-4)) - 12}
                  width={34}
                  height={34}
                  rx={8}
                  fill="#12151F"
                  stroke="rgba(242,183,5,0.45)"
                  strokeDasharray="3 3"
                />
                <text
                  x={leftStart + plotW * 0.44 + 31}
                  y={(showTreble ? yForTrebleStep(8) : yForBassStep(-4)) + 11}
                  textAnchor="middle"
                  fill="#F2B705"
                  fontSize="16"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  ?
                </text>
              </g>
            )}

            {/* Wrong note diagnostic overlay */}
            {userWrongMidis.map((wm, wi) =>
              renderNoteToken(
                {
                  midi: wm,
                  x: leftStart + plotW * 0.72 + wi * 20,
                  color: '#F43F5E',
                  labelBelow: L(`误触 ${midiToNoteName(wm)}`, `Miss ${midiToNoteName(wm)}`),
                },
                `sw-${wi}-${wm}`,
                false
              )
            )}
          </>
        )}
      </svg>
      </div>
    </div>
  );
};

export const DrillPracticeStage: React.FC<DrillPracticeStageProps> = ({
  mode,
  config,
  intervalConfig,
  sightConfig,
  onUpdateIntervalConfig,
  onUpdateSightConfig,
  liveAudioEngine,
  userHeldMidisMap,
  userHeldMidisList,
  drillInputHandlerRef,
  drillSpaceActionRef,
  onKeyboardPointerDown,
  onKeyboardPointerMove,
  onKeyboardPointerUp,
  onChangeKeyboardHeight,
}) => {
  const { locale, L } = useI18n();
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const [draggingKbHeight, setDraggingKbHeight] = useState(false);
  const kbDragRef = useRef<{ startY: number; origRatio: number } | null>(null);

  // Persistent weak stats loaded from IndexedDB
  const [weakStats, setWeakStats] = useState<DrillWeakStat[]>([]);
  const [showWeakDrawer, setShowWeakDrawer] = useState(false);

  // Session counters
  const [questionIdx, setQuestionIdx] = useState(1);
  const [hitCount, setHitCount] = useState(0);
  const [mistakeCount, setMistakeCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [reactionSumMs, setReactionSumMs] = useState(0);
  const [reactionCount, setReactionCount] = useState(0);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [sessionWeakNotes, setSessionWeakNotes] = useState<{ cn: string; en: string }[]>([]);

  // Feedback banner
  const [feedbackTone, setFeedbackTone] = useState<'neutral' | 'good' | 'warn'>('neutral');
  const [feedbackMsg, setFeedbackMsg] = useState<{ cn: string; en: string }>({
    cn: '准备就绪，请在琴键上弹奏或作答',
    en: 'Ready — play on the keyboard or select an answer',
  });

  const appendSessionWeak = useCallback((items: { cn: string; en: string }[]) => {
    setSessionWeakNotes((prev) => {
      const map = new Map<string, { cn: string; en: string }>();
      for (const p of prev) map.set(p.cn, p);
      for (const it of items) map.set(it.cn, it);
      return Array.from(map.values()).slice(0, 6);
    });
  }, []);

  // Interval active state
  const [intervalQuestion, setIntervalQuestion] = useState<IntervalQuestion | null>(null);
  const [intervalSolved, setIntervalSolved] = useState(false);
  const [intervalMistakeThisQ, setIntervalMistakeThisQ] = useState(false);
  const [intervalSlowPlay, setIntervalSlowPlay] = useState(false);

  // Sight flash active state
  const [flashQuestion, setFlashQuestion] = useState<SightFlashQuestion | null>(null);
  const [flashMatchedSet, setFlashMatchedSet] = useState<Set<number>>(new Set());
  const [flashMistakeThisQ, setFlashMistakeThisQ] = useState(false);

  // Sight phrase active state (wait & metronome)
  const [phrase, setPhrase] = useState<SightPhrase | null>(null);
  const [phraseStepIdx, setPhraseStepIdx] = useState(0);
  const [phraseMatchedSet, setPhraseMatchedSet] = useState<Set<number>>(new Set());
  const [phraseStepOutcomes, setPhraseStepOutcomes] = useState<('pending' | 'hit' | 'miss')[]>([]);
  const [metroRunning, setMetroRunning] = useState(false);
  const [metroPhase, setMetroPhase] = useState<'idle' | 'count-in' | 'playing'>('idle');
  const [metroCountInBeat, setMetroCountInBeat] = useState(0); // 1..4
  const [metroCurrentBeatNum, setMetroCurrentBeatNum] = useState(1);
  const metroBeatPosRef = useRef<number | null>(null);
  const metroCursorLineRef = useRef<SVGLineElement | null>(null);

  const updateMetroCursorDom = useCallback((beatPos: number | null, totalBeats: number) => {
    metroBeatPosRef.current = beatPos;
    const line = metroCursorLineRef.current;
    if (!line) return;
    if (beatPos === null || beatPos < 0 || beatPos > totalBeats || totalBeats <= 0) {
      line.style.display = 'none';
      return;
    }
    const leftStart = Number(line.dataset.leftStart ?? 90);
    const plotW = Number(line.dataset.plotW ?? 600);
    const x = leftStart + (beatPos / totalBeats) * plotW;
    line.setAttribute('x1', x.toFixed(1));
    line.setAttribute('x2', x.toFixed(1));
    line.style.display = '';
  }, []);

  // Delayed gentle hint + wrong-note staff feedback
  const [hintRevealed, setHintRevealed] = useState(false);
  const [recentWrongMidis, setRecentWrongMidis] = useState<number[]>([]);

  // Timing refs
  const questionStartPerfRef = useRef<number>(performance.now());
  const cancelAudioRef = useRef<(() => void) | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const wrongClearTimerRef = useRef<number | null>(null);

  // Keyboard Canvas Refs
  const kbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const kbEngineRef = useRef<VisualizerEngine | null>(null);

  // Load IndexedDB weak stats once on mount
  useEffect(() => {
    void getAllDrillStats().then((rows) => setWeakStats(rows));
  }, []);

  const recordStat = useCallback((updates: DrillAttemptUpdate[]) => {
    void recordDrillAttemptsBatch(updates).then((next) => {
      setWeakStats(next);
    });
  }, []);

  const clearScheduledAdvance = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  const flashWrongOnStaff = useCallback((midi: number) => {
    setRecentWrongMidis((prev) => Array.from(new Set([...prev, midi])).slice(-3));
    if (wrongClearTimerRef.current !== null) {
      window.clearTimeout(wrongClearTimerRef.current);
    }
    wrongClearTimerRef.current = window.setTimeout(() => {
      setRecentWrongMidis([]);
    }, 1100);
  }, []);

  // Spawn next Interval question
  const spawnNextInterval = useCallback(
    (autoPlay = true, prevSemitones?: number) => {
      clearScheduledAdvance();
      cancelAudioRef.current?.();
      const q = generateIntervalQuestion(
        intervalConfig,
        weakStats,
        prevSemitones ? `interval:${prevSemitones}` : undefined
      );
      setIntervalQuestion(q);
      setIntervalSolved(false);
      setIntervalMistakeThisQ(false);
      setHintRevealed(false);
      setRecentWrongMidis([]);
      questionStartPerfRef.current = performance.now();
      setFeedbackTone('neutral');
      setFeedbackMsg({
        cn: formatIntervalPromptText(q.rootMidi, q.spec, q.direction, intervalConfig.subMode, 'cn'),
        en: formatIntervalPromptText(q.rootMidi, q.spec, q.direction, intervalConfig.subMode, 'en'),
      });

      if (autoPlay && intervalConfig.subMode !== 'read-play') {
        cancelAudioRef.current = playIntervalAudioPrompt(
          liveAudioEngine,
          q.rootMidi,
          q.targetMidi,
          q.direction,
          intervalSlowPlay
        );
      } else if (autoPlay && intervalConfig.subMode === 'read-play' && liveAudioEngine) {
        // Play just the anchor root tone gently on the independent prompt bus
        liveAudioEngine.scheduleNoteAt(q.rootMidi, 0.72, 0, 0.48);
        cancelAudioRef.current = null;
      }
    },
    [clearScheduledAdvance, intervalConfig, intervalSlowPlay, liveAudioEngine, weakStats]
  );

  // Spawn next Sight Flash question
  const spawnNextFlash = useCallback(
    (prevMidis?: number[]) => {
      clearScheduledAdvance();
      const q = generateSightFlashQuestion(sightConfig, weakStats, prevMidis);
      setFlashQuestion(q);
      setFlashMatchedSet(new Set());
      setFlashMistakeThisQ(false);
      setHintRevealed(false);
      setRecentWrongMidis([]);
      questionStartPerfRef.current = performance.now();
      setFeedbackTone('neutral');
      setFeedbackMsg(
        sightConfig.texture === 'single'
          ? {
              cn: '请看五线谱并在琴键上弹出对应音符',
              en: 'Read the staff and play the matching note on the keyboard',
            }
          : {
              cn: `请看五线谱弹出${sightConfig.texture === 'dyad' ? '双音' : '三和弦'}（共 ${q.midis.length} 音）`,
              en: `Read the staff and play the ${sightConfig.texture === 'dyad' ? 'dyad' : 'triad'} (${q.midis.length} notes)`,
            }
      );
    },
    [clearScheduledAdvance, sightConfig, weakStats]
  );

  // Spawn next Sight Phrase
  const spawnNextPhrase = useCallback(
    (keepMetroStopped = true) => {
      clearScheduledAdvance();
      const p = generateSightPhrase(sightConfig, weakStats);
      setPhrase(p);
      setPhraseStepIdx(0);
      setPhraseMatchedSet(new Set());
      setPhraseStepOutcomes(new Array(p.steps.length).fill('pending'));
      setHintRevealed(false);
      setRecentWrongMidis([]);
      questionStartPerfRef.current = performance.now();
      if (keepMetroStopped) {
        setMetroRunning(false);
        setMetroPhase('idle');
        updateMetroCursorDom(null, p.totalBeats);
      }
      setFeedbackTone('neutral');
      setFeedbackMsg(
        sightConfig.subMode === 'phrase-metro'
          ? {
              cn: `已生成 ${p.bars} 小节乐句（${sightConfig.bpm} BPM），点击「开始节拍器视奏」`,
              en: `Generated ${p.bars}-bar phrase (${sightConfig.bpm} BPM) — click "Start Metronome"`,
            }
          : {
              cn: `已生成 ${p.bars} 小节乐句，按高亮进度逐拍弹奏`,
              en: `Generated ${p.bars}-bar phrase — play step by step with the highlight`,
            }
      );
    },
    [clearScheduledAdvance, sightConfig, weakStats]
  );

  // Reset entire drill session when mode or core settings change
  const resetDrillSession = useCallback(() => {
    clearScheduledAdvance();
    cancelAudioRef.current?.();
    setQuestionIdx(1);
    setHitCount(0);
    setMistakeCount(0);
    setStreak(0);
    setReactionSumMs(0);
    setReactionCount(0);
    setSessionCompleted(false);
    setSessionWeakNotes([]);
    setMetroRunning(false);
    setMetroPhase('idle');
    updateMetroCursorDom(null, 1);

    if (mode === 'intervals') {
      spawnNextInterval(true);
    } else if (sightConfig.subMode === 'flash') {
      spawnNextFlash();
    } else {
      spawnNextPhrase(true);
    }
  }, [clearScheduledAdvance, mode, sightConfig.subMode, spawnNextFlash, spawnNextInterval, spawnNextPhrase]);

  useEffect(() => {
    resetDrillSession();
    return () => {
      clearScheduledAdvance();
      cancelAudioRef.current?.();
    };
    // Intentionally reset cleanly on mode/config changes (excluding focusWeak toggle so user can toggle mid-run!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode,
    intervalConfig.subMode,
    intervalConfig.direction,
    intervalConfig.tier,
    intervalConfig.rootMode,
    intervalConfig.roundSize,
    sightConfig.subMode,
    sightConfig.clef,
    sightConfig.keyTonicPc,
    sightConfig.texture,
    sightConfig.accidentals,
    sightConfig.phraseBars,
    sightConfig.roundSize,
  ]);

  // Delayed 3-second gentle hint timer
  useEffect(() => {
    const delaySec = mode === 'intervals' ? intervalConfig.delayedHintSec : sightConfig.delayedHintSec;
    if (delaySec <= 0 || sessionCompleted) {
      setHintRevealed(false);
      return;
    }
    if (mode === 'sight-reading' && sightConfig.subMode === 'phrase-metro') {
      setHintRevealed(false);
      return;
    }
    setHintRevealed(false);
    const tid = window.setTimeout(() => {
      setHintRevealed(true);
    }, delaySec * 1000);
    return () => window.clearTimeout(tid);
  }, [
    mode,
    intervalConfig.delayedHintSec,
    sightConfig.delayedHintSec,
    sightConfig.subMode,
    intervalQuestion?.id,
    flashQuestion?.id,
    phrase?.id,
    phraseStepIdx,
    sessionCompleted,
  ]);

  // Replay current interval audio
  const handleReplayInterval = useCallback(() => {
    if (!intervalQuestion) return;
    cancelAudioRef.current?.();
    if (intervalConfig.subMode === 'read-play') {
      liveAudioEngine?.scheduleNoteAt(intervalQuestion.rootMidi, 0.72, 0, 0.48);
      cancelAudioRef.current = null;
      return;
    }
    cancelAudioRef.current = playIntervalAudioPrompt(
      liveAudioEngine,
      intervalQuestion.rootMidi,
      intervalQuestion.targetMidi,
      intervalQuestion.direction,
      intervalSlowPlay
    );
  }, [intervalConfig.subMode, intervalQuestion, intervalSlowPlay, liveAudioEngine]);

  // Metronome RAF & Beat Click Loop for phrase-metro
  const metroOutcomesRef = useRef<('pending' | 'hit' | 'miss')[]>([]);
  metroOutcomesRef.current = phraseStepOutcomes;
  const metroMatchedStepsRef = useRef<Map<number, Set<number>>>(new Map());

  useEffect(() => {
    if (mode !== 'sight-reading' || sightConfig.subMode !== 'phrase-metro' || !metroRunning || !phrase) {
      return;
    }

    metroMatchedStepsRef.current = new Map();
    const beatDurSec = 60 / Math.max(40, Math.min(140, sightConfig.bpm));
    const startPerf = performance.now();
    let lastCountInBeat = 0;
    let lastPlayingBeat = -1;
    let enteredPlaying = false;
    let lastActiveStepIdx = -1;
    let rafId = 0;

    setMetroPhase('count-in');
    setMetroCountInBeat(1);
    updateMetroCursorDom(0, phrase.totalBeats);

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const elapsedSec = (now - startPerf) / 1000;
      const elapsedBeats = elapsedSec / beatDurSec;

      if (elapsedBeats < phrase.beatsPerBar) {
        const beatNum = Math.floor(elapsedBeats) + 1;
        if (beatNum !== lastCountInBeat) {
          lastCountInBeat = beatNum;
          setMetroCountInBeat(beatNum);
          setMetroCurrentBeatNum(beatNum);
          liveAudioEngine?.playMetronomeClick(beatNum === 1);
          setFeedbackTone('neutral');
          setFeedbackMsg({
            cn: `预备拍 ${beatNum} / ${phrase.beatsPerBar} — 准备起弹`,
            en: `Count-in ${beatNum} / ${phrase.beatsPerBar} — get ready`,
          });
        }
        return;
      }

      const playBeats = elapsedBeats - phrase.beatsPerBar;
      if (playBeats >= phrase.totalBeats + 0.5) {
        // Phrase finished! Mark any remaining pending steps as miss & record weak stats
        const finalOutcomes = [...metroOutcomesRef.current];
        const batchUpdates: DrillAttemptUpdate[] = [];
        const missedLabels: { cn: string; en: string }[] = [];
        let newlyMissed = 0;

        for (let i = 0; i < phrase.steps.length; i++) {
          if (finalOutcomes[i] === 'pending') {
            finalOutcomes[i] = 'miss';
            newlyMissed++;
            for (const m of phrase.steps[i].midis) {
              const label = midiToNoteName(m);
              missedLabels.push({ cn: label, en: label });
              batchUpdates.push({
                key: `note:${m}`,
                kind: 'note',
                label,
                isCorrect: false,
              });
            }
          }
        }

        metroOutcomesRef.current = finalOutcomes;
        if (newlyMissed > 0) {
          setMistakeCount((c) => c + newlyMissed);
          setStreak(0);
          appendSessionWeak(missedLabels);
          recordStat(batchUpdates);
        }
        setPhraseStepOutcomes(finalOutcomes);
        setMetroRunning(false);
        setMetroPhase('idle');
        updateMetroCursorDom(null, phrase.totalBeats);
        setSessionCompleted(true);
        return;
      }

      if (!enteredPlaying) {
        enteredPlaying = true;
        setMetroPhase('playing');
      }
      updateMetroCursorDom(playBeats, phrase.totalBeats);

      const globalBeatFloor = Math.floor(playBeats);
      if (globalBeatFloor !== lastPlayingBeat) {
        lastPlayingBeat = globalBeatFloor;
        const beatInBar = (globalBeatFloor % phrase.beatsPerBar) + 1;
        setMetroCurrentBeatNum(beatInBar);
        liveAudioEngine?.playMetronomeClick(beatInBar === 1);
      }

      // Advance active step index pointer for visual cursor + mark passed missed steps
      let nextActiveIdx = phrase.steps.length - 1;
      const updatedOutcomes = [...metroOutcomesRef.current];
      let outcomesChanged = false;
      const missedBatch: DrillAttemptUpdate[] = [];
      const missedNoteLabels: { cn: string; en: string }[] = [];

      for (let i = 0; i < phrase.steps.length; i++) {
        const st = phrase.steps[i];
        const stGlobalBeat = st.barIndex * phrase.beatsPerBar + st.beatOffset;
        if (playBeats > stGlobalBeat + 0.65 && updatedOutcomes[i] === 'pending') {
          updatedOutcomes[i] = 'miss';
          outcomesChanged = true;
          setMistakeCount((c) => c + 1);
          setStreak(0);
          for (const m of st.midis) {
            const label = midiToNoteName(m);
            missedNoteLabels.push({ cn: label, en: label });
            missedBatch.push({
              key: `note:${m}`,
              kind: 'note',
              label,
              isCorrect: false,
            });
          }
        }
        if (stGlobalBeat >= playBeats - 0.35) {
          nextActiveIdx = i;
          break;
        }
      }

      if (outcomesChanged) {
        // Write ref synchronously so subsequent rAF ticks before React commit never double-count misses
        metroOutcomesRef.current = updatedOutcomes;
        setPhraseStepOutcomes(updatedOutcomes);
        if (missedNoteLabels.length > 0) {
          appendSessionWeak(missedNoteLabels);
          recordStat(missedBatch);
        }
      }
      if (nextActiveIdx !== lastActiveStepIdx) {
        lastActiveStepIdx = nextActiveIdx;
        setPhraseStepIdx(nextActiveIdx);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      updateMetroCursorDom(null, phrase.totalBeats);
    };
  }, [appendSessionWeak, liveAudioEngine, mode, metroRunning, phrase, recordStat, sightConfig.bpm, sightConfig.subMode, updateMetroCursorDom]);

  // Handle Interval Choice Click (for ear-choice or manual answer)
  const handleSelectIntervalChoice = useCallback(
    (chosenSemitones: number) => {
      if (!intervalQuestion || intervalSolved || sessionCompleted) return;
      const reactionMs = Math.round(performance.now() - questionStartPerfRef.current);
      const isRight = chosenSemitones === intervalQuestion.semitones;
      const chosenSpec = INTERVAL_SPECS.find((s) => s.semitones === chosenSemitones);

      recordStat([
        {
          key: `interval:${intervalQuestion.semitones}`,
          kind: 'interval',
          label: intervalQuestion.spec.zhName,
          isCorrect: isRight,
          reactionMs,
        },
      ]);

      if (isRight) {
        setIntervalSolved(true);
        setHitCount((c) => c + 1);
        setStreak((s) => {
          const ns = s + 1;
          setBestStreak((b) => Math.max(b, ns));
          return ns;
        });
        setReactionSumMs((r) => r + reactionMs);
        setReactionCount((c) => c + 1);
        setFeedbackTone('good');
        setFeedbackMsg({
          cn: `命中！${midiToNoteName(intervalQuestion.rootMidi)} → ${midiToNoteName(intervalQuestion.targetMidi)} 为「${intervalQuestion.spec.zhName}」(${reactionMs} ms)`,
          en: `Correct! ${midiToNoteName(intervalQuestion.rootMidi)} → ${midiToNoteName(intervalQuestion.targetMidi)} is ${intervalQuestion.spec.enName} (${reactionMs} ms)`,
        });

        const finishedRound =
          intervalConfig.roundSize > 0 && questionIdx >= intervalConfig.roundSize;
        advanceTimerRef.current = window.setTimeout(() => {
          if (finishedRound) {
            setSessionCompleted(true);
          } else {
            setQuestionIdx((i) => i + 1);
            spawnNextInterval(true, intervalQuestion.semitones);
          }
        }, 720);
      } else {
        setIntervalMistakeThisQ(true);
        setMistakeCount((c) => c + 1);
        setStreak(0);
        appendSessionWeak([
          { cn: intervalQuestion.spec.zhName, en: intervalQuestion.spec.enName },
        ]);
        setFeedbackTone('warn');
        setFeedbackMsg({
          cn: `你选的是「${chosenSpec?.zhName ?? chosenSemitones}」，再听一遍或看谱面音高提示`,
          en: `You chose "${chosenSpec?.enName ?? chosenSemitones}" — listen again or check the staff hint`,
        });
      }
    },
    [
      appendSessionWeak,
      intervalConfig.roundSize,
      intervalQuestion,
      intervalSolved,
      questionIdx,
      recordStat,
      sessionCompleted,
      spawnNextInterval,
    ]
  );

  // Register unified MIDI / QWERTY / Pointer input handler
  useEffect(() => {
    drillInputHandlerRef.current = (midi: number): boolean => {
      if (sessionCompleted) return true;
      const reactionMs = Math.round(performance.now() - questionStartPerfRef.current);

      // 1. INTERVAL TRAINING INPUT
      if (mode === 'intervals' && intervalQuestion) {
        if (intervalSolved) return true;
        if (intervalConfig.subMode === 'ear-choice') {
          // Allow playing the piano freely to test pitch, mark green if matches root/target
          return midi === intervalQuestion.targetMidi || midi === intervalQuestion.rootMidi;
        }

        const isCorrect = midi === intervalQuestion.targetMidi;
        recordStat([
          {
            key: `interval:${intervalQuestion.semitones}`,
            kind: 'interval',
            label: intervalQuestion.spec.zhName,
            isCorrect,
            reactionMs,
          },
        ]);

        if (isCorrect) {
          setIntervalSolved(true);
          setHitCount((c) => c + 1);
          setStreak((s) => {
            const ns = s + 1;
            setBestStreak((b) => Math.max(b, ns));
            return ns;
          });
          setReactionSumMs((r) => r + reactionMs);
          setReactionCount((c) => c + 1);
          setFeedbackTone('good');
          setFeedbackMsg({
            cn: `正确！${midiToNoteName(intervalQuestion.rootMidi)} → ${midiToNoteName(intervalQuestion.targetMidi)} 是「${intervalQuestion.spec.zhName}」(${reactionMs} ms)`,
            en: `Correct! ${midiToNoteName(intervalQuestion.rootMidi)} → ${midiToNoteName(intervalQuestion.targetMidi)} is ${intervalQuestion.spec.enName} (${reactionMs} ms)`,
          });

          const finishedRound =
            intervalConfig.roundSize > 0 && questionIdx >= intervalConfig.roundSize;
          advanceTimerRef.current = window.setTimeout(() => {
            if (finishedRound) {
              setSessionCompleted(true);
            } else {
              setQuestionIdx((i) => i + 1);
              spawnNextInterval(true, intervalQuestion.semitones);
            }
          }, 700);
          return true;
        } else {
          flashWrongOnStaff(midi);
          setIntervalMistakeThisQ(true);
          setMistakeCount((c) => c + 1);
          setStreak(0);
          appendSessionWeak([
            { cn: intervalQuestion.spec.zhName, en: intervalQuestion.spec.enName },
          ]);
          const diff = midi - intervalQuestion.rootMidi;
          const playedDescCn = describeIntervalSemitones(diff, 'cn');
          const playedDescEn = describeIntervalSemitones(diff, 'en');
          const dirSignCn = diff > 0 ? '上行' : diff < 0 ? '下行' : '';
          const dirSignEn = diff > 0 ? 'up ' : diff < 0 ? 'down ' : '';
          setFeedbackTone('warn');
          setFeedbackMsg({
            cn: `你弹的是 ${midiToNoteName(midi)}（${dirSignCn}${playedDescCn}），目标为「${intervalQuestion.spec.zhName}」`,
            en: `Played ${midiToNoteName(midi)} (${dirSignEn}${playedDescEn}) — target is ${intervalQuestion.spec.enName}`,
          });
          return false;
        }
      }

      // 2. SIGHT-READING FLASH CARD INPUT
      if (mode === 'sight-reading' && sightConfig.subMode === 'flash' && flashQuestion) {
        if (advanceTimerRef.current !== null) return true;
        if (flashQuestion.midis.includes(midi)) {
          const nextMatched = new Set(flashMatchedSet);
          nextMatched.add(midi);
          setFlashMatchedSet(nextMatched);

          const allDone = flashQuestion.midis.every((m) => nextMatched.has(m));
          if (allDone) {
            recordStat(
              flashQuestion.midis.map((m) => ({
                key: `note:${m}`,
                kind: 'note' as const,
                label: midiToNoteName(m),
                isCorrect: !flashMistakeThisQ,
                reactionMs,
              }))
            );
            setHitCount((c) => c + 1);
            setStreak((s) => {
              const ns = s + 1;
              setBestStreak((b) => Math.max(b, ns));
              return ns;
            });
            setReactionSumMs((r) => r + reactionMs);
            setReactionCount((c) => c + 1);
            setFeedbackTone('good');
            setFeedbackMsg({
              cn: `识谱命中 ${flashQuestion.labelText} (${reactionMs} ms)`,
              en: `Matched ${flashQuestion.labelText} (${reactionMs} ms)`,
            });

            const finishedRound =
              sightConfig.roundSize > 0 && questionIdx >= sightConfig.roundSize;
            advanceTimerRef.current = window.setTimeout(() => {
              advanceTimerRef.current = null;
              if (finishedRound) {
                setSessionCompleted(true);
              } else {
                setQuestionIdx((i) => i + 1);
                spawnNextFlash(flashQuestion.midis);
              }
            }, 220);
          } else {
            const rem = flashQuestion.midis
              .filter((m) => !nextMatched.has(m))
              .map((m) => midiToNoteName(m))
              .join(' · ');
            setFeedbackTone('good');
            setFeedbackMsg({
              cn: `已按中 ${midiToNoteName(midi)}，还差 ${rem}`,
              en: `Hit ${midiToNoteName(midi)} — remaining: ${rem}`,
            });
          }
          return true;
        } else {
          flashWrongOnStaff(midi);
          setFlashMistakeThisQ(true);
          setMistakeCount((c) => c + 1);
          setStreak(0);
          const wrongLabel = midiToNoteName(midi);
          const targetLabels = flashQuestion.midis.map((m) => midiToNoteName(m));
          appendSessionWeak(targetLabels.map((lbl) => ({ cn: lbl, en: lbl })));
          recordStat(
            flashQuestion.midis.map((m) => ({
              key: `note:${m}`,
              kind: 'note' as const,
              label: midiToNoteName(m),
              isCorrect: false,
            }))
          );
          setFeedbackTone('warn');
          setFeedbackMsg({
            cn: `误触 ${wrongLabel} — 目标音为 ${targetLabels.join(' · ')}`,
            en: `Missed ${wrongLabel} — target: ${targetLabels.join(' · ')}`,
          });
          return false;
        }
      }

      // 3. SIGHT-READING PHRASE WAIT INPUT
      if (mode === 'sight-reading' && sightConfig.subMode === 'phrase-wait' && phrase) {
        if (advanceTimerRef.current !== null) return true;
        const step = phrase.steps[phraseStepIdx];
        if (!step) return true;

        if (step.midis.includes(midi)) {
          const nextMatched = new Set(phraseMatchedSet);
          nextMatched.add(midi);
          setPhraseMatchedSet(nextMatched);

          const allDone = step.midis.every((m) => nextMatched.has(m));
          if (allDone) {
            recordStat(
              step.midis.map((m) => ({
                key: `note:${m}`,
                kind: 'note' as const,
                label: midiToNoteName(m),
                isCorrect: true,
                reactionMs,
              }))
            );
            setHitCount((c) => c + 1);
            setStreak((s) => {
              const ns = s + 1;
              setBestStreak((b) => Math.max(b, ns));
              return ns;
            });
            setReactionSumMs((r) => r + reactionMs);
            setReactionCount((c) => c + 1);

            const nextOutcomes = [...phraseStepOutcomes];
            nextOutcomes[phraseStepIdx] = 'hit';
            setPhraseStepOutcomes(nextOutcomes);
            setPhraseMatchedSet(new Set());
            questionStartPerfRef.current = performance.now();

            const nextIdx = phraseStepIdx + 1;
            if (nextIdx >= phrase.steps.length) {
              setFeedbackTone('good');
              setFeedbackMsg({
                cn: '整句视奏全部完成！',
                en: 'Full phrase completed!',
              });
              advanceTimerRef.current = window.setTimeout(() => {
                advanceTimerRef.current = null;
                setSessionCompleted(true);
              }, 350);
            } else {
              setPhraseStepIdx(nextIdx);
              setFeedbackTone('good');
              const hitNames = step.midis.map((m) => midiToNoteName(m)).join(' · ');
              setFeedbackMsg({
                cn: `步进命中 ${hitNames}，继续下一拍`,
                en: `Hit ${hitNames} — continue to next beat`,
              });
            }
          }
          return true;
        } else {
          flashWrongOnStaff(midi);
          setMistakeCount((c) => c + 1);
          setStreak(0);
          const targetNames = step.midis.map((m) => midiToNoteName(m));
          appendSessionWeak(targetNames.map((lbl) => ({ cn: lbl, en: lbl })));
          recordStat(
            step.midis.map((m) => ({
              key: `note:${m}`,
              kind: 'note' as const,
              label: midiToNoteName(m),
              isCorrect: false,
            }))
          );
          setFeedbackTone('warn');
          setFeedbackMsg({
            cn: `误触 ${midiToNoteName(midi)} — 当前应弹 ${targetNames.join(' · ')}`,
            en: `Missed ${midiToNoteName(midi)} — play ${targetNames.join(' · ')}`,
          });
          return false;
        }
      }

      // 4. SIGHT-READING PHRASE METRONOME INPUT
      if (mode === 'sight-reading' && sightConfig.subMode === 'phrase-metro' && phrase) {
        const curBeatPos = metroBeatPosRef.current;
        if (!metroRunning || metroPhase !== 'playing' || curBeatPos === null) {
          return true;
        }
        // Find matching step within ±0.65 beats of curBeatPos
        let matchedSt: (typeof phrase.steps)[number] | null = null;
        for (let i = Math.max(0, phraseStepIdx - 2); i < Math.min(phrase.steps.length, phraseStepIdx + 3); i++) {
          const st = phrase.steps[i];
          const stBeat = st.barIndex * phrase.beatsPerBar + st.beatOffset;
          if (Math.abs(stBeat - curBeatPos) <= 0.65 && st.midis.includes(midi)) {
            matchedSt = st;
            break;
          }
        }
        if (matchedSt) {
          let setForStep = metroMatchedStepsRef.current.get(matchedSt.stepIndex);
          if (!setForStep) {
            setForStep = new Set();
            metroMatchedStepsRef.current.set(matchedSt.stepIndex, setForStep);
          }
          setForStep.add(midi);
          const allHit = matchedSt.midis.every((m) => setForStep!.has(m));
          if (allHit && metroOutcomesRef.current[matchedSt.stepIndex] === 'pending') {
            const nextOutcomes = [...metroOutcomesRef.current];
            nextOutcomes[matchedSt.stepIndex] = 'hit';
            metroOutcomesRef.current = nextOutcomes;
            setPhraseStepOutcomes(nextOutcomes);
            setHitCount((c) => c + 1);
            setStreak((s) => {
              const ns = s + 1;
              setBestStreak((b) => Math.max(b, ns));
              return ns;
            });
            recordStat(
              matchedSt.midis.map((m) => ({
                key: `note:${m}`,
                kind: 'note' as const,
                label: midiToNoteName(m),
                isCorrect: true,
              }))
            );
            setFeedbackTone('good');
            const hitNames = matchedSt.midis.map((m) => midiToNoteName(m)).join(' · ');
            setFeedbackMsg({
              cn: `节拍命中 ${hitNames}`,
              en: `On-beat hit: ${hitNames}`,
            });
          }
          return true;
        } else {
          flashWrongOnStaff(midi);
          setMistakeCount((c) => c + 1);
          setStreak(0);
          setFeedbackTone('warn');
          setFeedbackMsg({
            cn: `节拍或音高偏差：${midiToNoteName(midi)}`,
            en: `Timing or pitch miss: ${midiToNoteName(midi)}`,
          });
          return false;
        }
      }

      return true;
    };

    return () => {
      drillInputHandlerRef.current = null;
    };
  }, [
    appendSessionWeak,
    drillInputHandlerRef,
    flashMatchedSet,
    flashMistakeThisQ,
    flashQuestion,
    flashWrongOnStaff,
    intervalConfig.roundSize,
    intervalConfig.subMode,
    intervalQuestion,
    intervalSolved,
    metroPhase,
    metroRunning,
    mode,
    phrase,
    phraseMatchedSet,
    phraseStepIdx,
    phraseStepOutcomes,
    questionIdx,
    recordStat,
    sessionCompleted,
    sightConfig.roundSize,
    sightConfig.subMode,
    spawnNextFlash,
    spawnNextInterval,
  ]);

  // Spacebar shortcut handler
  useEffect(() => {
    drillSpaceActionRef.current = () => {
      if (mode === 'intervals') {
        handleReplayInterval();
      } else if (mode === 'sight-reading' && sightConfig.subMode === 'phrase-metro') {
        if (metroRunning) {
          setMetroRunning(false);
          setMetroPhase('idle');
          updateMetroCursorDom(null, phrase?.totalBeats ?? 1);
        } else {
          spawnNextPhrase(false);
          setMetroRunning(true);
        }
      }
    };
    return () => {
      drillSpaceActionRef.current = null;
    };
  }, [
    drillSpaceActionRef,
    handleReplayInterval,
    metroRunning,
    mode,
    phrase?.totalBeats,
    sightConfig.subMode,
    spawnNextPhrase,
    updateMetroCursorDom,
  ]);

  // Normalize keyboard config for drills so concert-pitch sight-reading always aligns 1:1 with clickable keys
  const drillKeyboardConfig = useMemo<VisualizerConfig>(
    () => ({
      ...config,
      keyRangeMode: config.keyRangeMode === 'auto' ? 'keys61' : config.keyRangeMode,
      showKeyboard: true,
      midiOriginalKey: 0,
      fingeringDisplayKey: 0,
    }),
    [config]
  );

  const visibleKeyRange = useMemo(
    () => resolveKeyboardMidiRange(drillKeyboardConfig, 0, null),
    [drillKeyboardConfig]
  );

  // Render Zero-Particle Piano Keyboard Canvas
  const drawKeyboardRef = useRef<(() => void) | null>(null);
  drawKeyboardRef.current = () => {
    if (!kbEngineRef.current) {
      kbEngineRef.current = new VisualizerEngine();
    }
    const canvas = kbCanvasRef.current;
    const engine = kbEngineRef.current;
    if (!canvas || !engine) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || canvas.width <= 0 || canvas.height <= 0) return;

    let waitTargetMidis: number[] = [];
    let matchedTargetMidis: number[] = [];

    if (mode === 'intervals' && intervalQuestion) {
      if (intervalConfig.showRootOnKeyboard) {
        matchedTargetMidis = [intervalQuestion.rootMidi];
      }
      if (intervalSolved || hintRevealed) {
        waitTargetMidis = [intervalQuestion.targetMidi];
      }
    } else if (mode === 'sight-reading') {
      if (sightConfig.subMode === 'flash' && flashQuestion) {
        matchedTargetMidis = Array.from(flashMatchedSet);
        if (hintRevealed) {
          waitTargetMidis = flashQuestion.midis;
        }
      } else if (sightConfig.subMode === 'phrase-wait' && phrase) {
        const curSt = phrase.steps[phraseStepIdx];
        if (curSt) {
          matchedTargetMidis = Array.from(phraseMatchedSet);
          if (hintRevealed) {
            waitTargetMidis = curSt.midis;
          }
        }
      }
    }

    const overlay: PracticeRenderOverlay = {
      waitTargetMidis,
      matchedTargetMidis,
      userHeldMidis: userHeldMidisMap,
      activeHand: 'both',
      dimAccompanimentHand: false,
    };

    engine.renderCleanKeyboardFrame(
      ctx,
      canvas.width,
      canvas.height,
      DUMMY_PARSED_MIDI,
      drillKeyboardConfig,
      0,
      overlay
    );
  };

  useEffect(() => {
    const canvas = kbCanvasRef.current;
    if (!canvas) return;
    let resizeRafId = 0;
    const syncCanvasSize = () => {
      resizeRafId = 0;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width * dpr));
      const h = Math.max(90, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      drawKeyboardRef.current?.();
    };
    syncCanvasSize();
    const ro = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(syncCanvasSize);
    });
    ro.observe(canvas);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    drawKeyboardRef.current?.();
  }, [
    mode,
    drillKeyboardConfig,
    intervalConfig.showRootOnKeyboard,
    intervalQuestion,
    intervalSolved,
    flashQuestion,
    flashMatchedSet,
    phrase,
    phraseStepIdx,
    phraseMatchedSet,
    hintRevealed,
    userHeldMidisMap,
  ]);

  const hitTestKb = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = kbCanvasRef.current;
    if (!canvas) return null;
    if (!kbEngineRef.current) {
      kbEngineRef.current = new VisualizerEngine();
    }
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
    return kbEngineRef.current.hitTestCleanKeyboard(normX, normY, drillKeyboardConfig, DUMMY_PARSED_MIDI);
  };

  // Derived metrics
  const accuracyPct = useMemo(() => {
    const total = hitCount + mistakeCount;
    if (total === 0) return 100;
    return Math.round((hitCount / total) * 100);
  }, [hitCount, mistakeCount]);

  const avgReactionMs = useMemo(() => {
    if (reactionCount === 0) return null;
    return Math.round(reactionSumMs / reactionCount);
  }, [reactionCount, reactionSumMs]);

  const topWeakStats = useMemo(() => {
    return [...weakStats]
      .filter((s) => s.attempts > 0)
      .sort((a, b) => {
        const errA = a.mistakes / a.attempts;
        const errB = b.mistakes / b.attempts;
        if (Math.abs(errB - errA) > 0.04) return errB - errA;
        return b.mistakes - a.mistakes;
      })
      .slice(0, 8);
  }, [weakStats]);

  const weakIntervalsCount = useMemo(
    () =>
      weakStats.filter(
        (s) => s.kind === 'interval' && s.attempts > 0 && s.mistakes / s.attempts >= 0.2
      ).length,
    [weakStats]
  );

  const weakNotesCount = useMemo(
    () =>
      weakStats.filter(
        (s) => s.kind === 'note' && s.attempts > 0 && s.mistakes / s.attempts >= 0.2
      ).length,
    [weakStats]
  );

  // Build SVG notes for current single/interval mode
  const singleStaffNotes = useMemo(() => {
    if (mode === 'intervals' && intervalQuestion) {
      if (intervalConfig.subMode === 'ear-choice' && !intervalSolved) {
        return [];
      }
      if (intervalConfig.subMode === 'read-play' && !intervalSolved) {
        return [{ midi: intervalQuestion.rootMidi, color: '#94A3B8' }];
      }
      if (intervalConfig.subMode === 'ear-play' && !intervalSolved) {
        return [{ midi: intervalQuestion.rootMidi, color: '#94A3B8' }];
      }
      return [
        { midi: intervalQuestion.rootMidi, color: '#94A3B8' },
        { midi: intervalQuestion.targetMidi, color: '#10B981' },
      ];
    }

    if (mode === 'sight-reading' && sightConfig.subMode === 'flash' && flashQuestion) {
      return flashQuestion.midis.map((m) => ({
        midi: m,
        color: flashMatchedSet.has(m) ? '#10B981' : '#F8FAFC',
      }));
    }

    return [];
  }, [
    flashMatchedSet,
    flashQuestion,
    intervalConfig.subMode,
    intervalQuestion,
    intervalSolved,
    mode,
    sightConfig.subMode,
  ]);

  const activeRoundLimit =
    mode === 'intervals'
      ? intervalConfig.roundSize
      : sightConfig.subMode === 'flash'
      ? sightConfig.roundSize
      : 0;

  const allowedIntervals = useMemo(
    () => getAllowedIntervalSpecs(intervalConfig.tier),
    [intervalConfig.tier]
  );

  const activeKeyName = getKeySignatureLabel(sightConfig.keyTonicPc, locale);
  const clampedKbRatio = Math.max(0.08, Math.min(0.38, config.keyboardHeightRatio));
  const kbPercentHeight = Math.round(Math.max(10, Math.min(42, clampedKbRatio * 118)) * 10) / 10;

  const outOfRangePromptMidis = useMemo(() => {
    let checkMidis: number[] = [];
    if (mode === 'intervals' && intervalQuestion) {
      checkMidis = [intervalQuestion.rootMidi, intervalQuestion.targetMidi];
    } else if (mode === 'sight-reading') {
      if (sightConfig.subMode === 'flash' && flashQuestion) {
        checkMidis = flashQuestion.midis;
      } else if (phrase) {
        checkMidis = phrase.steps[phraseStepIdx]?.midis ?? [];
      }
    }
    return checkMidis.filter(
      (m) => m < visibleKeyRange.minMidi || m > visibleKeyRange.maxMidi
    );
  }, [
    mode,
    intervalQuestion,
    sightConfig.subMode,
    flashQuestion,
    phrase,
    phraseStepIdx,
    visibleKeyRange,
  ]);

  const handleKbResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onChangeKeyboardHeight) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    kbDragRef.current = { startY: e.clientY, origRatio: clampedKbRatio };
    setDraggingKbHeight(true);
  };

  const handleKbResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!kbDragRef.current || !onChangeKeyboardHeight) return;
    const containerH = stageRootRef.current?.getBoundingClientRect().height || 640;
    const deltaRatio = (kbDragRef.current.startY - e.clientY) / Math.max(240, containerH);
    const next = Math.max(0.08, Math.min(0.38, Number((kbDragRef.current.origRatio + deltaRatio).toFixed(2))));
    onChangeKeyboardHeight(next);
  };

  const handleKbResizePointerUp = () => {
    kbDragRef.current = null;
    setDraggingKbHeight(false);
  };

  const isFocusWeakActive =
    mode === 'intervals' ? intervalConfig.focusWeak : sightConfig.focusWeak;

  const toggleFocusWeak = () => {
    if (mode === 'intervals') {
      onUpdateIntervalConfig((prev) => ({ ...prev, focusWeak: !prev.focusWeak }));
    } else {
      onUpdateSightConfig((prev) => ({ ...prev, focusWeak: !prev.focusWeak }));
    }
  };

  const modeMetaBadge =
    mode === 'intervals'
      ? `${
          intervalConfig.direction === 'up'
            ? L('上行', 'Asc')
            : intervalConfig.direction === 'down'
            ? L('下行', 'Desc')
            : L('和声', 'Harm')
        } · ${
          intervalConfig.tier === 'basic'
            ? L('基础', 'Basic')
            : intervalConfig.tier === 'diatonic'
            ? L('自然', 'Diatonic')
            : L('全12音程', 'Chromatic')
        }`
      : `${
          sightConfig.clef === 'grand'
            ? L('大谱表', 'Grand')
            : sightConfig.clef === 'treble'
            ? L('高音谱', 'Treble')
            : L('低音谱', 'Bass')
        } · ${activeKeyName}`;

  const staffHeaderNode = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {feedbackTone === 'good' ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : feedbackTone === 'warn' ? (
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
        ) : (
          <Target className="w-4 h-4 text-[#F2B705] shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          {mode === 'intervals' && intervalQuestion ? (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-display text-sm sm:text-base font-semibold text-white">
                {intervalConfig.subMode === 'read-play' ? (
                  locale === 'en' ? (
                    <>
                      From{' '}
                      <span className="text-[#F2B705] font-mono">
                        {midiToNoteName(intervalQuestion.rootMidi)}
                      </span>
                      , play{' '}
                      <span className="text-[#F2B705]">
                        {intervalQuestion.spec.enName} ({intervalQuestion.spec.shortName})
                      </span>{' '}
                      {intervalQuestion.direction === 'up'
                        ? 'ascending'
                        : intervalQuestion.direction === 'down'
                        ? 'descending'
                        : 'harmonically'}
                    </>
                  ) : (
                    <>
                      基于{' '}
                      <span className="text-[#F2B705] font-mono">
                        {midiToNoteName(intervalQuestion.rootMidi)}
                      </span>{' '}
                      {intervalQuestion.direction === 'up'
                        ? '向上'
                        : intervalQuestion.direction === 'down'
                        ? '向下'
                        : '和声同时'}
                      构成{' '}
                      <span className="text-[#F2B705]">
                        {intervalQuestion.spec.zhName} ({intervalQuestion.spec.shortName})
                      </span>
                    </>
                  )
                ) : intervalConfig.subMode === 'ear-choice' ? (
                  <>
                    {L('听辨两个音，从下方选出正确音程', 'Listen and pick the interval name below')}
                    {intervalSolved && (
                      <span className="ml-1.5 text-emerald-400">
                        · {getIntervalName(intervalQuestion.spec, locale)}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {locale === 'en' ? (
                      <>
                        From{' '}
                        <span className="text-[#F2B705] font-mono">
                          {midiToNoteName(intervalQuestion.rootMidi)}
                        </span>
                        , play the target note by ear
                      </>
                    ) : (
                      <>
                        基于{' '}
                        <span className="text-[#F2B705] font-mono">
                          {midiToNoteName(intervalQuestion.rootMidi)}
                        </span>{' '}
                        听辨目标音高并弹出
                      </>
                    )}
                    {(intervalSolved || hintRevealed) && (
                      <span className="ml-1.5 text-emerald-400 font-mono text-xs sm:text-sm">
                        ({midiToNoteName(intervalQuestion.targetMidi)} ·{' '}
                        {getIntervalName(intervalQuestion.spec, locale)})
                      </span>
                    )}
                  </>
                )}
              </span>
              {feedbackTone !== 'neutral' && (
                <span
                  className={`text-xs font-medium truncate ${
                    feedbackTone === 'good' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {L(feedbackMsg.cn, feedbackMsg.en)}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span
                className={`text-xs sm:text-sm font-medium truncate ${
                  feedbackTone === 'good'
                    ? 'text-emerald-400'
                    : feedbackTone === 'warn'
                    ? 'text-rose-400'
                    : 'text-zinc-100'
                }`}
              >
                {L(feedbackMsg.cn, feedbackMsg.en)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Right side of embedded staff header: inline metronome beats (phrase-metro) OR mode tag + held keys */}
      <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-mono">
        {mode === 'sight-reading' && sightConfig.subMode === 'phrase-metro' ? (
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-300 font-semibold tabular-nums">{sightConfig.bpm} BPM</span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4].map((b) => {
                const isActive = metroRunning && metroCurrentBeatNum === b;
                return (
                  <div
                    key={b}
                    className={`w-5 h-5 rounded border text-[10px] font-bold flex items-center justify-center transition-colors ${
                      isActive
                        ? b === 1
                          ? 'bg-[#F2B705] border-[#F2B705] text-[#08090D]'
                          : 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                        : 'bg-[#08090D] border-white/[0.1] text-zinc-500'
                    }`}
                  >
                    {b}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <span className="hidden sm:inline px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.06] text-zinc-400">
            {modeMetaBadge}
            {isFocusWeakActive ? ` · ${L('薄弱强化', 'Weak Focus')}` : ''}
          </span>
        )}
        <span className="text-zinc-400">
          {L('手弹', 'Held')}:{' '}
          <span className="text-zinc-100 font-semibold">
            {userHeldMidisList.length > 0
              ? userHeldMidisList.map((m) => midiToNoteName(m)).join(' ')
              : '--'}
          </span>
        </span>
      </div>
    </div>
  );

  return (
    <div
      ref={stageRootRef}
      className="flex-1 flex flex-col min-h-0 bg-[#07080D] select-none overflow-hidden relative"
    >
      {/* Unified Single-Row Compact Control + Telemetry Bar (Merges former HUD & Action Bars) */}
      <div className="px-3.5 py-1.5 bg-[#0E1017] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Compact Tabular Metrics + Weak Analysis Toggle */}
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-zinc-400">
            {mode === 'sight-reading' && sightConfig.subMode !== 'flash' ? (
              <>
                {L('步骤', 'Step')}{' '}
                <span className="text-white font-semibold">
                  {Math.min(phraseStepIdx + 1, phrase?.steps.length ?? 1)}/{phrase?.steps.length ?? 1}
                </span>
              </>
            ) : (
              <>
                {L('题次', 'Q')}{' '}
                <span className="text-white font-semibold">
                  {activeRoundLimit > 0 ? `${questionIdx}/${activeRoundLimit}` : `#${questionIdx}`}
                </span>
              </>
            )}
          </span>

          <span className="text-zinc-400">
            {L('准确', 'Acc')}{' '}
            <span
              className={`font-semibold ${
                accuracyPct >= 90
                  ? 'text-emerald-400'
                  : accuracyPct >= 70
                  ? 'text-[#F2B705]'
                  : 'text-rose-400'
              }`}
            >
              {accuracyPct}%
            </span>
          </span>

          <span className="text-zinc-400 hidden sm:inline">
            {L('均时', 'Avg')}{' '}
            <span className="text-white font-semibold">
              {avgReactionMs !== null ? `${avgReactionMs}ms` : '--'}
            </span>
          </span>

          <span className="text-zinc-400 flex items-center gap-0.5">
            <Flame className="w-3.5 h-3.5 text-[#F2B705]" />
            <span className="text-[#F2B705] font-semibold">{streak}</span>
          </span>

          <button
            type="button"
            onClick={() => setShowWeakDrawer((v) => !v)}
            className={`px-2 py-1 rounded-md border text-[11px] font-sans font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showWeakDrawer || isFocusWeakActive
                ? 'bg-[#F2B705]/12 border-[#F2B705]/60 text-[#F2B705]'
                : 'bg-[#08090D] border-white/[0.1] text-zinc-300 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            {L('薄弱', 'Weak')} ({mode === 'intervals' ? weakIntervalsCount : weakNotesCount})
          </button>
        </div>

        {/* Right: Direct Drill Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {mode === 'intervals' && intervalQuestion && (
            <>
              <button
                type="button"
                onClick={handleReplayInterval}
                className="px-2.5 py-1 rounded-lg bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                title={L('重听当前音程（快捷键 Space）', 'Replay current interval (Space)')}
              >
                <Volume2 className="w-3.5 h-3.5" />
                {L('重听 (Space)', 'Replay (Space)')}
              </button>

              <button
                type="button"
                onClick={() => setIntervalSlowPlay((v) => !v)}
                className={`px-2 py-1 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
                  intervalSlowPlay
                    ? 'bg-[#F2B705]/12 border-[#F2B705]/60 text-[#F2B705]'
                    : 'bg-[#08090D] border-white/[0.1] text-zinc-300 hover:text-white'
                }`}
              >
                {intervalSlowPlay ? L('慢速:开', 'Slow:On') : L('慢速分解', 'Slow')}
              </button>

              <button
                type="button"
                onClick={() => setHintRevealed(true)}
                className="px-2 py-1 rounded-lg border border-white/[0.1] bg-[#08090D] text-xs text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                {L('提示', 'Hint')}
              </button>

              <button
                type="button"
                onClick={() => spawnNextInterval(true, intervalQuestion.semitones)}
                className="px-2 py-1 rounded-lg border border-white/[0.1] bg-[#08090D] text-xs text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3.5 h-3.5" />
                {L('换题', 'Next')}
              </button>
            </>
          )}

          {mode === 'sight-reading' && sightConfig.subMode === 'flash' && (
            <>
              <button
                type="button"
                onClick={() => setHintRevealed((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  hintRevealed
                    ? 'bg-[#F2B705]/12 border-[#F2B705]/60 text-[#F2B705]'
                    : 'border-white/[0.1] bg-[#08090D] text-zinc-300 hover:text-white'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {hintRevealed ? L('隐藏提示', 'Hide Hint') : L('键位提示', 'Key Hint')}
              </button>
              <button
                type="button"
                onClick={() => spawnNextFlash(flashQuestion?.midis)}
                className="px-2.5 py-1 rounded-lg border border-white/[0.1] bg-[#08090D] text-xs text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3.5 h-3.5" />
                {L('换一张', 'Next')}
              </button>
            </>
          )}

          {mode === 'sight-reading' && sightConfig.subMode === 'phrase-wait' && (
            <>
              <button
                type="button"
                onClick={() => setHintRevealed((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  hintRevealed
                    ? 'bg-[#F2B705]/12 border-[#F2B705]/60 text-[#F2B705]'
                    : 'border-white/[0.1] bg-[#08090D] text-zinc-300 hover:text-white'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {hintRevealed ? L('隐藏提示', 'Hide Hint') : L('提示当前音', 'Hint')}
              </button>
              <button
                type="button"
                onClick={() => spawnNextPhrase(true)}
                className="px-2.5 py-1 rounded-lg border border-white/[0.1] bg-[#08090D] text-xs text-zinc-200 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {L('新乐句', 'New Phrase')}
              </button>
            </>
          )}

          {mode === 'sight-reading' && sightConfig.subMode === 'phrase-metro' && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (metroRunning) {
                    setMetroRunning(false);
                    setMetroPhase('idle');
                    updateMetroCursorDom(null, phrase?.totalBeats ?? 1);
                  } else {
                    spawnNextPhrase(false);
                    setMetroRunning(true);
                  }
                }}
                className="px-3 py-1 rounded-lg bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                {metroRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    {L('停止节拍器', 'Stop')}
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {L('开始视奏 (Space)', 'Start (Space)')}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => spawnNextPhrase(true)}
                className="px-2 py-1 rounded-lg border border-white/[0.1] bg-[#08090D] text-xs text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {L('换乐句', 'New')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Drill Workspace (my-auto prevents Flexbox top clipping on short laptop viewports!) */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll px-3.5 py-2.5 sm:px-4 [@media(max-height:820px)]:py-2 flex flex-col relative">
        <div className="my-auto w-full flex flex-col gap-2.5 [@media(max-height:820px)]:gap-2">
        {/* Conservatory SVG Staff with Integrated Prompt & Feedback Header */}
        <DrillStaffSvg
          clef={mode === 'intervals' ? 'treble' : sightConfig.clef}
          keyTonicPc={mode === 'intervals' ? 0 : sightConfig.keyTonicPc}
          mode={mode}
          isPhrase={mode === 'sight-reading' && sightConfig.subMode !== 'flash'}
          phrase={phrase}
          activeStepIndex={phraseStepIdx}
          stepOutcomes={phraseStepOutcomes}
          metroCursorRef={metroCursorLineRef}
          singleGroupNotes={singleStaffNotes}
          hideTargetHint={
            mode === 'intervals' &&
            intervalQuestion !== null &&
            !intervalSolved &&
            intervalConfig.subMode !== 'ear-choice'
          }
          userWrongMidis={recentWrongMidis}
          showNoteNames={
            (mode === 'intervals' && intervalSolved) ||
            (mode === 'sight-reading' && sightConfig.subMode === 'flash' && hintRevealed)
          }
          headerSlot={staffHeaderNode}
        />

        {/* Compact Interval Multiple-Choice Grid */}
        {mode === 'intervals' &&
          intervalQuestion &&
          (intervalConfig.subMode === 'ear-choice' || intervalConfig.subMode === 'ear-play') && (
            <div className="rounded-xl bg-[#0E1017] border border-white/[0.08] p-2.5 [@media(max-height:820px)]:p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>
                  {intervalConfig.subMode === 'ear-choice'
                    ? L('选择你听到的音程名称', 'Pick the interval name you heard')
                    : L(
                        '可直接弹奏目标音，或点击下方音程按钮验证名称',
                        'Play the target key or click an interval name below'
                      )}
                </span>
                <span className="font-mono tabular-nums text-[10px]">
                  {L(`${allowedIntervals.length} 项`, `${allowedIntervals.length} opts`)}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1.5">
                {allowedIntervals.map((spec) => {
                  const isAnswer = intervalSolved && spec.semitones === intervalQuestion.semitones;
                  return (
                    <button
                      key={spec.semitones}
                      type="button"
                      onClick={() => handleSelectIntervalChoice(spec.semitones)}
                      className={`px-2 py-1.5 [@media(max-height:820px)]:py-1 rounded-lg border text-left transition-colors ${
                        isAnswer
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-[#08090D] border-white/[0.09] text-zinc-200 hover:border-[#F2B705]/60 hover:text-white'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-xs font-semibold truncate">
                          {getIntervalName(spec, locale)}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                          {spec.shortName}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* Weak-Item Diagnostic & Mastery Drawer */}
        {showWeakDrawer && (
          <div className="rounded-xl bg-[#0E1017] border border-[#F2B705]/35 p-4 space-y-3 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#F2B705]" />
                <span className="text-xs font-semibold text-white">
                  {L('本地持久化薄弱音符与音程统计', 'Saved Weak-Note & Interval Analytics')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleFocusWeak}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isFocusWeakActive
                      ? 'bg-[#F2B705] text-[#08090D]'
                      : 'border border-[#F2B705]/60 text-[#F2B705] hover:bg-[#F2B705]/10'
                  }`}
                >
                  {isFocusWeakActive
                    ? L('已开启：薄弱项加权出题', 'Active: Weighted Weak Drill')
                    : L('开启薄弱项强化出题', 'Focus Weak Spots')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void clearAllDrillStats().then(() => setWeakStats([]));
                  }}
                  className="px-2.5 py-1 rounded-md border border-white/[0.1] text-[11px] text-zinc-400 hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  {L('清空统计', 'Clear Stats')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowWeakDrawer(false)}
                  className="p-1 rounded text-zinc-400 hover:text-white"
                  aria-label={L('关闭薄弱项面板', 'Close weak-spot analytics')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {topWeakStats.length === 0 ? (
              <div className="text-xs text-zinc-400 py-2">
                {L(
                  '暂无练习历史记录。完成几题音程或视奏练习后，系统会自动记录易错音符与反应时间。',
                  'No practice history yet. Complete a few interval or sight-reading questions to track accuracy and reaction speed.'
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {topWeakStats.map((st) => {
                  const errPct = Math.round((st.mistakes / Math.max(1, st.attempts)) * 100);
                  const avgMs =
                    st.totalReactionMs > 0
                      ? Math.round(st.totalReactionMs / Math.max(1, st.attempts))
                      : null;
                  const CHORD_ZH_LABELS: Record<string, string> = {
                    maj: '大三和弦',
                    min: '小三和弦',
                    dim: '减三和弦',
                    aug: '增三和弦',
                    sus4: '挂四和弦',
                    maj7: '大七和弦',
                    min7: '小七和弦',
                    dom7: '属七和弦',
                    m7b5: '半减七和弦',
                  };
                  const statDisplayLabel =
                    st.kind === 'interval'
                      ? (() => {
                          const semi = Number(st.key.split(':')[1]);
                          const spec = Number.isFinite(semi) ? getIntervalSpec(semi) : undefined;
                          return spec ? getIntervalName(spec, locale) : st.label;
                        })()
                      : st.kind === 'chord'
                      ? locale === 'cn'
                        ? CHORD_ZH_LABELS[st.key.split(':')[1] ?? ''] ?? st.label
                        : st.label
                      : st.label;
                  return (
                    <div
                      key={st.key}
                      className="rounded-lg bg-[#08090D] border border-white/[0.08] px-3 py-2 font-mono tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-white truncate">
                          {statDisplayLabel}
                        </span>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            errPct >= 30
                              ? 'text-rose-400'
                              : errPct >= 15
                              ? 'text-[#F2B705]'
                              : 'text-emerald-400'
                          }`}
                        >
                          {L(`错 ${errPct}%`, `${errPct}% err`)}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-1">
                        {L(`${st.attempts} 次作答`, `${st.attempts} tries`)}
                        {avgMs !== null ? L(` · 均 ${avgMs}ms`, ` · avg ${avgMs}ms`) : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Round / Phrase Completion Overlay */}
      {sessionCompleted && (
        <div className="absolute inset-0 z-30 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#11131B] border border-white/10 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F2B705]/15 border border-[#F2B705]/40 flex items-center justify-center">
                <Award className="w-5 h-5 text-[#F2B705]" />
              </div>
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  {mode === 'intervals'
                    ? L('本轮音程训练完成', 'Interval Round Complete')
                    : L('本轮视奏训练完成', 'Sight-Reading Round Complete')}
                </h3>
                <p className="text-xs text-zinc-400">
                  {L(
                    '已自动将薄弱音符与反应时长写入本地训练档案',
                    'Weak notes and reaction times have been saved locally'
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center tabular-nums">
              <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                <div className="text-lg font-mono font-bold text-emerald-400">
                  {accuracyPct}%
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">{L('准确率', 'Accuracy')}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                <div className="text-lg font-mono font-bold text-[#F2B705]">
                  {avgReactionMs !== null ? `${avgReactionMs}ms` : `${bestStreak}`}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  {avgReactionMs !== null
                    ? L('平均反应时间', 'Avg Reaction')
                    : L('最高连击', 'Best Streak')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                <div className="text-lg font-mono font-bold text-white">
                  {mistakeCount}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">{L('失误次数', 'Mistakes')}</div>
              </div>
            </div>

            {sessionWeakNotes.length > 0 && (
              <div className="rounded-xl bg-[#08090D] border border-white/[0.08] p-3 space-y-1.5">
                <div className="text-[11px] text-zinc-400">
                  {L('本轮待重点巩固', 'Focus Items From This Round')}
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-xs text-rose-300">
                  {sessionWeakNotes.map((item) => (
                    <span
                      key={item.cn}
                      className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/30"
                    >
                      {L(item.cn, item.en)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={resetDrillSession}
                className="flex-1 py-2.5 px-4 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {L('再练一轮', 'Practice Again')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode === 'intervals') {
                    onUpdateIntervalConfig((prev) => ({ ...prev, focusWeak: true }));
                  } else {
                    onUpdateSightConfig((prev) => ({ ...prev, focusWeak: true }));
                  }
                  resetDrillSession();
                }}
                className="py-2.5 px-3.5 rounded-lg text-xs font-medium border border-[#F2B705]/50 text-[#F2B705] hover:bg-[#F2B705]/10 whitespace-nowrap"
              >
                {L('强化薄弱项加练', 'Drill Weak Spots')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Clean Interactive Zero-Particle Piano Keyboard with Drag-Resize Top Edge */}
      <div
        className="border-t border-white/[0.08] bg-[#08090D] shrink-0 relative"
        style={{ height: `${kbPercentHeight}%`, minHeight: '86px', maxHeight: '280px' }}
      >
        {onChangeKeyboardHeight && (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={L('拖动调节钢琴键盘高度', 'Drag to resize piano keyboard height')}
            aria-valuenow={Math.round(clampedKbRatio * 100)}
            onPointerDown={handleKbResizePointerDown}
            onPointerMove={handleKbResizePointerMove}
            onPointerUp={handleKbResizePointerUp}
            onPointerCancel={handleKbResizePointerUp}
            className="absolute -top-1.5 inset-x-0 h-3 z-20 cursor-ns-resize group flex items-center justify-center"
            title={L('上下拖拽调节钢琴高度', 'Drag vertically to resize keyboard height')}
          >
            <div
              className={`h-0.5 w-14 rounded-full transition-colors ${
                draggingKbHeight
                  ? 'bg-[#F2B705]'
                  : 'bg-white/20 group-hover:bg-[#F2B705]/80'
              }`}
            />
            {draggingKbHeight && (
              <span className="absolute -top-6 px-2 py-0.5 rounded bg-[#0E1017]/95 border border-[#F2B705]/60 text-[10px] font-mono font-semibold text-[#F2B705] shadow-lg pointer-events-none whitespace-nowrap">
                {L(
                  `↕ 钢琴高度 ${Math.round(clampedKbRatio * 100)}%`,
                  `↕ Piano Height ${Math.round(clampedKbRatio * 100)}%`
                )}
              </span>
            )}
          </div>
        )}

        {outOfRangePromptMidis.length > 0 && (
          <div className="absolute top-1.5 right-2 z-10 px-2 py-0.5 rounded bg-amber-950/90 border border-amber-500/40 text-[10px] text-amber-200 pointer-events-none">
            {L(
              `题中 ${outOfRangePromptMidis.map((m) => midiToNoteName(m)).join('/')} 超出当前键盘范围，可调宽键数或用 MIDI 弹奏`,
              `${outOfRangePromptMidis.map((m) => midiToNoteName(m)).join('/')} outside visible keys — widen range or use MIDI`
            )}
          </div>
        )}

        <canvas
          ref={kbCanvasRef}
          onPointerDown={(e) => {
            const midi = hitTestKb(e);
            if (midi !== null) {
              e.currentTarget.setPointerCapture(e.pointerId);
              onKeyboardPointerDown(midi, e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            onKeyboardPointerMove(hitTestKb(e), e.pointerId);
          }}
          onPointerUp={(e) => onKeyboardPointerUp(e.pointerId)}
          onPointerCancel={(e) => onKeyboardPointerUp(e.pointerId)}
          className="block w-full h-full cursor-pointer touch-none"
          aria-label={L('专项训练交互钢琴键盘', 'Interactive drill piano keyboard')}
        />
      </div>
    </div>
  );
};
