import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  GripVertical,
  Lock,
  Move,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { detectChordName, midiToNoteName } from '../lib/midiInput';
import { KEY_SIGNATURE_OPTIONS, getVisualSemitoneShift } from '../lib/presets';
import {
  AnalyzedMeasure,
  analyzeMidiMeasureScore,
  midiToStaffNote,
} from '../lib/scoreNotation';
import { VisualizerEngine } from '../lib/visualizerEngine';
import {
  ParsedMidi,
  PracticeHandMode,
  PracticeRenderOverlay,
  TeachingModuleId,
  TeachingScoreConfig,
  VisualizerConfig,
} from '../types/visualizer';

interface TeachingScoreStageProps {
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  teachingConfig: TeachingScoreConfig;
  songTime: number;
  handMode: PracticeHandMode;
  waitingDisplayMidis: number[];
  matchedDisplayMidis: number[];
  userHeldMidisMap: Map<number, boolean>;
  userHeldMidisList: number[];
  onSeekTime: (time: number) => void;
  onUpdateTeachingConfig: (updater: (prev: TeachingScoreConfig) => TeachingScoreConfig) => void;
  onResetTeachingLayout: () => void;
  onKeyboardPointerDown: (midi: number) => void;
  onKeyboardPointerMove: (midi: number | null) => void;
  onKeyboardPointerUp: () => void;
  onChangeKeyboardHeight?: (ratio: number) => void;
}

const FLAT_TONICS = new Set([1, 3, 5, 6, 8, 10]);

