import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Eye,
  Flame,
  Music2,
  RotateCcw,
  SkipForward,
  Sparkles,
  Target,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { LivePianoAudioEngine } from '../lib/audioEngine';
import { useI18n } from '../lib/i18n';
import { midiToNoteName } from '../lib/midiInput';
import { clearAllDrillStats, getAllDrillStats, recordDrillAttemptsBatch } from '../lib/storage';
import { VisualizerEngine, resolveKeyboardMidiRange } from '../lib/visualizerEngine';
import {
  ChordDrillConfig,
  ChordDrillTier,
  DrillWeakStat,
  ParsedMidi,
  PracticeRenderOverlay,
  VisualizerConfig,
} from '../types/visualizer';

const DUMMY_CHORD_MIDI: ParsedMidi = {
  name: 'Chord Drill',
  duration: 0,
  bpm: 90,
  timeSignature: [4, 4],
  notes: [],
  sustainEvents: [],
  tracks: 0,
  minNote: 36,
  maxNote: 84,
};

interface ChordQualitySpec {
  id: string;
  suffix: string;
  cn: string;
  en: string;
  intervals: number[]; // semitones above root
  tier: 'triads' | 'sevenths';
}

const CHORD_QUALITIES: ChordQualitySpec[] = [
  { id: 'maj', suffix: '', cn: '大三和弦', en: 'Major Triad', intervals: [0, 4, 7], tier: 'triads' },
  { id: 'min', suffix: 'm', cn: '小三和弦', en: 'Minor Triad', intervals: [0, 3, 7], tier: 'triads' },
  { id: 'dim', suffix: 'dim', cn: '减三和弦', en: 'Diminished', intervals: [0, 3, 6], tier: 'triads' },
  { id: 'aug', suffix: 'aug', cn: '增三和弦', en: 'Augmented', intervals: [0, 4, 8], tier: 'triads' },
  { id: 'sus4', suffix: 'sus4', cn: '挂四和弦', en: 'Suspended 4th', intervals: [0, 5, 7], tier: 'triads' },
  { id: 'maj7', suffix: 'maj7', cn: '大七和弦', en: 'Major 7th', intervals: [0, 4, 7, 11], tier: 'sevenths' },
  { id: 'min7', suffix: 'm7', cn: '小七和弦', en: 'Minor 7th', intervals: [0, 3, 7, 10], tier: 'sevenths' },
  { id: 'dom7', suffix: '7', cn: '属七和弦', en: 'Dominant 7th', intervals: [0, 4, 7, 10], tier: 'sevenths' },
  { id: 'm7b5', suffix: 'm7♭5', cn: '半减七和弦', en: 'Half-Diminished 7th', intervals: [0, 3, 6, 10], tier: 'sevenths' },
];

const ROOT_LABELS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

interface ChordQuestion {
  id: number;
  rootPc: number;
  rootMidi: number; // e.g., 55..67
  quality: ChordQualitySpec;
  inversion: 0 | 1 | 2;
  targetMidis: number[]; // voiced midis ascending
  requiredPcs: number[]; // unique pitch classes (0..11)
  bassPc: number; // required bass pc when inversion > 0
  symbol: string;
  options: ChordQualitySpec[]; // 4 options for ear-choice
}

function getQualitiesForTier(tier: ChordDrillTier): ChordQualitySpec[] {
  if (tier === 'triads') return CHORD_QUALITIES.filter((q) => q.tier === 'triads');
  if (tier === 'sevenths') return CHORD_QUALITIES.filter((q) => q.tier === 'sevenths');
  return CHORD_QUALITIES;
}

