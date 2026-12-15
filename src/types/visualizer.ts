export type VisualizerLayoutMode =
  | 'waterfall'
  | 'mirror'
  | 'radial'
  | 'aurora'
  | 'fountain'
  | 'constellation'
  | 'orbit'
  | 'scroll'
  | 'tunnel'
  | 'cascade'
  | 'ripple'
  | 'prism'
  | 'strings'
  | 'lightning'
  | 'spectrum'
  | 'kaleidoscope'
  | 'fireworks'
  | 'vortex'
  | 'ribbon'
  | 'laser'
  | 'stainedglass'
  | 'inkwash'
  | 'helix'
  | 'teaching';

export type ParticleShape = 'glow' | 'star' | 'shard' | 'petal' | 'ring';

export type NoteStyle = 'solid-glow' | 'hollow-neon' | 'capsule' | 'led-bar';

export type ColorMode = 'dual-hand' | 'pitch-spectrum' | 'monochrome-glow' | 'velocity-heat';

export type KeyRangeMode =
  | 'full88'
  | 'keys76'
  | 'keys61'
  | 'keys49'
  | 'keys37'
  | 'keys25'
  | 'auto'
  | 'custom';

export interface MidiNote {
  id: number;
  midi: number;
  time: number;
  duration: number;
  velocity: number; // 0..1
  track: number;
  channel: number;
  hand: 'left' | 'right';
}

export interface MidiControlEvent {
  time: number;
  type: 'sustain';
  value: number; // 0..1
}

export interface MidiTempoSegment {
  tick: number;
  startSec: number;
  usPerQuarter: number;
}

export interface MidiTrackInfo {
  track: number;
  name: string;
  program?: number;
  channel: number;
  noteCount: number;
  avgPitch: number;
  defaultHand: 'left' | 'right';
}

export interface ParsedMidi {
  name: string;
  duration: number;
  bpm: number;
  timeSignature: [number, number];
  notes: MidiNote[];
  sustainEvents: MidiControlEvent[];
  tracks: number;
  minNote: number;
  maxNote: number;
  ticksPerQuarter?: number;
  tempoMap?: MidiTempoSegment[];
  trackInfos?: MidiTrackInfo[];
}

export interface StageWidgetBox {
  x: number; // 0..1 normalized to canvas width
  y: number; // 0..1 normalized to canvas height
  width: number; // 0..1 normalized to canvas width
  height: number; // 0..1 normalized to canvas height
}

export interface TeachingWidgetsConfig {
  chord: StageWidgetBox & {
    visible: boolean;
    showDegree: boolean;
    showNotes: boolean;
  };
  staff: StageWidgetBox & {
    visible: boolean;
    clefs: TeachingStaffClefMode;
    showLeftNoteNames: boolean;
  };
  jianpu: StageWidgetBox & {
    visible: boolean;
    barsPerPage: 2 | 4 | 8;
    showChords: boolean;
    showRhythm?: boolean;
    voice: TeachingTaiwanVoice;
  };
}

export type BackgroundStyle = 'smooth-glow' | 'horizon-wash' | 'pure-solid';

export type PackagingBackgroundMode = 'default' | 'image' | 'chroma-green' | 'chroma-blue';
export type TitleCardPosition = 'top-left' | 'top-center' | 'bottom-left';

export interface CreatorPackagingConfig {
  backgroundMode?: PackagingBackgroundMode;
  backgroundImageDataUrl?: string;
  backgroundBlur?: number; // 0..24 px
  backgroundDim?: number; // 0..0.92
  titleCard?: {
    enabled: boolean;
    title: string;
    subtitle: string;
    position: TitleCardPosition;
    opacity: number; // 0.3..1
    fadeAfterSec?: number; // 0 = always visible, >0 fades out smoothly
  };
  showBrandBadge?: boolean; // optional subtle Chordvis badge (default false)
}

export type HandPipPosition = 'top-band' | 'top-left' | 'top-right' | 'bottom-right';

export interface HandPipConfig {
  enabled: boolean;
  source: 'webcam' | 'video';
  position: HandPipPosition;
  scale: number; // 0.18..0.55 (height fraction for top-band, width fraction for corner PiP)
  opacity: number; // 0.3..1
  mirror: boolean; // horizontal flip
  videoOffsetSec: number; // -5..+5 sec A/V sync offset for local hand video
}

export type StageAspectRatio = '16:9' | '9:16' | '1:1' | 'auto';
export type ExportAspectRatio = '16:9' | '9:16' | '1:1';

export interface ExportClipRange {
  startSec: number;
  endSec: number;
}

export type InstrumentId =
  | 'piano'
  | 'upright'
  | 'digital'
  | 'rhodes'
  | 'guitar'
  | 'violin'
  | 'flute'
  | 'marimba'
  | 'bells'
  | 'strings'
  | 'pad'
  | 'pluck'
  | 'bass';

