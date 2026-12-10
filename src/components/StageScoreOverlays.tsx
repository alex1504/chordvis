import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartHorizontal,
  Eye,
  EyeOff,
  GripVertical,
  Music,
  RotateCcw,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { detectChordName, midiToNoteName } from '../lib/midiInput';
import { KEY_SIGNATURE_OPTIONS, getVisualSemitoneShift } from '../lib/presets';
import {
  analyzeMidiMeasureScore,
  analyzeWindowChord,
  findBarIndexAtTime,
  formatAccidentalGlyph,
  getKeySignatureSpec,
  midiToKeySigStaffNote,
  midiToTaiwanJianpu,
  TaiwanBarToken,
} from '../lib/scoreNotation';
import {
  ParsedMidi,
  TeachingStaffClefMode,
  VisualizerConfig,
} from '../types/visualizer';

export interface FloatingBoxGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiveStaffNoteEvent {
  id: number;
  midi: number;
  time: number; // performance.now() / 1000
}

interface StageScoreOverlaysProps {
  /** Must be placed inside a `relative` stage container */
  parsedMidi?: ParsedMidi | null;
  config: VisualizerConfig;
  songTime?: number;
  /** Currently held MIDI note numbers (raw MIDI pitches) */
  heldMidis?: number[];
  /** Recent live-played note events (for live mode without a MIDI file) */
  liveRecentNotes?: LiveStaffNoteEvent[];
  liveNowSec?: number;
  showChord: boolean;
  showStaff: boolean;
  showJianpu?: boolean;
  onCloseChord: () => void;
  onCloseStaff: () => void;
  onCloseJianpu?: () => void;
  onSeekTime?: (time: number) => void;
}

const STORAGE_KEY = 'chordvis_floating_stage_widgets_v1';
const FLAT_TONICS = new Set([1, 3, 5, 6, 8, 10]);

const DEFAULT_CHORD_BOX: FloatingBoxGeometry = {
  x: 20,
  y: 56,
  width: 312,
  height: 136,
};

const DEFAULT_STAFF_BOX: FloatingBoxGeometry = {
  x: 20,
  y: 206,
  width: 500,
  height: 210,
};

const DEFAULT_JIANPU_BOX: FloatingBoxGeometry = {
  x: 20,
  y: 428,
  width: 540,
  height: 162,
};

interface StoredWidgetPrefs {
  chordBox: FloatingBoxGeometry;
  staffBox: FloatingBoxGeometry;
  jianpuBox: FloatingBoxGeometry;
  staffClefs: TeachingStaffClefMode;
}

function loadStoredPrefs(): StoredWidgetPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        chordBox: { ...DEFAULT_CHORD_BOX },
        staffBox: { ...DEFAULT_STAFF_BOX },
        jianpuBox: { ...DEFAULT_JIANPU_BOX },
        staffClefs: 'grand',
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredWidgetPrefs>;
    return {
      chordBox: { ...DEFAULT_CHORD_BOX, ...(parsed.chordBox ?? {}) },
      staffBox: { ...DEFAULT_STAFF_BOX, ...(parsed.staffBox ?? {}) },
      jianpuBox: { ...DEFAULT_JIANPU_BOX, ...(parsed.jianpuBox ?? {}) },
      staffClefs:
        parsed.staffClefs === 'treble' || parsed.staffClefs === 'bass'
          ? parsed.staffClefs
          : 'grand',
    };
  } catch {
    return {
      chordBox: { ...DEFAULT_CHORD_BOX },
      staffBox: { ...DEFAULT_STAFF_BOX },
      jianpuBox: { ...DEFAULT_JIANPU_BOX },
      staffClefs: 'grand',
    };
  }
}

function clampBox(
  box: FloatingBoxGeometry,
  stageW: number,
  stageH: number,
  minW: number,
  minH: number
): FloatingBoxGeometry {
  if (stageW <= 0 || stageH <= 0) return box;
  const maxW = Math.max(minW, stageW - 16);
  const maxH = Math.max(minH, stageH - 16);
  const width = Math.max(minW, Math.min(maxW, Math.round(box.width)));
  const height = Math.max(minH, Math.min(maxH, Math.round(box.height)));
  const x = Math.max(8, Math.min(Math.max(8, stageW - width - 8), Math.round(box.x)));
  const y = Math.max(8, Math.min(Math.max(8, stageH - height - 8), Math.round(box.y)));
  return { x, y, width, height };
}

type FloatingWidgetKey = 'chord' | 'staff' | 'jianpu';
type ResizeDirection =
  | 'resize-n'
  | 'resize-s'
  | 'resize-e'
  | 'resize-w'
  | 'resize-ne'
  | 'resize-nw'
  | 'resize-se'
  | 'resize-sw';

type DragInteraction =
  | {
      widget: FloatingWidgetKey;
      kind: 'move';
      startClientX: number;
      startClientY: number;
      origBox: FloatingBoxGeometry;
    }
  | {
      widget: FloatingWidgetKey;
      kind: ResizeDirection;
      startClientX: number;
      startClientY: number;
      origBox: FloatingBoxGeometry;
    };

