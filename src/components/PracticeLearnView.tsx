import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  FileUp,
  Flame,
  Keyboard,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  SkipForward,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LivePianoAudioEngine, MidiAudioEngine } from '../lib/audioEngine';
import { DEMO_MIDI_TRACKS } from '../lib/demoMidis';
import {
  QWERTY_KEY_OFFSETS,
  WebMidiController,
  midiToNoteName,
} from '../lib/midiInput';
import {
  getTrackInfosFromParsedMidi,
  midiToNoteLabel,
  parseMidiFile,
  resolveEffectiveParsedMidi,
} from '../lib/midiParser';
import {
  parseMusicFile,
  stripMusicFileExtension,
  SUPPORTED_MUSIC_ACCEPT,
} from '../lib/scoreFileParser';
import {
  KEY_SIGNATURE_OPTIONS,
  PRESET_FAMILIES,
  VISUALIZER_PRESETS,
  cloneDefaultTeachingWidgets,
  ensureTeachingWidgets,
  getKeyLabelText,
  getPresetById,
  getVisualSemitoneShift,
} from '../lib/presets';
import { VisualizerEngine } from '../lib/visualizerEngine';
import { findBarIndexForTime, getMidiBarBoundaries } from '../lib/scoreNotation';
import { getStoredInstrumentId, saveStoredInstrumentId } from '../lib/instruments';
import {
  clearAllPracticeRecords,
  computePracticeDayStreak,
  getAllPracticeRecords,
  savePracticeSessionRecord,
} from '../lib/storage';
import {
  AppView,
  ChordDrillConfig,
  ChordDrillSubMode,
  ChordDrillTier,
  InstrumentId,
  IntervalDirection,
  IntervalDrillConfig,
  IntervalRootMode,
  IntervalSubMode,
  IntervalTier,
  KeyLabelMode,
  KeyRangeMode,
  MidiInputDeviceInfo,
  MidiNote,
  ParsedMidi,
  PracticeHandMode,
  PracticeModeType,
  PracticeRenderOverlay,
  SavedProject,
  SightAccidentalMode,
  SightClefMode,
  SightReadingDrillConfig,
  SightSubMode,
  SightTextureMode,
  SongPracticeRecord,
  TeachingScoreConfig,
  TeachingStaffClefMode,
  TeachingTaiwanVoice,
  TeachingWidgetsConfig,
  VisualizerConfig,
  VisualizerPreset,
} from '../types/visualizer';
import { useI18n } from '../lib/i18n';
import {
  getDemoTrackDisplay,
  getFamilyDisplayName,
  getKeySignatureLabel,
  getPresetDisplayName,
  getPresetStyleLabelLocalized,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import { ChordDrillStage } from './ChordDrillStage';
import { DrillPracticeStage } from './DrillPracticeStage';
import { InstrumentSelector } from './InstrumentSelector';
import { KeyboardRangeHeightControl } from './KeyboardRangeHeightControl';
import { ShortcutsHelpModal } from './ShortcutsHelpModal';
import {
  StageTeachingToolbar,
  TEACHING_LAYOUT_TEMPLATES,
  TeachingLayoutTemplateId,
  TeachingWidgetHandles,
  applyTeachingLayoutTemplate,
} from './TeachingWidgetHandles';
import { TeachingScoreStage } from './TeachingScoreStage';
import { TopNavHeader } from './TopNavHeader';

const TEACHING_STORAGE_KEY = 'chordvis_teaching_config_v1';
const INTERVAL_DRILL_STORAGE_KEY = 'chordvis_interval_drill_v1';
const SIGHT_DRILL_STORAGE_KEY = 'chordvis_sight_drill_v1';
const CHORD_DRILL_STORAGE_KEY = 'chordvis_chord_drill_v1';
const PRACTICE_VISUAL_STORAGE_KEY = 'chordvis_practice_visual_v1';

const isDrillPracticeMode = (m: PracticeModeType): boolean =>
  m === 'intervals' || m === 'sight-reading' || m === 'chords';

interface PracticeVisualPrefs {
  presetId: string;
  showKeyLabels: boolean;
  keyLabelMode: KeyLabelMode;
  keyLabelScale: number;
  keyRangeMode: KeyRangeMode;
  customKeyCount?: number;
  customKeyStartMidi?: number;
  keyboardHeightRatio: number;
  midiOriginalKey: number;
  fingeringDisplayKey: number;
  showChordOverlay: boolean;
  showStaffOverlay: boolean;
  showJianpuOverlay?: boolean;
  teachingWidgets?: TeachingWidgetsConfig;
  octaveForgivingWait?: boolean;
  countInBars?: 0 | 1 | 2;
  practiceMetronomeOn?: boolean;
}

function loadInitialPracticeVisualPrefs(): Partial<PracticeVisualPrefs> {
  try {
    const raw = localStorage.getItem(PRACTICE_VISUAL_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PracticeVisualPrefs>;
  } catch {
    return {};
  }
}

const DEFAULT_INTERVAL_CONFIG: IntervalDrillConfig = {
  subMode: 'ear-play',
  direction: 'up',
  tier: 'basic',
  rootMode: 'fixed-c4',
  roundSize: 10,
  focusWeak: false,
  showRootOnKeyboard: true,
  delayedHintSec: 3,
};

const DEFAULT_SIGHT_CONFIG: SightReadingDrillConfig = {
  subMode: 'flash',
  clef: 'grand',
  keyTonicPc: 0,
  texture: 'single',
  accidentals: 'diatonic',
  phraseBars: 2,
  bpm: 72,
  roundSize: 20,
  focusWeak: false,
  delayedHintSec: 0,
};

const DEFAULT_CHORD_CONFIG: ChordDrillConfig = {
  subMode: 'read-play',
  tier: 'triads',
  inversions: false,
  showKeyboardHint: false,
};

function loadInitialIntervalConfig(): IntervalDrillConfig {
  try {
    const raw = localStorage.getItem(INTERVAL_DRILL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_INTERVAL_CONFIG };
    return { ...DEFAULT_INTERVAL_CONFIG, ...(JSON.parse(raw) as Partial<IntervalDrillConfig>) };
  } catch {
    return { ...DEFAULT_INTERVAL_CONFIG };
  }
}

function loadInitialSightConfig(): SightReadingDrillConfig {
  try {
    const raw = localStorage.getItem(SIGHT_DRILL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SIGHT_CONFIG };
    return { ...DEFAULT_SIGHT_CONFIG, ...(JSON.parse(raw) as Partial<SightReadingDrillConfig>) };
  } catch {
    return { ...DEFAULT_SIGHT_CONFIG };
  }
}

function loadInitialChordConfig(): ChordDrillConfig {
  try {
    const raw = localStorage.getItem(CHORD_DRILL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CHORD_CONFIG };
    return { ...DEFAULT_CHORD_CONFIG, ...(JSON.parse(raw) as Partial<ChordDrillConfig>) };
  } catch {
    return { ...DEFAULT_CHORD_CONFIG };
  }
}

const DEFAULT_TEACHING_CONFIG: TeachingScoreConfig = {
  subMode: 'wait',
  moveMode: 'dock',
  moduleOrder: ['chord', 'staff', 'taiwan'],
  freePositions: {
    chord: { x: 0, y: 0 },
    staff: { x: 0, y: 0 },
    taiwan: { x: 0, y: 0 },
  },
  showChord: true,
  showStaff: true,
  showTaiwan: true,
  showKeyboard: true,
  chordGranularity: 'bar',
  showChordDegree: true,
  staffClefs: 'grand',
  taiwanBarCount: 4,
  taiwanShowRhythm: true,
  taiwanVoice: 'grand',
  lockPositions: false,
};

function loadInitialTeachingConfig(): TeachingScoreConfig {
  try {
    const raw = localStorage.getItem(TEACHING_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_TEACHING_CONFIG);
    const parsed = JSON.parse(raw) as Partial<TeachingScoreConfig>;
    return {
      ...structuredClone(DEFAULT_TEACHING_CONFIG),
      ...parsed,
      moduleOrder:
        Array.isArray(parsed.moduleOrder) && parsed.moduleOrder.length === 3
          ? parsed.moduleOrder
          : ['chord', 'staff', 'taiwan'],
      freePositions: {
        ...DEFAULT_TEACHING_CONFIG.freePositions,
        ...(parsed.freePositions ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_TEACHING_CONFIG);
  }
}

interface PracticeLearnViewProps {
  projects: SavedProject[];
  customPresets: VisualizerPreset[];
  initialProject?: SavedProject | null;
  onNavigate: (view: AppView, options?: { scrollToProjects?: boolean }) => void;
  onOpenUploadModal?: () => void;
  onUpdateProject?: (updated: SavedProject) => Promise<void>;
  onCreateProject?: (project: SavedProject) => Promise<void>;
  onOpenInEditor?: (project: SavedProject) => void;
}

interface PracticeStep {
  index: number;
  time: number;
  notes: MidiNote[];
  targetDisplayMidis: number[];
}

function buildPracticeSteps(
  notes: MidiNote[],
  handMode: PracticeHandMode,
  visualShift: number
): PracticeStep[] {
  const filtered = notes.filter((n) => handMode === 'both' || n.hand === handMode);
  const steps: PracticeStep[] = [];
  const CHORD_WINDOW = 0.035;

  for (const n of filtered) {
    const dispMidi = Math.max(21, Math.min(108, n.midi + visualShift));
    const last = steps[steps.length - 1];
    if (last && Math.abs(n.time - last.time) <= CHORD_WINDOW) {
      last.notes.push(n);
      if (!last.targetDisplayMidis.includes(dispMidi)) {
        last.targetDisplayMidis.push(dispMidi);
      }
    } else {
      steps.push({
        index: steps.length,
        time: n.time,
        notes: [n],
        targetDisplayMidis: [dispMidi],
      });
    }
  }
  return steps;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const PracticeLearnView: React.FC<PracticeLearnViewProps> = ({
  projects,
  customPresets,
  initialProject,
  onNavigate,
  onOpenUploadModal: _onOpenUploadModal,
  onUpdateProject,
  onCreateProject,
  onOpenInEditor,
}) => {
  const { locale, L } = useI18n();
  const initialVisualPrefs = useMemo(() => loadInitialPracticeVisualPrefs(), []);

  // Initial track selection: initialProject -> first demo
  const [sourceKey, setSourceKey] = useState<string>(() =>
    initialProject ? `proj:${initialProject.id}` : `demo:${DEMO_MIDI_TRACKS[0].id}`
  );
  const [uploadedTrack, setUploadedTrack] = useState<{
    name: string;
    bytes: Uint8Array;
    parsed: ParsedMidi;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState<{ cn: string; en: string } | null>(null);

  const [selectedPresetId, setSelectedPresetId] = useState<string>(() =>
    initialProject
      ? initialProject.presetId
      : initialVisualPrefs.presetId || VISUALIZER_PRESETS[0].id
  );

  const [config, setConfig] = useState<VisualizerConfig>(() => {
    if (initialProject) {
      const cloned = structuredClone(initialProject.config);
      cloned.teachingWidgets = ensureTeachingWidgets(cloned.teachingWidgets);
      return cloned;
    }
    const basePreset = getPresetById(
      initialVisualPrefs.presetId || VISUALIZER_PRESETS[0].id,
      customPresets
    );
    const restoredWidgets = initialVisualPrefs.teachingWidgets
      ? ensureTeachingWidgets(initialVisualPrefs.teachingWidgets)
      : (() => {
          const baseW = cloneDefaultTeachingWidgets(false);
          baseW.chord.visible = Boolean(initialVisualPrefs.showChordOverlay);
          baseW.staff.visible = Boolean(initialVisualPrefs.showStaffOverlay);
          baseW.jianpu.visible = Boolean(initialVisualPrefs.showJianpuOverlay);
          return baseW;
        })();
    return {
      ...structuredClone(basePreset.config),
      layoutMode: basePreset.config.layoutMode === 'teaching' ? 'waterfall' : basePreset.config.layoutMode,
      particlesEnabled: true,
      showKeyLabels: initialVisualPrefs.showKeyLabels ?? true,
      keyLabelMode: initialVisualPrefs.keyLabelMode ?? 'fixed',
      keyLabelScale: initialVisualPrefs.keyLabelScale ?? 1,
      keyRangeMode: initialVisualPrefs.keyRangeMode ?? basePreset.config.keyRangeMode,
      customKeyCount: initialVisualPrefs.customKeyCount ?? basePreset.config.customKeyCount,
      customKeyStartMidi:
        initialVisualPrefs.customKeyStartMidi ?? basePreset.config.customKeyStartMidi,
      keyboardHeightRatio:
        initialVisualPrefs.keyboardHeightRatio ?? basePreset.config.keyboardHeightRatio,
      midiOriginalKey: initialVisualPrefs.midiOriginalKey ?? 0,
      fingeringDisplayKey: initialVisualPrefs.fingeringDisplayKey ?? 0,
      teachingWidgets: restoredWidgets,
    };
  });

  // Right inspector tab & collapse state
  const [rightTab, setRightTab] = useState<'mode' | 'loop' | 'device'>('mode');
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 1024
  );
  const [compactHeader, setCompactHeader] = useState(false);
  const [projectActionNotice, setProjectActionNotice] = useState<{ cn: string; en: string } | null>(
    null
  );

  // Practice Core State
  const [practiceMode, setPracticeMode] = useState<PracticeModeType>('wait');
  useEffect(() => {
    if (isDrillPracticeMode(practiceMode) && rightTab === 'loop') {
      setRightTab('mode');
    }
  }, [practiceMode, rightTab]);
  const [handMode, setHandMode] = useState<PracticeHandMode>('both');
  const [autoAccompaniment, setAutoAccompaniment] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isWaitingForKey, setIsWaitingForKey] = useState(false);
  const [songTime, setSongTime] = useState(0);

  // A-B Loop & Progressive Auto-Tempo state
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [abLoopEnabled, setAbLoopEnabled] = useState(false);
  const [autoTempoEnabled, setAutoTempoEnabled] = useState(false);
  const [autoTempoTarget, setAutoTempoTarget] = useState(1.0);
  const [autoTempoCleanPasses, setAutoTempoCleanPasses] = useState(0);

  // Per-bar Mistake Heatmap & Local Practice History Archive
  const [barMistakes, setBarMistakes] = useState<Record<number, number>>({});
  const [practiceRecords, setPracticeRecords] = useState<SongPracticeRecord[]>([]);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  // Scoring & Feedback
  const [completedStepsCount, setCompletedStepsCount] = useState(0);
  const [hitNotesCount, setHitNotesCount] = useState(0);
  const [mistakeCount, setMistakeCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [feedbackMsg, setFeedbackMsg] = useState<{ cn: string; en: string }>({
    cn: '点击「开始练习」或直接按目标琴键开始',
    en: 'Click Play or press the highlighted target keys to begin',
  });
  const [feedbackTone, setFeedbackTone] = useState<'neutral' | 'good' | 'warn'>('neutral');
  const [isCompleted, setIsCompleted] = useState(false);

  const autoTempoEnabledRef = useRef(autoTempoEnabled);
  autoTempoEnabledRef.current = autoTempoEnabled;
  const autoTempoTargetRef = useRef(autoTempoTarget);
  autoTempoTargetRef.current = autoTempoTarget;
  const autoTempoCleanPassesRef = useRef(autoTempoCleanPasses);
  autoTempoCleanPassesRef.current = autoTempoCleanPasses;
  const loopPassHitsRef = useRef(0);
  const loopPassMistakesRef = useRef(0);
  const sessionStartMsRef = useRef<number | null>(null);
  const sessionSavedRef = useRef(false);
  const hitNotesRef = useRef(hitNotesCount);
  hitNotesRef.current = hitNotesCount;
  const mistakeCountRef = useRef(mistakeCount);
  mistakeCountRef.current = mistakeCount;
  const bestStreakRef = useRef(bestStreak);
  bestStreakRef.current = bestStreak;
  const sourceKeyRef = useRef(sourceKey);
  sourceKeyRef.current = sourceKey;

  // Wait target UI state
  const [waitingDisplayMidis, setWaitingDisplayMidis] = useState<number[]>([]);
  const [matchedDisplayMidis, setMatchedDisplayMidis] = useState<number[]>([]);

  // Input & Audio state
  const [midiDevices, setMidiDevices] = useState<MidiInputDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('all');
  const [qwertyEnabled, setQwertyEnabled] = useState(true);
  const [qwertyOctaveOffset, setQwertyOctaveOffset] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [instrumentId, setInstrumentId] = useState<InstrumentId>(() => getStoredInstrumentId());

  // Zero-particle Teaching Score Mode & Drill configs
  const [teachingConfig, setTeachingConfig] = useState<TeachingScoreConfig>(loadInitialTeachingConfig);
  const [intervalConfig, setIntervalConfig] = useState<IntervalDrillConfig>(loadInitialIntervalConfig);
  const [sightConfig, setSightConfig] = useState<SightReadingDrillConfig>(loadInitialSightConfig);
  const [chordConfig, setChordConfig] = useState<ChordDrillConfig>(loadInitialChordConfig);

  // Song Count-in, Metronome & 61-key Octave-Forgiving Wait Mode
  const [countInBars, setCountInBars] = useState<0 | 1 | 2>(() => initialVisualPrefs.countInBars ?? 1);
  const [countInRemaining, setCountInRemaining] = useState<number | null>(null);
  const [practiceMetronomeOn, setPracticeMetronomeOn] = useState<boolean>(
    () => initialVisualPrefs.practiceMetronomeOn ?? false
  );
  const [octaveForgivingWait, setOctaveForgivingWait] = useState<boolean>(
    () => initialVisualPrefs.octaveForgivingWait ?? false
  );
  const practiceMetronomeOnRef = useRef(practiceMetronomeOn);
  practiceMetronomeOnRef.current = practiceMetronomeOn;
  const octaveForgivingWaitRef = useRef(octaveForgivingWait);
  octaveForgivingWaitRef.current = octaveForgivingWait;
  const countInTimerRef = useRef<number | null>(null);
  const lastMetroBeatIdxRef = useRef<number>(-1);
  const metroAudioCtxRef = useRef<AudioContext | null>(null);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const [liveAudioEngine, setLiveAudioEngine] = useState<LivePianoAudioEngine | null>(null);
  const [userHeldSnapshotMap, setUserHeldSnapshotMap] = useState<Map<number, boolean>>(
    () => new Map()
  );
  const [userHeldList, setUserHeldList] = useState<number[]>([]);

  // Unified Canvas-native teaching widgets editing handles state (aligned with Studio & LivePlay)
  const [editingWidgetHandles, setEditingWidgetHandles] = useState<boolean>(true);
  const resolvedTeachingWidgets = useMemo(
    () => ensureTeachingWidgets(config.teachingWidgets),
    [config.teachingWidgets]
  );

  const handleUpdateTeachingWidgets = useCallback((nextWidgets: TeachingWidgetsConfig) => {
    setConfig((prev) => ({
      ...prev,
      teachingWidgets: nextWidgets,
    }));
  }, []);

  const handleToggleTeachingWidget = useCallback((key: 'chord' | 'staff' | 'jianpu') => {
    setConfig((prev) => {
      const cur = ensureTeachingWidgets(prev.teachingWidgets);
      return {
        ...prev,
        teachingWidgets: {
          ...cur,
          [key]: { ...cur[key], visible: !cur[key].visible },
        },
      };
    });
  }, []);

  const handleResetTeachingWidgets = useCallback(() => {
    setConfig((prev) => {
      const cur = ensureTeachingWidgets(prev.teachingWidgets);
      const anyVisible = cur.chord.visible || cur.staff.visible || cur.jianpu.visible;
      const def = cloneDefaultTeachingWidgets(anyVisible);
      def.chord.visible = cur.chord.visible;
      def.staff.visible = cur.staff.visible;
      def.jianpu.visible = cur.jianpu.visible;
      return {
        ...prev,
        teachingWidgets: def,
      };
    });
  }, []);

  const handleApplyTeachingTemplate = useCallback((templateId: TeachingLayoutTemplateId) => {
    setConfig((prev) => ({
      ...prev,
      teachingWidgets: applyTeachingLayoutTemplate(prev.teachingWidgets, templateId),
    }));
    setEditingWidgetHandles(true);
  }, []);

  const [lastSongPracticeMode, setLastSongPracticeMode] = useState<'wait' | 'flow' | 'watch'>('wait');
  const [lastDrillMode, setLastDrillMode] = useState<'intervals' | 'sight-reading' | 'chords'>('intervals');

  useEffect(() => {
    try {
      localStorage.setItem(TEACHING_STORAGE_KEY, JSON.stringify(teachingConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [teachingConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(INTERVAL_DRILL_STORAGE_KEY, JSON.stringify(intervalConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [intervalConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(SIGHT_DRILL_STORAGE_KEY, JSON.stringify(sightConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [sightConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(CHORD_DRILL_STORAGE_KEY, JSON.stringify(chordConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [chordConfig]);

  useEffect(() => {
    try {
      const tw = ensureTeachingWidgets(config.teachingWidgets);
      const payload: PracticeVisualPrefs = {
        presetId: selectedPresetId,
        showKeyLabels: config.showKeyLabels ?? true,
        keyLabelMode: config.keyLabelMode ?? 'fixed',
        keyLabelScale: config.keyLabelScale ?? 1,
        keyRangeMode: config.keyRangeMode,
        customKeyCount: config.customKeyCount,
        customKeyStartMidi: config.customKeyStartMidi,
        keyboardHeightRatio: config.keyboardHeightRatio,
        midiOriginalKey: config.midiOriginalKey ?? 0,
        fingeringDisplayKey: config.fingeringDisplayKey ?? 0,
        showChordOverlay: tw.chord.visible,
        showStaffOverlay: tw.staff.visible,
        showJianpuOverlay: tw.jianpu.visible,
        teachingWidgets: tw,
        octaveForgivingWait,
        countInBars,
        practiceMetronomeOn,
      };
      localStorage.setItem(PRACTICE_VISUAL_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    selectedPresetId,
    config.showKeyLabels,
    config.keyLabelMode,
    config.keyLabelScale,
    config.keyRangeMode,
    config.customKeyCount,
    config.customKeyStartMidi,
    config.keyboardHeightRatio,
    config.midiOriginalKey,
    config.fingeringDisplayKey,
    config.teachingWidgets,
    octaveForgivingWait,
    countInBars,
    practiceMetronomeOn,
  ]);

  // Refs for real-time engine & timing
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const songAudioRef = useRef<MidiAudioEngine | null>(null);
  const liveAudioRef = useRef<LivePianoAudioEngine | null>(null);
  const midiCtrlRef = useRef<WebMidiController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drillInputHandlerRef = useRef<((midi: number, velocity: number) => boolean) | null>(null);
  const drillSpaceActionRef = useRef<(() => void) | null>(null);

  const parsedDemoMap = useMemo(() => {
    const map = new Map<string, ParsedMidi>();
    for (const track of DEMO_MIDI_TRACKS) {
      map.set(track.id, parseMidiFile(track.getBytes(), track.title));
    }
    return map;
  }, []);

  const activeProjectIfAny = useMemo(
    () => (sourceKey.startsWith('proj:') ? projects.find((p) => p.id === sourceKey.slice(5)) ?? null : null),
    [sourceKey, projects]
  );

  // Local track filter state for demo / temporary uploaded MIDIs (saved projects sync directly with project.config)
  const [localTrackFilterMap, setLocalTrackFilterMap] = useState<
    Record<
      string,
      {
        hiddenTracks?: number[];
        trackHandOverrides?: Record<number, 'left' | 'right'>;
        handSplitMidi?: number;
      }
    >
  >({});
  const [isTrackFilterOpen, setIsTrackFilterOpen] = useState(false);

  const rawParsedMidi = useMemo<ParsedMidi>(() => {
    if (sourceKey === 'uploaded' && uploadedTrack) {
      return uploadedTrack.parsed;
    }
    if (activeProjectIfAny) {
      return activeProjectIfAny.parsedMidi;
    }
    const did = sourceKey.startsWith('demo:') ? sourceKey.slice(5) : DEMO_MIDI_TRACKS[0].id;
    return parsedDemoMap.get(did) ?? parsedDemoMap.get(DEMO_MIDI_TRACKS[0].id)!;
  }, [sourceKey, uploadedTrack, activeProjectIfAny, parsedDemoMap]);

  const effectiveTrackFilter = useMemo(() => {
    if (activeProjectIfAny) {
      return {
        hiddenTracks: activeProjectIfAny.config.hiddenTracks,
        trackHandOverrides: activeProjectIfAny.config.trackHandOverrides,
        handSplitMidi: activeProjectIfAny.config.handSplitMidi,
      };
    }
    return localTrackFilterMap[sourceKey] ?? {};
  }, [activeProjectIfAny, localTrackFilterMap, sourceKey]);

  const rawTrackInfos = useMemo(
    () => getTrackInfosFromParsedMidi(rawParsedMidi),
    [rawParsedMidi]
  );

  const activeParsedMidi = useMemo<ParsedMidi>(
    () => resolveEffectiveParsedMidi(rawParsedMidi, effectiveTrackFilter),
    [rawParsedMidi, effectiveTrackFilter]
  );

  const updateTrackFilter = useCallback(
    (patch: {
      hiddenTracks?: number[];
      trackHandOverrides?: Record<number, 'left' | 'right'>;
      handSplitMidi?: number;
    }) => {
      if (activeProjectIfAny && onUpdateProject) {
        const nextConfig: VisualizerConfig = {
          ...activeProjectIfAny.config,
          ...patch,
        };
        if (patch.hiddenTracks && patch.hiddenTracks.length === 0) {
          delete nextConfig.hiddenTracks;
        }
        if (patch.trackHandOverrides && Object.keys(patch.trackHandOverrides).length === 0) {
          delete nextConfig.trackHandOverrides;
        }
        if ('handSplitMidi' in patch && patch.handSplitMidi === undefined) {
          delete nextConfig.handSplitMidi;
        }
        void onUpdateProject({
          ...activeProjectIfAny,
          config: nextConfig,
          updatedAt: Date.now(),
        });
      } else {
        setLocalTrackFilterMap((prev) => ({
          ...prev,
          [sourceKey]: {
            ...(prev[sourceKey] ?? {}),
            ...patch,
          },
        }));
      }
    },
    [activeProjectIfAny, onUpdateProject, sourceKey]
  );

  const visualShift = getVisualSemitoneShift(config);
  const practiceSteps = useMemo(
    () => buildPracticeSteps(activeParsedMidi.notes, handMode, visualShift),
    [activeParsedMidi.notes, handMode, visualShift]
  );

  // Mutable refs accessed inside RAF and MIDI callbacks
  const configRef = useRef(config);
  configRef.current = config;
  const parsedMidiRef = useRef(activeParsedMidi);
  parsedMidiRef.current = activeParsedMidi;
  const stepsRef = useRef(practiceSteps);
  stepsRef.current = practiceSteps;
  const practiceModeRef = useRef(practiceMode);
  practiceModeRef.current = practiceMode;
  const teachingSubModeRef = useRef<'watch' | 'wait'>(teachingConfig.subMode);
  teachingSubModeRef.current = teachingConfig.subMode;
  const handModeRef = useRef(handMode);
  handModeRef.current = handMode;
  const autoAccompRef = useRef(autoAccompaniment);
  autoAccompRef.current = autoAccompaniment;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isWaitingRef = useRef(isWaitingForKey);
  isWaitingRef.current = isWaitingForKey;

  const songTimeRef = useRef(0);
  const nextStepIndexRef = useRef(0);
  const matchedInCurrentStepRef = useRef<Set<number>>(new Set());
  const scoredFlowStepIdsRef = useRef<Set<number>>(new Set());
  const userHeldCorrectMapRef = useRef<Map<number, boolean>>(new Map());
  const pointerHeldMapRef = useRef<Map<number, number>>(new Map());
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const qwertyHeldMapRef = useRef<Map<string, number>>(new Map());
  const seekFlagRef = useRef(false);

  const loopARef = useRef<number | null>(loopA);
  loopARef.current = loopA;
  const loopBRef = useRef<number | null>(loopB);
  loopBRef.current = loopB;
  const abLoopEnabledRef = useRef(abLoopEnabled);
  abLoopEnabledRef.current = abLoopEnabled;

  // Sync Song Accompaniment Audio Engine setup
  const syncAccompanimentPlayback = useCallback(
    (playing: boolean, waiting: boolean, atTime: number) => {
      const songAudio = songAudioRef.current;
      if (!songAudio) return;

      const mode = practiceModeRef.current;
      if (isDrillPracticeMode(mode)) {
        songAudio.stop();
        return;
      }
      const effectiveMode = mode === 'sheet' ? teachingSubModeRef.current : mode;
      const hand = handModeRef.current;
      const accomp = autoAccompRef.current;

      // Determine which hand(s) songAudio should play automatically
      let shouldPlaySongAudio = false;
      if (playing && !waiting) {
        if (effectiveMode === 'watch') {
          songAudio.setHandFilter('both');
          shouldPlaySongAudio = true;
        } else if (hand !== 'both' && accomp) {
          songAudio.setHandFilter(hand === 'right' ? 'left' : 'right');
          shouldPlaySongAudio = true;
        }
      }

      if (shouldPlaySongAudio) {
        songAudio.setSpeed(speedRef.current);
        songAudio.start(atTime);
      } else {
        songAudio.stop();
      }
    },
    []
  );

  const wakeLoopRef = useRef<(() => void) | null>(null);
  const needsRenderRef = useRef<boolean>(true);
  const requestPracticeRender = useCallback(() => {
    needsRenderRef.current = true;
    wakeLoopRef.current?.();
  }, []);

  useEffect(() => {
    requestPracticeRender();
  }, [config, requestPracticeRender]);

  const cancelCountIn = useCallback(() => {
    if (countInTimerRef.current !== null) {
      window.clearInterval(countInTimerRef.current);
      countInTimerRef.current = null;
    }
    setCountInRemaining(null);
  }, []);

  const playPracticeClick = useCallback((accent: boolean) => {
    if (mutedRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!metroAudioCtxRef.current) {
        metroAudioCtxRef.current = new AudioCtx();
      }
      const ctx = metroAudioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
      const peak = Math.max(0.05, Math.min(0.45, volumeRef.current * (accent ? 0.36 : 0.22)));
      gain.gain.setValueAtTime(peak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } catch {
      // Ignore Web Audio errors in headless or restricted audio environments
    }
  }, []);

  useEffect(() => {
    return () => {
      if (countInTimerRef.current !== null) window.clearInterval(countInTimerRef.current);
      metroAudioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // Jump/reset practice timeline to specific time
  const resetPracticeToTime = useCallback(
    (targetTime: number, keepPlaying = false) => {
      cancelCountIn();
      lastMetroBeatIdxRef.current = -1;
      const clamped = Math.max(0, Math.min(parsedMidiRef.current.duration, targetTime));
      songTimeRef.current = clamped;
      setSongTime(clamped);
      seekFlagRef.current = true;
      matchedInCurrentStepRef.current.clear();
      scoredFlowStepIdsRef.current.clear();
      userHeldCorrectMapRef.current.clear();
      requestPracticeRender();

      // Find first step at or after targetTime
      const steps = stepsRef.current;
      let idx = 0;
      while (idx < steps.length && steps[idx].time < clamped - 0.02) {
        idx++;
      }
      nextStepIndexRef.current = idx;
      setCompletedStepsCount(idx);
      setIsWaitingForKey(false);
      isWaitingRef.current = false;
      setIsCompleted(false);

      const nextStep = steps[idx];
      setWaitingDisplayMidis(nextStep ? nextStep.targetDisplayMidis : []);
      setMatchedDisplayMidis([]);

      if (keepPlaying) {
        setIsPlaying(true);
        isPlayingRef.current = true;
        syncAccompanimentPlayback(true, false, clamped);
      } else {
        setIsPlaying(false);
        isPlayingRef.current = false;
        songAudioRef.current?.stop();
      }
    },
    [syncAccompanimentPlayback]
  );

  // Load persisted song practice history on mount
  useEffect(() => {
    void getAllPracticeRecords().then(setPracticeRecords);
  }, []);

  const barBoundaries = useMemo(
    () => getMidiBarBoundaries(activeParsedMidi),
    [activeParsedMidi]
  );
  const barBoundariesRef = useRef(barBoundaries);
  barBoundariesRef.current = barBoundaries;

  const persistCurrentPracticeSession = useCallback(async (force = false) => {
    if (sessionSavedRef.current) return;
    const hits = hitNotesRef.current;
    const mistakes = mistakeCountRef.current;
    if (!force && hits < 10) return;
    if (hits + mistakes === 0) return;
    sessionSavedRef.current = true;
    const acc = Math.round((hits / Math.max(1, hits + mistakes)) * 100);
    const elapsedSec = sessionStartMsRef.current
      ? Math.max(5, Math.round((Date.now() - sessionStartMsRef.current) / 1000))
      : Math.max(5, Math.round(songTimeRef.current));
    const nextRecords = await savePracticeSessionRecord({
      songKey: sourceKeyRef.current,
      songName: parsedMidiRef.current.name || 'MIDI Track',
      accuracy: acc,
      bestStreak: bestStreakRef.current,
      durationSec: elapsedSec,
    });
    setPracticeRecords(nextRecords);
  }, []);

  // Auto-save practice record when song completes
  useEffect(() => {
    if (isCompleted) {
      void persistCurrentPracticeSession(true);
    }
  }, [isCompleted, persistCurrentPracticeSession]);

  const recordBarMistake = useCallback((atSec: number) => {
    const barIdx = findBarIndexForTime(barBoundariesRef.current, atSec);
    setBarMistakes((prev) => ({
      ...prev,
      [barIdx]: (prev[barIdx] ?? 0) + 1,
    }));
  }, []);

  const handleFocusWeakBar = useCallback(
    (barIdx: number) => {
      const bounds = barBoundariesRef.current;
      const barStart = bounds[barIdx] ?? 0;
      const barEnd =
        bounds[barIdx + 1] ?? Math.min(parsedMidiRef.current.duration, barStart + 2);
      const startSec = Math.max(0, Number((barStart - 0.35).toFixed(2)));
      const endSec = Math.min(
        parsedMidiRef.current.duration,
        Number((barEnd + 0.35).toFixed(2))
      );
      if (endSec <= startSec + 0.3) return;
      setLoopA(startSec);
      setLoopB(endSec);
      setAbLoopEnabled(true);
      setAutoTempoCleanPasses(0);
      autoTempoCleanPassesRef.current = 0;
      loopPassHitsRef.current = 0;
      loopPassMistakesRef.current = 0;
      resetPracticeToTime(startSec, true);
      setFeedbackTone('neutral');
      setFeedbackMsg({
        cn: `已定位第 ${barIdx + 1} 小节薄弱段，开启 A–B 循环重点攻克`,
        en: `Focused weak measure #${barIdx + 1} with A–B loop enabled`,
      });
    },
    [resetPracticeToTime]
  );

  const handleRestartPractice = useCallback(() => {
    void persistCurrentPracticeSession(false);
    const startAt = abLoopEnabledRef.current && loopARef.current !== null ? loopARef.current : 0;
    setHitNotesCount(0);
    setMistakeCount(0);
    setStreak(0);
    setBarMistakes({});
    setAutoTempoCleanPasses(0);
    autoTempoCleanPassesRef.current = 0;
    loopPassHitsRef.current = 0;
    loopPassMistakesRef.current = 0;
    sessionStartMsRef.current = Date.now();
    sessionSavedRef.current = false;
    setFeedbackTone('neutral');
    setFeedbackMsg({
      cn: '已重置进度，准备开始弹奏',
      en: 'Progress reset — ready to play',
    });
    resetPracticeToTime(startAt, false);
  }, [persistCurrentPracticeSession, resetPracticeToTime]);

  // Trigger song reload cleanly when activeParsedMidi changes
  useEffect(() => {
    songAudioRef.current?.setNotes(activeParsedMidi.notes, activeParsedMidi.sustainEvents);
    setLoopA(null);
    setLoopB(null);
    setAbLoopEnabled(false);
    setAutoTempoCleanPasses(0);
    autoTempoCleanPassesRef.current = 0;
    loopPassHitsRef.current = 0;
    loopPassMistakesRef.current = 0;
    setBarMistakes({});
    sessionStartMsRef.current = Date.now();
    sessionSavedRef.current = false;
    setHitNotesCount(0);
    setMistakeCount(0);
    setStreak(0);
    setBestStreak(0);
    setFeedbackMsg({
      cn: '曲目已就绪，点击「开始练习」或在键盘弹奏第一个音符',
      en: 'Track ready — click Play or press the first note on the keyboard',
    });
    setFeedbackTone('neutral');
    resetPracticeToTime(0, false);
  }, [activeParsedMidi, resetPracticeToTime]);

  // Re-sync step pointers when handMode or visualShift changes
  useEffect(() => {
    const steps = stepsRef.current;
    let idx = 0;
    while (idx < steps.length && steps[idx].time < songTimeRef.current - 0.02) {
      idx++;
    }
    nextStepIndexRef.current = idx;
    matchedInCurrentStepRef.current.clear();
    setCompletedStepsCount(idx);
    const nextStep = steps[idx];
    setWaitingDisplayMidis(nextStep ? nextStep.targetDisplayMidis : []);
    setMatchedDisplayMidis([]);
  }, [handMode, visualShift]);

  const syncHeldReactSnapshot = useCallback(() => {
    const nextMap = new Map(userHeldCorrectMapRef.current);
    setUserHeldSnapshotMap(nextMap);
    setUserHeldList(Array.from(nextMap.keys()).sort((a, b) => a - b));
  }, []);

  // Handle user pressing a piano key (via WebMIDI, QWERTY, or Pointer)
  const handleUserNoteOn = useCallback(
    (displayMidi: number, velocity: number) => {
      const midi = Math.max(21, Math.min(108, Math.round(displayMidi)));
      liveAudioRef.current?.noteOn(midi, velocity);

      const canvas = canvasRef.current;
      const w = canvas?.width || 1280;
      const h = canvas?.height || 720;

      const mode = practiceModeRef.current;
      if (isDrillPracticeMode(mode)) {
        const ok = drillInputHandlerRef.current
          ? drillInputHandlerRef.current(midi, velocity)
          : true;
        userHeldCorrectMapRef.current.set(midi, ok);
        syncHeldReactSnapshot();
        return;
      }

      const isSheetMode = mode === 'sheet';
      requestPracticeRender();
      const effectiveMode = isSheetMode ? teachingSubModeRef.current : mode;
      const steps = stepsRef.current;
      const stepIdx = nextStepIndexRef.current;
      const currentStep = steps[stepIdx];

      if (effectiveMode === 'watch') {
        userHeldCorrectMapRef.current.set(midi, true);
        syncHeldReactSnapshot();
        if (!isSheetMode) {
          engineRef.current?.triggerLiveStrike(midi, velocity, configRef.current, w, h);
        }
        return;
      }

      if (effectiveMode === 'wait') {
        const resolveWaitTargetMidi = (step: PracticeStep | undefined, playedMidi: number): number | null => {
          if (!step) return null;
          if (step.targetDisplayMidis.includes(playedMidi)) return playedMidi;
          if (octaveForgivingWaitRef.current) {
            const pc = playedMidi % 12;
            const unmatched = step.targetDisplayMidis.find(
              (t) => t % 12 === pc && !matchedInCurrentStepRef.current.has(t)
            );
            if (unmatched !== undefined) return unmatched;
            const anySamePc = step.targetDisplayMidis.find((t) => t % 12 === pc);
            if (anySamePc !== undefined) return anySamePc;
          }
          return null;
        };

        const autoStartTarget = resolveWaitTargetMidi(currentStep, midi);
        // Auto-start wait session if user directly presses the first waiting note while paused
        if (!isPlayingRef.current && currentStep && autoStartTarget !== null) {
          cancelCountIn();
          if (songTimeRef.current < currentStep.time && stepIdx === 0) {
            songTimeRef.current = currentStep.time;
            setSongTime(currentStep.time);
          }
          setIsPlaying(true);
          isPlayingRef.current = true;
          setIsWaitingForKey(true);
          isWaitingRef.current = true;
        }

        if (currentStep && (isWaitingRef.current || Math.abs(songTimeRef.current - currentStep.time) <= 0.16)) {
          const matchedTargetMidi = resolveWaitTargetMidi(currentStep, midi);
          if (matchedTargetMidi !== null) {
            userHeldCorrectMapRef.current.set(midi, true);
            syncHeldReactSnapshot();
            if (!isSheetMode) {
              engineRef.current?.triggerLiveStrike(midi, velocity, configRef.current, w, h);
            }

            if (!matchedInCurrentStepRef.current.has(matchedTargetMidi)) {
              matchedInCurrentStepRef.current.add(matchedTargetMidi);
              setMatchedDisplayMidis(Array.from(matchedInCurrentStepRef.current));
              if (!sessionStartMsRef.current) sessionStartMsRef.current = Date.now();
              if (abLoopEnabledRef.current) loopPassHitsRef.current += 1;
              setHitNotesCount((c) => c + 1);
              setStreak((s) => {
                const nextS = s + 1;
                setBestStreak((b) => Math.max(b, nextS));
                return nextS;
              });
            }

            // Check if all notes in this chord/step are matched
            const allMatched = currentStep.targetDisplayMidis.every((t) =>
              matchedInCurrentStepRef.current.has(t)
            );
            if (allMatched) {
              matchedInCurrentStepRef.current.clear();
              const nextIdx = stepIdx + 1;
              nextStepIndexRef.current = nextIdx;
              setCompletedStepsCount(nextIdx);
              setIsWaitingForKey(false);
              isWaitingRef.current = false;

              const upcoming = steps[nextIdx];
              setWaitingDisplayMidis(upcoming ? upcoming.targetDisplayMidis : []);
              setMatchedDisplayMidis([]);
              setFeedbackTone('good');
              setFeedbackMsg(
                upcoming
                  ? {
                      cn: `命中！下一音符：${upcoming.targetDisplayMidis.map(midiToNoteName).join(' · ')}`,
                      en: `Hit! Next note: ${upcoming.targetDisplayMidis.map(midiToNoteName).join(' · ')}`,
                    }
                  : {
                      cn: '太棒了！全部音符已弹奏完成',
                      en: 'Great job! All notes completed',
                    }
              );

              if (!upcoming) {
                setIsPlaying(false);
                isPlayingRef.current = false;
                setIsCompleted(true);
                songAudioRef.current?.stop();
              } else {
                syncAccompanimentPlayback(true, false, songTimeRef.current);
              }
            } else {
              const remaining = currentStep.targetDisplayMidis.filter(
                (t) => !matchedInCurrentStepRef.current.has(t)
              );
              setFeedbackTone('good');
              setFeedbackMsg({
                cn: `已命中部分音符，还差：${remaining.map(midiToNoteName).join(' · ')}`,
                en: `Partial chord hit — remaining: ${remaining.map(midiToNoteName).join(' · ')}`,
              });
            }
          } else {
            // Wrong note while waiting
            userHeldCorrectMapRef.current.set(midi, false);
            syncHeldReactSnapshot();
            if (abLoopEnabledRef.current) loopPassMistakesRef.current += 1;
            recordBarMistake(currentStep.time);
            setMistakeCount((m) => m + 1);
            setStreak(0);
            setFeedbackTone('warn');
            setFeedbackMsg({
              cn: `误触 ${midiToNoteName(midi)} — 请按提示键位：${currentStep.targetDisplayMidis
                .map(midiToNoteName)
                .join(' · ')}`,
              en: `Missed ${midiToNoteName(midi)} — press highlighted keys: ${currentStep.targetDisplayMidis
                .map(midiToNoteName)
                .join(' · ')}`,
            });
          }
        } else {
          // Pressing keys before note reaches strike line
          userHeldCorrectMapRef.current.set(midi, true);
          syncHeldReactSnapshot();
          if (!isSheetMode) {
            engineRef.current?.triggerLiveStrike(midi, velocity, configRef.current, w, h);
          }
        }
        return;
      }

      // Flow mode scoring (checks within ±0.28s window)
      const t = songTimeRef.current;
      let matchedStep: PracticeStep | null = null;
      for (let i = Math.max(0, stepIdx - 2); i < Math.min(steps.length, stepIdx + 4); i++) {
        const st = steps[i];
        if (Math.abs(st.time - t) <= 0.28 && st.targetDisplayMidis.includes(midi)) {
          matchedStep = st;
          break;
        }
      }

      if (matchedStep) {
        userHeldCorrectMapRef.current.set(midi, true);
        syncHeldReactSnapshot();
        engineRef.current?.triggerLiveStrike(midi, velocity, configRef.current, w, h);
        const keySig = matchedStep.index * 200 + midi;
        if (!scoredFlowStepIdsRef.current.has(keySig)) {
          scoredFlowStepIdsRef.current.add(keySig);
          if (!sessionStartMsRef.current) sessionStartMsRef.current = Date.now();
          if (abLoopEnabledRef.current) loopPassHitsRef.current += 1;
          setHitNotesCount((c) => c + 1);
          setStreak((s) => {
            const nextS = s + 1;
            setBestStreak((b) => Math.max(b, nextS));
            return nextS;
          });
          setFeedbackTone('good');
          setFeedbackMsg({
            cn: `精准命中 ${midiToNoteName(midi)}`,
            en: `Spot on: ${midiToNoteName(midi)}`,
          });
        }
      } else {
        userHeldCorrectMapRef.current.set(midi, false);
        syncHeldReactSnapshot();
        if (abLoopEnabledRef.current) loopPassMistakesRef.current += 1;
        recordBarMistake(t);
        setMistakeCount((m) => m + 1);
        setStreak(0);
        setFeedbackTone('warn');
        setFeedbackMsg({
          cn: `节奏或音高偏差：${midiToNoteName(midi)}`,
          en: `Off timing or pitch: ${midiToNoteName(midi)}`,
        });
      }
      requestPracticeRender();
    },
    [recordBarMistake, requestPracticeRender, syncAccompanimentPlayback, syncHeldReactSnapshot]
  );

  const handleUserNoteOff = useCallback(
    (displayMidi: number) => {
      const midi = Math.max(21, Math.min(108, Math.round(displayMidi)));
      liveAudioRef.current?.noteOff(midi);
      userHeldCorrectMapRef.current.delete(midi);
      syncHeldReactSnapshot();
      requestPracticeRender();
    },
    [requestPracticeRender, syncHeldReactSnapshot]
  );

  // Init Audio & WebMIDI
  useEffect(() => {
    const songAudio = new MidiAudioEngine();
    const liveAudio = new LivePianoAudioEngine();
    songAudio.setNotes(activeParsedMidi.notes, activeParsedMidi.sustainEvents);
    songAudio.setInstrument(instrumentId);
    liveAudio.setInstrument(instrumentId);
    songAudio.setVolume(volume, muted);
    liveAudio.setVolume(volume, muted);
    songAudioRef.current = songAudio;
    liveAudioRef.current = liveAudio;
    setLiveAudioEngine(liveAudio);

    const engine = new VisualizerEngine();
    engineRef.current = engine;

    const midiCtrl = new WebMidiController({
      onNoteOn: (midi, vel) => handleUserNoteOn(midi, vel),
      onNoteOff: (midi) => handleUserNoteOff(midi),
      onSustainChange: (pressed) => liveAudio.setSustain(pressed),
      onDevicesChange: (devices) => setMidiDevices(devices),
      onSelectedDeviceChange: (id) => setSelectedDeviceId(id),
    });
    midiCtrlRef.current = midiCtrl;
    if (midiCtrl.isSupported()) {
      void midiCtrl.connect();
    }

    return () => {
      midiCtrl.dispose();
      songAudio.dispose();
      liveAudio.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    songAudioRef.current?.setVolume(volume, muted);
    liveAudioRef.current?.setVolume(volume, muted);
  }, [volume, muted]);

  useEffect(() => {
    songAudioRef.current?.setInstrument(instrumentId);
    liveAudioRef.current?.setInstrument(instrumentId);
  }, [instrumentId]);

  useEffect(() => {
    songAudioRef.current?.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    if (isDrillPracticeMode(practiceMode)) {
      cancelCountIn();
      setIsPlaying(false);
      isPlayingRef.current = false;
      songAudioRef.current?.stop();
      return;
    }
    if (isPlayingRef.current && !isWaitingRef.current) {
      syncAccompanimentPlayback(true, false, songTimeRef.current);
    }
  }, [practiceMode, teachingConfig.subMode, handMode, autoAccompaniment, syncAccompanimentPlayback, cancelCountIn]);

  // Keep canvas resized whenever non-sheet/non-drill waterfall canvas is mounted
  useEffect(() => {
    if (practiceMode === 'sheet' || isDrillPracticeMode(practiceMode)) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    let resizeRafId = 0;
    const syncCanvasSize = () => {
      resizeRafId = 0;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.floor(rect.width * dpr));
      const targetH = Math.max(200, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        requestPracticeRender();
      }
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
  }, [practiceMode]);

  // QWERTY Piano + Transport Shortcuts
  useEffect(() => {
    if (!qwertyEnabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (isDrillPracticeMode(practiceModeRef.current)) {
          drillSpaceActionRef.current?.();
        } else {
          togglePlayPause();
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key in QWERTY_KEY_OFFSETS) {
        e.preventDefault();
        const midi = 48 + qwertyOctaveOffset * 12 + QWERTY_KEY_OFFSETS[key];
        qwertyHeldMapRef.current.set(key, midi);
        handleUserNoteOn(midi, 0.85);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const heldMidi = qwertyHeldMapRef.current.get(key);
      if (heldMidi !== undefined) {
        qwertyHeldMapRef.current.delete(key);
        handleUserNoteOff(heldMidi);
      }
    };

    const onBlur = () => {
      if (qwertyHeldMapRef.current.size === 0) return;
      qwertyHeldMapRef.current.forEach((midi) => handleUserNoteOff(midi));
      qwertyHeldMapRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qwertyEnabled, qwertyOctaveOffset, handleUserNoteOn, handleUserNoteOff]);

  // Cross-view workspace shortcuts (Shift+F / F when QWERTY off -> toggle right panel, ? -> shortcuts help) & fullscreen sync
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
      } else if ((e.key === 'F' && e.shiftKey) || (!qwertyEnabled && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        setRightPanelCollapsed((v) => !v);
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('keydown', onGlobalKey);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onGlobalKey);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [qwertyEnabled]);

  const toggleFullscreen = useCallback(() => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  }, []);

  // Wake demand-driven practice render loop whenever visual or playback state changes
  useEffect(() => {
    requestPracticeRender();
  }, [
    isPlaying,
    isWaitingForKey,
    practiceMode,
    teachingConfig.subMode,
    config,
    activeParsedMidi,
    handMode,
    songTime,
    locale,
    requestPracticeRender,
  ]);

  // Main Animation & Practice Simulation RAF (sleeps at 0% CPU when paused/idle or in drill modes)
  useEffect(() => {
    let rafId = 0;
    let disposed = false;
    let lastPerf = performance.now();
    let lastUiTimeSyncPerf = 0;
    let lastSyncedWaitingIdx = -2;
    let lastSyncedStepsRef: PracticeStep[] | null = null;

    const syncWaitingMidisIfChanged = (idx: number, steps: PracticeStep[], force = false) => {
      if (!force && idx === lastSyncedWaitingIdx && steps === lastSyncedStepsRef) {
        return;
      }
      lastSyncedWaitingIdx = idx;
      lastSyncedStepsRef = steps;
      const step = steps[idx];
      setWaitingDisplayMidis(step ? step.targetDisplayMidis : []);
    };

    const shouldKeepRunning = (): boolean => {
      if (disposed) return false;
      const mode = practiceModeRef.current;
      if (isDrillPracticeMode(mode)) return false;
      if (isPlayingRef.current && !isWaitingRef.current) return true;
      if (needsRenderRef.current) return true;
      if (mode !== 'sheet') {
        if (userHeldCorrectMapRef.current.size > 0) return true;
        if (engineRef.current?.hasActiveAnimations()) return true;
      }
      return false;
    };

    const scheduleNextFrame = () => {
      if (rafId !== 0 || disposed) return;
      if (!shouldKeepRunning()) return;
      lastPerf = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    function tick(now: number) {
      rafId = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;

      const playing = isPlayingRef.current;
      const waiting = isWaitingRef.current;
      const mode = practiceModeRef.current;
      if (isDrillPracticeMode(mode)) {
        needsRenderRef.current = false;
        return;
      }
      const effectiveMode = mode === 'sheet' ? teachingSubModeRef.current : mode;
      const steps = stepsRef.current;
      const parsed = parsedMidiRef.current;
      const uiThrottleMs = mode === 'sheet' ? 50 : 75;

      if (playing && !waiting) {
        let nextTime = songTimeRef.current + dt * speedRef.current;

        // Practice Metronome synchronized to song BPM and time signature
        if (practiceMetronomeOnRef.current) {
          const beatsPerBar = Math.max(2, parsed.timeSignature?.[0] || 4);
          const beatSec = 60 / Math.max(30, parsed.bpm || 120);
          const beatIdx = Math.floor(nextTime / beatSec);
          if (beatIdx >= 0 && beatIdx !== lastMetroBeatIdxRef.current) {
            lastMetroBeatIdxRef.current = beatIdx;
            playPracticeClick(beatIdx % beatsPerBar === 0);
          }
        }

        // Check A-B Loop boundary (+ Progressive Auto-Tempo evaluation)
        if (
          abLoopEnabledRef.current &&
          loopARef.current !== null &&
          loopBRef.current !== null &&
          loopBRef.current > loopARef.current + 0.3 &&
          nextTime >= loopBRef.current
        ) {
          // Evaluate Progressive Auto-Tempo on clean passes
          if (autoTempoEnabledRef.current && speedRef.current < autoTempoTargetRef.current - 0.005) {
            const passHits = loopPassHitsRef.current;
            const passMistakes = loopPassMistakesRef.current;
            const passTotal = passHits + passMistakes;
            const passAcc = passTotal > 0 ? passHits / passTotal : 0;
            if (passHits >= 3 && passAcc >= 0.95) {
              const nextClean = autoTempoCleanPassesRef.current + 1;
              if (nextClean >= 2) {
                const nextSpd = Math.min(
                  autoTempoTargetRef.current,
                  Number((speedRef.current + 0.05).toFixed(2))
                );
                speedRef.current = nextSpd;
                setSpeed(nextSpd);
                autoTempoCleanPassesRef.current = 0;
                setAutoTempoCleanPasses(0);
                setFeedbackTone('good');
                setFeedbackMsg({
                  cn: `连续 2 遍高准确率！已自动提速至 ${Math.round(nextSpd * 100)}%`,
                  en: `2 clean passes in a row! Auto-tempo bumped to ${Math.round(nextSpd * 100)}%`,
                });
              } else {
                autoTempoCleanPassesRef.current = nextClean;
                setAutoTempoCleanPasses(nextClean);
                setFeedbackTone('good');
                setFeedbackMsg({
                  cn: `本遍过关 (1/2)！再来 1 遍稳过将自动提速 +5%`,
                  en: `Clean pass (1/2)! 1 more clean pass to bump speed +5%`,
                });
              }
            } else {
              autoTempoCleanPassesRef.current = 0;
              setAutoTempoCleanPasses(0);
            }
          }
          loopPassHitsRef.current = 0;
          loopPassMistakesRef.current = 0;

          nextTime = loopARef.current;
          songTimeRef.current = nextTime;
          setSongTime(nextTime);
          lastUiTimeSyncPerf = now;
          seekFlagRef.current = true;
          matchedInCurrentStepRef.current.clear();
          let loopIdx = 0;
          while (loopIdx < steps.length && steps[loopIdx].time < nextTime - 0.02) {
            loopIdx++;
          }
          nextStepIndexRef.current = loopIdx;
          setCompletedStepsCount(loopIdx);
          syncWaitingMidisIfChanged(loopIdx, steps, true);
          syncAccompanimentPlayback(true, false, nextTime);
        } else {
          // Wait Mode Trigger Check
          if (effectiveMode === 'wait') {
            const curStep = steps[nextStepIndexRef.current];
            if (curStep && nextTime >= curStep.time) {
              nextTime = curStep.time;
              songTimeRef.current = nextTime;
              setSongTime(nextTime);
              lastUiTimeSyncPerf = now;
              setIsWaitingForKey(true);
              isWaitingRef.current = true;
              syncWaitingMidisIfChanged(nextStepIndexRef.current, steps, true);
              setMatchedDisplayMidis(Array.from(matchedInCurrentStepRef.current));
              songAudioRef.current?.stop();
              setFeedbackTone('neutral');
              setFeedbackMsg({
                cn: `等待弹奏：${curStep.targetDisplayMidis.map(midiToNoteName).join(' · ')}`,
                en: `Waiting for: ${curStep.targetDisplayMidis.map(midiToNoteName).join(' · ')}`,
              });
            } else {
              songTimeRef.current = nextTime;
              if (now - lastUiTimeSyncPerf >= uiThrottleMs) {
                lastUiTimeSyncPerf = now;
                setSongTime(nextTime);
              }
            }
          } else {
            // Flow / Watch Mode advance step pointer smoothly
            let advanced = false;
            while (
              nextStepIndexRef.current < steps.length &&
              steps[nextStepIndexRef.current].time < nextTime - 0.3
            ) {
              nextStepIndexRef.current++;
              advanced = true;
            }
            if (advanced) {
              setCompletedStepsCount(nextStepIndexRef.current);
            }
            syncWaitingMidisIfChanged(nextStepIndexRef.current, steps);
            songTimeRef.current = nextTime;
            if (now - lastUiTimeSyncPerf >= uiThrottleMs) {
              lastUiTimeSyncPerf = now;
              setSongTime(nextTime);
            }
          }

          // Check Song End
          if (nextTime >= parsed.duration + 0.8) {
            setSongTime(nextTime);
            lastUiTimeSyncPerf = now;
            setIsPlaying(false);
            isPlayingRef.current = false;
            setIsCompleted(true);
            songAudioRef.current?.stop();
          } else {
            songAudioRef.current?.syncSongTime(nextTime);
          }
        }
      }

      // Render falling-particle canvas only when NOT in zero-particle 'sheet' or drill mode
      const canvas = canvasRef.current;
      if (mode !== 'sheet' && canvas) {
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx && engineRef.current && canvas.width > 0 && canvas.height > 0) {
          const isSeek = seekFlagRef.current;
          seekFlagRef.current = false;
          const curStep = steps[nextStepIndexRef.current];
          const overlay: PracticeRenderOverlay = {
            waitTargetMidis:
              effectiveMode === 'wait' && curStep
                ? curStep.targetDisplayMidis.map((dm) => dm - getVisualSemitoneShift(configRef.current))
                : [],
            matchedTargetMidis: Array.from(matchedInCurrentStepRef.current).map(
              (dm) => dm - getVisualSemitoneShift(configRef.current)
            ),
            userHeldMidis: new Map(
              Array.from(userHeldCorrectMapRef.current.entries()).map(([dm, ok]) => [
                dm - getVisualSemitoneShift(configRef.current),
                ok,
              ])
            ),
            activeHand: handModeRef.current,
            dimAccompanimentHand: effectiveMode !== 'watch' && handModeRef.current !== 'both',
          };

          engineRef.current.renderFrame(
            ctx,
            canvas.width,
            canvas.height,
            parsed,
            configRef.current,
            songTimeRef.current,
            playing && !waiting ? dt * speedRef.current : 0.016,
            isSeek,
            overlay
          );
          needsRenderRef.current = false;
        }
      } else {
        needsRenderRef.current = false;
      }

      if (shouldKeepRunning()) {
        rafId = requestAnimationFrame(tick);
      }
    }

    wakeLoopRef.current = scheduleNextFrame;
    scheduleNextFrame();
    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [syncAccompanimentPlayback]);

  const startPlaybackImmediately = () => {
    lastMetroBeatIdxRef.current = -1;
    setIsPlaying(true);
    isPlayingRef.current = true;
    setIsWaitingForKey(false);
    isWaitingRef.current = false;
    syncAccompanimentPlayback(true, false, songTimeRef.current);
  };

  const togglePlayPause = () => {
    if (countInRemaining !== null) {
      cancelCountIn();
      return;
    }
    if (isCompleted) {
      resetPracticeToTime(
        abLoopEnabled && loopA !== null ? loopA : 0,
        true
      );
      return;
    }
    if (isPlaying) {
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsWaitingForKey(false);
      isWaitingRef.current = false;
      songAudioRef.current?.stop();
    } else if (countInBars > 0 && !isDrillPracticeMode(practiceModeRef.current)) {
      const beatsPerBar = Math.max(2, activeParsedMidi.timeSignature?.[0] || 4);
      const totalBeats = beatsPerBar * countInBars;
      const effectiveBpm = Math.max(30, (activeParsedMidi.bpm || 120) * speedRef.current);
      const beatMs = Math.max(180, Math.round((60 / effectiveBpm) * 1000));
      let remaining = totalBeats;
      setCountInRemaining(remaining);
      playPracticeClick(true);
      let beatNum = 1;
      countInTimerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          cancelCountIn();
          startPlaybackImmediately();
        } else {
          setCountInRemaining(remaining);
          playPracticeClick(beatNum % beatsPerBar === 0);
          beatNum += 1;
        }
      }, beatMs);
    } else {
      startPlaybackImmediately();
    }
  };

  const handleSkipWaitingStep = () => {
    const steps = stepsRef.current;
    const nextIdx = nextStepIndexRef.current + 1;
    matchedInCurrentStepRef.current.clear();
    nextStepIndexRef.current = nextIdx;
    setCompletedStepsCount(nextIdx);
    setIsWaitingForKey(false);
    isWaitingRef.current = false;
    setMatchedDisplayMidis([]);

    const upcoming = steps[nextIdx];
    setWaitingDisplayMidis(upcoming ? upcoming.targetDisplayMidis : []);
    if (upcoming) {
      songTimeRef.current = Math.min(upcoming.time, songTimeRef.current + 0.05);
      setSongTime(songTimeRef.current);
      if (isPlayingRef.current) {
        syncAccompanimentPlayback(true, false, songTimeRef.current);
      }
    } else {
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsCompleted(true);
      songAudioRef.current?.stop();
    }
  };

  // Pointer play on practice piano canvas
  const hitTestPracticePointer = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return null;
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
    return engine.hitTestKeyboard(normX, normY, configRef.current, parsedMidiRef.current);
  };

  const handleMultiTouchDown = useCallback(
    (midi: number, pointerId = 0) => {
      const prev = pointerHeldMapRef.current.get(pointerId);
      if (prev !== undefined && prev !== midi) {
        handleUserNoteOff(prev);
      }
      pointerHeldMapRef.current.set(pointerId, midi);
      handleUserNoteOn(midi, 0.85);
    },
    [handleUserNoteOn, handleUserNoteOff]
  );

  const handleMultiTouchMove = useCallback(
    (midi: number | null, pointerId = 0) => {
      const prev = pointerHeldMapRef.current.get(pointerId);
      if (prev === undefined) return;
      if (midi !== prev) {
        handleUserNoteOff(prev);
        if (midi !== null) {
          pointerHeldMapRef.current.set(pointerId, midi);
          handleUserNoteOn(midi, 0.85);
        } else {
          pointerHeldMapRef.current.delete(pointerId);
        }
      }
    },
    [handleUserNoteOn, handleUserNoteOff]
  );

  const handleMultiTouchUp = useCallback(
    (pointerId = 0) => {
      const prev = pointerHeldMapRef.current.get(pointerId);
      if (prev !== undefined) {
        handleUserNoteOff(prev);
        pointerHeldMapRef.current.delete(pointerId);
      }
    },
    [handleUserNoteOff]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const midi = hitTestPracticePointer(e);
    if (midi !== null) {
      e.currentTarget.setPointerCapture(e.pointerId);
      handleMultiTouchDown(midi, e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerHeldMapRef.current.has(e.pointerId)) return;
    handleMultiTouchMove(hitTestPracticePointer(e), e.pointerId);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    handleMultiTouchUp(e.pointerId);
  };

  // Load local score / MIDI file directly into Practice
  const handleMidiFile = async (file: File) => {
    setUploadError(null);
    try {
      const { parsedMidi, midiBytes } = await parseMusicFile(file);
      setUploadedTrack({ name: file.name, bytes: midiBytes, parsed: parsedMidi });
      setSourceKey('uploaded');
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? { cn: err.message, en: err.message }
          : { cn: '无法解析该乐谱文件', en: 'Unable to parse this score file' }
      );
    }
  };

  const handleSwitchVisualPreset = (presetId: string) => {
    const preset = getPresetById(presetId, customPresets);
    setSelectedPresetId(preset.id);
    setConfig((prev) => ({
      ...structuredClone(preset.config),
      layoutMode:
        preset.config.layoutMode === 'teaching' ? 'waterfall' : preset.config.layoutMode,
      keyRangeMode: prev.keyRangeMode,
      customKeyCount: prev.customKeyCount,
      customKeyStartMidi: prev.customKeyStartMidi,
      keyboardHeightRatio: prev.keyboardHeightRatio,
      showKeyLabels: prev.showKeyLabels,
      keyLabelMode: prev.keyLabelMode,
      keyLabelScale: prev.keyLabelScale,
      midiOriginalKey: prev.midiOriginalKey,
      fingeringDisplayKey: prev.fingeringDisplayKey,
    }));
  };

  const handleSaveUploadedAsProject = async () => {
    if (!uploadedTrack || !onCreateProject) return;
    songAudioRef.current?.stop();
    setIsPlaying(false);
    const now = Date.now();
    const project: SavedProject = {
      id: `proj_practice_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: uploadedTrack.parsed.name || stripMusicFileExtension(uploadedTrack.name),
      presetId: selectedPresetId,
      midiSourceType: 'upload',
      midiFileName: uploadedTrack.name,
      midiBytes: uploadedTrack.bytes,
      parsedMidi: uploadedTrack.parsed,
      config: structuredClone(config),
      createdAt: now,
      updatedAt: now,
    };
    await onCreateProject(project);
  };

  const handleSyncVisualToProject = async () => {
    if (!activeProjectIfAny || !onUpdateProject) return;
    await onUpdateProject({
      ...activeProjectIfAny,
      presetId: selectedPresetId,
      config: structuredClone(config),
      updatedAt: Date.now(),
    });
    setProjectActionNotice({
      cn: '已同步视觉参数到当前作品',
      en: 'Visual settings synced to current project',
    });
    window.setTimeout(() => setProjectActionNotice(null), 2600);
  };

  const accuracyPct = useMemo(() => {
    const total = hitNotesCount + mistakeCount;
    if (total === 0) return 100;
    return Math.round((hitNotesCount / total) * 100);
  }, [hitNotesCount, mistakeCount]);

  const progressPct = useMemo(() => {
    if (practiceSteps.length === 0) return 0;
    return Math.min(100, Math.round((completedStepsCount / practiceSteps.length) * 100));
  }, [completedStepsCount, practiceSteps.length]);

  const activeDispInfo =
    KEY_SIGNATURE_OPTIONS[config.fingeringDisplayKey ?? 0] ?? KEY_SIGNATURE_OPTIONS[0];

  const activeTrackDisplayName = useMemo(() => {
    if (sourceKey.startsWith('demo:')) {
      const did = sourceKey.slice(5);
      const track = DEMO_MIDI_TRACKS.find((d) => d.id === did);
      if (track) return getDemoTrackDisplay(track, locale).title;
    }
    return activeParsedMidi.name;
  }, [sourceKey, activeParsedMidi.name, locale]);

  return (
    <div className="h-[100dvh] bg-[#08090D] text-zinc-100 flex flex-col overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_MUSIC_ACCEPT}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleMidiFile(f);
        }}
        className="hidden"
      />
      {!isFullscreen && !compactHeader && (
        <TopNavHeader
          currentView="practice"
          projectCount={projects.length}
          activeProject={activeProjectIfAny ?? initialProject}
          onNavigate={(view, options) => {
            songAudioRef.current?.stop();
            onNavigate(view, options);
          }}
          onReturnToProject={
            onOpenInEditor
              ? (proj) => {
                  songAudioRef.current?.stop();
                  onOpenInEditor(proj);
                }
              : undefined
          }
          rightSlot={
            isDrillPracticeMode(practiceMode) ? undefined : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileUp className="w-3.5 h-3.5" />
                {L('导入本地 MIDI', 'Import Local MIDI')}
              </button>
            )
          }
        />
      )}

      {/* Top-level 3-Pillar Practice Workspace Bar (Strictly Single-Row on Laptop) */}
      <div className="px-3 sm:px-4 py-1.5 bg-[#0B0D14] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 overflow-x-auto studio-scroll">
        <div className="flex items-center gap-2 shrink-0">
          {compactHeader && !isFullscreen && (
            <button
              type="button"
              onClick={() => setCompactHeader(false)}
              className="px-2 py-1 rounded-md border border-white/[0.1] bg-[#08090D] text-[11px] font-medium text-zinc-300 hover:text-white hover:border-white/20 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
              title={L('展开顶部全局导航栏', 'Show top navigation bar')}
            >
              <ChevronDown className="w-3.5 h-3.5 text-[#F2B705]" />
              <span>{L('导航', 'Nav')}</span>
            </button>
          )}

          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08] shrink-0">
            {(
              [
                {
                  id: 'song',
                  active: practiceMode === 'wait' || practiceMode === 'flow' || practiceMode === 'watch',
                  label: L('曲目跟弹', 'Songs'),
                  onClick: () => setPracticeMode(lastSongPracticeMode),
                },
                {
                  id: 'sheet',
                  active: practiceMode === 'sheet',
                  label: L('乐谱精学', 'Score'),
                  onClick: () => setPracticeMode('sheet'),
                },
                {
                  id: 'drill',
                  active: isDrillPracticeMode(practiceMode),
                  label: L('基本功特训', 'Skill Drills'),
                  onClick: () => setPracticeMode(lastDrillMode),
                },
              ] as const
            ).map((pillar) => (
              <button
                key={pillar.id}
                type="button"
                onClick={pillar.onClick}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  pillar.active
                    ? 'bg-[#F2B705] text-[#08090D]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {pillar.label}
              </button>
            ))}
          </div>

          {/* Contextual sub-mode quick switchers (compact labels prevent wrapping on 1280px laptops) */}
          {(practiceMode === 'wait' || practiceMode === 'flow' || practiceMode === 'watch') && (
            <div className="flex items-center gap-0.5 shrink-0">
              {(
                [
                  { id: 'wait', label: L('等待', 'Wait'), title: L('等待跟弹模式', 'Wait Mode') },
                  { id: 'flow', label: L('节奏', 'Rhythm'), title: L('节奏实战模式', 'Rhythm Mode') },
                  { id: 'watch', label: L('示范', 'Demo'), title: L('示范演示模式', 'Demo Mode') },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  title={sub.title}
                  onClick={() => {
                    setLastSongPracticeMode(sub.id);
                    setPracticeMode(sub.id);
                  }}
                  className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    practiceMode === sub.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {isDrillPracticeMode(practiceMode) && (
            <div className="flex items-center gap-0.5 shrink-0">
              {(
                [
                  {
                    id: 'intervals',
                    label: L('音程', 'Intervals'),
                    title: L('音程听辨与构音训练', 'Interval Ear & Build Drill'),
                  },
                  {
                    id: 'sight-reading',
                    label: L('视奏', 'Sight-Read'),
                    title: L('五线谱视奏训练', 'Staff Sight-Reading Drill'),
                  },
                  {
                    id: 'chords',
                    label: L('和弦', 'Chords'),
                    title: L('和弦弹奏与听辨训练', 'Chord Build & Ear Drill'),
                  },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  title={sub.title}
                  onClick={() => {
                    setLastDrillMode(sub.id);
                    setPracticeMode(sub.id);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    practiceMode === sub.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {practiceMode === 'sheet' && (
            <span className="text-[11px] text-zinc-400 hidden xl:inline whitespace-nowrap">
              {L('大谱表 + 双行简谱 + 和弦精学', 'Grand Staff + Jianpu + Chords')}
            </span>
          )}
        </div>

        {/* Right Compact Workspace Utilities */}
        <div className="flex items-center gap-1.5 text-xs shrink-0">
          <InstrumentSelector
            value={instrumentId}
            compact
            onChange={(nextId: InstrumentId) => {
              setInstrumentId(nextId);
              saveStoredInstrumentId(nextId);
              songAudioRef.current?.setInstrument(nextId);
              liveAudioRef.current?.setInstrument(nextId);
              if (!muted && !isPlaying) {
                liveAudioRef.current?.playPreviewNote(60, 0.72);
              }
            }}
          />

          {!isFullscreen && (
            <button
              type="button"
              onClick={() => setCompactHeader((v) => !v)}
              className={`flex items-center gap-1 px-2 h-7 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                compactHeader
                  ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
                  : 'border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
              title={
                compactHeader
                  ? L('恢复顶部全局导航栏', 'Show top navigation bar')
                  : L('专注顶栏：收起全局导航栏，释放更多垂直空间', 'Focus header: hide top nav to gain vertical space')
              }
              aria-label={compactHeader ? L('恢复顶部导航栏', 'Show top nav') : L('收起顶部导航栏', 'Hide top nav')}
            >
              {compactHeader ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{compactHeader ? L('展顶栏', 'Show Nav') : L('收顶栏', 'Focus')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsShortcutsOpen(true)}
            className="flex items-center justify-center w-7 h-7 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
            title={L('快捷键指南 (?)', 'Keyboard Shortcuts (?)')}
            aria-label={L('快捷键指南', 'Keyboard Shortcuts')}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={`flex items-center justify-center w-7 h-7 rounded-lg border transition-colors shrink-0 ${
              isFullscreen
                ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
                : 'border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
            title={
              isFullscreen
                ? L('退出沉浸全屏练琴', 'Exit fullscreen practice')
                : L('沉浸全屏练琴（隐藏顶栏释放舞台视野）', 'Fullscreen practice (hides top nav for larger stage)')
            }
            aria-label={isFullscreen ? L('退出全屏', 'Exit fullscreen') : L('沉浸全屏', 'Fullscreen')}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {/* Right Panel Collapse / Expand Toggle */}
          <button
            type="button"
            onClick={() => setRightPanelCollapsed((v) => !v)}
            className={`flex items-center justify-center w-7 h-7 rounded-lg border transition-colors shrink-0 ${
              rightPanelCollapsed
                ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
                : 'border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
            title={
              rightPanelCollapsed
                ? L('展开右侧操作面板 (Shift+F)', 'Expand right control panel (Shift+F)')
                : L('向右折叠操作面板 (Shift+F)', 'Collapse right control panel (Shift+F)')
            }
            aria-label={
              rightPanelCollapsed
                ? L('展开右侧操作面板', 'Expand right control panel')
                : L('向右折叠操作面板', 'Collapse right control panel')
            }
            aria-expanded={!rightPanelCollapsed}
          >
            {rightPanelCollapsed ? (
              <PanelRightOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelRightClose className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left: Practice Status HUD + Stage + Timeline */}
        <div
          className={`flex flex-col min-w-0 bg-[#05060A] ${
            rightPanelCollapsed
              ? 'flex-1 min-h-0'
              : 'h-[46vh] min-h-[260px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink'
          }`}
        >
          {practiceMode === 'chords' ? (
            <ChordDrillStage
              config={config}
              chordConfig={chordConfig}
              onUpdateChordConfig={setChordConfig}
              liveAudioEngine={liveAudioEngine}
              userHeldMidisMap={userHeldSnapshotMap}
              userHeldMidisList={userHeldList}
              drillInputHandlerRef={drillInputHandlerRef}
              drillSpaceActionRef={drillSpaceActionRef}
              onKeyboardPointerDown={handleMultiTouchDown}
              onKeyboardPointerMove={handleMultiTouchMove}
              onKeyboardPointerUp={handleMultiTouchUp}
              onChangeKeyboardHeight={(ratio) =>
                setConfig((prev) => ({
                  ...prev,
                  keyboardHeightRatio: ratio,
                }))
              }
            />
          ) : practiceMode === 'intervals' || practiceMode === 'sight-reading' ? (
            <DrillPracticeStage
              mode={practiceMode}
              config={config}
              intervalConfig={intervalConfig}
              sightConfig={sightConfig}
              onUpdateIntervalConfig={setIntervalConfig}
              onUpdateSightConfig={setSightConfig}
              liveAudioEngine={liveAudioEngine}
              userHeldMidisMap={userHeldSnapshotMap}
              userHeldMidisList={userHeldList}
              drillInputHandlerRef={drillInputHandlerRef}
              drillSpaceActionRef={drillSpaceActionRef}
              onKeyboardPointerDown={handleMultiTouchDown}
              onKeyboardPointerMove={handleMultiTouchMove}
              onKeyboardPointerUp={handleMultiTouchUp}
              onChangeKeyboardHeight={(ratio) =>
                setConfig((prev) => ({
                  ...prev,
                  keyboardHeightRatio: ratio,
                }))
              }
            />
          ) : (
            <>
              {/* Practice Score & Target Prompt Strip */}
              <div className="px-4 py-2.5 bg-[#0E1017] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`text-xs font-medium truncate max-w-[360px] ${
                      feedbackTone === 'good'
                        ? 'text-emerald-400'
                        : feedbackTone === 'warn'
                        ? 'text-rose-400'
                        : 'text-zinc-200'
                    }`}
                  >
                    {L(feedbackMsg.cn, feedbackMsg.en)}
                  </div>

                  {(practiceMode === 'wait' ||
                    (practiceMode === 'sheet' && teachingConfig.subMode === 'wait')) &&
                    waitingDisplayMidis.length > 0 && (
                    <div className="flex items-center gap-1.5 font-mono text-xs">
                      {waitingDisplayMidis.map((dm) => {
                        const rawGuess = dm - visualShift;
                        const label = getKeyLabelText(rawGuess, dm, config);
                        const matched = matchedDisplayMidis.includes(dm);
                        return (
                          <span
                            key={dm}
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              matched
                                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                                : 'bg-[#F2B705]/15 border-[#F2B705]/60 text-[#F2B705]'
                            }`}
                          >
                            {midiToNoteName(dm)}
                            {(config.keyLabelMode ?? 'fixed') === 'jianpu' ? ` (${label})` : ''}
                          </span>
                        );
                      })}
                      {isWaitingForKey && (
                        <button
                          type="button"
                          onClick={handleSkipWaitingStep}
                          className="ml-1 px-2 py-0.5 rounded text-[11px] text-zinc-300 hover:text-white border border-white/[0.12] hover:bg-white/[0.06] flex items-center gap-1"
                          title={L('跳过当前音符继续', 'Skip current note')}
                        >
                          <SkipForward className="w-3 h-3" />
                          {L('跳过', 'Skip')}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Tabular Real-Time Metrics */}
                <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                  <div className="text-zinc-400">
                    {L('进度', 'Progress')} <span className="text-white font-semibold">{progressPct}%</span>
                  </div>
                  <div className="text-zinc-400">
                    {L('准确率', 'Accuracy')}{' '}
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
                  <div className="text-zinc-400">
                    {L('连击', 'Streak')} <span className="text-[#F2B705] font-semibold">{streak}</span>
                    <span className="text-zinc-500">
                      {' '}
                      ({L(`最高 ${bestStreak}`, `Best ${bestStreak}`)})
                    </span>
                  </div>
                </div>
              </div>

              {/* Interactive Practice Stage (Zero-particle Teaching Mode OR Falling-Notes Canvas) */}
              <div
                className="flex-1 relative min-h-[340px] sm:min-h-[420px] lg:min-h-0 select-none flex flex-col"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleMidiFile(f);
                }}
              >
                {practiceMode === 'sheet' ? (
                  <TeachingScoreStage
                    parsedMidi={activeParsedMidi}
                    config={config}
                    teachingConfig={teachingConfig}
                    songTime={songTime}
                    handMode={handMode}
                    waitingDisplayMidis={teachingConfig.subMode === 'wait' ? waitingDisplayMidis : []}
                    matchedDisplayMidis={teachingConfig.subMode === 'wait' ? matchedDisplayMidis : []}
                    userHeldMidisMap={userHeldSnapshotMap}
                    userHeldMidisList={userHeldList}
                    onSeekTime={(t) => resetPracticeToTime(t, isPlaying)}
                    onUpdateTeachingConfig={setTeachingConfig}
                    onResetTeachingLayout={() => setTeachingConfig(structuredClone(DEFAULT_TEACHING_CONFIG))}
                    onKeyboardPointerDown={handleMultiTouchDown}
                    onKeyboardPointerMove={handleMultiTouchMove}
                    onKeyboardPointerUp={handleMultiTouchUp}
                    onChangeKeyboardHeight={(ratio) =>
                      setConfig((prev) => ({
                        ...prev,
                        keyboardHeightRatio: ratio,
                      }))
                    }
                  />
                ) : (
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    className="block w-full h-full cursor-pointer touch-none"
                    aria-label={L('MIDI 练习与跟弹画布', 'MIDI Practice & Follow-Along Canvas')}
                  />
                )}

                {practiceMode !== 'sheet' && (
                  <>
                    <div className="absolute top-3 right-3 z-30">
                      <StageTeachingToolbar
                        config={config}
                        editingHandles={editingWidgetHandles}
                        onToggleEditingHandles={() => setEditingWidgetHandles((v) => !v)}
                        onToggleTeachingMode={() => setPracticeMode('sheet')}
                        onToggleWidget={handleToggleTeachingWidget}
                        onResetWidgets={handleResetTeachingWidgets}
                      />
                    </div>

                    <TeachingWidgetHandles
                      config={config}
                      editingEnabled={editingWidgetHandles}
                      onChangeWidgets={handleUpdateTeachingWidgets}
                      onChangeKeyboardHeight={(ratio) =>
                        setConfig((prev) => ({
                          ...prev,
                          keyboardHeightRatio: ratio,
                        }))
                      }
                    />
                  </>
                )}

                {dragOver && (
                  <div className="absolute inset-0 bg-[#08090D]/80 border-2 border-dashed border-[#F2B705] flex flex-col items-center justify-center gap-1 text-sm font-medium text-[#F2B705] pointer-events-none px-4 text-center">
                    <span>
                      {L(
                        '松开即可载入本地乐谱文件进行练习',
                        'Drop a local score file to start practicing'
                      )}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      .mid · .musicxml · .mxl · .mscz · .gp · .abc
                    </span>
                  </div>
                )}

                {uploadError && (
                  <div className="absolute top-3 left-3 px-3.5 py-2 rounded-lg bg-rose-950/90 border border-rose-500/40 text-xs text-rose-200">
                    {L(uploadError.cn, uploadError.en)}
                  </div>
                )}

                {countInRemaining !== null && (
                  <div className="absolute inset-0 z-40 bg-black/55 backdrop-blur-[2px] flex items-center justify-center pointer-events-none">
                    <div className="px-8 py-6 rounded-2xl bg-[#0B0D14]/95 border border-[#F2B705]/60 shadow-2xl text-center">
                      <div className="text-xs font-semibold uppercase tracking-widest text-[#F2B705]">
                        {L('预备拍 · 准备开弹', 'Count-In · Get Ready')}
                      </div>
                      <div className="mt-1 text-6xl font-mono font-black text-white tabular-nums">
                        {countInRemaining}
                      </div>
                    </div>
                  </div>
                )}

                {/* Completion Summary Overlay */}
                {isCompleted && (
              <div className="absolute inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="w-full max-w-md rounded-2xl bg-[#11131B] border border-white/10 p-6 space-y-5 shadow-2xl">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#F2B705]/15 border border-[#F2B705]/40 flex items-center justify-center">
                      <Award className="w-5 h-5 text-[#F2B705]" />
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-semibold text-white">
                        {L('本轮练习完成', 'Practice Session Complete')}
                      </h3>
                      <p className="text-xs text-zinc-400">{activeTrackDisplayName}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                      <div className="text-lg font-mono font-bold text-emerald-400">
                        {accuracyPct}%
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {L('音符准确率', 'Accuracy')}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                      <div className="text-lg font-mono font-bold text-[#F2B705]">
                        {bestStreak}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {L('最高连击', 'Best Streak')}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                      <div className="text-lg font-mono font-bold text-white">
                        {mistakeCount}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {L('误触次数', 'Mistakes')}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setHitNotesCount(0);
                        setMistakeCount(0);
                        setStreak(0);
                        resetPracticeToTime(0, true);
                      }}
                      className="flex-1 py-2.5 px-4 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors whitespace-nowrap"
                    >
                      {L('再练一遍', 'Practice Again')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSpeed((s) => Math.min(1.5, Number((s + 0.1).toFixed(2))));
                        setHitNotesCount(0);
                        setMistakeCount(0);
                        setStreak(0);
                        resetPracticeToTime(0, true);
                      }}
                      className="py-2.5 px-3.5 rounded-lg text-xs font-medium border border-white/[0.12] text-zinc-200 hover:text-white hover:bg-white/[0.05] whitespace-nowrap"
                    >
                      {L('提速 +10%', 'Speed +10%')}
                    </button>
                    {activeProjectIfAny && onOpenInEditor && (
                      <button
                        type="button"
                        onClick={() => {
                          songAudioRef.current?.stop();
                          onOpenInEditor(activeProjectIfAny);
                        }}
                        className="w-full py-2 rounded-lg text-xs text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.04]"
                      >
                        {L('打开可视化工作室调参 / 导出视频', 'Open in Studio to Tune / Export Video')}
                      </button>
                    )}
                  </div>
                </div>
                </div>
              )}
            </div>

            {/* Bottom Practice Transport + A-B Loop Bar */}
            <div className="px-4 py-3 bg-[#0E1017] border-t border-white/[0.08] space-y-2.5 shrink-0">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="w-9 h-9 rounded-lg bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] flex items-center justify-center transition-colors shrink-0"
                  aria-label={isPlaying ? L('暂停练习', 'Pause Practice') : L('开始练习', 'Start Practice')}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5 fill-current" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleRestartPractice}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                  title={L('从头重练', 'Restart from Beginning')}
                  aria-label={L('从头重练', 'Restart from Beginning')}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <span className="text-xs font-mono text-zinc-300 w-24 shrink-0">
                  {formatSec(songTime)} / {formatSec(activeParsedMidi.duration)}
                </span>

                {/* Scrubbing Bar with A-B Loop Highlight & Per-Bar Mistake Heatmap */}
                <div className="flex-1 relative flex items-center">
                  {loopA !== null && loopB !== null && loopB > loopA && (
                    <div
                      className="absolute h-2 rounded bg-[#F2B705]/30 pointer-events-none"
                      style={{
                        left: `${(loopA / Math.max(1, activeParsedMidi.duration)) * 100}%`,
                        width: `${((loopB - loopA) / Math.max(1, activeParsedMidi.duration)) * 100}%`,
                      }}
                    />
                  )}
                  {/* Mistake Heatmap markers aligned to tempoMap measure boundaries */}
                  {Object.entries(barMistakes).map(([barStr, count]) => {
                    const barIdx = Number(barStr);
                    const totalDur = Math.max(1, activeParsedMidi.duration);
                    const barStart = barBoundaries[barIdx] ?? 0;
                    const barEnd =
                      barBoundaries[barIdx + 1] ?? Math.min(totalDur, barStart + 2);
                    const leftPct = Math.min(99, (barStart / totalDur) * 100);
                    const widthPct = Math.max(
                      1.2,
                      Math.min(100 - leftPct, ((barEnd - barStart) / totalDur) * 100)
                    );
                    const isHot = count >= 3;
                    return (
                      <button
                        key={barIdx}
                        type="button"
                        onClick={() => handleFocusWeakBar(barIdx)}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute -top-2 h-2 rounded-sm z-20 transition-transform hover:scale-y-150 ${
                          isHot ? 'bg-rose-500/90' : 'bg-amber-400/80'
                        }`}
                        title={L(
                          `第 ${barIdx + 1} 小节 · 错音 ${count} 次（点击一键 A-B 循环）`,
                          `Bar ${barIdx + 1} · ${count} mistakes (click to A-B loop)`
                        )}
                        aria-label={L(`循环薄弱第 ${barIdx + 1} 小节`, `Loop weak bar ${barIdx + 1}`)}
                      />
                    );
                  })}
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, activeParsedMidi.duration)}
                    step={0.05}
                    value={Math.min(songTime, activeParsedMidi.duration)}
                    onChange={(e) => {
                      const t = parseFloat(e.target.value);
                      resetPracticeToTime(t, isPlaying);
                    }}
                    className="studio-slider w-full relative z-10"
                    aria-label={L('练习曲目进度条', 'Practice Track Progress')}
                  />
                </div>

                {/* Quick Speed Selector */}
                <div className="hidden sm:flex items-center gap-1 shrink-0">
                  {[0.5, 0.75, 1.0, 1.25].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSpeed(s)}
                      className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                        Math.abs(speed - s) < 0.02
                          ? 'bg-[#F2B705]/20 text-[#F2B705]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setMuted(!muted)}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
                  aria-label={muted ? L('取消静音', 'Unmute') : L('静音', 'Mute')}
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </>
          )}
        </div>

        {/* Docked Right-Edge Collapse / Expand Pull Tab (Desktop) */}
        <button
          type="button"
          onClick={() => setRightPanelCollapsed((v) => !v)}
          className={`hidden lg:flex items-center justify-center absolute top-1/2 -translate-y-1/2 z-30 h-14 rounded-l-xl border border-r-0 backdrop-blur-md shadow-lg transition-[right,background-color,border-color,color,width] duration-300 ease-out group ${
            rightPanelCollapsed
              ? 'right-0 w-7 bg-[#11131B]/95 border-[#F2B705]/40 text-[#F2B705] hover:bg-[#F2B705]/15 hover:border-[#F2B705]'
              : 'lg:right-[304px] 2xl:right-[344px] w-5 bg-[#0E1017]/95 border-white/[0.12] text-zinc-400 hover:w-6 hover:text-[#F2B705] hover:border-[#F2B705]/50 hover:bg-[#141722]'
          }`}
          title={
            rightPanelCollapsed
              ? L('展开右侧操作面板', 'Expand right control panel')
              : L('向右折叠操作面板', 'Collapse right control panel')
          }
          aria-label={
            rightPanelCollapsed
              ? L('展开右侧操作面板', 'Expand right control panel')
              : L('向右折叠操作面板', 'Collapse right control panel')
          }
          aria-expanded={!rightPanelCollapsed}
        >
          {rightPanelCollapsed ? (
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          )}
        </button>

        {/* Mobile Floating Drawer Trigger when Collapsed */}
        {rightPanelCollapsed && (
          <button
            type="button"
            onClick={() => setRightPanelCollapsed(false)}
            className="lg:hidden fixed bottom-4 right-4 z-30 flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#11131B]/95 border border-[#F2B705]/50 text-[#F2B705] text-xs font-semibold shadow-2xl backdrop-blur-md"
            aria-label={L('展开练琴控制面板', 'Open practice controls')}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{L('练琴设置', 'Controls')}</span>
          </button>
        )}

        {/* Right Panel: Practice Control Dock (304px on laptops, 344px on wide desktops; hides song-only Loop tab in drills) */}
        <div
          className={`transition-[width] duration-300 ease-out ${
            rightPanelCollapsed
              ? 'hidden lg:block lg:w-0 lg:shrink-0 overflow-hidden'
              : 'flex-1 min-h-0 w-full lg:flex-none lg:shrink-0 lg:w-[304px] 2xl:w-[344px] lg:h-full overflow-hidden lg:overflow-visible'
          }`}
        >
        <aside
          aria-hidden={rightPanelCollapsed}
          className={`w-full lg:w-[304px] 2xl:w-[344px] h-full bg-[#0E1017] border-t lg:border-t-0 lg:border-l border-white/[0.08] flex flex-col transition-[transform,opacity] duration-300 ease-out ${
            rightPanelCollapsed
              ? 'lg:translate-x-full lg:opacity-0 lg:pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          {/* Context-aware Practice Tabs (2 tabs in Skill Drills, 3 tabs in Song/Score) */}
          <div
            className={`grid border-b border-white/[0.08] shrink-0 ${
              isDrillPracticeMode(practiceMode) ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            {(isDrillPracticeMode(practiceMode)
              ? ([
                  { id: 'mode', cn: '训练设置', en: 'Drill Settings', icon: Target },
                  { id: 'device', cn: '设备与视觉', en: 'Device & Visual', icon: Sliders },
                ] as const)
              : ([
                  { id: 'mode', cn: '练琴与模式', en: 'Modes', icon: Target },
                  { id: 'loop', cn: '节拍与循环', en: 'Tempo & Loop', icon: Repeat },
                  { id: 'device', cn: '设备与视觉', en: 'Device & Visual', icon: Sliders },
                ] as const)
            ).map((tab) => {
              const Icon = tab.icon;
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  className={`py-2.5 flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                    active
                      ? 'text-[#F2B705] border-[#F2B705] bg-white/[0.03]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{L(tab.cn, tab.en)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-4">
            {/* TAB 1: Track + Practice Mode + Mode Settings */}
            {rightTab === 'mode' && (
              <>
                {!isDrillPracticeMode(practiceMode) && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="practice-song-select" className="text-xs font-semibold text-zinc-200">
                        {L('选择练习曲目', 'Select Practice Track')}
                      </label>
                      <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                        {activeParsedMidi.bpm} BPM ·{' '}
                        {L(`${practiceSteps.length} 步`, `${practiceSteps.length} steps`)}
                      </span>
                    </div>
                    <select
                      id="practice-song-select"
                      value={sourceKey}
                      onChange={(e) => setSourceKey(e.target.value)}
                      className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#F2B705]"
                    >
                      {uploadedTrack && (
                        <option value="uploaded">
                          {L(`本地导入：${uploadedTrack.name}`, `Local Import: ${uploadedTrack.name}`)}
                        </option>
                      )}
                      {projects.length > 0 && (
                        <optgroup label={L('我的本地作品', 'My Saved Projects')}>
                          {projects.map((p) => (
                            <option key={p.id} value={`proj:${p.id}`}>
                              {p.name} ({p.parsedMidi.bpm} BPM)
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label={L('内置经典练习曲库', 'Built-in Classic Library')}>
                        {DEMO_MIDI_TRACKS.map((d) => {
                          const disp = getDemoTrackDisplay(d, locale);
                          return (
                            <option key={d.id} value={`demo:${d.id}`}>
                              {disp.title} ({d.bpm} BPM)
                            </option>
                          );
                        })}
                      </optgroup>
                    </select>

                    {sourceKey === 'uploaded' && uploadedTrack && onCreateProject && (
                      <button
                        type="button"
                        onClick={() => void handleSaveUploadedAsProject()}
                        className="w-full py-2 px-3 rounded-lg bg-[#F2B705]/15 hover:bg-[#F2B705]/25 border border-[#F2B705]/50 text-xs font-semibold text-[#F2B705] flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        {L(
                          '存为我的作品（持久化 & 前往导出视频）',
                          'Save as Project (Persist & Export Video)'
                        )}
                      </button>
                    )}

                    {/* Synced Studio Track & Hand Split Filter */}
                    {(rawTrackInfos.length > 1 ||
                      (effectiveTrackFilter.hiddenTracks?.length ?? 0) > 0 ||
                      Object.keys(effectiveTrackFilter.trackHandOverrides ?? {}).length > 0 ||
                      typeof effectiveTrackFilter.handSplitMidi === 'number') && (
                      <div className="rounded-lg bg-[#08090D] border border-white/[0.08] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setIsTrackFilterOpen((prev) => !prev)}
                          className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[11px] font-medium text-zinc-200 truncate">
                              {L('音轨与左右手映射', 'Tracks & Hand Mapping')}
                            </span>
                            {(() => {
                              const mutedCount = effectiveTrackFilter.hiddenTracks?.length ?? 0;
                              const overrideCount = Object.keys(
                                effectiveTrackFilter.trackHandOverrides ?? {}
                              ).length;
                              const hasSplit = typeof effectiveTrackFilter.handSplitMidi === 'number';
                              if (mutedCount > 0 || overrideCount > 0 || hasSplit) {
                                return (
                                  <span className="px-1.5 py-0.5 rounded bg-[#F2B705]/15 border border-[#F2B705]/35 text-[9px] font-semibold text-[#F2B705] shrink-0">
                                    {mutedCount > 0
                                      ? L(`已屏蔽 ${mutedCount} 轨`, `${mutedCount} muted`)
                                      : L('已同步工作室', 'Studio synced')}
                                  </span>
                                );
                              }
                              return (
                                <span className="text-[10px] text-zinc-500 shrink-0">
                                  {L(`${rawTrackInfos.length} 轨`, `${rawTrackInfos.length} tracks`)}
                                </span>
                              );
                            })()}
                          </div>
                          {isTrackFilterOpen ? (
                            <ChevronUp className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          )}
                        </button>

                        {isTrackFilterOpen && (
                          <div className="px-2.5 pb-2.5 pt-1 border-t border-white/[0.06] space-y-2">
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span>
                                {activeProjectIfAny
                                  ? L('修改会自动同步回工作室工程', 'Changes sync back to Studio project')
                                  : L('屏蔽非钢琴轨或修正左右手', 'Mute non-piano tracks or remap hands')}
                              </span>
                              {((effectiveTrackFilter.hiddenTracks?.length ?? 0) > 0 ||
                                Object.keys(effectiveTrackFilter.trackHandOverrides ?? {}).length > 0 ||
                                typeof effectiveTrackFilter.handSplitMidi === 'number') && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateTrackFilter({
                                      hiddenTracks: [],
                                      trackHandOverrides: {},
                                      handSplitMidi: undefined,
                                    })
                                  }
                                  className="text-[#F2B705] hover:underline shrink-0 ml-2"
                                >
                                  {L('恢复默认', 'Reset')}
                                </button>
                              )}
                            </div>

                            <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                              {rawTrackInfos.map((tr) => {
                                const isMuted = effectiveTrackFilter.hiddenTracks?.includes(tr.track) ?? false;
                                const handOverride = effectiveTrackFilter.trackHandOverrides?.[tr.track];
                                const activeHand = handOverride ?? tr.defaultHand;
                                return (
                                  <div
                                    key={tr.track}
                                    className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md border text-[11px] ${
                                      isMuted
                                        ? 'bg-white/[0.02] border-white/[0.04] opacity-55'
                                        : 'bg-white/[0.04] border-white/[0.08]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const curr = effectiveTrackFilter.hiddenTracks ?? [];
                                        const next = isMuted
                                          ? curr.filter((id) => id !== tr.track)
                                          : [...curr, tr.track];
                                        updateTrackFilter({ hiddenTracks: next });
                                      }}
                                      className="p-1 rounded hover:bg-white/10 text-zinc-300 shrink-0"
                                      title={isMuted ? L('取消静音', 'Unmute track') : L('静音/屏蔽该轨', 'Mute track')}
                                    >
                                      {isMuted ? (
                                        <EyeOff className="w-3.5 h-3.5 text-zinc-500" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5 text-[#F2B705]" />
                                      )}
                                    </button>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-zinc-200 font-medium">{tr.name}</div>
                                      <div className="text-[9px] text-zinc-500">
                                        {tr.noteCount} {L('音符', 'notes')}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {(['left', 'right'] as const).map((h) => (
                                        <button
                                          key={h}
                                          type="button"
                                          onClick={() => {
                                            const curr = { ...(effectiveTrackFilter.trackHandOverrides ?? {}) };
                                            if (curr[tr.track] === h) {
                                              delete curr[tr.track];
                                            } else {
                                              curr[tr.track] = h;
                                            }
                                            updateTrackFilter({ trackHandOverrides: curr });
                                          }}
                                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                            activeHand === h
                                              ? h === 'left'
                                                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                                                : 'bg-[#F2B705]/20 border-[#F2B705]/50 text-[#F2B705]'
                                              : 'bg-transparent border-white/10 text-zinc-500 hover:text-zinc-300'
                                          }`}
                                          title={h === 'left' ? L('指定左手', 'Assign Left') : L('指定右手', 'Assign Right')}
                                        >
                                          {h === 'left' ? 'L' : 'R'}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                              <span className="text-[10px] text-zinc-400">
                                {L('左右手分界点', 'Split Point')}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="range"
                                  min={48}
                                  max={72}
                                  step={1}
                                  value={effectiveTrackFilter.handSplitMidi ?? 60}
                                  onChange={(e) =>
                                    updateTrackFilter({ handSplitMidi: Number(e.target.value) })
                                  }
                                  className="w-24 accent-[#F2B705]"
                                />
                                <span className="text-[10px] font-mono text-zinc-200 w-7 text-right">
                                  {midiToNoteLabel(effectiveTrackFilter.handSplitMidi ?? 60)}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {activeProjectIfAny && onOpenInEditor && (
                      <button
                        type="button"
                        onClick={() => {
                          songAudioRef.current?.stop();
                          onOpenInEditor(activeProjectIfAny);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-[#08090D] border border-white/[0.1] hover:border-white/25 text-xs font-medium text-zinc-200 hover:text-white flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#F2B705]" />
                        {L('在可视化工作室打开调参 / 导出 MP4', 'Open in Studio to Tune / Export MP4')}
                      </button>
                    )}
                  </div>
                )}

                {/* Practice Mode Picker */}
                <div className="space-y-3">
                  <div>
                    <span className="block text-xs font-semibold text-zinc-200 mb-2">
                      {L('曲目实战练习', 'Song Practice')}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'wait', cn: '等待跟弹', en: 'Wait Mode', subCn: '按对才走', subEn: 'Waits for right key' },
                          { id: 'flow', cn: '节奏实战', en: 'Rhythm Flow', subCn: '实时计分', subEn: 'Live timing score' },
                          { id: 'watch', cn: '示范演示', en: 'Demo Watch', subCn: '自动播放', subEn: 'Auto playback' },
                          { id: 'sheet', cn: '乐谱教学', en: 'Score Teaching', subCn: '五线谱 / 简谱', subEn: 'Staff & Jianpu' },
                        ] as { id: PracticeModeType; cn: string; en: string; subCn: string; subEn: string }[]
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPracticeMode(m.id)}
                          className={`p-2.5 rounded-lg border text-left transition-colors ${
                            practiceMode === m.id
                              ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                              : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                          }`}
                        >
                          <div className="text-xs font-semibold">{L(m.cn, m.en)}</div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">{L(m.subCn, m.subEn)}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-zinc-200 mb-2">
                      {L('专项基本功训练', 'Fundamentals Drills')}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'intervals', cn: '音程训练', en: 'Interval Drill', subCn: '听音/构音/选名', subEn: 'Ear / Build / Quiz' },
                          { id: 'sight-reading', cn: '五线谱视奏', en: 'Sight-Reading', subCn: '闪卡/乐句/节拍', subEn: 'Flash / Phrase / Tempo' },
                          { id: 'chords', cn: '和弦特训', en: 'Chord Drill', subCn: '看谱构和弦 / 听辨性质', subEn: 'Build / Ear Quiz' },
                        ] as { id: PracticeModeType; cn: string; en: string; subCn: string; subEn: string }[]
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            if (m.id === 'intervals' || m.id === 'sight-reading' || m.id === 'chords') {
                              setLastDrillMode(m.id);
                            }
                            setPracticeMode(m.id);
                          }}
                          className={`p-2.5 rounded-lg border text-left transition-colors ${
                            practiceMode === m.id
                              ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                              : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                          }`}
                        >
                          <div className="text-xs font-semibold">{L(m.cn, m.en)}</div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">{L(m.subCn, m.subEn)}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Chord Drill Settings */}
                {practiceMode === 'chords' && (
                  <div className="space-y-3.5 pt-3 border-t border-white/[0.08]">
                    <span className="block text-xs font-semibold text-[#F2B705]">
                      {L('和弦特训设置', 'Chord Drill Settings')}
                    </span>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('训练模式', 'Sub-Mode')}
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'read-play', cn: '看和弦弹奏', en: 'Build & Play' },
                            { id: 'ear-choice', cn: '听和弦辨性质', en: 'Ear Quiz' },
                          ] as { id: ChordDrillSubMode; cn: string; en: string }[]
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              setChordConfig((prev) => ({ ...prev, subMode: item.id }))
                            }
                            className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                              chordConfig.subMode === item.id
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {L(item.cn, item.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('和弦难度分级', 'Chord Difficulty Tier')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'triads', cn: '三和弦', en: 'Triads' },
                            { id: 'sevenths', cn: '七和弦', en: '7th Chords' },
                            { id: 'all', cn: '全部混合', en: 'All' },
                          ] as { id: ChordDrillTier; cn: string; en: string }[]
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              setChordConfig((prev) => ({ ...prev, tier: item.id }))
                            }
                            className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                              chordConfig.tier === item.id
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {L(item.cn, item.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {chordConfig.subMode === 'read-play' && (
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs text-zinc-300">
                          {L('加入第 1 / 2 转位（斜杠和弦）', 'Include 1st / 2nd Inversions')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setChordConfig((prev) => ({ ...prev, inversions: !prev.inversions }))
                          }
                          className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                            chordConfig.inversions ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                          aria-pressed={chordConfig.inversions}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              chordConfig.inversions ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-zinc-300">
                        {L('常驻显示琴键高亮提示', 'Always Highlight Target Keys')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setChordConfig((prev) => ({
                            ...prev,
                            showKeyboardHint: !prev.showKeyboardHint,
                          }))
                        }
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                          chordConfig.showKeyboardHint ? 'bg-[#F2B705]' : 'bg-zinc-700'
                        }`}
                        aria-pressed={chordConfig.showKeyboardHint}
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white transition-transform ${
                            chordConfig.showKeyboardHint ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                )}

                {/* Sheet Teaching Settings */}
                {practiceMode === 'sheet' && (
                  <div className="space-y-3.5 pt-3 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F2B705]">
                        {L('乐谱教学模式设置', 'Score Teaching Settings')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTeachingConfig(structuredClone(DEFAULT_TEACHING_CONFIG))
                        }
                        className="text-[11px] text-zinc-400 hover:text-white"
                      >
                        {L('重置版块', 'Reset Layout')}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('五线谱显示声部', 'Staff Clef Mode')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'grand', cn: '大谱表', en: 'Grand' },
                            { id: 'treble', cn: '高音谱', en: 'Treble' },
                            { id: 'bass', cn: '低音谱', en: 'Bass' },
                          ] as { id: TeachingStaffClefMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setTeachingConfig((prev) => ({ ...prev, staffClefs: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              teachingConfig.staffClefs === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('简谱每次显示', 'Jianpu Bars/Page')}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {([2, 4, 8] as const).map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() =>
                                setTeachingConfig((prev) => ({ ...prev, taiwanBarCount: cnt }))
                              }
                              className={`py-1.5 rounded-lg border text-xs font-mono ${
                                teachingConfig.taiwanBarCount === cnt
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {L(`${cnt}小节`, `${cnt}B`)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('和弦识别密度', 'Chord Granularity')}
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'bar', cn: '每小节', en: 'Per Bar' },
                              { id: 'half-bar', cn: '半小节', en: 'Half Bar' },
                            ] as const
                          ).map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() =>
                                setTeachingConfig((prev) => ({ ...prev, chordGranularity: g.id }))
                              }
                              className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                                teachingConfig.chordGranularity === g.id
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {L(g.cn, g.en)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] text-zinc-400 mb-1">
                        {L('简谱排版模式', 'Jianpu Layout')}
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'grand', cn: '双手双行（旋律+低音）', en: 'Two-Line (Melody + Bass)' },
                            { id: 'melody', cn: '单行主旋律', en: 'Single Melody' },
                          ] as { id: TeachingTaiwanVoice; cn: string; en: string }[]
                        ).map((v) => {
                          const isSelected =
                            v.id === 'grand'
                              ? teachingConfig.taiwanVoice === 'grand' ||
                                teachingConfig.taiwanVoice === 'all'
                              : teachingConfig.taiwanVoice === 'melody' ||
                                teachingConfig.taiwanVoice === 'right';
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() =>
                                setTeachingConfig((prev) => ({ ...prev, taiwanVoice: v.id }))
                              }
                              className={`py-1.5 px-2 rounded-lg border text-xs font-medium ${
                                isSelected
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {L(v.cn, v.en)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('显示和弦级数 (I / VIm)', 'Show Chord Degrees (I / VIm)')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setTeachingConfig((prev) => ({
                              ...prev,
                              showChordDegree: !prev.showChordDegree,
                            }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            teachingConfig.showChordDegree ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              teachingConfig.showChordDegree ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('简谱节奏线 (_ / –)', 'Jianpu Rhythm Marks (_ / –)')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setTeachingConfig((prev) => ({
                              ...prev,
                              taiwanShowRhythm: !prev.taiwanShowRhythm,
                            }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            teachingConfig.taiwanShowRhythm ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              teachingConfig.taiwanShowRhythm ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Interval Training Settings */}
                {practiceMode === 'intervals' && (
                  <div className="space-y-3.5 pt-3 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F2B705]">
                        {L('音程训练设置', 'Interval Drill Settings')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIntervalConfig({ ...DEFAULT_INTERVAL_CONFIG })}
                        className="text-[11px] text-zinc-400 hover:text-white"
                      >
                        {L('恢复默认', 'Reset')}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('训练形式', 'Drill Mode')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'ear-play', cn: '听音弹奏', en: 'Ear Play' },
                            { id: 'read-play', cn: '构音弹奏', en: 'Build Play' },
                            { id: 'ear-choice', cn: '听音选名', en: 'Ear Quiz' },
                          ] as { id: IntervalSubMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setIntervalConfig((prev) => ({ ...prev, subMode: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              intervalConfig.subMode === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('音程方向', 'Direction')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'up', cn: '上行', en: 'Ascending' },
                            { id: 'down', cn: '下行', en: 'Descending' },
                            { id: 'harmonic', cn: '和声同时', en: 'Harmonic' },
                          ] as { id: IntervalDirection; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setIntervalConfig((prev) => ({ ...prev, direction: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              intervalConfig.direction === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('音程难度范围', 'Interval Difficulty')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'basic', cn: '基础常用', en: 'Basic' },
                            { id: 'diatonic', cn: '自然音程', en: 'Diatonic' },
                            { id: 'all', cn: '全十二度', en: 'Chromatic' },
                          ] as { id: IntervalTier; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setIntervalConfig((prev) => ({ ...prev, tier: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              intervalConfig.tier === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('根音位置', 'Root Note')}
                        </span>
                        <select
                          value={intervalConfig.rootMode}
                          onChange={(e) =>
                            setIntervalConfig((prev) => ({
                              ...prev,
                              rootMode: e.target.value as IntervalRootMode,
                            }))
                          }
                          aria-label={L('选择根音位置', 'Select root note mode')}
                          className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2 py-1.5 text-xs text-white"
                        >
                          <option value="fixed-c4">{L('固定 C4', 'Fixed C4')}</option>
                          <option value="random-white">{L('随机白键', 'Random White Keys')}</option>
                          <option value="random-chromatic">{L('全十二音随机', 'Random Chromatic')}</option>
                        </select>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('每轮题数', 'Questions / Round')}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {([10, 20, 0] as const).map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() =>
                                setIntervalConfig((prev) => ({ ...prev, roundSize: cnt }))
                              }
                              className={`py-1.5 rounded-lg border text-[11px] font-mono ${
                                intervalConfig.roundSize === cnt
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {cnt === 0 ? L('无限', '∞') : L(`${cnt}题`, `${cnt}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('薄弱音程强化加练', 'Focus Weak Intervals')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setIntervalConfig((prev) => ({ ...prev, focusWeak: !prev.focusWeak }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            intervalConfig.focusWeak ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              intervalConfig.focusWeak ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('键盘标出根音参考点', 'Highlight Root on Keyboard')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setIntervalConfig((prev) => ({
                              ...prev,
                              showRootOnKeyboard: !prev.showRootOnKeyboard,
                            }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            intervalConfig.showRootOnKeyboard ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              intervalConfig.showRootOnKeyboard ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('卡壳 3 秒温和提示目标键', 'Gentle Key Hint After 3s')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setIntervalConfig((prev) => ({
                              ...prev,
                              delayedHintSec: prev.delayedHintSec === 3 ? 0 : 3,
                            }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            intervalConfig.delayedHintSec === 3 ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              intervalConfig.delayedHintSec === 3 ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sight-Reading Controls */}
                {practiceMode === 'sight-reading' && (
                  <div className="space-y-3.5 pt-3 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F2B705]">
                        {L('五线谱视奏设置', 'Sight-Reading Settings')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSightConfig({ ...DEFAULT_SIGHT_CONFIG })}
                        className="text-[11px] text-zinc-400 hover:text-white"
                      >
                        {L('恢复默认', 'Reset')}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('视奏模式', 'Reading Mode')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'flash', cn: '闪卡识谱', en: 'Flashcard' },
                            { id: 'phrase-wait', cn: '乐句跟弹', en: 'Phrase Wait' },
                            { id: 'phrase-metro', cn: '节拍器推演', en: 'Metronome' },
                          ] as { id: SightSubMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setSightConfig((prev) => ({ ...prev, subMode: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              sightConfig.subMode === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('谱表选择', 'Clef Selection')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'grand', cn: '大谱表', en: 'Grand' },
                            { id: 'treble', cn: '高音谱', en: 'Treble' },
                            { id: 'bass', cn: '低音谱', en: 'Bass' },
                          ] as { id: SightClefMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setSightConfig((prev) => ({ ...prev, clef: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              sightConfig.clef === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('五线谱调号', 'Key Signature')}
                        </span>
                        <select
                          value={sightConfig.keyTonicPc}
                          onChange={(e) =>
                            setSightConfig((prev) => ({
                              ...prev,
                              keyTonicPc: Number(e.target.value),
                            }))
                          }
                          aria-label={L('选择视奏调号', 'Select sight-reading key signature')}
                          className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                        >
                          {KEY_SIGNATURE_OPTIONS.map((k) => (
                            <option key={k.value} value={k.value}>
                              {getKeySignatureLabel(k.value, locale)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('临时升降号', 'Accidentals')}
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'diatonic', cn: '调内音', en: 'Diatonic' },
                              { id: 'chromatic', cn: '含变化音', en: 'Chromatic' },
                            ] as { id: SightAccidentalMode; cn: string; en: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setSightConfig((prev) => ({ ...prev, accidentals: opt.id }))
                              }
                              className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                                sightConfig.accidentals === opt.id
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {L(opt.cn, opt.en)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] text-zinc-400">
                        {L('音型与和声密度', 'Texture & Harmony')}
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'single', cn: '单音视奏', en: 'Single Note' },
                            { id: 'dyad', cn: '双音音程', en: 'Dyads' },
                            { id: 'triad', cn: '柱式三和弦', en: 'Triads' },
                          ] as { id: SightTextureMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setSightConfig((prev) => ({ ...prev, texture: opt.id }))
                            }
                            className={`py-1.5 rounded-lg border text-xs font-medium ${
                              sightConfig.texture === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {sightConfig.subMode === 'flash' ? (
                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          {L('每轮闪卡题数', 'Cards / Round')}
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {([10, 20, 0] as const).map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() =>
                                setSightConfig((prev) => ({ ...prev, roundSize: cnt }))
                              }
                              className={`py-1.5 rounded-lg border text-xs font-mono ${
                                sightConfig.roundSize === cnt
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                              }`}
                            >
                              {cnt === 0 ? L('无限循环', 'Endless') : L(`${cnt} 张`, `${cnt}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-zinc-400">
                            {L('乐句小节数', 'Phrase Bars')}
                          </span>
                          <div className="grid grid-cols-2 gap-1.5 w-36">
                            {([2, 4] as const).map((bars) => (
                              <button
                                key={bars}
                                type="button"
                                onClick={() =>
                                  setSightConfig((prev) => ({ ...prev, phraseBars: bars }))
                                }
                                className={`py-1 rounded-lg border text-xs font-mono ${
                                  sightConfig.phraseBars === bars
                                    ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                    : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                                }`}
                              >
                                {L(`${bars} 小节`, `${bars} Bars`)}
                              </button>
                            ))}
                          </div>
                        </div>

                        {sightConfig.subMode === 'phrase-metro' && (
                          <div>
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="text-zinc-300 font-medium">
                                {L('节拍器速度', 'Metronome Tempo')}
                              </span>
                              <span className="font-mono text-[#F2B705] tabular-nums">
                                {sightConfig.bpm} BPM
                              </span>
                            </div>
                            <input
                              type="range"
                              min={40}
                              max={140}
                              step={4}
                              value={sightConfig.bpm}
                              onChange={(e) =>
                                setSightConfig((prev) => ({
                                  ...prev,
                                  bpm: Number(e.target.value),
                                }))
                              }
                              className="studio-slider w-full"
                              aria-label={L('节拍器 BPM 速度', 'Metronome BPM')}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-2 text-xs pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">
                          {L('薄弱音符强化加练', 'Focus Weak Notes')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSightConfig((prev) => ({ ...prev, focusWeak: !prev.focusWeak }))
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            sightConfig.focusWeak ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              sightConfig.focusWeak ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {sightConfig.subMode !== 'phrase-metro' && (
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-300">
                            {L('卡壳 3 秒温和提示琴键', 'Gentle Key Hint After 3s')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSightConfig((prev) => ({
                                ...prev,
                                delayedHintSec: prev.delayedHintSec === 3 ? 0 : 3,
                              }))
                            }
                            className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                              sightConfig.delayedHintSec === 3 ? 'bg-[#F2B705]' : 'bg-zinc-700'
                            }`}
                          >
                            <div
                              className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                sightConfig.delayedHintSec === 3 ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB 2: Tempo, Hand Split & A-B Loop */}
            {rightTab === 'loop' && (
              <>
                {isDrillPracticeMode(practiceMode) ? (
                  <div className="p-4 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                    <div className="text-xs font-semibold text-white">
                      {practiceMode === 'intervals'
                        ? L('当前正在进行「音程训练」', 'Currently in Interval Drill')
                        : practiceMode === 'chords'
                        ? L('当前正在进行「和弦特训」', 'Currently in Chord Drill')
                        : L('当前正在进行「五线谱视奏」', 'Currently in Sight-Reading')}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {L(
                        '分手练习、慢练倍速与 A–B 段落循环适用于曲目练习模式（等待跟弹、节奏实战、示范演示、乐谱教学）。',
                        'Hand split, tempo control, and A–B section looping apply to song practice modes (Wait, Rhythm Flow, Demo Watch, Score Teaching).'
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setPracticeMode('wait');
                        setRightTab('mode');
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-[#F2B705] text-[#08090D] text-xs font-semibold hover:bg-[#F5C531] transition-colors"
                    >
                      {L('切换回曲目等待跟弹', 'Switch Back to Wait Mode')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Hand Separation + Auto-Accompaniment */}
                    <div className="space-y-2.5">
                      <span className="block text-xs font-semibold text-zinc-200">
                        {L('分手练习与伴奏', 'Hand Practice & Accompaniment')}
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'both', cn: '双手合练', en: 'Both Hands' },
                            { id: 'right', cn: '只练右手', en: 'Right Only' },
                            { id: 'left', cn: '只练左手', en: 'Left Only' },
                          ] as { id: PracticeHandMode; cn: string; en: string }[]
                        ).map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => setHandMode(h.id)}
                            className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                              handMode === h.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                            }`}
                          >
                            {L(h.cn, h.en)}
                          </button>
                        ))}
                      </div>

                      {handMode !== 'both' && (
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs text-zinc-300">
                            {handMode === 'right'
                              ? L('自动播放左手伴奏', 'Auto-play Left-Hand Accompaniment')
                              : L('自动播放右手伴奏', 'Auto-play Right-Hand Accompaniment')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setAutoAccompaniment(!autoAccompaniment)}
                            className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                              autoAccompaniment ? 'bg-[#F2B705]' : 'bg-zinc-700'
                            }`}
                            aria-pressed={autoAccompaniment}
                          >
                            <div
                              className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                autoAccompaniment ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Tempo */}
                    <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-zinc-200 font-semibold">
                          {L('慢练速度倍率', 'Practice Tempo Scale')}
                        </span>
                        <span className="font-mono text-[#F2B705] tabular-nums">{speed.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={1.5}
                        step={0.05}
                        value={speed}
                        onChange={(e) => setSpeed(parseFloat(e.target.value))}
                        className="studio-slider w-full"
                      />
                      <div className="grid grid-cols-4 gap-1.5">
                        {[0.5, 0.75, 1.0, 1.25].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSpeed(s)}
                            className={`py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                              Math.abs(speed - s) < 0.02
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {s}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Count-in, Metronome & 61-key Octave-Forgiving Wait Mode */}
                    <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200">
                          {L('预备拍倒计时', 'Count-In Bars')}
                        </span>
                        <div className="flex items-center gap-1">
                          {([0, 1, 2] as const).map((bars) => (
                            <button
                              key={bars}
                              type="button"
                              onClick={() => setCountInBars(bars)}
                              className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors ${
                                countInBars === bars
                                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                  : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              {bars === 0
                                ? L('关闭', 'Off')
                                : L(`${bars} 小节`, `${bars} Bar${bars > 1 ? 's' : ''}`)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                        <div>
                          <div className="text-xs font-medium text-zinc-200">
                            {L('跟弹节拍器', 'Practice Metronome')}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {L('按曲目 BPM 与拍号自动打拍', 'Synced to track BPM & time signature')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPracticeMetronomeOn((v) => !v)}
                          className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                            practiceMetronomeOn ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                          aria-pressed={practiceMetronomeOn}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              practiceMetronomeOn ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                        <div>
                          <div className="text-xs font-medium text-zinc-200">
                            {L('61 键八度宽容判分', '61-Key Octave-Forgiving Wait')}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {L('等待跟弹时同音名跨八度也判命中', 'Matches same pitch class across octaves in Wait Mode')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOctaveForgivingWait((v) => !v)}
                          className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                            octaveForgivingWait ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                          aria-pressed={octaveForgivingWait}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              octaveForgivingWait ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* A-B Section Loop */}
                    <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                          <Repeat className="w-3.5 h-3.5 text-[#F2B705]" />
                          {L('A–B 段落循环练习', 'A–B Section Loop')}
                        </span>
                        <button
                          type="button"
                          disabled={loopA === null || loopB === null || loopB <= loopA}
                          onClick={() => setAbLoopEnabled(!abLoopEnabled)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                            abLoopEnabled
                              ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                              : 'border-white/[0.1] text-zinc-400'
                          } disabled:opacity-40`}
                        >
                          {abLoopEnabled ? L('循环中', 'Looping') : L('未开启', 'Off')}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setLoopA(songTime);
                            if (loopB !== null && loopB > songTime + 0.3) setAbLoopEnabled(true);
                          }}
                          className="py-1.5 px-2 rounded-lg text-[11px] font-mono bg-[#0E1017] border border-white/[0.1] text-zinc-200 hover:border-white/25"
                        >
                          {L('设 A', 'Set A')} ({loopA !== null ? formatSec(loopA) : '--'})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLoopB(songTime);
                            if (loopA !== null && songTime > loopA + 0.3) setAbLoopEnabled(true);
                          }}
                          className="py-1.5 px-2 rounded-lg text-[11px] font-mono bg-[#0E1017] border border-white/[0.1] text-zinc-200 hover:border-white/25"
                        >
                          {L('设 B', 'Set B')} ({loopB !== null ? formatSec(loopB) : '--'})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLoopA(null);
                            setLoopB(null);
                            setAbLoopEnabled(false);
                          }}
                          className="py-1.5 px-2 rounded-lg text-[11px] border border-white/[0.08] text-zinc-400 hover:text-white"
                        >
                          {L('清除', 'Clear')}
                        </button>
                      </div>

                      {/* Synced Studio Section Bookmarks */}
                      {activeProjectIfAny?.bookmarks && activeProjectIfAny.bookmarks.length > 0 && (
                        <div className="pt-2.5 border-t border-white/[0.06] space-y-1.5">
                          <div className="text-[11px] font-medium text-sky-300">
                            {L('工作室段落书签（点击跳转 / 循环本段）', 'Studio Bookmarks (Jump / Loop Segment)')}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[...activeProjectIfAny.bookmarks]
                              .sort((a, b) => a.timeSec - b.timeSec)
                              .map((bm, idx, arr) => {
                                const segEnd =
                                  idx + 1 < arr.length
                                    ? arr[idx + 1].timeSec
                                    : activeParsedMidi.duration;
                                return (
                                  <div
                                    key={bm.id}
                                    className="inline-flex items-center rounded-lg bg-sky-500/12 border border-sky-400/30 overflow-hidden text-[11px]"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => resetPracticeToTime(bm.timeSec, isPlaying)}
                                      className="px-2 py-1 text-sky-200 hover:text-white hover:bg-sky-500/20 transition-colors"
                                      title={L(`跳转到 ${formatSec(bm.timeSec)}`, `Jump to ${formatSec(bm.timeSec)}`)}
                                    >
                                      {bm.label}{' '}
                                      <span className="font-mono text-[10px] opacity-75">
                                        {formatSec(bm.timeSec)}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const end = Math.max(bm.timeSec + 0.5, segEnd);
                                        setLoopA(bm.timeSec);
                                        setLoopB(end);
                                        setAbLoopEnabled(true);
                                        resetPracticeToTime(bm.timeSec, false);
                                      }}
                                      className="px-1.5 py-1 border-l border-sky-400/25 text-sky-300 hover:text-[#08090D] hover:bg-[#F2B705] transition-colors"
                                      title={L('一键循环此书签段落', 'Loop this bookmark segment')}
                                      aria-label={L(`循环段落 ${bm.label}`, `Loop section ${bm.label}`)}
                                    >
                                      <Repeat className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      )}

                      {/* Progressive Auto-Tempo Step-Up */}
                      <div className="pt-2.5 border-t border-white/[0.06] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-zinc-300 flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                            {L('渐进自动提速 (+5%)', 'Progressive Auto-Tempo (+5%)')}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAutoTempoEnabled((v) => !v);
                              setAutoTempoCleanPasses(0);
                              autoTempoCleanPassesRef.current = 0;
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                              autoTempoEnabled
                                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                : 'border-white/[0.1] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {autoTempoEnabled ? L('已开启', 'On') : L('关闭', 'Off')}
                          </button>
                        </div>
                        {autoTempoEnabled && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span>{L('目标速度', 'Target Speed')}</span>
                              <span className="font-mono text-emerald-300">
                                {L(`稳过进度 ${autoTempoCleanPasses}/2 遍`, `Clean pass ${autoTempoCleanPasses}/2`)}
                              </span>
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              {[0.9, 1.0, 1.15, 1.25].map((tgt) => (
                                <button
                                  key={tgt}
                                  type="button"
                                  onClick={() => setAutoTempoTarget(tgt)}
                                  className={`py-1 rounded border text-[10px] font-mono transition-colors ${
                                    Math.abs(autoTempoTarget - tgt) < 0.01
                                      ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                                      : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {Math.round(tgt * 100)}%
                                </button>
                              ))}
                            </div>
                            <p className="text-[10px] text-zinc-500 leading-relaxed">
                              {L(
                                '在 A–B 循环中连续 2 遍正确率 ≥95% 时，自动提速 +5% 直至目标速度。',
                                'Bumps speed +5% toward target after 2 consecutive A–B loop passes at ≥95% accuracy.'
                              )}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Mistake Heatmap Weak Measures Quick-Focus */}
                    {Object.keys(barMistakes).length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#08090D] border border-rose-500/25 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-rose-200 flex items-center gap-1.5">
                            <Flame className="w-3.5 h-3.5 text-rose-400" />
                            {L('错音热力图 · 薄弱小节', 'Mistake Heatmap · Weak Bars')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setBarMistakes({})}
                            className="text-[10px] text-zinc-500 hover:text-zinc-200"
                          >
                            {L('清空', 'Clear')}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(barMistakes)
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 6)
                            .map(([barStr, count]) => {
                              const barIdx = Number(barStr);
                              return (
                                <button
                                  key={barIdx}
                                  type="button"
                                  onClick={() => handleFocusWeakBar(barIdx)}
                                  className="px-2 py-1 rounded-lg bg-rose-500/12 border border-rose-500/30 hover:border-rose-400 text-[11px] font-mono text-rose-200 transition-colors"
                                  title={L('点击一键设为 A–B 循环攻克此小节', 'Click to set A–B loop on this bar')}
                                >
                                  {L(`第${barIdx + 1}小节`, `Bar ${barIdx + 1}`)} · {count}×
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    {/* Local Song Practice History & Daily Streak Archive */}
                    <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-[#F2B705]" />
                          {L('本地练琴档案与打卡', 'Practice History & Streak')}
                        </span>
                        <span className="text-[11px] font-mono text-[#F2B705]">
                          {L(
                            `连续 ${computePracticeDayStreak(practiceRecords)} 天`,
                            `${computePracticeDayStreak(practiceRecords)}d streak`
                          )}
                        </span>
                      </div>

                      {(() => {
                        const curRec = practiceRecords.find((r) => r.songKey === sourceKey);
                        if (!curRec && practiceRecords.length === 0) {
                          return (
                            <p className="text-[11px] text-zinc-500 leading-relaxed">
                              {L(
                                '完成一轮练习或命中 10 音以上后，将自动在本地记录曲目最高正确率、连击与每日打卡天数。',
                                'Complete a run or hit 10+ notes to automatically track per-song best accuracy, streak, and daily check-ins locally.'
                              )}
                            </p>
                          );
                        }
                        return (
                          <div className="space-y-2">
                            {curRec && (
                              <div className="p-2 rounded-lg bg-[#0E1017] border border-[#F2B705]/25 flex items-center justify-between text-[11px]">
                                <span className="text-zinc-300 truncate pr-2">
                                  {L('本曲历史最佳', 'Current Song Best')}
                                </span>
                                <span className="font-mono text-[#F2B705] shrink-0">
                                  {curRec.bestAccuracy}% · {curRec.bestStreak}x · {curRec.sessionsCount}
                                  {L('次', ' runs')}
                                </span>
                              </div>
                            )}
                            <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                              {practiceRecords.slice(0, 5).map((rec) => (
                                <div
                                  key={rec.songKey}
                                  className="flex items-center justify-between gap-2 text-[11px] text-zinc-400"
                                >
                                  <span className="truncate">{rec.songName}</span>
                                  <span className="font-mono text-zinc-300 shrink-0">
                                    {rec.bestAccuracy}% · {rec.sessionsCount}
                                    {L('遍', '×')}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="flex justify-end pt-1 border-t border-white/[0.06]">
                              {confirmClearHistory ? (
                                <div className="flex items-center gap-2 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await clearAllPracticeRecords();
                                      setPracticeRecords([]);
                                      setConfirmClearHistory(false);
                                    }}
                                    className="text-rose-400 hover:underline font-medium"
                                  >
                                    {L('确认清空档案', 'Confirm Clear')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmClearHistory(false)}
                                    className="text-zinc-500 hover:text-zinc-200"
                                  >
                                    {L('取消', 'Cancel')}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmClearHistory(true)}
                                  className="text-[10px] text-zinc-500 hover:text-rose-300 flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  {L('清空练习档案', 'Clear Archive')}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    <button
                      type="button"
                      onClick={handleRestartPractice}
                      className="w-full py-2.5 px-3 rounded-lg border border-white/[0.1] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.05] flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {L('清零统计并从头重练', 'Reset Stats & Restart')}
                    </button>
                  </div>
                )}
              </>
            )}

            {/* TAB 3: MIDI Device + Visual Presets + Keyboard & Labels */}
            {rightTab === 'device' && (
              <>
                {/* 1. MIDI Input & QWERTY */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-200">
                      {L('MIDI 输入设备', 'MIDI Input Device')}
                    </span>
                    <button
                      type="button"
                      onClick={() => midiCtrlRef.current?.refresh()}
                      className="text-[11px] text-[#F2B705] hover:underline flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {L('刷新设备', 'Refresh')}
                    </button>
                  </div>
                  {midiDevices.length > 0 ? (
                    <select
                      value={selectedDeviceId}
                      onChange={(e) => {
                        setSelectedDeviceId(e.target.value);
                        midiCtrlRef.current?.setSelectedDevice(e.target.value);
                      }}
                      aria-label={L('选择练习 MIDI 设备', 'Select practice MIDI device')}
                      className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="all">
                        {L(
                          `全部 MIDI 输入 (${midiDevices.length})`,
                          `All MIDI Inputs (${midiDevices.length})`
                        )}
                      </option>
                      {midiDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                      <Keyboard className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      {L(
                        '未连接硬件电钢，可用电脑键盘或直接点击下方琴键跟弹',
                        'No hardware MIDI connected — play with QWERTY or click keys below'
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-zinc-300">
                      {L('电脑键盘 (QWERTY) 跟弹', 'Computer Keyboard (QWERTY)')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQwertyEnabled(!qwertyEnabled)}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                        qwertyEnabled ? 'bg-[#F2B705]' : 'bg-zinc-700'
                      }`}
                      aria-pressed={qwertyEnabled}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          qwertyEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {qwertyEnabled && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-zinc-400">
                        {L('键盘八度移位', 'Octave Shift')}
                      </span>
                      <div className="flex items-center gap-1">
                        {([-1, 0, 1] as const).map((oct) => (
                          <button
                            key={oct}
                            type="button"
                            onClick={() => setQwertyOctaveOffset(oct)}
                            className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                              qwertyOctaveOffset === oct
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {oct > 0 ? `+${oct}` : oct}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-1">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-zinc-400">{L('监听主音量', 'Master Volume')}</span>
                      <span className="font-mono text-zinc-300">
                        {muted ? L('静音', 'Muted') : `${Math.round(volume * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setVolume(v);
                        if (muted && v > 0) setMuted(false);
                      }}
                      className="studio-slider w-full"
                      aria-label={L('调整监听主音量', 'Adjust master volume')}
                    />
                  </div>
                </div>

                {/* 2. Visual Preset Picker + Floating Overlays */}
                <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                  <div>
                    <label
                      htmlFor="practice-visual-preset"
                      className="block text-xs font-semibold text-zinc-200 mb-2"
                    >
                      {L('练琴舞台视觉预设', 'Practice Stage Visual Preset')}
                    </label>
                    <select
                      id="practice-visual-preset"
                      value={selectedPresetId}
                      onChange={(e) => handleSwitchVisualPreset(e.target.value)}
                      className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#F2B705]"
                    >
                      {PRESET_FAMILIES.map((family) => (
                        <optgroup
                          key={family.id}
                          label={`${getFamilyDisplayName(family, locale)}${family.releaseOrder >= 3 ? ' · NEW' : ''}`}
                        >
                          {family.variants.map((p) => (
                            <option key={p.id} value={p.id}>
                              {getPresetDisplayName(p, locale)} — {getPresetVariantDisplayName(p, locale)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {customPresets.length > 0 && (
                        <optgroup
                          label={L(
                            `我的自定义预设（${customPresets.length}款）`,
                            `My Custom Presets (${customPresets.length})`
                          )}
                        >
                          {customPresets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {getPresetStyleLabelLocalized(p, locale)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {practiceMode !== 'sheet' && !isDrillPracticeMode(practiceMode) && (
                      <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-zinc-200">
                            {L('统一舞台乐谱浮层（磁吸对齐）', 'Unified Stage Score Overlays')}
                          </span>
                          <button
                            type="button"
                            onClick={handleResetTeachingWidgets}
                            className="text-[10px] text-zinc-400 hover:text-white transition-colors"
                          >
                            {L('重置排版', 'Reset')}
                          </button>
                        </div>

                        {(
                          [
                            { key: 'chord', cn: '和弦卡片', en: 'Chord Card', checked: resolvedTeachingWidgets.chord.visible },
                            { key: 'staff', cn: '动态五线谱', en: 'Live Staff', checked: resolvedTeachingWidgets.staff.visible },
                            { key: 'jianpu', cn: '双行简谱', en: 'Jianpu Score', checked: resolvedTeachingWidgets.jianpu.visible },
                          ] as const
                        ).map((item) => (
                          <div key={item.key} className="flex items-center justify-between">
                            <span className="text-xs text-zinc-300">{L(item.cn, item.en)}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleTeachingWidget(item.key)}
                              className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                                item.checked ? 'bg-[#F2B705]' : 'bg-zinc-700'
                              }`}
                              aria-pressed={item.checked}
                            >
                              <div
                                className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  item.checked ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        ))}

                        <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                          <span className="block text-[10px] text-zinc-400">
                            {L('一键排版模板（与工作室一致）', 'Layout Templates (Shared with Studio)')}
                          </span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {TEACHING_LAYOUT_TEMPLATES.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => handleApplyTeachingTemplate(tpl.id)}
                                className="px-2 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-left transition-colors"
                                title={L(tpl.cnDesc, tpl.enDesc)}
                              >
                                <div className="text-[11px] font-medium text-zinc-200 truncate">
                                  {L(tpl.cnName, tpl.enName)}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>

                        {activeProjectIfAny && (
                          <div className="pt-2 border-t border-white/[0.06] flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const studioW = ensureTeachingWidgets(
                                  activeProjectIfAny.config.teachingWidgets
                                );
                                handleUpdateTeachingWidgets(studioW);
                                setProjectActionNotice({
                                  cn: '已载入当前作品的工作室乐谱排版',
                                  en: 'Loaded score widget layout from Studio project',
                                });
                              }}
                              className="flex-1 py-1.5 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[10px] font-medium text-zinc-200 transition-colors"
                            >
                              {L('沿用工作室排版', 'Inherit Studio Layout')}
                            </button>
                            {onUpdateProject && (
                              <button
                                type="button"
                                onClick={() => {
                                  void onUpdateProject({
                                    ...activeProjectIfAny,
                                    config: {
                                      ...activeProjectIfAny.config,
                                      teachingWidgets: ensureTeachingWidgets(config.teachingWidgets),
                                    },
                                    updatedAt: Date.now(),
                                  });
                                  setProjectActionNotice({
                                    cn: '已将当前乐谱排版同步保存回工作室工程',
                                    en: 'Saved current widget layout back to Studio project',
                                  });
                                }}
                                className="flex-1 py-1.5 px-2 rounded-lg bg-[#F2B705]/10 hover:bg-[#F2B705]/20 border border-[#F2B705]/35 text-[10px] font-semibold text-[#F2B705] transition-colors"
                              >
                                {L('同步回工作室', 'Sync to Studio')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                </div>

                {/* 3. Key Labels + Range + Fingering Key */}
                <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      {L('显示琴键标签', 'Show Key Labels')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          showKeyLabels: !(prev.showKeyLabels ?? true),
                        }))
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                        (config.showKeyLabels ?? true) ? 'bg-[#F2B705]' : 'bg-zinc-700'
                      }`}
                      aria-pressed={config.showKeyLabels ?? true}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          (config.showKeyLabels ?? true) ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {(config.showKeyLabels ?? true) && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { id: 'fixed', cn: '固定调（音名）', en: 'Fixed (Note Names)' },
                            { id: 'jianpu', cn: '首调（简谱）', en: 'Movable (Jianpu)' },
                          ] as { id: KeyLabelMode; cn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setConfig((prev) => ({ ...prev, keyLabelMode: opt.id }))}
                            className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                              (config.keyLabelMode ?? 'fixed') === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="text-zinc-400">{L('音名标签大小', 'Key Label Size')}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-zinc-300">
                              {Math.round((config.keyLabelScale ?? 1) * 100)}%
                            </span>
                            {Math.abs((config.keyLabelScale ?? 1) - 1) > 0.02 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfig((prev) => ({ ...prev, keyLabelScale: 1 }))
                                }
                                className="text-[11px] text-zinc-400 hover:text-white underline"
                              >
                                {L('默认', 'Reset')}
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0.6}
                          max={2.2}
                          step={0.05}
                          value={config.keyLabelScale ?? 1}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              keyLabelScale: parseFloat(e.target.value),
                            }))
                          }
                          className="studio-slider w-full"
                          aria-label={L('调整音名标签大小', 'Adjust key label size')}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="practice-orig-key" className="block text-[11px] text-zinc-400 mb-1">
                        {L('MIDI 原始调', 'Original MIDI Key')}
                      </label>
                      <select
                        id="practice-orig-key"
                        value={config.midiOriginalKey ?? 0}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, midiOriginalKey: Number(e.target.value) }))
                        }
                        className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                      >
                        {KEY_SIGNATURE_OPTIONS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {getKeySignatureLabel(k.value, locale)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="practice-disp-key" className="block text-[11px] text-zinc-400 mb-1">
                        {L('指法基准调', 'Fingering Key')} ({activeDispInfo.shortLabel})
                      </label>
                      <select
                        id="practice-disp-key"
                        value={config.fingeringDisplayKey ?? 0}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            fingeringDisplayKey: Number(e.target.value),
                          }))
                        }
                        className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                      >
                        {KEY_SIGNATURE_OPTIONS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {getKeySignatureLabel(k.value, locale)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/[0.08]">
                    <KeyboardRangeHeightControl
                      config={config}
                      onChange={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
                      showAutoOption={!isDrillPracticeMode(practiceMode)}
                      compact
                    />
                  </div>

                  {activeProjectIfAny && onUpdateProject && (
                    <div className="pt-2 border-t border-white/[0.08] space-y-2">
                      <button
                        type="button"
                        onClick={() => void handleSyncVisualToProject()}
                        className="w-full py-2 px-3 rounded-lg bg-[#08090D] border border-white/[0.12] hover:border-[#F2B705] text-xs font-medium text-zinc-200 hover:text-white transition-colors"
                      >
                        {L(
                          `同步视觉配置到作品「${activeProjectIfAny.name}」`,
                          `Sync Visual Settings to "${activeProjectIfAny.name}"`
                        )}
                      </button>
                      {projectActionNotice && (
                        <div className="flex items-center justify-center gap-1 text-[11px] text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                          <span>{L(projectActionNotice.cn, projectActionNotice.en)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
        </div>
      </div>
      <ShortcutsHelpModal
        isOpen={isShortcutsOpen}
        context="practice"
        onClose={() => setIsShortcutsOpen(false)}
      />
    </div>
  );
};

export default PracticeLearnView;