function pickWeightedChordQuality(
  pool: ChordQualitySpec[],
  weakStats: DrillWeakStat[],
  focusWeak: boolean
): ChordQualitySpec {
  const statMap = new Map(weakStats.map((s) => [s.key, s]));
  const weights = pool.map((q) => {
    const st = statMap.get(`chord:${q.id}`);
    if (!st || st.attempts === 0) return focusWeak ? 1.15 : 1;
    const errRate = st.mistakes / st.attempts;
    if (errRate >= 0.2) {
      return focusWeak ? 1 + errRate * 6 : 1 + errRate * 1.5;
    }
    return 1;
  });
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

function generateChordQuestion(
  config: ChordDrillConfig,
  prevSignature: string,
  seqId: number,
  weakStats: DrillWeakStat[] = [],
  focusWeak = false
): ChordQuestion {
  const pool = getQualitiesForTier(config.tier);
  let chosenQuality = pickWeightedChordQuality(pool, weakStats, focusWeak);
  let rootPc = Math.floor(Math.random() * 12);
  let inversion: 0 | 1 | 2 = 0;

  for (let tries = 0; tries < 6; tries++) {
    chosenQuality = pickWeightedChordQuality(pool, weakStats, focusWeak);
    rootPc = Math.floor(Math.random() * 12);
    inversion =
      config.inversions && config.subMode === 'read-play'
        ? (Math.floor(Math.random() * 3) as 0 | 1 | 2)
        : 0;
    const sig = `${rootPc}:${chosenQuality.id}:${inversion}`;
    if (sig !== prevSignature) break;
  }

  // Place root near middle C (C4 = 60, range G3..F#4 -> 55..66)
  const rootMidi = rootPc <= 6 ? 60 + rootPc : 48 + rootPc;
  const rawMidis = chosenQuality.intervals.map((iv) => rootMidi + iv);
  const voiced = [...rawMidis];
  for (let i = 0; i < inversion; i++) {
    const lowest = voiced.shift();
    if (lowest !== undefined) voiced.push(lowest + 12);
  }
  voiced.sort((a, b) => a - b);

  const bassPc = voiced[0] % 12;
  const requiredPcs = Array.from(new Set(voiced.map((m) => m % 12)));
  const bassLabel = ROOT_LABELS[bassPc];
  const baseSymbol = `${ROOT_LABELS[rootPc]}${chosenQuality.suffix}`;
  const symbol = inversion > 0 ? `${baseSymbol}/${bassLabel}` : baseSymbol;

  // Build 4 ear-choice options from same tier (or all if tier has < 4)
  const optionPool = pool.length >= 4 ? pool : CHORD_QUALITIES;
  const distractors = optionPool
    .filter((q) => q.id !== chosenQuality.id)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3);
  const options = [chosenQuality, ...distractors].sort(() => Math.random() - 0.5);

  return {
    id: seqId,
    rootPc,
    rootMidi,
    quality: chosenQuality,
    inversion,
    targetMidis: voiced,
    requiredPcs,
    bassPc,
    symbol,
    options,
  };
}