export const StageScoreOverlays: React.FC<StageScoreOverlaysProps> = ({
  parsedMidi = null,
  config,
  songTime = 0,
  heldMidis = [],
  liveRecentNotes = [],
  liveNowSec = 0,
  showChord,
  showStaff,
  showJianpu = false,
  onCloseChord,
  onCloseStaff,
  onCloseJianpu,
  onSeekTime,
}) => {
  const { L } = useI18n();
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 600,
  });

  const initialPrefs = useMemo(() => loadStoredPrefs(), []);
  const [chordBox, setChordBox] = useState<FloatingBoxGeometry>(initialPrefs.chordBox);
  const [staffBox, setStaffBox] = useState<FloatingBoxGeometry>(initialPrefs.staffBox);
  const [jianpuBox, setJianpuBox] = useState<FloatingBoxGeometry>(initialPrefs.jianpuBox);
  const [staffClefs, setStaffClefs] = useState<TeachingStaffClefMode>(initialPrefs.staffClefs);
  const [topWidget, setTopWidget] = useState<FloatingWidgetKey>('staff');
  const [activeInteraction, setActiveInteraction] = useState<DragInteraction | null>(null);

  // Persist geometry & clef preference cleanly
  useEffect(() => {
    try {
      const payload: StoredWidgetPrefs = { chordBox, staffBox, jianpuBox, staffClefs };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [chordBox, staffBox, jianpuBox, staffClefs]);

  const hasAnyVisible = showChord || showStaff || showJianpu;

  // Observe overlay container size whenever any widget is visible so boxes always track real stage bounds (even after sidebar collapse/expand)
  useEffect(() => {
    if (!hasAnyVisible) return;
    const el = layerRef.current;
    if (!el) return;
    let resizeRafId = 0;
    const updateSize = () => {
      resizeRafId = 0;
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW > 0 && nextH > 0) {
        setStageSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
        setChordBox((prev) => clampBox(prev, nextW, nextH, 196, 98));
        setStaffBox((prev) => clampBox(prev, nextW, nextH, 280, 138));
        setJianpuBox((prev) => clampBox(prev, nextW, nextH, 300, 128));
      }
    };
    updateSize();
    const ro = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(updateSize);
    });
    ro.observe(el);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      ro.disconnect();
    };
  }, [hasAnyVisible]);

  // Re-clamp immediately when widget becomes visible
  useEffect(() => {
    if (showChord && stageSize.width > 0 && stageSize.height > 0) {
      setChordBox((prev) => clampBox(prev, stageSize.width, stageSize.height, 196, 98));
    }
  }, [showChord, stageSize.width, stageSize.height]);

  useEffect(() => {
    if (showStaff && stageSize.width > 0 && stageSize.height > 0) {
      setStaffBox((prev) => clampBox(prev, stageSize.width, stageSize.height, 280, 138));
    }
  }, [showStaff, stageSize.width, stageSize.height]);

  useEffect(() => {
    if (showJianpu && stageSize.width > 0 && stageSize.height > 0) {
      setJianpuBox((prev) => clampBox(prev, stageSize.width, stageSize.height, 300, 128));
    }
  }, [showJianpu, stageSize.width, stageSize.height]);

  // Global window pointer move / up during drag or 8-direction resize
  useEffect(() => {
    if (!activeInteraction) return;

    const handleMove = (e: PointerEvent) => {
      const liveRect = layerRef.current?.getBoundingClientRect();
      const boundW = liveRect && liveRect.width > 0 ? Math.round(liveRect.width) : stageSize.width;
      const boundH = liveRect && liveRect.height > 0 ? Math.round(liveRect.height) : stageSize.height;

      const dx = e.clientX - activeInteraction.startClientX;
      const dy = e.clientY - activeInteraction.startClientY;
      const minW =
        activeInteraction.widget === 'chord'
          ? 196
          : activeInteraction.widget === 'jianpu'
          ? 300
          : 280;
      const minH =
        activeInteraction.widget === 'chord'
          ? 98
          : activeInteraction.widget === 'jianpu'
          ? 128
          : 138;
      const { origBox, kind, widget } = activeInteraction;

      const pad = 8;
      let next: FloatingBoxGeometry = { ...origBox };
      if (kind === 'move') {
        next.x = origBox.x + dx;
        next.y = origBox.y + dy;
      } else {
        const affectsE = kind === 'resize-e' || kind === 'resize-ne' || kind === 'resize-se';
        const affectsW = kind === 'resize-w' || kind === 'resize-nw' || kind === 'resize-sw';
        const affectsS = kind === 'resize-s' || kind === 'resize-se' || kind === 'resize-sw';
        const affectsN = kind === 'resize-n' || kind === 'resize-ne' || kind === 'resize-nw';

        if (affectsE) {
          next.width = Math.max(minW, Math.min(boundW - origBox.x - pad, origBox.width + dx));
        }
        if (affectsW) {
          const origRight = origBox.x + origBox.width;
          const nextX = Math.max(pad, Math.min(origRight - minW, origBox.x + dx));
          next.x = nextX;
          next.width = origRight - nextX;
        }
        if (affectsS) {
          next.height = Math.max(minH, Math.min(boundH - origBox.y - pad, origBox.height + dy));
        }
        if (affectsN) {
          const origBottom = origBox.y + origBox.height;
          const nextY = Math.max(pad, Math.min(origBottom - minH, origBox.y + dy));
          next.y = nextY;
          next.height = origBottom - nextY;
        }
      }

      const clamped = clampBox(next, boundW, boundH, minW, minH);
      if (widget === 'chord') {
        setChordBox(clamped);
      } else if (widget === 'staff') {
        setStaffBox(clamped);
      } else {
        setJianpuBox(clamped);
      }
    };

    const handleUp = () => {
      setActiveInteraction(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [activeInteraction, stageSize.width, stageSize.height]);

  const tonicPc = config.fingeringDisplayKey ?? 0;
  const visualShift = getVisualSemitoneShift(config);
  const keySigInfo = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];
  const keySigSpec = useMemo(() => getKeySignatureSpec(tonicPc), [tonicPc]);

  // Analyze score when MIDI is present & any score overlay is visible
  const score = useMemo(() => {
    if (!parsedMidi || (!showChord && !showStaff && !showJianpu)) return null;
    return analyzeMidiMeasureScore(parsedMidi, tonicPc, {
      chordGranularity: 'half-bar',
      taiwanVoice: showJianpu ? 'grand' : 'melody',
      semitoneShift: visualShift,
    });
  }, [parsedMidi, tonicPc, visualShift, showChord, showStaff, showJianpu]);

  const currentBarIndex = useMemo(() => {
    if (!score) return 0;
    return findBarIndexAtTime(score, songTime);
  }, [score, songTime]);

  // Compute chord information for Chord Widget
  const chordDisplay = useMemo(() => {
    if (!showChord) {
      return {
        symbol: 'N.C.',
        degree: '',
        notesText: L('等待音符', 'Waiting for notes'),
        nextSymbol: '',
        sourceLabel: L('待机', 'Standby'),
        isLive: false,
      };
    }

    // Prioritize live held user keys whenever >= 1 key is actively pressed
    if (heldMidis.length > 0) {
      const displayMidis = heldMidis.map((m) => Math.max(21, Math.min(108, m + visualShift)));
      const liveChord = detectChordName(displayMidis);
      const sortedNames = [...displayMidis]
        .sort((a, b) => a - b)
        .map(midiToNoteName);

      // Compute degree via analyzeWindowChord on synthetic instantaneous notes
      let degreeLabel = '';
      if (displayMidis.length >= 2) {
        const synNotes = displayMidis.map((m, idx) => ({
          id: idx,
          midi: m,
          time: 0,
          duration: 1,
          velocity: 0.9,
          track: 0,
          channel: 0,
          hand: (m >= 60 ? 'right' : 'left') as 'left' | 'right',
        }));
        degreeLabel = analyzeWindowChord(synNotes, 0, 1, tonicPc).degreeLabel;
      }

      return {
        symbol: liveChord || (sortedNames.length > 0 ? sortedNames.join(' · ') : 'N.C.'),
        degree: degreeLabel,
        notesText: sortedNames.join(' · '),
        nextSymbol: '',
        sourceLabel: L('实时演奏和弦', 'Live Played Chord'),
        isLive: true,
      };
    }

    // Otherwise analyze MIDI score at songTime
    if (score && parsedMidi) {
      const curMeasure = score.measures[currentBarIndex] ?? score.measures[0];
      const nextMeasure = score.measures[currentBarIndex + 1] ?? null;

      let activeSlot = curMeasure?.chords[0] ?? null;
      if (curMeasure) {
        for (let i = curMeasure.chords.length - 1; i >= 0; i--) {
          if (songTime >= curMeasure.chords[i].time - 0.05) {
            activeSlot = curMeasure.chords[i];
            break;
          }
        }
      }

      let nextSym = '';
      if (curMeasure && activeSlot) {
        const slotIdx = curMeasure.chords.indexOf(activeSlot);
        if (slotIdx >= 0 && slotIdx + 1 < curMeasure.chords.length) {
          nextSym = curMeasure.chords[slotIdx + 1].symbol;
        } else {
          nextSym = nextMeasure?.chords[0]?.symbol ?? '';
        }
      }

      const activeSoundingMidis = parsedMidi.notes
        .filter((n) => songTime >= n.time && songTime <= n.time + n.duration)
        .map((n) => Math.max(21, Math.min(108, n.midi + visualShift)))
        .sort((a, b) => a - b);

      const soundingNames = Array.from(new Set(activeSoundingMidis.map(midiToNoteName)));
      const sym = activeSlot?.symbol && activeSlot.symbol !== 'N.C.' ? activeSlot.symbol : '—';

      return {
        symbol: sym,
        degree: activeSlot?.degreeLabel ?? '',
        notesText:
          soundingNames.length > 0
            ? soundingNames.join(' · ')
            : activeSlot?.noteNames?.length
            ? activeSlot.noteNames.join(' · ')
            : L(`第 ${currentBarIndex + 1} 小节`, `Bar ${currentBarIndex + 1}`),
        nextSymbol: nextSym && nextSym !== 'N.C.' ? nextSym : '',
        sourceLabel: L(
          `第 ${currentBarIndex + 1} 小节 · ${keySigInfo.shortLabel}`,
          `Bar ${currentBarIndex + 1} · ${keySigInfo.shortLabel}`
        ),
        isLive: false,
      };
    }

    return {
      symbol: L('等待弹奏', 'Ready'),
      degree: '',
      notesText: L('按下琴键或播放曲目即可实时识别', 'Play keys or start playback to detect chords'),
      nextSymbol: '',
      sourceLabel: L(`${keySigInfo.shortLabel} 调`, `Key of ${keySigInfo.shortLabel}`),
      isLive: false,
    };
  }, [showChord, heldMidis, visualShift, tonicPc, score, parsedMidi, currentBarIndex, songTime, keySigInfo.shortLabel, L]);

  if (!showChord && !showStaff && !showJianpu) {
    return null;
  }

  const startDrag = (
    widget: FloatingWidgetKey,
    kind: DragInteraction['kind'],
    e: React.PointerEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setTopWidget(widget);
    setActiveInteraction({
      widget,
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origBox:
        widget === 'chord'
          ? { ...chordBox }
          : widget === 'staff'
          ? { ...staffBox }
          : { ...jianpuBox },
    });
  };

  const renderJianpuToken = (tok: TaiwanBarToken, isBass: boolean) => {
    const isActive =
      !tok.isRest && songTime >= tok.time - 0.04 && songTime <= tok.endTime + 0.04;
    const isPassed = tok.endTime < songTime - 0.04;
    const colorClass = isActive
      ? 'text-[#F2B705]'
      : tok.isRest
      ? 'text-zinc-600'
      : isPassed
      ? 'text-zinc-500'
      : isBass
      ? 'text-sky-300'
      : 'text-zinc-100';

    const highDots = tok.octaveDots > 0 ? Math.min(2, tok.octaveDots) : 0;
    const lowDots = tok.octaveDots < 0 ? Math.min(2, Math.abs(tok.octaveDots)) : 0;

    return (
      <span
        key={tok.id}
        className={`inline-flex items-center font-mono select-none ${colorClass}`}
      >
        <span className="relative inline-flex flex-col items-center leading-none px-0.5">
          {highDots > 0 && (
            <span className="flex flex-col items-center gap-[1px] mb-0.5">
              {Array.from({ length: highDots }).map((_, idx) => (
                <span key={idx} className="w-1 h-1 rounded-full bg-current" />
              ))}
            </span>
          )}
          <span className="inline-flex items-baseline">
            {tok.accidental && (
              <span className="text-[9px] mr-[1px] font-sans opacity-90">
                {tok.accidental === '#' ? '♯' : '♭'}
              </span>
            )}
            <span className={`${isBass ? 'text-[13px]' : 'text-[15px]'} font-bold`}>
              {tok.digit}
            </span>
            {tok.dotted && <span className="text-[11px] ml-[1px]">.</span>}
          </span>
          {tok.underlineCount > 0 && (
            <span className="flex flex-col gap-[1.5px] w-full mt-[1px]">
              {Array.from({ length: tok.underlineCount }).map((_, idx) => (
                <span key={idx} className="h-[1px] w-full bg-current opacity-80" />
              ))}
            </span>
          )}
          {lowDots > 0 && (
            <span className="flex flex-col items-center gap-[1px] mt-0.5">
              {Array.from({ length: lowDots }).map((_, idx) => (
                <span key={idx} className="w-1 h-1 rounded-full bg-current" />
              ))}
            </span>
          )}
        </span>
        {tok.dashCount > 0 && (
          <span className="text-xs opacity-65 ml-0.5 tracking-tight">
            {Array.from({ length: tok.dashCount }).map(() => '–').join(' ')}
          </span>
        )}
      </span>
    );
  };

  const renderJianpuBody = () => {
    if (score && parsedMidi) {
      const barsToShow = jianpuBox.width >= 600 ? 3 : 2;
      const startBar = Math.floor(currentBarIndex / barsToShow) * barsToShow;
      const visibleMeasures = score.measures.slice(startBar, startBar + barsToShow);

      return (
        <div className="flex-1 min-h-0 flex items-stretch divide-x divide-white/[0.1] overflow-hidden">
          {visibleMeasures.map((m) => {
            const isCurrentBar = m.barIndex === currentBarIndex;
            const chordHead = m.chords.find((c) => c.symbol && c.symbol !== 'N.C.');
            return (
              <div
                key={m.barIndex}
                onClick={() => onSeekTime?.(m.startTime)}
                className={`flex-1 min-w-0 px-2.5 py-2 flex flex-col justify-between cursor-pointer transition-colors ${
                  isCurrentBar ? 'bg-[#F2B705]/[0.06]' : 'hover:bg-white/[0.03]'
                }`}
              >
                {/* Measure number + Chord row */}
                <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono">
                  <span className={isCurrentBar ? 'text-[#F2B705] font-semibold' : 'text-zinc-500'}>
                    m.{m.barNumber}
                  </span>
                  <span className="text-[#F2B705]/95 font-semibold truncate">
                    {chordHead?.symbol ?? ''}
                  </span>
                </div>

                {/* Upper Row: Melody (RH) */}
                <div className="flex items-center gap-1.5 overflow-hidden py-0.5">
                  <span className="text-[9px] font-mono text-zinc-500 shrink-0 w-5">
                    {L('旋律', 'RH')}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap overflow-hidden">
                    {m.tokens.length > 0 ? (
                      m.tokens.map((tok) => renderJianpuToken(tok, false))
                    ) : (
                      <span className="text-xs font-mono text-zinc-600">0</span>
                    )}
                  </div>
                </div>

                {/* Lower Row: Bass (LH) */}
                <div className="flex items-center gap-1.5 overflow-hidden pt-1 border-t border-white/[0.06]">
                  <span className="text-[9px] font-mono text-sky-400/75 shrink-0 w-5">
                    {L('低音', 'LH')}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap overflow-hidden">
                    {m.bassTokens.length > 0 ? (
                      m.bassTokens.map((tok) => renderJianpuToken(tok, true))
                    ) : (
                      <span className="text-xs font-mono text-zinc-600">0</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    // Live mode without MIDI: split live held keys into RH (>=60) and LH (<60)
    const displayMidis = [...heldMidis]
      .map((m) => Math.max(21, Math.min(108, m + visualShift)))
      .sort((a, b) => a - b);
    const rhLive = displayMidis.filter((m) => m >= 60);
    const lhLive = displayMidis.filter((m) => m < 60);

    const renderLiveDigits = (midis: number[], isBass: boolean) => {
      if (midis.length === 0) {
        return <span className="text-xs font-mono text-zinc-600">—</span>;
      }
      return midis.map((m, idx) => {
        const jp = midiToTaiwanJianpu(m, tonicPc);
        const highDots = jp.octaveDots > 0 ? Math.min(2, jp.octaveDots) : 0;
        const lowDots = jp.octaveDots < 0 ? Math.min(2, Math.abs(jp.octaveDots)) : 0;
        return (
          <span
            key={`${m}-${idx}`}
            className={`inline-flex flex-col items-center leading-none font-mono font-bold ${
              isBass ? 'text-sky-300 text-sm' : 'text-[#F2B705] text-base'
            }`}
          >
            {highDots > 0 && (
              <span className="flex flex-col items-center gap-[1px] mb-0.5">
                {Array.from({ length: highDots }).map((_, di) => (
                  <span key={di} className="w-1 h-1 rounded-full bg-current" />
                ))}
              </span>
            )}
            <span className="inline-flex items-baseline">
              {jp.accidental && (
                <span className="text-[10px] mr-[1px] font-sans opacity-90">
                  {jp.accidental === '#' ? '♯' : '♭'}
                </span>
              )}
              <span>{jp.digit}</span>
            </span>
            {lowDots > 0 && (
              <span className="flex flex-col items-center gap-[1px] mt-0.5">
                {Array.from({ length: lowDots }).map((_, di) => (
                  <span key={di} className="w-1 h-1 rounded-full bg-current" />
                ))}
              </span>
            )}
          </span>
        );
      });
    };

    return (
      <div className="flex-1 min-h-0 px-3 py-2 flex flex-col justify-center gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-zinc-500 w-7 shrink-0">{L('旋律', 'RH')}</span>
          <div className="flex items-center gap-2.5 flex-wrap">{renderLiveDigits(rhLive, false)}</div>
        </div>
        <div className="flex items-center gap-2 pt-1.5 border-t border-white/[0.06]">
          <span className="text-[10px] font-mono text-sky-400/80 w-7 shrink-0">{L('低音', 'LH')}</span>
          <div className="flex items-center gap-2.5 flex-wrap">{renderLiveDigits(lhLive, true)}</div>
        </div>
      </div>
    );
  };

  // Staff rendering calculation
  const renderStaffSvg = () => {
    const showTreble = staffClefs === 'grand' || staffClefs === 'treble';
    const showBass = staffClefs === 'grand' || staffClefs === 'bass';
    const svgW = Math.max(360, Math.round(staffBox.width * 1.35));
    const svgH = showTreble && showBass ? 168 : 96;
    const keySigWidth = keySigSpec.sigCount > 0 ? keySigSpec.sigCount * 8.5 + 8 : 0;
    const leftPad = 56 + keySigWidth;
    const rightPad = 20;
    const plotW = Math.max(160, svgW - leftPad - rightPad);

    const stepPx = 4.6;
    const trebleBottomY = 66; // E4 (diatonicStep = 2)
    const bassBottomY = showTreble ? 142 : 66; // G2 (diatonicStep = -10)
    const yForTrebleStep = (step: number) => trebleBottomY - (step - 2) * stepPx;
    const yForBassStep = (step: number) => bassBottomY - (step - -10) * stepPx;

    const computeLedgerYs = (step: number, clef: 'treble' | 'bass'): number[] => {
      const ys: number[] = [];
      if (clef === 'treble') {
        if (step <= 0) for (let s = 0; s >= step; s -= 2) ys.push(yForTrebleStep(s));
        else if (step >= 12) for (let s = 12; s <= step; s += 2) ys.push(yForTrebleStep(s));
      } else {
        if (step >= 0) for (let s = 0; s <= step; s += 2) ys.push(yForBassStep(s));
        else if (step <= -12) for (let s = -12; s >= step; s -= 2) ys.push(yForBassStep(s));
      }
      return ys;
    };

    const renderKeySignatureSvg = () => {
      if (keySigSpec.sigCount === 0) return null;
      const sym = keySigSpec.sigType === 'sharp' ? '♯' : '♭';
      const startX = 48;
      return (
        <g>
          {showTreble &&
            keySigSpec.trebleSigSteps.map((step, idx) => (
              <text
                key={`ks-t-${idx}`}
                x={startX + idx * 8.5}
                y={yForTrebleStep(step) + 4}
                fill="#CBD5E1"
                fontSize="12"
                fontWeight="600"
                textAnchor="middle"
              >
                {sym}
              </text>
            ))}
          {showBass &&
            keySigSpec.bassSigSteps.map((step, idx) => (
              <text
                key={`ks-b-${idx}`}
                x={startX + idx * 8.5}
                y={yForBassStep(step) + 4}
                fill="#CBD5E1"
                fontSize="12"
                fontWeight="600"
                textAnchor="middle"
              >
                {sym}
              </text>
            ))}
        </g>
      );
    };

    // Case A: MIDI score mode
    if (score && parsedMidi) {
      const barsToShow = staffBox.width >= 560 ? 3 : 2;
      const startBar = Math.floor(currentBarIndex / barsToShow) * barsToShow;
      const staffMeasures = score.measures.slice(startBar, startBar + barsToShow);
      const winStart = staffMeasures[0]?.startTime ?? 0;
      const winEnd = staffMeasures[staffMeasures.length - 1]?.endTime ?? winStart + score.barDuration;
      const winDur = Math.max(0.5, winEnd - winStart);
      // Only plot notes whose onset lies within this measure window so held notes from prior bar never overlap clefs
      const notesInWin = parsedMidi.notes.filter(
        (n) => n.time >= winStart - 0.02 && n.time <= winEnd - 0.01
      );
      const playheadNorm = Math.max(0, Math.min(1, (songTime - winStart) / winDur));
      const playheadX = leftPad + playheadNorm * plotW;

      return (
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-full select-none cursor-pointer"
          preserveAspectRatio="xMidYMid meet"
          onClick={(e) => {
            if (!onSeekTime) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
            const norm = Math.max(0, Math.min(1, (relX - leftPad) / plotW));
            onSeekTime(winStart + norm * winDur);
          }}
          aria-label={L('悬浮五线谱组件', 'Floating Grand Staff Widget')}
        >
          {showTreble &&
            [2, 4, 6, 8, 10].map((s) => (
              <line
                key={`t-${s}`}
                x1={12}
                y1={yForTrebleStep(s)}
                x2={svgW - rightPad}
                y2={yForTrebleStep(s)}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1"
              />
            ))}
          {showBass &&
            [-10, -8, -6, -4, -2].map((s) => (
              <line
                key={`b-${s}`}
                x1={12}
                y1={yForBassStep(s)}
                x2={svgW - rightPad}
                y2={yForBassStep(s)}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1"
              />
            ))}

          <line
            x1={12}
            y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
            x2={12}
            y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
            stroke="rgba(255,255,255,0.4)"
            strokeWidth="2"
          />

          {showTreble && (
            <text x={20} y={yForTrebleStep(3) + 5} fill="#E2E8F0" fontSize="34" fontFamily="serif">
              𝄞
            </text>
          )}
          {showBass && (
            <text x={20} y={yForBassStep(-5) + 4} fill="#E2E8F0" fontSize="27" fontFamily="serif">
              𝄢
            </text>
          )}
          {renderKeySignatureSvg()}

          {staffMeasures.map((m, idx) => {
            const bx = leftPad + ((m.startTime - winStart) / winDur) * plotW;
            const endX = leftPad + ((m.endTime - winStart) / winDur) * plotW;
            return (
              <g key={m.barIndex}>
                {idx > 0 && (
                  <line
                    x1={bx}
                    y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
                    x2={bx}
                    y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="1.2"
                  />
                )}
                <text
                  x={bx + 5}
                  y={(showTreble ? yForTrebleStep(10) : yForBassStep(-2)) - 7}
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  m.{m.barNumber}
                </text>
                {idx === staffMeasures.length - 1 && (
                  <line
                    x1={endX}
                    y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
                    x2={endX}
                    y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
                    stroke="rgba(255,255,255,0.35)"
                    strokeWidth="1.4"
                  />
                )}
              </g>
            );
          })}

          {notesInWin.map((n) => {
            const displayMidi = Math.max(21, Math.min(108, n.midi + visualShift));
            const info = midiToKeySigStaffNote(displayMidi, tonicPc);
            const accGlyph = formatAccidentalGlyph(info.inlineAccidental);
            const useTreble =
              staffClefs === 'treble' || (staffClefs === 'grand' && displayMidi >= 60);
            if (useTreble && !showTreble) return null;
            if (!useTreble && !showBass) return null;
            const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
            const ny = clef === 'treble' ? yForTrebleStep(info.diatonicStep) : yForBassStep(info.diatonicStep);
            const nx = Math.max(leftPad + 6, leftPad + ((n.time - winStart) / winDur) * plotW);
            const isActive = songTime >= n.time - 0.04 && songTime <= n.time + n.duration + 0.04;
            const isPassed = n.time + n.duration < songTime - 0.04;
            const isHalfOrWhole = n.duration >= score.beatDuration * 1.6;
            const color = isActive
              ? '#F2B705'
              : isPassed
              ? '#475569'
              : n.hand === 'left'
              ? '#93C5FD'
              : '#F1F5F9';
            const ledgerYs = computeLedgerYs(info.diatonicStep, clef);
            const stemUp = clef === 'treble' ? info.diatonicStep < 6 : info.diatonicStep < -6;

            return (
              <g key={n.id}>
                {ledgerYs.map((ly, li) => (
                  <line
                    key={li}
                    x1={nx - 8}
                    y1={ly}
                    x2={nx + 8}
                    y2={ly}
                    stroke="rgba(255,255,255,0.45)"
                    strokeWidth="1"
                  />
                ))}
                {n.duration < score.beatDuration * 3.4 && (
                  <line
                    x1={stemUp ? nx + 5 : nx - 5}
                    y1={ny}
                    x2={stemUp ? nx + 5 : nx - 5}
                    y2={stemUp ? ny - 21 : ny + 21}
                    stroke={color}
                    strokeWidth="1.3"
                  />
                )}
                {accGlyph && (
                  <text x={nx - 13} y={ny + 3.5} fill={color} fontSize="11" fontWeight="700">
                    {accGlyph}
                  </text>
                )}
                <ellipse
                  cx={nx}
                  cy={ny}
                  rx={5.1}
                  ry={3.8}
                  transform={`rotate(-18 ${nx} ${ny})`}
                  fill={isHalfOrWhole ? '#08090D' : color}
                  stroke={color}
                  strokeWidth="1.6"
                />
              </g>
            );
          })}

          {heldMidis.map((rawMidi) => {
            const displayMidi = Math.max(21, Math.min(108, rawMidi + visualShift));
            const info = midiToKeySigStaffNote(displayMidi, tonicPc);
            const accGlyph = formatAccidentalGlyph(info.inlineAccidental);
            const useTreble =
              staffClefs === 'treble' || (staffClefs === 'grand' && displayMidi >= 60);
            if (useTreble && !showTreble) return null;
            if (!useTreble && !showBass) return null;
            const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
            const ny = clef === 'treble' ? yForTrebleStep(info.diatonicStep) : yForBassStep(info.diatonicStep);
            const ledgerYs = computeLedgerYs(info.diatonicStep, clef);

            return (
              <g key={`held-${rawMidi}`}>
                {ledgerYs.map((ly, li) => (
                  <line
                    key={li}
                    x1={playheadX - 9}
                    y1={ly}
                    x2={playheadX + 9}
                    y2={ly}
                    stroke="#34D399"
                    strokeWidth="1.2"
                  />
                ))}
                {accGlyph && (
                  <text x={playheadX - 14} y={ny + 3.5} fill="#34D399" fontSize="11" fontWeight="700">
                    {accGlyph}
                  </text>
                )}
                <ellipse
                  cx={playheadX}
                  cy={ny}
                  rx={5.8}
                  ry={4.3}
                  transform={`rotate(-18 ${playheadX} ${ny})`}
                  fill="#34D399"
                />
              </g>
            );
          })}

          <line
            x1={playheadX}
            y1={8}
            x2={playheadX}
            y2={svgH - 8}
            stroke="#F2B705"
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.85}
          />
        </svg>
      );
    }

    // Case B: Pure Live Play mode (rolling recent notes + held keys)
    const liveCursorX = leftPad + plotW * 0.82;
    const liveSpanSec = 4.2;

    return (
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-full select-none"
        preserveAspectRatio="xMidYMid meet"
        aria-label={L('实时五线谱组件', 'Live Grand Staff Widget')}
      >
        {showTreble &&
          [2, 4, 6, 8, 10].map((s) => (
            <line
              key={`lt-${s}`}
              x1={12}
              y1={yForTrebleStep(s)}
              x2={svgW - rightPad}
              y2={yForTrebleStep(s)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
          ))}
        {showBass &&
          [-10, -8, -6, -4, -2].map((s) => (
            <line
              key={`lb-${s}`}
              x1={12}
              y1={yForBassStep(s)}
              x2={svgW - rightPad}
              y2={yForBassStep(s)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
          ))}

        <line
          x1={12}
          y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
          x2={12}
          y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
          stroke="rgba(255,255,255,0.4)"
          strokeWidth="2"
        />

        {showTreble && (
          <text x={20} y={yForTrebleStep(3) + 5} fill="#E2E8F0" fontSize="34" fontFamily="serif">
            𝄞
          </text>
        )}
        {showBass && (
          <text x={20} y={yForBassStep(-5) + 4} fill="#E2E8F0" fontSize="27" fontFamily="serif">
            𝄢
          </text>
        )}
        {renderKeySignatureSvg()}

        {/* Recent live note trail scrolling left */}
        {liveRecentNotes.map((ev) => {
          const age = Math.max(0, liveNowSec - ev.time);
          if (age > liveSpanSec) return null;
          const displayMidi = Math.max(21, Math.min(108, ev.midi + visualShift));
          const info = midiToKeySigStaffNote(displayMidi, tonicPc);
          const accGlyph = formatAccidentalGlyph(info.inlineAccidental);
          const useTreble =
            staffClefs === 'treble' || (staffClefs === 'grand' && displayMidi >= 60);
          if (useTreble && !showTreble) return null;
          if (!useTreble && !showBass) return null;
          const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
          const ny = clef === 'treble' ? yForTrebleStep(info.diatonicStep) : yForBassStep(info.diatonicStep);
          const nx = liveCursorX - (age / liveSpanSec) * (liveCursorX - leftPad);
          const opacity = Math.max(0.22, 1 - age / liveSpanSec);
          const ledgerYs = computeLedgerYs(info.diatonicStep, clef);

          return (
            <g key={ev.id} opacity={opacity}>
              {ledgerYs.map((ly, li) => (
                <line
                  key={li}
                  x1={nx - 8}
                  y1={ly}
                  x2={nx + 8}
                  y2={ly}
                  stroke="rgba(148,163,184,0.65)"
                  strokeWidth="1"
                />
              ))}
              {accGlyph && (
                <text x={nx - 13} y={ny + 3.5} fill="#CBD5E1" fontSize="11" fontWeight="700">
                  {accGlyph}
                </text>
              )}
              <ellipse
                cx={nx}
                cy={ny}
                rx={4.8}
                ry={3.6}
                transform={`rotate(-18 ${nx} ${ny})`}
                fill="#94A3B8"
              />
            </g>
          );
        })}

        {/* Active live held keys right on the cursor */}
        {heldMidis.map((rawMidi) => {
          const displayMidi = Math.max(21, Math.min(108, rawMidi + visualShift));
          const info = midiToKeySigStaffNote(displayMidi, tonicPc);
          const accGlyph = formatAccidentalGlyph(info.inlineAccidental);
          const useTreble =
            staffClefs === 'treble' || (staffClefs === 'grand' && displayMidi >= 60);
          if (useTreble && !showTreble) return null;
          if (!useTreble && !showBass) return null;
          const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
          const ny = clef === 'treble' ? yForTrebleStep(info.diatonicStep) : yForBassStep(info.diatonicStep);
          const ledgerYs = computeLedgerYs(info.diatonicStep, clef);

          return (
            <g key={`active-${rawMidi}`}>
              {ledgerYs.map((ly, li) => (
                <line
                  key={li}
                  x1={liveCursorX - 9}
                  y1={ly}
                  x2={liveCursorX + 9}
                  y2={ly}
                  stroke="#F2B705"
                  strokeWidth="1.2"
                />
              ))}
              {accGlyph && (
                <text x={liveCursorX - 14} y={ny + 3.5} fill="#F2B705" fontSize="11" fontWeight="700">
                  {accGlyph}
                </text>
              )}
              <ellipse
                cx={liveCursorX}
                cy={ny}
                rx={6}
                ry={4.4}
                transform={`rotate(-18 ${liveCursorX} ${ny})`}
                fill="#F2B705"
              />
              <text
                x={liveCursorX + 10}
                y={ny + 3.5}
                fill="#FDE68A"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {info.noteName}
              </text>
            </g>
          );
        })}

        <line
          x1={liveCursorX}
          y1={8}
          x2={liveCursorX}
          y2={svgH - 8}
          stroke="#F2B705"
          strokeWidth="1.5"
          strokeDasharray="3 3"
          opacity={0.75}
        />
      </svg>
    );
  };

  const alignWidget = (widget: FloatingWidgetKey, align: 'left' | 'center' | 'right') => {
    const liveRect = layerRef.current?.getBoundingClientRect();
    const boundW = liveRect && liveRect.width > 0 ? Math.round(liveRect.width) : stageSize.width;
    const boundH = liveRect && liveRect.height > 0 ? Math.round(liveRect.height) : stageSize.height;
    const applyAlign = (prev: FloatingBoxGeometry, minW: number, minH: number) => {
      const targetX =
        align === 'left'
          ? 16
          : align === 'center'
          ? Math.round((boundW - prev.width) / 2)
          : Math.round(boundW - prev.width - 16);
      return clampBox({ ...prev, x: targetX }, boundW, boundH, minW, minH);
    };
    if (widget === 'chord') setChordBox((prev) => applyAlign(prev, 196, 98));
    else if (widget === 'staff') setStaffBox((prev) => applyAlign(prev, 280, 138));
    else setJianpuBox((prev) => applyAlign(prev, 300, 128));
  };

  const renderAlignControls = (widget: FloatingWidgetKey) => (
    <div className="hidden sm:flex items-center gap-0.5 rounded bg-[#08090D]/80 border border-white/[0.07] p-0.5">
      <button
        type="button"
        onClick={() => alignWidget(widget, 'left')}
        className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.07]"
        title={L('贴靠左侧', 'Align left')}
        aria-label={L('贴靠左侧', 'Align left')}
      >
        <AlignStartHorizontal className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={() => alignWidget(widget, 'center')}
        className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.07]"
        title={L('水平居中', 'Align center')}
        aria-label={L('水平居中', 'Align center')}
      >
        <AlignCenterHorizontal className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={() => alignWidget(widget, 'right')}
        className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/[0.07]"
        title={L('贴靠右侧', 'Align right')}
        aria-label={L('贴靠右侧', 'Align right')}
      >
        <AlignEndHorizontal className="w-3 h-3" />
      </button>
    </div>
  );

  const renderEightWayResizeHandles = (widget: FloatingWidgetKey) => (
    <>
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-n', e)}
        className="absolute left-3 right-3 top-0 h-2 cursor-ns-resize touch-none"
        title={L('拖动调整上边距与高度', 'Drag top edge to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-w', e)}
        className="absolute top-3 left-0 bottom-3 w-2.5 sm:w-2 cursor-ew-resize touch-none"
        title={L('拖动调整左侧宽度', 'Drag left edge to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-e', e)}
        className="absolute top-3 right-0 bottom-5 w-3 sm:w-2 cursor-ew-resize touch-none"
        title={L('拖动调整右侧宽度', 'Drag right edge to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-s', e)}
        className="absolute left-3 right-5 bottom-0 h-3 sm:h-2 cursor-ns-resize touch-none"
        title={L('拖动调整高度', 'Drag bottom edge to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-nw', e)}
        className="absolute left-0 top-0 w-4 h-4 cursor-nwse-resize touch-none"
        title={L('拖动调整左上角大小', 'Drag top-left corner to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-ne', e)}
        className="absolute right-0 top-0 w-4 h-4 cursor-nesw-resize touch-none"
        title={L('拖动调整右上角大小', 'Drag top-right corner to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-sw', e)}
        className="absolute left-0 bottom-0 w-4 h-4 cursor-nesw-resize touch-none"
        title={L('拖动调整左下角大小', 'Drag bottom-left corner to resize')}
      />
      <div
        onPointerDown={(e) => startDrag(widget, 'resize-se', e)}
        className="absolute right-0 bottom-0 w-7 h-7 sm:w-5 sm:h-5 cursor-nwse-resize touch-none flex items-end justify-end p-1.5 sm:p-1 text-zinc-500 hover:text-[#F2B705]"
        title={L('拖动调整大小', 'Drag to resize')}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </>
  );

  return (
    <div
      ref={layerRef}
      className="absolute inset-0 pointer-events-none overflow-hidden z-20"
    >
      {/* Floating Draggable & Resizable Chord Widget */}
      {showChord && (
        <section
          aria-label={L('可拖动与缩放的和弦展示组件', 'Draggable and resizable chord widget')}
          onPointerDown={() => setTopWidget('chord')}
          style={{
            left: `${chordBox.x}px`,
            top: `${chordBox.y}px`,
            width: `${chordBox.width}px`,
            height: `${chordBox.height}px`,
            zIndex: topWidget === 'chord' ? 32 : 30,
          }}
          className={`absolute pointer-events-auto rounded-xl bg-[#0B0D14]/90 backdrop-blur-md border shadow-2xl flex flex-col overflow-hidden transition-colors ${
            activeInteraction?.widget === 'chord'
              ? 'border-[#F2B705]/70'
              : 'border-white/[0.14] hover:border-white/[0.25]'
          }`}
        >
          {/* Drag Header */}
          <div
            onPointerDown={(e) => startDrag('chord', 'move', e)}
            className="px-2.5 py-1.5 bg-white/[0.03] border-b border-white/[0.08] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none touch-none shrink-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="text-[11px] font-semibold text-zinc-200 whitespace-nowrap">
                {L('和弦展示', 'Chords')}
              </span>
              <span className="text-[10px] font-mono text-zinc-500 truncate">
                {chordDisplay.sourceLabel}
              </span>
            </div>

            <div
              className="flex items-center gap-1 shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {renderAlignControls('chord')}
              <button
                type="button"
                onClick={() =>
                  setChordBox(
                    clampBox(DEFAULT_CHORD_BOX, stageSize.width, stageSize.height, 196, 98)
                  )
                }
                className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]"
                title={L('恢复默认大小与位置', 'Reset position and size')}
                aria-label={L('重置和弦组件位置与大小', 'Reset chord widget position and size')}
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onCloseChord}
                className="p-1 rounded text-zinc-500 hover:text-rose-300 hover:bg-white/[0.06]"
                title={L('隐藏和弦展示组件', 'Hide chord widget')}
                aria-label={L('隐藏和弦展示组件', 'Hide chord widget')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Chord Content Body (adapts smoothly to resized dimensions) */}
          <div className="flex-1 min-h-0 px-3.5 py-2.5 flex flex-col justify-between overflow-hidden select-none">
            <div className="flex items-baseline justify-between gap-2 min-w-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className={`font-display font-bold tracking-tight truncate ${
                    chordDisplay.isLive ? 'text-emerald-400' : 'text-[#F2B705]'
                  } ${
                    chordBox.width >= 340 && chordBox.height >= 140
                      ? 'text-4xl'
                      : chordBox.width >= 245 && chordBox.height >= 112
                      ? 'text-3xl'
                      : 'text-2xl'
                  }`}
                >
                  {chordDisplay.symbol}
                </span>
                {chordDisplay.degree && (
                  <span className="text-xs font-mono font-semibold text-zinc-300 shrink-0">
                    ({chordDisplay.degree})
                  </span>
                )}
              </div>

              {chordDisplay.nextSymbol && chordBox.width >= 260 && (
                <div className="text-[11px] font-mono text-zinc-400 shrink-0">
                  {L('下一', 'Next')} <span className="text-zinc-200 font-semibold">{chordDisplay.nextSymbol}</span>
                </div>
              )}
            </div>

            <div className="text-xs font-mono text-zinc-300 truncate pt-1 border-t border-white/[0.06]">
              {chordDisplay.notesText}
            </div>
          </div>

          {renderEightWayResizeHandles('chord')}
        </section>
      )}

      {/* Floating Draggable & Resizable Five-Line Staff Widget */}
      {showStaff && (
        <section
          aria-label={L('可拖动与缩放的五线谱组件', 'Draggable and resizable staff widget')}
          onPointerDown={() => setTopWidget('staff')}
          style={{
            left: `${staffBox.x}px`,
            top: `${staffBox.y}px`,
            width: `${staffBox.width}px`,
            height: `${staffBox.height}px`,
            zIndex: topWidget === 'staff' ? 32 : 30,
          }}
          className={`absolute pointer-events-auto rounded-xl bg-[#0B0D14]/92 backdrop-blur-md border shadow-2xl flex flex-col overflow-hidden transition-colors ${
            activeInteraction?.widget === 'staff'
              ? 'border-[#F2B705]/70'
              : 'border-white/[0.14] hover:border-white/[0.25]'
          }`}
        >
          {/* Drag Header */}
          <div
            onPointerDown={(e) => startDrag('staff', 'move', e)}
            className="px-2.5 py-1.5 bg-white/[0.03] border-b border-white/[0.08] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none touch-none shrink-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="text-[11px] font-semibold text-zinc-200 whitespace-nowrap">
                {L('五线谱', 'Staff')}
              </span>
              {score ? (
                <span className="text-[10px] font-mono text-zinc-500 truncate">
                  {L(`第 ${currentBarIndex + 1} 小节 · ${keySigInfo.shortLabel}`, `Bar ${currentBarIndex + 1} · ${keySigInfo.shortLabel}`)}
                </span>
              ) : (
                <span className="text-[10px] font-mono text-zinc-500 truncate">
                  {L('实时记谱', 'Live Notation')}
                </span>
              )}
            </div>

            <div
              className="flex items-center gap-1 shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {renderAlignControls('staff')}
              {/* Clef mode switcher */}
              <div className="flex items-center rounded bg-[#08090D] border border-white/[0.08] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'grand', label: L('大谱表', 'Grand') },
                    { id: 'treble', label: L('高音', 'Treble') },
                    { id: 'bass', label: L('低音', 'Bass') },
                  ] as { id: TeachingStaffClefMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStaffClefs(opt.id)}
                    className={`px-1.5 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                      staffClefs === opt.id
                        ? 'bg-[#F2B705] text-[#08090D]'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setStaffBox(
                    clampBox(DEFAULT_STAFF_BOX, stageSize.width, stageSize.height, 280, 138)
                  )
                }
                className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]"
                title={L('恢复默认大小与位置', 'Reset position and size')}
                aria-label={L('重置五线谱组件位置与大小', 'Reset staff widget position and size')}
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onCloseStaff}
                className="p-1 rounded text-zinc-500 hover:text-rose-300 hover:bg-white/[0.06]"
                title={L('隐藏五线谱组件', 'Hide staff widget')}
                aria-label={L('隐藏五线谱组件', 'Hide staff widget')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Staff SVG Viewport */}
          <div className="flex-1 min-h-0 p-2 bg-[#07090F]/80">
            {renderStaffSvg()}
          </div>

          {renderEightWayResizeHandles('staff')}
        </section>
      )}

      {/* Floating Draggable & Resizable Two-Line Piano Jianpu Widget */}
      {showJianpu && (
        <section
          aria-label={L('可拖动与缩放的双行简谱组件', 'Draggable and resizable two-line Jianpu widget')}
          onPointerDown={() => setTopWidget('jianpu')}
          style={{
            left: `${jianpuBox.x}px`,
            top: `${jianpuBox.y}px`,
            width: `${jianpuBox.width}px`,
            height: `${jianpuBox.height}px`,
            zIndex: topWidget === 'jianpu' ? 32 : 30,
          }}
          className={`absolute pointer-events-auto rounded-xl bg-[#0B0D14]/92 backdrop-blur-md border shadow-2xl flex flex-col overflow-hidden transition-colors ${
            activeInteraction?.widget === 'jianpu'
              ? 'border-[#F2B705]/70'
              : 'border-white/[0.14] hover:border-white/[0.25]'
          }`}
        >
          {/* Drag Header */}
          <div
            onPointerDown={(e) => startDrag('jianpu', 'move', e)}
            className="px-2.5 py-1.5 bg-white/[0.03] border-b border-white/[0.08] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none touch-none shrink-0"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="text-[11px] font-semibold text-zinc-200 whitespace-nowrap">
                {L('双行简谱', 'Jianpu')}
              </span>
              <span className="text-[10px] font-mono text-zinc-500 truncate">
                {score
                  ? L(
                      `1=${keySigInfo.shortLabel} · 第 ${currentBarIndex + 1} 小节`,
                      `1=${keySigInfo.shortLabel} · Bar ${currentBarIndex + 1}`
                    )
                  : L(`1=${keySigInfo.shortLabel} · 实时`, `1=${keySigInfo.shortLabel} · Live`)}
              </span>
            </div>

            <div
              className="flex items-center gap-1 shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {renderAlignControls('jianpu')}
              <button
                type="button"
                onClick={() =>
                  setJianpuBox(
                    clampBox(DEFAULT_JIANPU_BOX, stageSize.width, stageSize.height, 300, 128)
                  )
                }
                className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]"
                title={L('恢复默认大小与位置', 'Reset position and size')}
                aria-label={L('重置简谱组件位置与大小', 'Reset Jianpu widget position and size')}
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              {onCloseJianpu && (
                <button
                  type="button"
                  onClick={onCloseJianpu}
                  className="p-1 rounded text-zinc-500 hover:text-rose-300 hover:bg-white/[0.06]"
                  title={L('隐藏简谱组件', 'Hide Jianpu widget')}
                  aria-label={L('隐藏简谱组件', 'Hide Jianpu widget')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Two-Line Jianpu Body */}
          <div className="flex-1 min-h-0 flex flex-col bg-[#07090F]/80">{renderJianpuBody()}</div>

          {renderEightWayResizeHandles('jianpu')}
        </section>
      )}
    </div>
  );
};

interface StageOverlayToolbarProps {
  showChord: boolean;
  onToggleChord: () => void;
  showStaff: boolean;
  onToggleStaff: () => void;
  showJianpu?: boolean;
  onToggleJianpu?: () => void;
}

/** Compact single-line toggle bar placed cleanly at top-right of visualizer stages */
export const StageOverlayToolbar: React.FC<StageOverlayToolbarProps> = ({
  showChord,
  onToggleChord,
  showStaff,
  onToggleStaff,
  showJianpu = false,
  onToggleJianpu,
}) => {
  const { L } = useI18n();
  return (
    <div
      className="flex items-center gap-1 p-1 rounded-lg bg-[#08090D]/85 backdrop-blur-md border border-white/[0.1] shadow-lg text-xs"
      role="toolbar"
      aria-label={L('乐谱浮窗开关', 'Score overlay toggles')}
    >
      <button
        type="button"
        onClick={onToggleChord}
        aria-pressed={showChord}
        className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
          showChord
            ? 'bg-[#F2B705] text-[#08090D]'
            : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
        }`}
        title={showChord ? L('点击隐藏和弦展示组件', 'Hide chord widget') : L('开启可拖动/缩放和弦展示组件', 'Show draggable/resizable chord widget')}
      >
        {showChord ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        <span>{L('和弦组件', 'Chords')}</span>
      </button>

      <button
        type="button"
        onClick={onToggleStaff}
        aria-pressed={showStaff}
        className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
          showStaff
            ? 'bg-[#F2B705] text-[#08090D]'
            : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
        }`}
        title={showStaff ? L('点击隐藏五线谱组件', 'Hide staff widget') : L('开启可拖动/缩放五线谱组件', 'Show draggable/resizable staff widget')}
      >
        <Music className="w-3.5 h-3.5" />
        <span>{L('五线谱', 'Staff')}</span>
      </button>

      {onToggleJianpu && (
        <button
          type="button"
          onClick={onToggleJianpu}
          aria-pressed={showJianpu}
          className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            showJianpu
              ? 'bg-[#F2B705] text-[#08090D]'
              : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
          }`}
          title={showJianpu ? L('点击隐藏双行简谱组件', 'Hide Jianpu widget') : L('开启可拖动/缩放双行简谱组件', 'Show draggable/resizable Jianpu widget')}
        >
          <span className="font-mono text-[11px] font-bold leading-none">123</span>
          <span>{L('简谱', 'Jianpu')}</span>
        </button>
      )}
    </div>
  );
};