export const TeachingScoreStage: React.FC<TeachingScoreStageProps> = ({
  parsedMidi,
  config,
  teachingConfig,
  songTime,
  handMode,
  waitingDisplayMidis,
  matchedDisplayMidis,
  userHeldMidisMap,
  userHeldMidisList,
  onSeekTime,
  onUpdateTeachingConfig,
  onResetTeachingLayout,
  onKeyboardPointerDown,
  onKeyboardPointerMove,
  onKeyboardPointerUp,
  onChangeKeyboardHeight,
}) => {
  const { L } = useI18n();
  const moduleLabels: Record<TeachingModuleId, string> = {
    chord: L('实时和弦名', 'Live Chord'),
    staff: L('五线谱音符', 'Grand Staff'),
    taiwan: L('简谱（带和弦）', 'Jianpu + Chords'),
  };
  const outerStageRef = useRef<HTMLDivElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const keyboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);

  const [manualPageStartBar, setManualPageStartBar] = useState<number | null>(null);
  const [zOrder, setZOrder] = useState<TeachingModuleId[]>(['chord', 'staff', 'taiwan']);
  const [draggingId, setDraggingId] = useState<TeachingModuleId | null>(null);
  const [resizingKeyboard, setResizingKeyboard] = useState(false);
  const dragStartRef = useRef<{
    id: TeachingModuleId;
    pointerX: number;
    pointerY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const kbResizeStartRef = useRef<{
    startY: number;
    stageH: number;
    origRatio: number;
  } | null>(null);
  const onChangeKbRef = useRef(onChangeKeyboardHeight);
  onChangeKbRef.current = onChangeKeyboardHeight;

  useEffect(() => {
    if (!resizingKeyboard) return;
    const handleMove = (e: PointerEvent) => {
      const start = kbResizeStartRef.current;
      if (!start) return;
      const dyNorm = (e.clientY - start.startY) / Math.max(120, start.stageH);
      const nextRatio = Math.max(0.08, Math.min(0.36, start.origRatio - dyNorm / 1.2));
      onChangeKbRef.current?.(Number(nextRatio.toFixed(3)));
    };
    const handleUp = () => {
      setResizingKeyboard(false);
      kbResizeStartRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [resizingKeyboard]);

  const tonicPc = config.fingeringDisplayKey ?? 0;
  const preferFlat = FLAT_TONICS.has(tonicPc);
  const keySigInfo = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];
  const visualShift = getVisualSemitoneShift(config);

  const score = useMemo(
    () =>
      analyzeMidiMeasureScore(parsedMidi, tonicPc, {
        chordGranularity: teachingConfig.chordGranularity,
        taiwanVoice: teachingConfig.taiwanVoice,
      }),
    [parsedMidi, tonicPc, teachingConfig.chordGranularity, teachingConfig.taiwanVoice]
  );

  // Reset manual bar page when song changes
  useEffect(() => {
    setManualPageStartBar(null);
  }, [parsedMidi]);

  const currentBarIndex = useMemo(() => {
    const idx = Math.floor(Math.max(0, songTime) / Math.max(0.25, score.barDuration));
    return Math.max(0, Math.min(score.measures.length - 1, idx));
  }, [songTime, score.barDuration, score.measures.length]);

  // Reset manual page override when playback moves bars cleanly or stays near current view
  const barsPerPage = teachingConfig.taiwanBarCount;
  const autoPageStartBar = Math.floor(currentBarIndex / barsPerPage) * barsPerPage;
  const activePageStartBar =
    manualPageStartBar !== null
      ? Math.max(0, Math.min(Math.max(0, score.measures.length - barsPerPage), manualPageStartBar))
      : autoPageStartBar;

  const visibleMeasures = useMemo<AnalyzedMeasure[]>(() => {
    return score.measures.slice(activePageStartBar, activePageStartBar + barsPerPage);
  }, [score.measures, activePageStartBar, barsPerPage]);

  const currentMeasure = score.measures[currentBarIndex] ?? score.measures[0];
  const nextMeasure = score.measures[currentBarIndex + 1] ?? null;

  // Determine active chord slot at exact songTime
  const activeChordSlot = useMemo(() => {
    if (!currentMeasure || currentMeasure.chords.length === 0) return null;
    for (let i = currentMeasure.chords.length - 1; i >= 0; i--) {
      if (songTime >= currentMeasure.chords[i].time - 0.05) {
        return currentMeasure.chords[i];
      }
    }
    return currentMeasure.chords[0];
  }, [currentMeasure, songTime]);

  const nextChordSlot = useMemo(() => {
    if (!currentMeasure) return null;
    if (activeChordSlot) {
      const idx = currentMeasure.chords.indexOf(activeChordSlot);
      if (idx >= 0 && idx + 1 < currentMeasure.chords.length) {
        return currentMeasure.chords[idx + 1];
      }
    }
    return nextMeasure?.chords[0] ?? null;
  }, [currentMeasure, activeChordSlot, nextMeasure]);

  // Live user-played chord detection
  const userPlayedChord = useMemo(
    () => detectChordName(userHeldMidisList),
    [userHeldMidisList]
  );

  // Clean zero-particle piano keyboard renderer
  const drawKeyboardFnRef = useRef<(() => void) | null>(null);
  drawKeyboardFnRef.current = () => {
    if (!teachingConfig.showKeyboard) return;
    if (!engineRef.current) {
      engineRef.current = new VisualizerEngine();
    }
    const canvas = keyboardCanvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || canvas.width <= 0 || canvas.height <= 0) return;

    const overlay: PracticeRenderOverlay = {
      waitTargetMidis: waitingDisplayMidis.map((dm) => dm - visualShift),
      matchedTargetMidis: matchedDisplayMidis.map((dm) => dm - visualShift),
      userHeldMidis: new Map(
        Array.from(userHeldMidisMap.entries()).map(([dm, ok]) => [dm - visualShift, ok])
      ),
      activeHand: handMode,
      dimAccompanimentHand: teachingConfig.subMode === 'wait' && handMode !== 'both',
    };

    engine.renderCleanKeyboardFrame(
      ctx,
      canvas.width,
      canvas.height,
      parsedMidi,
      config,
      songTime,
      overlay
    );
  };

  useEffect(() => {
    if (!teachingConfig.showKeyboard) return;
    if (!engineRef.current) {
      engineRef.current = new VisualizerEngine();
    }
    const canvas = keyboardCanvasRef.current;
    if (!canvas) return;

    let resizeRafId = 0;
    const syncCanvasSize = () => {
      resizeRafId = 0;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.floor(rect.width * dpr));
      const targetH = Math.max(80, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      drawKeyboardFnRef.current?.();
    };
    syncCanvasSize();
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(syncCanvasSize);
    });
    resizeObserver.observe(canvas);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
    };
  }, [teachingConfig.showKeyboard]);

  useEffect(() => {
    drawKeyboardFnRef.current?.();
  }, [
    teachingConfig.showKeyboard,
    teachingConfig.subMode,
    parsedMidi,
    config,
    songTime,
    handMode,
    waitingDisplayMidis,
    matchedDisplayMidis,
    userHeldMidisMap,
    visualShift,
  ]);

  const hitTestCleanKb = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = keyboardCanvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return null;
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
    return engine.hitTestCleanKeyboard(normX, normY, config, parsedMidi);
  };

  // Free drag handlers
  const bringToFront = (id: TeachingModuleId) => {
    setZOrder((prev) => [...prev.filter((x) => x !== id), id]);
  };

  const handleDragStart = (id: TeachingModuleId, e: React.PointerEvent<HTMLElement>) => {
    if (teachingConfig.lockPositions) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront(id);

    // If user drags a card while in dock mode, automatically switch to free drag mode cleanly
    if (teachingConfig.moveMode !== 'free') {
      onUpdateTeachingConfig((prev) => ({ ...prev, moveMode: 'free' }));
    }

    const pos = teachingConfig.freePositions[id] ?? { x: 0, y: 0 };
    dragStartRef.current = {
      id,
      pointerX: e.clientX,
      pointerY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    setDraggingId(id);
  };

  useEffect(() => {
    if (!draggingId) return;

    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const dx = e.clientX - start.pointerX;
      const dy = e.clientY - start.pointerY;

      const stageRect = stageContainerRef.current?.getBoundingClientRect();
      const maxOffsetX = stageRect ? Math.max(180, stageRect.width * 0.48) : 420;
      const maxOffsetY = stageRect ? Math.max(120, stageRect.height * 0.55) : 320;

      const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, Math.round(start.origX + dx)));
      const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, Math.round(start.origY + dy)));

      onUpdateTeachingConfig((prev) => ({
        ...prev,
        freePositions: {
          ...prev.freePositions,
          [start.id]: { x: clampedX, y: clampedY },
        },
      }));
    };

    const onUp = () => {
      dragStartRef.current = null;
      setDraggingId(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingId, onUpdateTeachingConfig]);

  const moveModuleInOrder = (id: TeachingModuleId, dir: -1 | 1) => {
    onUpdateTeachingConfig((prev) => {
      const next = [...prev.moduleOrder];
      const idx = next.indexOf(id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, moduleOrder: next };
    });
  };

  const hideModule = (id: TeachingModuleId) => {
    onUpdateTeachingConfig((prev) => {
      if (id === 'chord') return { ...prev, showChord: false };
      if (id === 'staff') return { ...prev, showStaff: false };
      return { ...prev, showTaiwan: false };
    });
  };

  // Grand Staff SVG computation for the 2-bar active window (currentBar & nextBar)
  const staffWindowStartBar = Math.floor(currentBarIndex / 2) * 2;
  const staffMeasures = score.measures.slice(staffWindowStartBar, staffWindowStartBar + 2);
  const staffWindowStart = staffMeasures[0]?.startTime ?? 0;
  const staffWindowEnd =
    (staffMeasures[staffMeasures.length - 1]?.endTime ?? staffWindowStart + score.barDuration * 2);
  const staffWindowDur = Math.max(0.5, staffWindowEnd - staffWindowStart);

  const staffNotesInWindow = useMemo(() => {
    return parsedMidi.notes.filter((n) => {
      if (handMode === 'right' && n.hand !== 'right') return false;
      if (handMode === 'left' && n.hand !== 'left') return false;
      return n.time + n.duration > staffWindowStart - 0.02 && n.time < staffWindowEnd - 0.02;
    });
  }, [parsedMidi.notes, handMode, staffWindowStart, staffWindowEnd]);

  // Helper to render movable card wrapper
  const renderMovableCard = (
    id: TeachingModuleId,
    title: string,
    headerExtra: React.ReactNode,
    body: React.ReactNode
  ) => {
    const isFree = teachingConfig.moveMode === 'free';
    const pos = teachingConfig.freePositions[id] ?? { x: 0, y: 0 };
    const orderIdx = teachingConfig.moduleOrder.indexOf(id);
    const zIndex = 10 + Math.max(0, zOrder.indexOf(id));

    return (
      <section
        key={id}
        onPointerDown={() => {
          if (isFree) bringToFront(id);
        }}
        style={
          isFree
            ? {
                transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                zIndex,
              }
            : undefined
        }
        className={`rounded-xl border bg-[#0E1017]/95 backdrop-blur-sm transition-shadow flex flex-col ${
          draggingId === id
            ? 'border-[#F2B705] shadow-2xl shadow-black/60'
            : 'border-white/[0.09] hover:border-white/[0.18]'
        }`}
      >
        <div className="px-3.5 py-2 border-b border-white/[0.07] flex items-center justify-between gap-2 bg-[#12151F]/80 rounded-t-xl select-none">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onPointerDown={(e) => handleDragStart(id, e)}
              disabled={teachingConfig.lockPositions}
              className={`p-1 rounded text-zinc-400 hover:text-[#F2B705] hover:bg-white/[0.06] transition-colors shrink-0 ${
                teachingConfig.lockPositions
                  ? 'opacity-35 cursor-not-allowed'
                  : 'cursor-grab active:cursor-grabbing'
              }`}
              title={
                teachingConfig.lockPositions
                  ? L('位置已锁定', 'Positions locked')
                  : L('按住拖动可自由移动面板位置', 'Drag to move panel freely')
              }
              aria-label={L(`移动 ${title}`, `Move ${title}`)}
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-semibold text-zinc-200 truncate">{title}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerExtra}

            {!isFree && (
              <>
                <button
                  type="button"
                  disabled={orderIdx <= 0 || teachingConfig.lockPositions}
                  onClick={() => moveModuleInOrder(id, -1)}
                  className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-25 hover:bg-white/[0.06]"
                  title={L('上移版块', 'Move panel up')}
                  aria-label={L(`上移 ${title}`, `Move ${title} up`)}
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={
                    orderIdx >= teachingConfig.moduleOrder.length - 1 || teachingConfig.lockPositions
                  }
                  onClick={() => moveModuleInOrder(id, 1)}
                  className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-25 hover:bg-white/[0.06]"
                  title={L('下移版块', 'Move panel down')}
                  aria-label={L(`下移 ${title}`, `Move ${title} down`)}
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => hideModule(id)}
              className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]"
              title={L('隐藏此版块（可在右侧设置重新打开）', 'Hide panel (re-enable in toolbar or sidebar)')}
              aria-label={L(`隐藏 ${title}`, `Hide ${title}`)}
            >
              <EyeOff className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="p-3.5">{body}</div>
      </section>
    );
  };

  // Module 1: Chord Panel Body
  const renderChordModule = () => {
    const currentSymbol = activeChordSlot?.symbol || 'N.C.';
    const currentDegree = activeChordSlot?.degreeLabel || '';
    const currentNotes = activeChordSlot?.noteNames || [];
    const nextSymbol = nextChordSlot?.symbol && nextChordSlot.symbol !== 'N.C.' ? nextChordSlot.symbol : '—';

    return renderMovableCard(
      'chord',
      moduleLabels.chord,
      <span className="text-[11px] font-mono text-zinc-500">
        {L(`第 ${currentBarIndex + 1} 小节`, `Bar ${currentBarIndex + 1}`)}
      </span>,
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        {/* Active Song Chord */}
        <div className="md:col-span-5 flex items-baseline gap-3">
          <div>
            <div className="text-[11px] text-zinc-400">{L('当前乐谱和弦', 'Current Score Chord')}</div>
            <div className="flex items-baseline gap-2.5 mt-0.5">
              <span className="font-display text-3xl sm:text-4xl font-bold text-[#F2B705] tracking-tight">
                {currentSymbol}
              </span>
              {teachingConfig.showChordDegree && currentDegree && (
                <span className="text-sm font-mono font-semibold text-zinc-300">
                  ({currentDegree})
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Chord Tones & Next Chord */}
        <div className="md:col-span-4 space-y-1.5 border-t md:border-t-0 md:border-l border-white/[0.08] pt-2.5 md:pt-0 md:pl-4">
          <div className="text-xs text-zinc-300 font-mono">
            {L('组成音：', 'Notes: ')}
            {currentNotes.length > 0 ? currentNotes.join(' · ') : L('休止 / 单音', 'Rest / Single Note')}
          </div>
          <div className="text-xs text-zinc-400 font-mono">
            {L('下一和弦：', 'Next: ')}
            <span className="text-zinc-200 font-semibold">{nextSymbol}</span>
          </div>
        </div>

        {/* Live User Played Chord */}
        <div className="md:col-span-3 rounded-lg bg-[#08090D] border border-white/[0.08] px-3 py-2">
          <div className="text-[11px] text-zinc-400">{L('当前手弹识别', 'Live Played')}</div>
          <div className="text-sm font-mono font-semibold text-emerald-400 mt-0.5 truncate">
            {userPlayedChord
              ? userPlayedChord
              : userHeldMidisList.length > 0
              ? userHeldMidisList.map(midiToNoteName).join(' · ')
              : L('等待按键...', 'Waiting for keys...')}
          </div>
        </div>
      </div>
    );
  };

  // Module 2: Five-Line Staff SVG Body
  const renderStaffModule = () => {
    const showTreble = teachingConfig.staffClefs === 'grand' || teachingConfig.staffClefs === 'treble';
    const showBass = teachingConfig.staffClefs === 'grand' || teachingConfig.staffClefs === 'bass';

    const svgW = 920;
    const svgH = showTreble && showBass ? 182 : 106;
    const leftPad = 64;
    const rightPad = 24;
    const plotW = svgW - leftPad - rightPad;

    // Staff coordinate helpers: 1 diatonic step = 5px (line spacing = 10px)
    const stepPx = 5;
    const trebleBottomY = 74; // E4 (diatonicStep = 2)
    const bassBottomY = showTreble ? 156 : 74; // G2 (diatonicStep = -10)

    const yForTrebleStep = (step: number) => trebleBottomY - (step - 2) * stepPx;
    const yForBassStep = (step: number) => bassBottomY - (step - -10) * stepPx;

    const playheadNorm = Math.max(
      0,
      Math.min(1, (songTime - staffWindowStart) / staffWindowDur)
    );
    const playheadX = leftPad + playheadNorm * plotW;

    const computeLedgerYs = (step: number, clef: 'treble' | 'bass'): number[] => {
      const ys: number[] = [];
      if (clef === 'treble') {
        // Treble lines: steps 2, 4, 6, 8, 10
        if (step <= 0) {
          for (let s = 0; s >= step; s -= 2) ys.push(yForTrebleStep(s));
        } else if (step >= 12) {
          for (let s = 12; s <= step; s += 2) ys.push(yForTrebleStep(s));
        }
      } else {
        // Bass lines: steps -10, -8, -6, -4, -2
        if (step >= 0) {
          for (let s = 0; s <= step; s += 2) ys.push(yForBassStep(s));
        } else if (step <= -12) {
          for (let s = -12; s >= step; s -= 2) ys.push(yForBassStep(s));
        }
      }
      return ys;
    };

    return renderMovableCard(
      'staff',
      moduleLabels.staff,
      <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
        <span>
          {L(
            `第 ${staffWindowStartBar + 1}–${staffWindowStartBar + staffMeasures.length} 小节`,
            `Bars ${staffWindowStartBar + 1}–${staffWindowStartBar + staffMeasures.length}`
          )}
        </span>
        <span>·</span>
        <span>
          {teachingConfig.staffClefs === 'grand'
            ? L('大谱表', 'Grand Staff')
            : teachingConfig.staffClefs === 'treble'
            ? L('高音谱表', 'Treble Clef')
            : L('低音谱表', 'Bass Clef')}
        </span>
      </div>,
      <div className="space-y-1.5">
        <div className="w-full overflow-hidden rounded-lg bg-[#08090D] border border-white/[0.06] px-2 py-1.5">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto max-h-[210px] select-none cursor-pointer"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
              const norm = Math.max(0, Math.min(1, (relX - leftPad) / plotW));
              onSeekTime(staffWindowStart + norm * staffWindowDur);
            }}
            aria-label={L('五线谱音符视图', 'Staff notation view')}
          >
            {/* Treble 5 lines */}
            {showTreble &&
              [2, 4, 6, 8, 10].map((s) => {
                const y = yForTrebleStep(s);
                return (
                  <line
                    key={`t-${s}`}
                    x1={14}
                    y1={y}
                    x2={svgW - rightPad}
                    y2={y}
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth="1"
                  />
                );
              })}

            {/* Bass 5 lines */}
            {showBass &&
              [-10, -8, -6, -4, -2].map((s) => {
                const y = yForBassStep(s);
                return (
                  <line
                    key={`b-${s}`}
                    x1={14}
                    y1={y}
                    x2={svgW - rightPad}
                    y2={y}
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth="1"
                  />
                );
              })}

            {/* Left system barline */}
            <line
              x1={14}
              y1={showTreble ? yForTrebleStep(10) : yForBassStep(-2)}
              x2={14}
              y2={showBass ? yForBassStep(-10) : yForTrebleStep(2)}
              stroke="rgba(255,255,255,0.4)"
              strokeWidth="2"
            />

            {/* Clef symbols */}
            {showTreble && (
              <text
                x={24}
                y={yForTrebleStep(3) + 6}
                fill="#E2E8F0"
                fontSize="38"
                fontFamily="serif"
              >
                𝄞
              </text>
            )}
            {showBass && (
              <text
                x={24}
                y={yForBassStep(-5) + 4}
                fill="#E2E8F0"
                fontSize="30"
                fontFamily="serif"
              >
                𝄢
              </text>
            )}

            {/* Measure dividers & bar numbers */}
            {staffMeasures.map((m, idx) => {
              const bx =
                leftPad + ((m.startTime - staffWindowStart) / staffWindowDur) * plotW;
              const endX =
                leftPad + ((m.endTime - staffWindowStart) / staffWindowDur) * plotW;
              return (
                <g key={m.barIndex}>
                  {idx > 0 && (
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
                    y={(showTreble ? yForTrebleStep(10) : yForBassStep(-2)) - 8}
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
                      strokeWidth="1.6"
                    />
                  )}
                </g>
              );
            })}

            {/* Song notes on staff */}
            {staffNotesInWindow.map((n) => {
              const displayMidi = Math.max(21, Math.min(108, n.midi + visualShift));
              const staffInfo = midiToStaffNote(displayMidi, preferFlat);

              const useTreble =
                teachingConfig.staffClefs === 'treble' ||
                (teachingConfig.staffClefs === 'grand' && displayMidi >= 60);
              if (useTreble && !showTreble) return null;
              if (!useTreble && !showBass) return null;

              const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
              const ny =
                clef === 'treble'
                  ? yForTrebleStep(staffInfo.diatonicStep)
                  : yForBassStep(staffInfo.diatonicStep);
              const nx =
                leftPad + ((n.time - staffWindowStart) / staffWindowDur) * plotW;

              const isActive =
                songTime >= n.time - 0.04 && songTime <= n.time + n.duration + 0.04;
              const isPassed = n.time + n.duration < songTime - 0.04;
              const isHalfOrWhole = n.duration >= score.beatDuration * 1.6;
              const color = isActive
                ? '#F2B705'
                : isPassed
                ? '#475569'
                : n.hand === 'left'
                ? '#93C5FD'
                : '#F1F5F9';

              const ledgerYs = computeLedgerYs(staffInfo.diatonicStep, clef);
              const stemUp =
                clef === 'treble'
                  ? staffInfo.diatonicStep < 6
                  : staffInfo.diatonicStep < -6;

              return (
                <g key={n.id}>
                  {/* Ledger lines */}
                  {ledgerYs.map((ly, li) => (
                    <line
                      key={li}
                      x1={nx - 9}
                      y1={ly}
                      x2={nx + 9}
                      y2={ly}
                      stroke="rgba(255,255,255,0.45)"
                      strokeWidth="1.1"
                    />
                  ))}

                  {/* Duration stem (for < whole notes) */}
                  {n.duration < score.beatDuration * 3.4 && (
                    <line
                      x1={stemUp ? nx + 5 : nx - 5}
                      y1={ny}
                      x2={stemUp ? nx + 5 : nx - 5}
                      y2={stemUp ? ny - 24 : ny + 24}
                      stroke={color}
                      strokeWidth="1.4"
                    />
                  )}

                  {/* Accidental */}
                  {staffInfo.accidental && (
                    <text
                      x={nx - 14}
                      y={ny + 4}
                      fill={color}
                      fontSize="12"
                      fontWeight="700"
                    >
                      {staffInfo.accidental === '#' ? '♯' : '♭'}
                    </text>
                  )}

                  {/* Notehead */}
                  <ellipse
                    cx={nx}
                    cy={ny}
                    rx={5.5}
                    ry={4.1}
                    transform={`rotate(-18 ${nx} ${ny})`}
                    fill={isHalfOrWhole ? '#08090D' : color}
                    stroke={color}
                    strokeWidth="1.8"
                  />
                </g>
              );
            })}

            {/* Live user-played notes overlay at playhead */}
            {userHeldMidisList.map((rawMidi) => {
              const staffInfo = midiToStaffNote(rawMidi, preferFlat);
              const useTreble =
                teachingConfig.staffClefs === 'treble' ||
                (teachingConfig.staffClefs === 'grand' && rawMidi >= 60);
              if (useTreble && !showTreble) return null;
              if (!useTreble && !showBass) return null;
              const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
              const ny =
                clef === 'treble'
                  ? yForTrebleStep(staffInfo.diatonicStep)
                  : yForBassStep(staffInfo.diatonicStep);
              const isCorrect = userHeldMidisMap.get(rawMidi) ?? true;
              const liveColor = isCorrect ? '#10B981' : '#F43F5E';
              const ledgerYs = computeLedgerYs(staffInfo.diatonicStep, clef);

              return (
                <g key={`live-${rawMidi}`}>
                  {ledgerYs.map((ly, li) => (
                    <line
                      key={li}
                      x1={playheadX - 10}
                      y1={ly}
                      x2={playheadX + 10}
                      y2={ly}
                      stroke={liveColor}
                      strokeWidth="1.3"
                    />
                  ))}
                  {staffInfo.accidental && (
                    <text
                      x={playheadX - 15}
                      y={ny + 4}
                      fill={liveColor}
                      fontSize="12"
                      fontWeight="700"
                    >
                      {staffInfo.accidental === '#' ? '♯' : '♭'}
                    </text>
                  )}
                  <ellipse
                    cx={playheadX}
                    cy={ny}
                    rx={6.2}
                    ry={4.6}
                    transform={`rotate(-18 ${playheadX} ${ny})`}
                    fill={liveColor}
                  />
                </g>
              );
            })}

            {/* Playhead cursor line */}
            <line
              x1={playheadX}
              y1={8}
              x2={playheadX}
              y2={svgH - 8}
              stroke="#F2B705"
              strokeWidth="1.6"
              strokeDasharray="3 3"
              opacity={0.85}
            />
          </svg>
        </div>
        <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono px-0.5">
          <span>{L('点击五线谱任意位置可跳转播放', 'Click anywhere on the staff to seek')}</span>
          <span>
            <span className="text-[#F2B705]">{L('● 当前音', '● Active')}</span> ·{' '}
            <span className="text-emerald-400">{L('● 实时手弹', '● Live Input')}</span> ·{' '}
            <span className="text-zinc-300">{L('● 待弹音符', '● Upcoming')}</span>
          </span>
        </div>
      </div>
    );
  };

  // Module 3: 4-Bar Taiwan-Style Jianpu + Chord Lead Sheet
  const renderTaiwanModule = () => {
    const totalPages = Math.max(1, Math.ceil(score.measures.length / barsPerPage));
    const currentPage = Math.floor(activePageStartBar / barsPerPage) + 1;

    return renderMovableCard(
      'taiwan',
      L(`${barsPerPage} 小节简谱（带和弦）`, `${barsPerPage}-Bar Jianpu + Chords`),
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-mono text-[#F2B705]">
          1 = {keySigInfo.shortLabel}
        </span>
        <span className="text-[11px] font-mono text-zinc-400">
          {score.beatsPerBar}/{score.beatUnit}
        </span>
        <div className="flex items-center gap-0.5 ml-1">
          <button
            type="button"
            disabled={activePageStartBar <= 0}
            onClick={() =>
              setManualPageStartBar(Math.max(0, activePageStartBar - barsPerPage))
            }
            className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-30 hover:bg-white/[0.06]"
            title={L('上一组小节', 'Previous bars')}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-zinc-400 px-1">
            {currentPage}/{totalPages}
          </span>
          <button
            type="button"
            disabled={activePageStartBar + barsPerPage >= score.measures.length}
            onClick={() =>
              setManualPageStartBar(
                Math.min(
                  Math.max(0, score.measures.length - barsPerPage),
                  activePageStartBar + barsPerPage
                )
              )
            }
            className="p-1 rounded text-zinc-400 hover:text-white disabled:opacity-30 hover:bg-white/[0.06]"
            title={L('下一组小节', 'Next bars')}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {manualPageStartBar !== null && (
            <button
              type="button"
              onClick={() => setManualPageStartBar(null)}
              className="ml-1 px-1.5 py-0.5 rounded text-[10px] text-[#F2B705] border border-[#F2B705]/40 hover:bg-[#F2B705]/10"
            >
              {L('跟随演奏', 'Follow')}
            </button>
          )}
        </div>
      </div>,
      <div
        className={`grid gap-0 rounded-lg border border-white/[0.1] bg-[#08090D] overflow-hidden ${
          barsPerPage === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {visibleMeasures.map((bar, idx) => {
          const isCurrentBar = bar.barIndex === currentBarIndex;
          return (
            <div
              key={bar.barIndex}
              onClick={() => {
                setManualPageStartBar(null);
                onSeekTime(bar.startTime);
              }}
              className={`px-3 py-2.5 cursor-pointer transition-colors border-white/[0.1] ${
                idx > 0 ? 'border-t sm:border-t-0 sm:border-l' : ''
              } ${barsPerPage === 8 && idx >= 4 ? 'lg:border-t' : ''} ${
                isCurrentBar
                  ? 'bg-[#F2B705]/[0.07]'
                  : 'hover:bg-white/[0.03]'
              }`}
            >
              {/* Measure Header: Bar number + Chord(s) above Jianpu */}
              <div className="flex items-baseline justify-between gap-2 mb-2 min-h-[22px]">
                <span className="text-[10px] font-mono text-zinc-500">
                  {bar.barNumber}
                </span>
                <div className="flex items-baseline gap-2.5 flex-1 flex-wrap">
                  {bar.chords.map((ch, ci) => (
                    <span
                      key={ci}
                      className={`font-display text-sm font-bold tracking-tight ${
                        isCurrentBar ? 'text-[#F2B705]' : 'text-amber-300/85'
                      }`}
                    >
                      {ch.symbol}
                      {teachingConfig.showChordDegree && ch.degreeLabel ? (
                        <span className="text-[10px] font-mono font-normal text-zinc-500 ml-1">
                          {ch.degreeLabel}
                        </span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </div>

              {/* Taiwan-style Jianpu Notation Stream (Two-Line Melody + Bass or Single Melody) */}
              {(() => {
                const isTwoLine =
                  teachingConfig.taiwanVoice === 'grand' || teachingConfig.taiwanVoice === 'all';
                const renderTokenRow = (
                  rowTokens: AnalyzedMeasure['tokens'],
                  isBassRow: boolean
                ) => (
                  <div
                    className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 font-mono ${
                      isBassRow
                        ? 'min-h-[34px] pt-1.5 mt-1.5 border-t border-white/[0.06]'
                        : 'min-h-[42px]'
                    }`}
                  >
                    {rowTokens.map((tk) => {
                      const isTokenActive =
                        !tk.isRest &&
                        songTime >= tk.time - 0.04 &&
                        songTime <= tk.endTime + 0.04;
                      const upperDotsCount = tk.octaveDots > 0 ? Math.min(2, tk.octaveDots) : 0;
                      const lowerDotsCount =
                        tk.octaveDots < 0 ? Math.min(2, Math.abs(tk.octaveDots)) : 0;

                      return (
                        <button
                          key={tk.id}
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setManualPageStartBar(null);
                            onSeekTime(tk.time);
                          }}
                          className={`group relative inline-flex items-center px-1 py-0.5 rounded transition-colors ${
                            isTokenActive
                              ? isBassRow
                                ? 'bg-sky-400/20 text-sky-300'
                                : 'bg-[#F2B705]/20 text-[#F2B705]'
                              : tk.isRest
                              ? 'text-zinc-500 hover:text-zinc-300'
                              : isBassRow
                              ? 'text-zinc-400 hover:text-sky-300'
                              : 'text-zinc-100 hover:text-[#F2B705]'
                          }`}
                          title={
                            tk.midi !== null
                              ? `${midiToNoteName(tk.midi)} (${tk.time.toFixed(2)}s)`
                              : L('休止符', 'Rest')
                          }
                        >
                          <span className="inline-flex flex-col items-center leading-none">
                            <span className="h-2.5 flex flex-col items-center justify-end gap-[1px]">
                              {Array.from({ length: upperDotsCount }).map((_, di) => (
                                <span
                                  key={di}
                                  className="w-1 h-1 rounded-full bg-current"
                                />
                              ))}
                            </span>

                            <span
                              className={`relative inline-flex items-baseline leading-none py-0.5 ${
                                isBassRow ? 'text-sm font-semibold' : 'text-base font-bold'
                              }`}
                            >
                              {tk.accidental && (
                                <span className="text-[10px] font-semibold mr-[2px] -translate-y-1">
                                  {tk.accidental}
                                </span>
                              )}
                              <span>{tk.digit}</span>
                              {tk.dotted && (
                                <span className="text-xs font-bold ml-[1px]">·</span>
                              )}
                            </span>

                            {teachingConfig.taiwanShowRhythm && tk.underlineCount > 0 && (
                              <span className="flex flex-col gap-[1.5px] w-full mt-[1px]">
                                {Array.from({ length: tk.underlineCount }).map((_, ui) => (
                                  <span
                                    key={ui}
                                    className="block h-[1.5px] w-full bg-current"
                                  />
                                ))}
                              </span>
                            )}

                            <span className="h-2.5 flex flex-col items-center justify-start gap-[1px] mt-[1px]">
                              {Array.from({ length: lowerDotsCount }).map((_, di) => (
                                <span
                                  key={di}
                                  className="w-1 h-1 rounded-full bg-current"
                                />
                              ))}
                            </span>
                          </span>

                          {teachingConfig.taiwanShowRhythm && tk.dashCount > 0 && (
                            <span
                              className={`ml-1.5 tracking-widest ${
                                isBassRow ? 'text-xs text-zinc-500' : 'text-sm text-zinc-400'
                              }`}
                            >
                              {Array.from({ length: tk.dashCount })
                                .map(() => '–')
                                .join(' ')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );

                return (
                  <div>
                    {renderTokenRow(bar.tokens, false)}
                    {isTwoLine && renderTokenRow(bar.bassTokens ?? [], true)}
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    );
  };

  const orderedModules = teachingConfig.moduleOrder.filter((id) => {
    if (id === 'chord') return teachingConfig.showChord;
    if (id === 'staff') return teachingConfig.showStaff;
    return teachingConfig.showTaiwan;
  });

  const kbPercentHeight = Math.round(Math.max(10, Math.min(44, config.keyboardHeightRatio * 120)) * 10) / 10;

  return (
    <div
      ref={outerStageRef}
      className="flex-1 flex flex-col min-h-0 bg-[#07080D] select-none overflow-hidden"
    >
      {/* Teaching Stage Toolbar (Zero particles, layout & move controls) */}
      <div className="px-4 py-2 bg-[#0B0D13] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[#F2B705]">{L('无粒子乐谱教学', 'Clean Score Teaching')}</span>
          <span className="text-zinc-600" aria-hidden="true">|</span>

          {/* Sub-mode: Auto-play demo vs Wait-for-key */}
          <div className="flex items-center rounded-lg bg-[#08090D] border border-white/[0.08] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() =>
                onUpdateTeachingConfig((prev) => ({ ...prev, subMode: 'wait' }))
              }
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                teachingConfig.subMode === 'wait'
                  ? 'bg-[#F2B705] text-[#08090D]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {L('等待跟弹', 'Wait Mode')}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateTeachingConfig((prev) => ({ ...prev, subMode: 'watch' }))
              }
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                teachingConfig.subMode === 'watch'
                  ? 'bg-[#F2B705] text-[#08090D]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {L('自动示范', 'Auto Demo')}
            </button>
          </div>

          {/* Move Mode Switcher */}
          <div className="flex items-center rounded-lg bg-[#08090D] border border-white/[0.08] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() =>
                onUpdateTeachingConfig((prev) => ({ ...prev, moveMode: 'dock' }))
              }
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                teachingConfig.moveMode === 'dock'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {L('对齐排列', 'Docked')}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateTeachingConfig((prev) => ({ ...prev, moveMode: 'free' }))
              }
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1 ${
                teachingConfig.moveMode === 'free'
                  ? 'bg-white/[0.12] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Move className="w-3 h-3" />
              {L('自由拖拽', 'Free Drag')}
            </button>
          </div>
        </div>

        {/* Quick Module Visibility + Lock + Reset */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {(
            [
              { id: 'chord', active: teachingConfig.showChord, key: 'showChord' },
              { id: 'staff', active: teachingConfig.showStaff, key: 'showStaff' },
              { id: 'taiwan', active: teachingConfig.showTaiwan, key: 'showTaiwan' },
              { id: 'keyboard', active: teachingConfig.showKeyboard, key: 'showKeyboard' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                onUpdateTeachingConfig((prev) => ({
                  ...prev,
                  [item.key]: !prev[item.key],
                }))
              }
              className={`px-2 py-1 rounded border transition-colors ${
                item.active
                  ? 'bg-[#F2B705]/12 border-[#F2B705]/50 text-zinc-100'
                  : 'bg-[#08090D] border-white/[0.08] text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {item.id === 'keyboard'
                ? L('钢琴键盘', 'Keyboard')
                : item.id === 'taiwan'
                ? L(`${teachingConfig.taiwanBarCount}小节简谱`, `${teachingConfig.taiwanBarCount}-Bar Jianpu`)
                : moduleLabels[item.id]}
            </button>
          ))}

          <button
            type="button"
            onClick={() =>
              onUpdateTeachingConfig((prev) => ({
                ...prev,
                lockPositions: !prev.lockPositions,
              }))
            }
            className={`p-1.5 rounded border transition-colors ${
              teachingConfig.lockPositions
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'border-white/[0.08] text-zinc-400 hover:text-white'
            }`}
            title={
              teachingConfig.lockPositions
                ? L('已锁定模块位置（点击解锁）', 'Panel positions locked (click to unlock)')
                : L('锁定模块位置', 'Lock panel positions')
            }
            aria-label={L('切换锁定面板位置', 'Toggle panel position lock')}
          >
            {teachingConfig.lockPositions ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onResetTeachingLayout}
            className="px-2 py-1 rounded border border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.05] flex items-center gap-1"
            title={L('恢复默认版块位置与显示', 'Reset default panel layout')}
          >
            <RotateCcw className="w-3 h-3" />
            {L('重置位置', 'Reset')}
          </button>
        </div>
      </div>

      {/* Movable Score Modules Area */}
      <div
        ref={stageContainerRef}
        className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3 sm:p-4 space-y-3 relative"
      >
        {orderedModules.length === 0 ? (
          <div className="h-full min-h-[160px] rounded-xl border border-dashed border-white/10 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
            <span>
              {L(
                '所有教学版块已隐藏，点击上方按钮或右侧设置即可重新开启。',
                'All teaching panels are hidden. Re-enable them from the toolbar or sidebar.'
              )}
            </span>
            <button
              type="button"
              onClick={onResetTeachingLayout}
              className="px-3 py-1.5 rounded-lg bg-[#F2B705] text-[#08090D] font-semibold"
            >
              {L('恢复全部教学版块', 'Restore All Panels')}
            </button>
          </div>
        ) : (
          orderedModules.map((id) => {
            if (id === 'chord') return renderChordModule();
            if (id === 'staff') return renderStaffModule();
            return renderTaiwanModule();
          })
        )}
      </div>

      {/* Bottom Clean Interactive Piano Keyboard (Zero Particles) */}
      {teachingConfig.showKeyboard && (
        <div
          className="border-t border-white/[0.08] bg-[#08090D] shrink-0 relative"
          style={{ height: `${kbPercentHeight}%`, minHeight: '76px', maxHeight: '420px' }}
        >
          {onChangeKeyboardHeight && (
            <div
              role="slider"
              aria-label={L('上下拖动调整底部钢琴高度', 'Drag vertically to resize piano height')}
              aria-valuemin={8}
              aria-valuemax={36}
              aria-valuenow={Math.round(config.keyboardHeightRatio * 100)}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = outerStageRef.current?.getBoundingClientRect();
                kbResizeStartRef.current = {
                  startY: e.clientY,
                  stageH: rect?.height || 600,
                  origRatio: config.keyboardHeightRatio,
                };
                setResizingKeyboard(true);
              }}
              className="absolute -top-2.5 sm:-top-1.5 left-0 right-0 h-5 sm:h-3 z-20 cursor-ns-resize touch-none group flex items-center justify-center"
              title={L('上下拖动调整底部钢琴高度', 'Drag vertically to resize piano height')}
            >
              <div
                className={`w-full h-[2px] transition-colors ${
                  resizingKeyboard
                    ? 'bg-[#F2B705]'
                    : 'bg-transparent group-hover:bg-[#F2B705]/75'
                }`}
              />
              <span
                className={`absolute -top-6 px-2 py-0.5 rounded bg-[#0B0D14]/92 border text-[10px] font-mono shadow-lg transition-opacity ${
                  resizingKeyboard
                    ? 'opacity-100 border-[#F2B705]/70 text-[#F2B705]'
                    : 'opacity-0 group-hover:opacity-100 border-white/15 text-zinc-200'
                }`}
              >
                {L(
                  `↕ 钢琴高度 ${Math.round(config.keyboardHeightRatio * 100)}%`,
                  `↕ Piano Height ${Math.round(config.keyboardHeightRatio * 100)}%`
                )}
              </span>
            </div>
          )}
          <canvas
            ref={keyboardCanvasRef}
            onPointerDown={(e) => {
              const midi = hitTestCleanKb(e);
              if (midi !== null) {
                e.currentTarget.setPointerCapture(e.pointerId);
                onKeyboardPointerDown(midi);
              }
            }}
            onPointerMove={(e) => {
              onKeyboardPointerMove(hitTestCleanKb(e));
            }}
            onPointerUp={onKeyboardPointerUp}
            onPointerCancel={onKeyboardPointerUp}
            className="block w-full h-full cursor-pointer touch-none"
            aria-label={L('教学模式无粒子交互钢琴键盘', 'Clean interactive teaching piano keyboard')}
          />
        </div>
      )}
    </div>
  );
};