interface ChordDrillStageProps {
  config: VisualizerConfig;
  chordConfig: ChordDrillConfig;
  onUpdateChordConfig: React.Dispatch<React.SetStateAction<ChordDrillConfig>>;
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

export const ChordDrillStage: React.FC<ChordDrillStageProps> = ({
  config,
  chordConfig,
  onUpdateChordConfig,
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
  const { L } = useI18n();
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const seqRef = useRef(1);
  const questionStartMsRef = useRef<number>(Date.now());
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const arpeggioTimersRef = useRef<number[]>([]);
  const [draggingKbHeight, setDraggingKbHeight] = useState(false);
  const kbDragRef = useRef<{ startY: number; origRatio: number } | null>(null);

  const [question, setQuestion] = useState<ChordQuestion>(() =>
    generateChordQuestion(chordConfig, '', 1)
  );
  const [matchedPcs, setMatchedPcs] = useState<number[]>([]);
  const [status, setStatus] = useState<'active' | 'correct' | 'wrong'>('active');
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [revealedHint, setRevealedHint] = useState(false);

  const [hits, setHits] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [feedback, setFeedback] = useState<{ cn: string; en: string }>({
    cn: '请在琴键上同时或依次弹齐和弦构成音',
    en: 'Play all notes of the chord on your MIDI keyboard or on-screen keys',
  });

  const [weakStats, setWeakStats] = useState<DrillWeakStat[]>([]);
  const [showWeakDrawer, setShowWeakDrawer] = useState(false);
  const [focusWeakChords, setFocusWeakChords] = useState(false);
  const weakStatsRef = useRef<DrillWeakStat[]>(weakStats);
  weakStatsRef.current = weakStats;
  const focusWeakRef = useRef<boolean>(focusWeakChords);
  focusWeakRef.current = focusWeakChords;

  useEffect(() => {
    void getAllDrillStats().then(setWeakStats);
  }, []);

  const recordChordStat = useCallback((quality: ChordQualitySpec, isCorrect: boolean, reactionMs: number) => {
    void recordDrillAttemptsBatch([
      {
        key: `chord:${quality.id}`,
        kind: 'chord',
        label: quality.en,
        isCorrect,
        reactionMs,
      },
    ]).then((next) => setWeakStats(next));
  }, []);

  const matchedPcsRef = useRef<Set<number>>(new Set());
  const questionRef = useRef(question);
  questionRef.current = question;
  const statusRef = useRef(status);
  statusRef.current = status;
  const chordConfigRef = useRef(chordConfig);
  chordConfigRef.current = chordConfig;
  const userHeldListRef = useRef(userHeldMidisList);
  userHeldListRef.current = userHeldMidisList;

  const clearAudioTimers = useCallback(() => {
    arpeggioTimersRef.current.forEach((t) => window.clearTimeout(t));
    arpeggioTimersRef.current = [];
  }, []);

  const playChordAudio = useCallback(
    (midis: number[], style: 'block' | 'arpeggio' = 'block') => {
      if (!liveAudioEngine) return;
      clearAudioTimers();
      if (style === 'block') {
        midis.forEach((m) => {
          liveAudioEngine.scheduleNoteAt(m, 0.72, 0, 0.95);
        });
      } else {
        midis.forEach((m, idx) => {
          const onTimer = window.setTimeout(() => {
            liveAudioEngine.scheduleNoteAt(m, 0.76, 0, 0.72);
          }, idx * 140);
          arpeggioTimersRef.current.push(onTimer);
        });
      }
    },
    [clearAudioTimers, liveAudioEngine]
  );

  const nextQuestion = useCallback(
    (autoPlayAudio = true) => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
      clearAudioTimers();
      seqRef.current += 1;
      const cur = questionRef.current;
      const sig = `${cur.rootPc}:${cur.quality.id}:${cur.inversion}`;
      const q = generateChordQuestion(
        chordConfigRef.current,
        sig,
        seqRef.current,
        weakStatsRef.current,
        focusWeakRef.current
      );
      setQuestion(q);
      matchedPcsRef.current.clear();
      setMatchedPcs([]);
      setStatus('active');
      setSelectedChoiceId(null);
      setRevealedHint(false);
      questionStartMsRef.current = Date.now();
      setFeedback(
        chordConfigRef.current.subMode === 'read-play'
          ? {
              cn: `请弹奏 ${q.symbol}（${q.quality.cn}${
                q.inversion > 0
                  ? ` · 第 ${q.inversion} 转位，低音 ${ROOT_LABELS[q.bassPc]}`
                  : ''
              }）`,
              en: `Play ${q.symbol} (${q.quality.en}${
                q.inversion > 0 ? ` · Inv ${q.inversion}, bass ${ROOT_LABELS[q.bassPc]}` : ''
              })`,
            }
          : {
              cn: '仔细聆听和弦色彩，选出正确的和弦性质（按空格可重听）',
              en: 'Listen carefully and choose the chord quality (Space to replay)',
            }
      );
      if (autoPlayAudio && chordConfigRef.current.subMode === 'ear-choice') {
        const delayedPlayTimer = window.setTimeout(
          () => playChordAudio(q.targetMidis, 'block'),
          120
        );
        arpeggioTimersRef.current.push(delayedPlayTimer);
      }
    },
    [clearAudioTimers, playChordAudio]
  );

  // Reset question when subMode / tier / inversions changes
  useEffect(() => {
    nextQuestion(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chordConfig.subMode, chordConfig.tier, chordConfig.inversions]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) window.clearTimeout(autoAdvanceTimerRef.current);
      clearAudioTimers();
    };
  }, [clearAudioTimers]);

  // Register spacebar action
  useEffect(() => {
    drillSpaceActionRef.current = () => {
      if (chordConfigRef.current.subMode === 'ear-choice') {
        if (statusRef.current === 'active') {
          playChordAudio(questionRef.current.targetMidis, 'block');
        } else {
          nextQuestion(true);
        }
      } else {
        playChordAudio(questionRef.current.targetMidis, 'arpeggio');
      }
    };
    return () => {
      drillSpaceActionRef.current = null;
    };
  }, [drillSpaceActionRef, nextQuestion, playChordAudio]);

  // Handle user MIDI / QWERTY / Canvas note presses
  useEffect(() => {
    drillInputHandlerRef.current = (midi: number) => {
      const q = questionRef.current;
      const cfg = chordConfigRef.current;

      if (cfg.subMode === 'ear-choice') {
        return q.requiredPcs.includes(midi % 12);
      }
      if (statusRef.current !== 'active') return true;

      const pc = midi % 12;
      if (!q.requiredPcs.includes(pc)) {
        setMistakes((m) => m + 1);
        setStreak(0);
        setFeedback({
          cn: `${midiToNoteName(midi)} 不是 ${q.symbol} 的构成音`,
          en: `${midiToNoteName(midi)} is not in ${q.symbol}`,
        });
        recordChordStat(q.quality, false, Date.now() - questionStartMsRef.current);
        return false;
      }

      matchedPcsRef.current.add(pc);
      const nextMatched = Array.from(matchedPcsRef.current);
      setMatchedPcs(nextMatched);

      // Check completion: all required pitch classes hit
      const allPcsHit = q.requiredPcs.every((p) => matchedPcsRef.current.has(p));
      if (allPcsHit) {
        // When inversion > 0 and user is holding notes, verify lowest held note matches bassPc if >=2 notes held
        const held = [...userHeldListRef.current, midi];
        const lowestHeldPc = Math.min(...held) % 12;
        if (q.inversion > 0 && held.length >= 2 && lowestHeldPc !== q.bassPc) {
          setFeedback({
            cn: `构成音已齐！但这是第 ${q.inversion} 转位，请把 ${ROOT_LABELS[q.bassPc]} 作为最低音`,
            en: `All chord tones found — put ${ROOT_LABELS[q.bassPc]} in the bass for inversion ${q.inversion}`,
          });
          return true;
        }

        setStatus('correct');
        setHits((h) => h + 1);
        setStreak((s) => {
          const ns = s + 1;
          setBestStreak((b) => Math.max(b, ns));
          return ns;
        });
        setFeedback({
          cn: `完美命中 ${q.symbol}！构成音：${q.targetMidis.map(midiToNoteName).join(' · ')}`,
          en: `Nailed ${q.symbol}! Notes: ${q.targetMidis.map(midiToNoteName).join(' · ')}`,
        });
        recordChordStat(q.quality, true, Date.now() - questionStartMsRef.current);
        autoAdvanceTimerRef.current = window.setTimeout(() => nextQuestion(false), 900);
      } else {
        const missingCount = q.requiredPcs.length - nextMatched.length;
        setFeedback({
          cn: `已命中 ${midiToNoteName(midi)}，还差 ${missingCount} 个和弦音`,
          en: `Hit ${midiToNoteName(midi)} — ${missingCount} more tone(s) to go`,
        });
      }
      return true;
    };
    return () => {
      drillInputHandlerRef.current = null;
    };
  }, [drillInputHandlerRef, nextQuestion, recordChordStat]);

  const handleEarChoice = (choice: ChordQualitySpec) => {
    if (status !== 'active') return;
    setSelectedChoiceId(choice.id);
    const isCorrect = choice.id === question.quality.id;
    const reactionMs = Date.now() - questionStartMsRef.current;

    recordChordStat(question.quality, isCorrect, reactionMs);

    if (isCorrect) {
      setStatus('correct');
      setHits((h) => h + 1);
      setStreak((s) => {
        const ns = s + 1;
        setBestStreak((b) => Math.max(b, ns));
        return ns;
      });
      setFeedback({
        cn: `听辨正确！${question.symbol}（${question.quality.cn}）`,
        en: `Correct! ${question.symbol} (${question.quality.en})`,
      });
      autoAdvanceTimerRef.current = window.setTimeout(() => nextQuestion(true), 1150);
    } else {
      setStatus('wrong');
      setMistakes((m) => m + 1);
      setStreak(0);
      setFeedback({
        cn: `正确答案是 ${question.symbol}（${question.quality.cn}），可点击分解音重听对比`,
        en: `Answer: ${question.symbol} (${question.quality.en}) — replay arpeggio to compare`,
      });
    }
  };

  // Interactive Piano Canvas setup (respects user's keyRangeMode, customKeyCount & customKeyStartMidi)
  const drillVisualizerConfig = useMemo<VisualizerConfig>(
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
    () => resolveKeyboardMidiRange(drillVisualizerConfig, 0, null),
    [drillVisualizerConfig]
  );

  const outOfRangeChordMidis = useMemo(
    () =>
      question.targetMidis.filter(
        (m) => m < visibleKeyRange.minMidi || m > visibleKeyRange.maxMidi
      ),
    [question.targetMidis, visibleKeyRange]
  );

  useEffect(() => {
    engineRef.current = new VisualizerEngine();
  }, []);

  const renderKeyboard = useCallback(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine || canvas.width <= 0 || canvas.height <= 0) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const showTargetKeys =
      (chordConfig.subMode === 'read-play' && (chordConfig.showKeyboardHint || revealedHint || status === 'correct')) ||
      (chordConfig.subMode === 'ear-choice' && (status !== 'active' || revealedHint));

    const matchedTargetMidis = showTargetKeys
      ? question.targetMidis.filter((m) => matchedPcs.includes(m % 12))
      : [];

    const overlay: PracticeRenderOverlay = {
      waitTargetMidis: showTargetKeys ? question.targetMidis : [],
      matchedTargetMidis,
      userHeldMidis: new Map(userHeldMidisMap),
      activeHand: 'both',
      dimAccompanimentHand: false,
    };

    engine.renderCleanKeyboardFrame(
      ctx,
      canvas.width,
      canvas.height,
      DUMMY_CHORD_MIDI,
      drillVisualizerConfig,
      0,
      overlay
    );
  }, [
    chordConfig.showKeyboardHint,
    chordConfig.subMode,
    drillVisualizerConfig,
    matchedPcs,
    question.targetMidis,
    revealedHint,
    status,
    userHeldMidisMap,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    const syncSize = () => {
      rafId = 0;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width * dpr));
      const h = Math.max(120, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      renderKeyboard();
    };
    syncSize();
    const ro = new ResizeObserver(() => {
      if (rafId) return;
      rafId = requestAnimationFrame(syncSize);
    });
    ro.observe(canvas);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [renderKeyboard]);

  useEffect(() => {
    renderKeyboard();
  }, [renderKeyboard]);

  const hitTestPointer = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return null;
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
    return engine.hitTestCleanKeyboard(normX, normY, drillVisualizerConfig, DUMMY_CHORD_MIDI);
  };

  const accuracyPct =
    hits + mistakes > 0 ? Math.round((hits / (hits + mistakes)) * 100) : 100;

  const chordWeakStats = useMemo(
    () =>
      [...weakStats]
        .filter((s) => s.kind === 'chord' && s.attempts > 0)
        .sort((a, b) => {
          const errA = a.mistakes / a.attempts;
          const errB = b.mistakes / b.attempts;
          if (Math.abs(errB - errA) > 0.04) return errB - errA;
          return b.mistakes - a.mistakes;
        }),
    [weakStats]
  );

  const weakChordsCount = useMemo(
    () => chordWeakStats.filter((s) => s.mistakes / s.attempts >= 0.2).length,
    [chordWeakStats]
  );

  const clampedKbRatio = Math.max(0.08, Math.min(0.38, config.keyboardHeightRatio));
  const kbPercentHeight = Math.round(Math.max(10, Math.min(42, clampedKbRatio * 118)) * 10) / 10;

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

  return (
    <div ref={stageRootRef} className="flex-1 flex flex-col min-h-0 bg-[#05060A]">
      {/* Unified Compact Top HUD + Sub-mode Switcher */}
      <div className="px-3.5 py-1.5 bg-[#0E1017] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08] shrink-0">
            {(
              [
                { id: 'read-play', cn: '看和弦弹奏', en: 'Build & Play' },
                { id: 'ear-choice', cn: '听和弦辨性质', en: 'Ear Quiz' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  onUpdateChordConfig((prev) => ({ ...prev, subMode: m.id }))
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  chordConfig.subMode === m.id
                    ? 'bg-[#F2B705] text-[#08090D]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {L(m.cn, m.en)}
              </button>
            ))}
          </div>

          <div
            className={`text-xs font-medium truncate max-w-[340px] hidden sm:block ${
              status === 'correct'
                ? 'text-emerald-400'
                : status === 'wrong'
                ? 'text-rose-400'
                : 'text-zinc-300'
            }`}
          >
            {L(feedback.cn, feedback.en)}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
          <div className="text-zinc-400">
            {L('通过', 'Pass')} <span className="text-white font-semibold">{hits}</span>
          </div>
          <div className="text-zinc-400">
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
          </div>
          <div className="text-zinc-400 flex items-center gap-0.5">
            <Flame className="w-3.5 h-3.5 text-[#F2B705]" />
            <span className="text-[#F2B705] font-semibold">{streak}</span>
            <span className="text-zinc-500 hidden sm:inline">
              ({L(`最高 ${bestStreak}`, `Best ${bestStreak}`)})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowWeakDrawer((v) => !v)}
            className={`px-2 py-1 rounded-md border text-[11px] font-sans font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showWeakDrawer || focusWeakChords
                ? 'bg-[#F2B705]/12 border-[#F2B705]/60 text-[#F2B705]'
                : 'bg-[#08090D] border-white/[0.1] text-zinc-300 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            {L('薄弱', 'Weak')} ({weakChordsCount})
          </button>
        </div>
      </div>

      {/* Main Prompt Card (my-auto prevents top clipping on compact laptop viewports) */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll px-3.5 py-3 sm:px-6 sm:py-4 [@media(max-height:820px)]:py-2 flex flex-col relative">
        {showWeakDrawer && (
          <div className="mb-3 mx-auto w-full max-w-2xl rounded-xl border border-[#F2B705]/30 bg-[#0D1018] p-3.5 space-y-2.5 shadow-xl shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <BarChart3 className="w-3.5 h-3.5 text-[#F2B705]" />
                {L('和弦薄弱项档案（自动持久化）', 'Weak Chord Analytics (Saved Locally)')}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFocusWeakChords((v) => !v)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    focusWeakChords
                      ? 'bg-[#F2B705] border-[#F2B705] text-[#08090D] font-semibold'
                      : 'bg-[#08090D] border-white/[0.1] text-zinc-300 hover:text-white'
                  }`}
                >
                  <Target className="w-3 h-3" />
                  {focusWeakChords ? L('专攻薄弱: 开', 'Focus Weak: On') : L('专攻薄弱和弦', 'Focus Weak Chords')}
                </button>
                {chordWeakStats.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void clearAllDrillStats().then(() => setWeakStats([]));
                    }}
                    className="p-1 rounded-md text-zinc-400 hover:text-rose-400 transition-colors"
                    title={L('清空全部特训薄弱项统计', 'Clear all drill stats')}
                    aria-label={L('清空薄弱项统计', 'Clear drill stats')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowWeakDrawer(false)}
                  className="p-1 rounded-md text-zinc-400 hover:text-white transition-colors"
                  aria-label={L('关闭薄弱项面板', 'Close weak-spot analytics')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {chordWeakStats.length === 0 ? (
              <div className="text-xs text-zinc-400 py-1">
                {L(
                  '暂无和弦特训历史，完成几题后会自动统计各和弦性质的错误率与平均反应时间。',
                  'No chord drill stats yet — complete a few questions to track error rates and reaction time.'
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {chordWeakStats.slice(0, 6).map((st) => {
                  const qId = st.key.split(':')[1] ?? '';
                  const spec = CHORD_QUALITIES.find((item) => item.id === qId);
                  const errPct = Math.round((st.mistakes / Math.max(1, st.attempts)) * 100);
                  const avgMs =
                    st.totalReactionMs > 0
                      ? Math.round(st.totalReactionMs / Math.max(1, st.attempts))
                      : null;
                  return (
                    <div
                      key={st.key}
                      className="rounded-lg bg-[#08090D] border border-white/[0.08] px-2.5 py-2 font-mono tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-white truncate font-sans">
                          {spec ? L(spec.cn, spec.en) : st.label}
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
                      <div className="text-[10px] text-zinc-500 mt-0.5">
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
        <div className="my-auto mx-auto w-full max-w-2xl rounded-2xl border border-white/[0.08] bg-[#0B0D14] p-4 sm:p-6 [@media(max-height:820px)]:p-3.5 flex flex-col items-center text-center shadow-2xl space-y-3.5 [@media(max-height:820px)]:space-y-2.5">
          {chordConfig.subMode === 'read-play' ? (
            <>
              <div className="space-y-1">
                <div className="text-4xl sm:text-5xl [@media(max-height:820px)]:text-3xl font-bold tracking-tight text-white font-display">
                  {question.symbol}
                </div>
                <div className="text-xs sm:text-sm text-zinc-400 flex items-center justify-center gap-2">
                  <span>{L(question.quality.cn, question.quality.en)}</span>
                  {question.inversion > 0 && (
                    <span className="px-2 py-0.5 rounded bg-[#F2B705]/15 border border-[#F2B705]/40 text-[#F2B705] text-xs font-semibold">
                      {L(`第 ${question.inversion} 转位`, `Inv ${question.inversion}`)}
                    </span>
                  )}
                </div>
              </div>

              {/* Chord tone slots */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                {question.targetMidis.map((m, idx) => {
                  const hit = matchedPcs.includes(m % 12) || status === 'correct';
                  const showNote = hit || chordConfig.showKeyboardHint || revealedHint;
                  return (
                    <div
                      key={`${m}-${idx}`}
                      className={`min-w-[48px] px-2.5 py-1.5 [@media(max-height:820px)]:py-1 rounded-xl border font-mono text-sm font-bold transition-all ${
                        hit
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300 scale-105'
                          : 'bg-[#08090D] border-white/[0.1] text-zinc-400'
                      }`}
                    >
                      {showNote ? midiToNoteName(m) : '•'}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#F2B705]/10 border border-[#F2B705]/30 text-[#F2B705] text-xs font-semibold">
                  <Music2 className="w-3.5 h-3.5" />
                  {status === 'active'
                    ? L(`根音：${ROOT_LABELS[question.rootPc]}（听辨性质）`, `Root: ${ROOT_LABELS[question.rootPc]} (Identify Quality)`)
                    : `${question.symbol} · ${L(question.quality.cn, question.quality.en)}`}
                </div>
                <div className="text-2xl sm:text-3xl [@media(max-height:820px)]:text-xl font-bold text-white">
                  {status === 'active' ? '?' : question.symbol}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 w-full max-w-md">
                {question.options.map((opt) => {
                  const isTarget = opt.id === question.quality.id;
                  const isPicked = selectedChoiceId === opt.id;
                  let btnStyle =
                    'bg-[#08090D] border-white/[0.1] text-zinc-200 hover:border-[#F2B705]/50 hover:text-white';
                  if (status !== 'active') {
                    if (isTarget) {
                      btnStyle =
                        'bg-emerald-500/20 border-emerald-400 text-emerald-200';
                    } else if (isPicked) {
                      btnStyle = 'bg-rose-500/20 border-rose-400 text-rose-200';
                    } else {
                      btnStyle = 'bg-[#08090D]/60 border-white/[0.06] text-zinc-500';
                    }
                  }
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={status !== 'active'}
                      onClick={() => handleEarChoice(opt)}
                      className={`p-2.5 [@media(max-height:820px)]:p-2 rounded-xl border text-left transition-all ${btnStyle}`}
                    >
                      <div className="text-sm font-bold flex items-center justify-between">
                        <span>
                          {ROOT_LABELS[question.rootPc]}
                          {opt.suffix}
                        </span>
                        {status !== 'active' && isTarget && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        )}
                      </div>
                      <div className="text-[11px] opacity-80 mt-0.5">
                        {L(opt.cn, opt.en)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => playChordAudio(question.targetMidis, 'block')}
              className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#F2B705]" />
              {L('齐奏试听', 'Play Block')}
            </button>
            <button
              type="button"
              onClick={() => playChordAudio(question.targetMidis, 'arpeggio')}
              className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-400" />
              {L('分解琶音', 'Arpeggio')}
            </button>
            <button
              type="button"
              onClick={() => setRevealedHint((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                revealedHint
                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                  : 'bg-[#08090D] border-white/[0.1] text-zinc-300 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {L('提示琴键', 'Show Keys')}
            </button>
            <button
              type="button"
              onClick={() => nextQuestion(true)}
              className="px-3 py-1.5 rounded-xl bg-[#F2B705] hover:bg-[#F5C531] text-[#08090D] text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
              {L('下一题', 'Next')}
            </button>
            <button
              type="button"
              onClick={() => {
                setHits(0);
                setMistakes(0);
                setStreak(0);
                nextQuestion(true);
              }}
              className="px-2 py-1.5 rounded-xl border border-white/[0.08] text-zinc-400 hover:text-white transition-colors"
              title={L('重置计分', 'Reset Score')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Interactive Piano Keyboard with Drag-Resize Top Edge */}
      <div
        className="shrink-0 border-t border-white/[0.08] bg-[#08090D] relative"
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

        {outOfRangeChordMidis.length > 0 && (
          <div className="absolute top-1.5 right-2 z-10 px-2 py-0.5 rounded bg-amber-950/90 border border-amber-500/40 text-[10px] text-amber-200 pointer-events-none">
            {L(
              `和弦音 ${outOfRangeChordMidis.map((m) => midiToNoteName(m)).join('/')} 超出当前键盘范围，可调宽键数或用 MIDI 弹奏`,
              `${outOfRangeChordMidis.map((m) => midiToNoteName(m)).join('/')} outside visible keys — widen range or use MIDI`
            )}
          </div>
        )}

        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            const m = hitTestPointer(e);
            if (m !== null) {
              e.currentTarget.setPointerCapture(e.pointerId);
              onKeyboardPointerDown(m, e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            onKeyboardPointerMove(hitTestPointer(e), e.pointerId);
          }}
          onPointerUp={(e) => onKeyboardPointerUp(e.pointerId)}
          onPointerCancel={(e) => onKeyboardPointerUp(e.pointerId)}
          className="block w-full h-full cursor-pointer touch-none"
          aria-label={L('和弦训练交互钢琴键盘', 'Chord Drill Interactive Piano')}
        />
      </div>
    </div>
  );
};