export interface VisualizerConfig {
  layoutMode: VisualizerLayoutMode;
  aspectRatio?: StageAspectRatio; // default '16:9' for WYSIWYG export parity
  instrumentId?: InstrumentId; // default 'piano' (warm acoustic grand)
  colorMode: ColorMode;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  backgroundStyle?: BackgroundStyle; // default 'pure-solid' (zero-banding); optional dithered glow / wash
  glowColor: string;
  showKeyboard: boolean;
  keyboardHeightRatio: number;
  keyRangeMode: KeyRangeMode;
  customKeyCount?: number; // 12..88 total chromatic keys when keyRangeMode === 'custom'
  customKeyStartMidi?: number; // 21..96 starting MIDI note when keyRangeMode === 'custom'
  noteFallSpeed: number;
  noteCornerRadius: number;
  noteGlowIntensity: number;
  noteStyle?: NoteStyle; // default 'solid-glow'
  showNoteBars?: boolean; // default true; false hides falling/ascending note bars
  particlesEnabled?: boolean; // default true - master switch for all particle effects
  particleShape?: ParticleShape; // default 'glow'
  particleDensity: number;
  particleSize: number;
  particleSpeed: number;
  particleGravity: number;
  particleTrail: number;
  shockwaveEnabled: boolean;
  ambientDustEnabled: boolean;
  lightBeamEnabled: boolean;
  velocitySensitivity: number;
  triggerThreshold: number;
  decaySpeed: number;
  midiOriginalKey?: number; // 0..11 (0=C, 5=F, etc.) - actual MIDI sounding key
  fingeringDisplayKey?: number; // 0..11 (0=C, etc.) - keyboard highlight fingering key
  fingeringOctaveShift?: number; // -1 | 0 | 1 octave fine-tune
  showKeyLabels?: boolean; // default true - labels drawn directly above keyboard
  keyLabelMode?: 'fixed' | 'jianpu'; // default 'fixed'
  keyLabelScale?: number; // default 1.0 (0.6..2.2) - scale factor for key label badge & font
  teachingWidgets?: TeachingWidgetsConfig;
  hiddenTracks?: number[]; // MIDI track indices muted/hidden from stage, audio & export
  trackHandOverrides?: Record<number, 'left' | 'right'>; // per-track L/R hand override
  handSplitMidi?: number; // custom pitch split point (e.g. 60 = C4) for notes without track hand override
  creatorPackaging?: CreatorPackagingConfig; // custom background image, chroma key, title card & optional badge
  handPip?: HandPipConfig; // webcam or real-hand video PiP overlay settings
}

export type KeyLabelMode = 'fixed' | 'jianpu';

export interface VisualizerPreset {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  styleLabel: string;
  config: VisualizerConfig;
  familyId?: string;
  variantName?: string;
  isCustom?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export type PresetCategory = 'teaching' | 'stage' | 'ambient' | 'cosmic';

export interface PresetFamily {
  id: string;
  name: string;
  subtitle: string;
  layoutMode: VisualizerLayoutMode;
  category: PresetCategory;
  releaseOrder: number; // higher = newer release (3 = latest, 2 = recent, 1 = classic)
  hasBottomKeyboard: boolean;
  description: string;
  defaultPresetId: string;
  variants: VisualizerPreset[];
}

export interface PresetExportFile {
  format: 'chordvis-preset' | 'lumiere-midi-preset';
  version: 1;
  name: string;
  subtitle?: string;
  description?: string;
  styleLabel?: string;
  config: VisualizerConfig;
  exportedAt: number;
}

export interface DemoMidiTrack {
  id: string;
  title: string;
  composer: string;
  durationLabel: string;
  bpm: number;
  mood: string;
  getBytes: () => Uint8Array;
}

export type ProjectAudioSource = 'synth' | 'custom';

export interface ProjectBookmark {
  id: string;
  timeSec: number;
  label: string;
}

export interface SavedProject {
  id: string;
  name: string;
  presetId: string;
  midiSourceType: 'builtin' | 'upload';
  midiFileName: string;
  builtinMidiId?: string;
  midiBytes: Uint8Array;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  customAudioBytes?: Uint8Array;
  hasCustomAudio?: boolean; // lightweight metadata flag when audio bytes are stored in separate IndexedDB blob store
  customAudioMimeType?: string;
  customAudioName?: string;
  customAudioOffsetSec?: number;
  preferredAudioSource?: ProjectAudioSource;
  thumbnailDataUrl?: string; // lightweight WebP stage cover preview
  pinned?: boolean;
  bookmarks?: ProjectBookmark[];
  createdAt: number;
  updatedAt: number;
}

export type ExportResolution = '720p' | '1080p' | '2k' | '4k';
export type ExportFps = 30 | 60;

export interface ExportProgress {
  phase: 'preparing' | 'audio' | 'video' | 'muxing' | 'done';
  progress: number; // 0..1
  currentFrame: number;
  totalFrames: number;
  etaSeconds: number;
  statusText: string;
}

export type AppView = 'gallery' | 'preset-gallery' | 'editor' | 'live-play' | 'practice';

export interface MidiInputDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

export interface LiveNoteBar {
  id: number;
  midi: number;
  startTime: number;
  endTime: number | null;
  velocity: number;
  color: string;
}

export interface RecordedMidiEvent {
  midi: number;
  time: number;
  duration: number;
  velocity: number;
  takeId: number;
}

export type PracticeModeType = 'wait' | 'flow' | 'watch' | 'sheet' | 'intervals' | 'sight-reading' | 'chords';
export type PracticeHandMode = 'both' | 'right' | 'left';

export type ChordDrillSubMode = 'read-play' | 'ear-choice';
export type ChordDrillTier = 'triads' | 'sevenths' | 'all';

export interface ChordDrillConfig {
  subMode: ChordDrillSubMode;
  tier: ChordDrillTier;
  inversions: boolean;
  showKeyboardHint: boolean;
}

export type IntervalSubMode = 'ear-play' | 'read-play' | 'ear-choice';
export type IntervalDirection = 'up' | 'down' | 'harmonic';
export type IntervalTier = 'basic' | 'diatonic' | 'all';
export type IntervalRootMode = 'fixed-c4' | 'random-white' | 'random-chromatic';

export interface IntervalDrillConfig {
  subMode: IntervalSubMode;
  direction: IntervalDirection;
  tier: IntervalTier;
  rootMode: IntervalRootMode;
  roundSize: 10 | 20 | 0; // 0 = endless
  focusWeak: boolean;
  showRootOnKeyboard: boolean;
  delayedHintSec: 0 | 3;
}

export type SightSubMode = 'flash' | 'phrase-wait' | 'phrase-metro';
export type SightClefMode = 'grand' | 'treble' | 'bass';
export type SightTextureMode = 'single' | 'dyad' | 'triad';
export type SightAccidentalMode = 'diatonic' | 'chromatic';

export interface SightReadingDrillConfig {
  subMode: SightSubMode;
  clef: SightClefMode;
  keyTonicPc: number; // 0..11 matching KEY_SIGNATURE_OPTIONS
  texture: SightTextureMode;
  accidentals: SightAccidentalMode;
  phraseBars: 2 | 4;
  bpm: number; // used in phrase-metro
  roundSize: 10 | 20 | 0; // 0 = endless for flash
  focusWeak: boolean;
  delayedHintSec: 0 | 3; // mild hint on keyboard after 3s wait
}

export interface DrillWeakStat {
  key: string; // 'note:60' | 'interval:7' | 'chord:maj7'
  kind: 'note' | 'interval' | 'chord';
  label: string;
  attempts: number;
  mistakes: number;
  totalReactionMs: number;
  lastSeenAt: number;
}

export interface SongPracticeRecord {
  songKey: string;
  songName: string;
  bestAccuracy: number; // 0..100
  bestStreak: number;
  sessionsCount: number;
  totalPracticeSec: number;
  lastPracticedAt: number;
  dailyDates: string[]; // 'YYYY-MM-DD' local dates
}

export type TeachingModuleId = 'chord' | 'staff' | 'taiwan';
export type TeachingStaffClefMode = 'grand' | 'treble' | 'bass';
export type TeachingTaiwanVoice = 'grand' | 'melody' | 'right' | 'all';

export interface TeachingScoreConfig {
  subMode: 'wait' | 'watch';
  moveMode: 'dock' | 'free';
  moduleOrder: TeachingModuleId[];
  freePositions: Record<TeachingModuleId, { x: number; y: number }>;
  freeSizes?: Partial<Record<TeachingModuleId, { width: number; height: number }>>;
  showChord: boolean;
  showStaff: boolean;
  showTaiwan: boolean;
  showKeyboard: boolean;
  chordGranularity: 'bar' | 'half-bar';
  showChordDegree: boolean;
  staffClefs: TeachingStaffClefMode;
  taiwanBarCount: 2 | 4 | 8;
  taiwanShowRhythm: boolean;
  taiwanVoice: TeachingTaiwanVoice;
  lockPositions: boolean;
}

export interface PracticeRenderOverlay {
  waitTargetMidis: number[];
  matchedTargetMidis: number[];
  userHeldMidis: Map<number, boolean>; // midi -> isCorrect
  activeHand: PracticeHandMode;
  dimAccompanimentHand: boolean;
}

