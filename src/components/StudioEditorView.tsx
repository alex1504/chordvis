import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileMusic,
  Film,
  GraduationCap,
  Image as ImageIcon,
  Keyboard,
  LayoutGrid,
  MoreHorizontal,
  Package,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Printer,
  Redo2,
  RotateCcw,
  Share2,
  Sliders,
  Sparkles,
  Star,
  BookmarkPlus,
  Download,
  Trash2,
  Undo2,
  Upload,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { CustomAudioTrackPlayer, MidiAudioEngine } from '../lib/audioEngine';
import { downloadAudioBytes } from '../lib/hardwareAudioRecorder';
import {
  getGmProgramLabel,
  getTrackInfosFromParsedMidi,
  midiToNoteLabel,
  resolveEffectiveParsedMidi,
} from '../lib/midiParser';
import {
  isSupportedMusicFileName,
  parseMusicFile,
  SUPPORTED_MUSIC_ACCEPT,
} from '../lib/scoreFileParser';
import { encodePresetRecipeToUrl } from '../lib/presetShare';
const SheetExportModal = lazy(() =>
  import('./SheetExportModal').then((m) => ({ default: m.SheetExportModal }))
);
import {
  KEY_SIGNATURE_OPTIONS,
  NOTE_STYLE_NAMES,
  PARTICLE_SHAPE_NAMES,
  PRESET_FAMILIES,
  buildPresetStyleLabel,
  cloneDefaultTeachingWidgets,
  ensureTeachingWidgets,
  exportPresetToFile,
  getPresetById,
  getVisualSemitoneShift,
} from '../lib/presets';
import { Locale, useI18n } from '../lib/i18n';
import {
  buildLocalizedPresetStyleLabel,
  getFamilyDisplayName,
  getKeySignatureLabel,
  getLayoutName,
  getNoteStyleName,
  getParticleShapeName,
  getPresetDisplayName,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import {
  exportSingleProjectPackage,
  getFavoritePresetIds,
  loadProjectAudioBytes,
  toggleFavoritePresetId,
} from '../lib/storage';
import { normalizeInstrumentId, saveStoredInstrumentId } from '../lib/instruments';
import {
  AppView,
  ColorMode,
  CreatorPackagingConfig,
  ExportAspectRatio,
  HandPipConfig,
  HandPipPosition,
  InstrumentId,
  KeyLabelMode,
  KeyRangeMode,
  NoteStyle,
  PackagingBackgroundMode,
  ParticleShape,
  ProjectAudioSource,
  ProjectBookmark,
  SavedProject,
  StageAspectRatio,
  TeachingStaffClefMode,
  TeachingTaiwanVoice,
  TeachingWidgetsConfig,
  TitleCardPosition,
  VisualizerConfig,
  VisualizerLayoutMode,
  VisualizerPreset,
} from '../types/visualizer';
import { GITHUB_REPO_URL, GitHubIcon } from './GitHubIcon';
import { InstrumentSelector } from './InstrumentSelector';
import { KeyboardRangeHeightControl } from './KeyboardRangeHeightControl';
import { LanguageToggle } from './LanguageToggle';
import { ShortcutsHelpModal } from './ShortcutsHelpModal';
import { StudioTimelineBar, StudioTimelineBarHandle } from './StudioTimelineBar';
import {
  StageTeachingToolbar,
  TEACHING_LAYOUT_TEMPLATES,
  TeachingLayoutTemplateId,
  TeachingWidgetHandles,
  applyTeachingLayoutTemplate,
} from './TeachingWidgetHandles';
import { VisualizerCanvas } from './VisualizerCanvas';

const ExportModal = lazy(() => import('./ExportModal'));

interface StudioEditorViewProps {
  project: SavedProject;
  customPresets: VisualizerPreset[];
  fromView: Exclude<AppView, 'editor'>;
  onUpdateProject: (updated: SavedProject) => Promise<void>;
  onDuplicateProject?: (project: SavedProject) => Promise<void>;
  onSaveCustomPreset: (preset: VisualizerPreset) => Promise<void>;
  onOpenInPractice: () => void;
  onBack: () => void;
}

type InspectorTab = 'visual' | 'colors' | 'keys' | 'teaching-audio';

const MAX_UNDO_STEPS = 30;

function getBackLabel(fromView: Exclude<AppView, 'editor'>, locale: Locale): string {
  if (fromView === 'live-play') return locale === 'en' ? 'Back to Live Play' : '返回实时弹奏';
  if (fromView === 'practice') return locale === 'en' ? 'Back to Practice' : '返回练习与学习';
  if (fromView === 'preset-gallery') return locale === 'en' ? 'Back to Gallery' : '返回预设画廊';
  return locale === 'en' ? 'Back Home' : '返回首页';
}

const COLOR_SWATCHES = [
  { labelCn: '琥珀金 / 赤铜', labelEn: 'Amber Gold / Copper', primary: '#F5B82E', secondary: '#D95D39', glow: '#FFE082', bg: '#07080D' },
  { labelCn: '冰川青 / 钴蓝', labelEn: 'Glacier Cyan / Cobalt', primary: '#5EEAD4', secondary: '#3B82F6', glow: '#A5F3FC', bg: '#050911' },
  { labelCn: '绯红 / 橙焰', labelEn: 'Crimson / Flame', primary: '#F43F5E', secondary: '#FB923C', glow: '#FDA4AF', bg: '#0A0609' },
  { labelCn: '翠绿 / 鎏金', labelEn: 'Emerald / Gold', primary: '#34D399', secondary: '#FBBF24', glow: '#A7F3D0', bg: '#060A09' },
  { labelCn: '象牙 / 香槟', labelEn: 'Ivory / Champagne', primary: '#F5E6C8', secondary: '#C59B4E', glow: '#FFF7E6', bg: '#09090B' },
];

function captureStageThumbnail(sourceCanvas: HTMLCanvasElement | null): string | undefined {
  if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return undefined;
  try {
    const targetW = 480;
    const ratio = sourceCanvas.height / sourceCanvas.width;
    const targetH = Math.max(120, Math.min(480, Math.round(targetW * ratio)));
    const off = document.createElement('canvas');
    off.width = targetW;
    off.height = targetH;
    const ctx = off.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
    const webp = off.toDataURL('image/webp', 0.72);
    if (webp.startsWith('data:image/webp')) return webp;
    return off.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

async function downscaleBackgroundImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    const maxEdge = 1600;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (w > maxEdge || h > maxEdge) {
      const ratio = Math.min(maxEdge / w, maxEdge / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const StudioEditorView: React.FC<StudioEditorViewProps> = ({
  project,
  customPresets,
  fromView,
  onUpdateProject,
  onDuplicateProject,
  onSaveCustomPreset,
  onOpenInPractice,
  onBack,
}) => {
  const { locale, L } = useI18n();
  const [localName, setLocalName] = useState(project.name);
  const [config, setConfig] = useState<VisualizerConfig>(project.config);
  const [activePresetTemplateId, setActivePresetTemplateId] = useState(project.presetId);
  const [activeTab, setActiveTab] = useState<InspectorTab>('visual');

  const [undoStack, setUndoStack] = useState<VisualizerConfig[]>([]);
  const [redoStack, setRedoStack] = useState<VisualizerConfig[]>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekVersion, setSeekVersion] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);

  // A-B clip loop & export range
  const [clipStartSec, setClipStartSec] = useState<number | null>(null);
  const [clipEndSec, setClipEndSec] = useState<number | null>(null);
  const [loopClip, setLoopClip] = useState(false);

  // Cinema fullscreen & UI modals
  const [cinemaMode, setCinemaMode] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 1024
  );
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isSheetExportOpen, setIsSheetExportOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<ProjectBookmark[]>(() => project.bookmarks ?? []);
  useEffect(() => {
    setBookmarks(project.bookmarks ?? []);
  }, [project.id, project.bookmarks]);

  const [favoritePresetIds, setFavoritePresetIds] = useState<string[]>(() =>
    getFavoritePresetIds()
  );
  const favoritePresetsList = useMemo(() => {
    const allBuiltins = PRESET_FAMILIES.flatMap((f) => f.variants);
    const lookup = new Map<string, { id: string; label: string }>();
    for (const v of allBuiltins) {
      lookup.set(v.id, {
        id: v.id,
        label: `${getPresetDisplayName(v, locale)} · ${getPresetVariantDisplayName(v, locale)}`,
      });
    }
    for (const cp of customPresets) {
      lookup.set(cp.id, { id: cp.id, label: cp.name });
    }
    return favoritePresetIds
      .map((id) => lookup.get(id))
      .filter((item): item is { id: string; label: string } => Boolean(item));
  }, [favoritePresetIds, customPresets, locale]);
  const [studioGuideDismissed, setStudioGuideDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('chordvis_studio_guide_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });

  // Save custom preset modal state
  const [isSavePresetOpen, setIsSavePresetOpen] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetNotice, setPresetNotice] = useState<{
    cn: string;
    en: string;
    canUndo?: boolean;
  } | null>(null);

  // Interactive handles visibility for Canvas-native teaching widgets
  const [editingWidgetHandles, setEditingWidgetHandles] = useState(true);

  // Real Piano / Custom Audio Track state (supports lazy hydration from IndexedDB project_audio store)
  const [loadedCustomAudioBytes, setLoadedCustomAudioBytes] = useState<Uint8Array | undefined>(
    project.customAudioBytes
  );
  const [audioSourceMode, setAudioSourceMode] = useState<ProjectAudioSource>(
    project.preferredAudioSource ??
      (project.customAudioBytes || project.hasCustomAudio ? 'custom' : 'synth')
  );
  const [customAudioOffsetSec, setCustomAudioOffsetSec] = useState<number>(
    project.customAudioOffsetSec ?? 0
  );
  const [customAudioDuration, setCustomAudioDuration] = useState<number | null>(null);

  const audioRef = useRef<MidiAudioEngine | null>(null);
  const customAudioPlayerRef = useRef<CustomAudioTrackPlayer | null>(null);
  const customAudioInputRef = useRef<HTMLInputElement | null>(null);
  const replaceMidiInputRef = useRef<HTMLInputElement | null>(null);
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const stageOuterRef = useRef<HTMLDivElement | null>(null);
  const [stageOuterBounds, setStageOuterBounds] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [stageDragOver, setStageDragOver] = useState(false);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineBarRef = useRef<StudioTimelineBarHandle | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const lastThumbCaptureMsRef = useRef<number>(0);
  const isWidgetInteractingRef = useRef(false);
  const widgetInteractionStartSnapRef = useRef<VisualizerConfig | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const configRef = useRef(config);
  configRef.current = config;
  const localNameRef = useRef(localName);
  localNameRef.current = localName;
  const currentTimeRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const loadedCustomAudioBytesRef = useRef<Uint8Array | undefined>(loadedCustomAudioBytes);
  loadedCustomAudioBytesRef.current = loadedCustomAudioBytes;
  const clipStartRef = useRef(clipStartSec);
  clipStartRef.current = clipStartSec;
  const clipEndRef = useRef(clipEndSec);
  clipEndRef.current = clipEndSec;
  const loopClipRef = useRef(loopClip);
  loopClipRef.current = loopClip;
  const lastPushMetaRef = useRef<{ time: number; key: string | null }>({
    time: 0,
    key: null,
  });
  const priorVisualStateRef = useRef<{
    layoutMode: VisualizerLayoutMode;
    showNoteBars: boolean;
  } | null>(null);

  // Real-Hand Video / Webcam PiP runtime media state (transient, never stored in IndexedDB)
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipStreamRef = useRef<MediaStream | null>(null);
  const pipObjectUrlRef = useRef<string | null>(null);
  const pipVideoInputRef = useRef<HTMLInputElement | null>(null);
  const [pipActiveSource, setPipActiveSource] = useState<'none' | 'webcam' | 'video'>('none');
  const pipActiveSourceRef = useRef<'none' | 'webcam' | 'video'>(pipActiveSource);
  pipActiveSourceRef.current = pipActiveSource;
  const [pipFileName, setPipFileName] = useState<string | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);
  const [pipReadyTick, setPipReadyTick] = useState(0);

  const hasCustomAudio = Boolean(
    (loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0) || project.hasCustomAudio
  );
  const isCustomAudioReady =
    audioSourceMode === 'custom' &&
    Boolean(loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0);

  const trackInfos = useMemo(
    () => getTrackInfosFromParsedMidi(project.parsedMidi),
    [project.parsedMidi]
  );

  const effectiveParsedMidi = useMemo(
    () => resolveEffectiveParsedMidi(project.parsedMidi, config),
    [project.parsedMidi, config.hiddenTracks, config.trackHandOverrides, config.handSplitMidi]
  );

  const hasTrackOverrides = Boolean(
    (config.hiddenTracks && config.hiddenTracks.length > 0) ||
      (config.trackHandOverrides && Object.keys(config.trackHandOverrides).length > 0) ||
      typeof config.handSplitMidi === 'number'
  );

  // Initialize audio engines & reset when project changes
  useEffect(() => {
    const initialEffective = resolveEffectiveParsedMidi(project.parsedMidi, project.config);
    const audio = new MidiAudioEngine();
    audio.setNotes(initialEffective.notes, initialEffective.sustainEvents);
    audio.setInstrument(normalizeInstrumentId(project.config.instrumentId));
    audio.setSpeed(speed);
    audio.setVolume(volume, muted);
    audioRef.current = audio;

    const customPlayer = new CustomAudioTrackPlayer();
    customPlayer.setSpeed(speed);
    customPlayer.setVolume(volume, muted);
    customPlayer.setOffsetSec(project.customAudioOffsetSec ?? 0);
    customAudioPlayerRef.current = customPlayer;

    setLocalName(project.name);
    setConfig(project.config);
    setUndoStack([]);
    setRedoStack([]);
    setClipStartSec(null);
    setClipEndSec(null);
    setLoopClip(false);
    priorVisualStateRef.current = null;
    setActivePresetTemplateId(project.presetId);
    setAudioSourceMode(
      project.preferredAudioSource ??
        (project.customAudioBytes || project.hasCustomAudio ? 'custom' : 'synth')
    );
    setCustomAudioOffsetSec(project.customAudioOffsetSec ?? 0);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setSeekVersion((v) => v + 1);
    timelineBarRef.current?.setTime(0);
    setIsPlaying(false);

    let cancelled = false;
    if (project.customAudioBytes && project.customAudioBytes.byteLength > 0) {
      setLoadedCustomAudioBytes(project.customAudioBytes);
    } else if (project.hasCustomAudio) {
      setLoadedCustomAudioBytes(undefined);
      setCustomAudioDuration(null);
      void loadProjectAudioBytes(project.id).then((bytes) => {
        if (cancelled || !bytes) return;
        setLoadedCustomAudioBytes(bytes);
      });
    } else {
      setLoadedCustomAudioBytes(undefined);
      setCustomAudioDuration(null);
    }

    return () => {
      cancelled = true;
      audio.dispose();
      audioRef.current = null;
      customPlayer.dispose();
      customAudioPlayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Keep MIDI audio engine in sync when MIDI file or track mute/hand filters change
  useEffect(() => {
    audioRef.current?.setNotes(effectiveParsedMidi.notes, effectiveParsedMidi.sustainEvents);
  }, [effectiveParsedMidi]);

  // Keep MIDI audio engine instrument in sync with project config
  useEffect(() => {
    audioRef.current?.setInstrument(normalizeInstrumentId(config.instrumentId));
  }, [config.instrumentId]);

  // Single authoritative loader for custom audio track (avoids double decoding on project open)
  useEffect(() => {
    const player = customAudioPlayerRef.current;
    if (!player) return;
    let cancelled = false;
    if (loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0) {
      void player
        .loadBytes(loadedCustomAudioBytes)
        .then((dur) => {
          if (!cancelled) setCustomAudioDuration(dur);
        })
        .catch(() => {
          if (!cancelled) setCustomAudioDuration(null);
        });
    } else {
      void player.loadBytes(null);
      setCustomAudioDuration(null);
    }
    return () => {
      cancelled = true;
    };
  }, [loadedCustomAudioBytes, project.id]);

  // Close More menu on outside click
  useEffect(() => {
    if (!isMoreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isMoreMenuOpen]);

  // Measure outer stage frame via rAF-deferred ResizeObserver so locked 16:9 / 9:16 / 1:1 boxes never stretch
  useEffect(() => {
    const el = stageOuterRef.current;
    if (!el) return;
    let rafId = 0;
    const syncBounds = () => {
      rafId = 0;
      const w = el.clientWidth;
      const h = el.clientHeight;
      setStageOuterBounds((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncBounds();
    const ro = new ResizeObserver(() => {
      if (rafId) return;
      rafId = requestAnimationFrame(syncBounds);
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Capture an initial lightweight cover thumbnail if this project doesn't have one yet
  useEffect(() => {
    if (project.thumbnailDataUrl) return;
    const timer = window.setTimeout(() => {
      const thumb = captureStageThumbnail(stageCanvasRef.current);
      if (thumb) {
        lastThumbCaptureMsRef.current = Date.now();
        void onUpdateProject({
          ...projectRef.current,
          thumbnailDataUrl: thumb,
        });
      }
    }, 850);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // Sync audio volume, speed & offset
  useEffect(() => {
    audioRef.current?.setVolume(volume, muted);
    customAudioPlayerRef.current?.setVolume(volume, muted);
  }, [volume, muted]);

  useEffect(() => {
    audioRef.current?.setSpeed(speed);
    customAudioPlayerRef.current?.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    customAudioPlayerRef.current?.setOffsetSec(customAudioOffsetSec);
  }, [customAudioOffsetSec]);

  // Debounced auto-save to IndexedDB without stalling sliders on synchronous GPU readback
  const scheduleSave = useCallback(
    (nextName: string, nextConfig: VisualizerConfig) => {
      setSaveStatus('saving');
      if (saveTimeoutRef.current !== null) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = window.setTimeout(async () => {
        saveTimeoutRef.current = null;
        const nowMs = Date.now();
        const shouldRefreshThumb =
          !projectRef.current.thumbnailDataUrl || nowMs - lastThumbCaptureMsRef.current > 15_000;
        const thumb = shouldRefreshThumb
          ? captureStageThumbnail(stageCanvasRef.current) ?? projectRef.current.thumbnailDataUrl
          : projectRef.current.thumbnailDataUrl;
        if (shouldRefreshThumb && thumb) {
          lastThumbCaptureMsRef.current = nowMs;
        }
        await onUpdateProject({
          ...projectRef.current,
          name: nextName.trim() || projectRef.current.name,
          config: nextConfig,
          thumbnailDataUrl: thumb,
          updatedAt: nowMs,
        });
        setSaveStatus('saved');
      }, 450);
    },
    [onUpdateProject]
  );

  const flushPendingSave = useCallback(
    (forceWithThumbnail = false) => {
      const hasPending = saveTimeoutRef.current !== null;
      if (saveTimeoutRef.current !== null) {
        window.clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (!hasPending && !forceWithThumbnail) return;
      const thumb = forceWithThumbnail
        ? captureStageThumbnail(stageCanvasRef.current) ?? projectRef.current.thumbnailDataUrl
        : projectRef.current.thumbnailDataUrl;
      void onUpdateProject({
        ...projectRef.current,
        name: localNameRef.current.trim() || projectRef.current.name,
        config: configRef.current,
        thumbnailDataUrl: thumb,
        updatedAt: Date.now(),
      });
    },
    [onUpdateProject]
  );

  // Flush any pending debounced edits on tab close / reload or component unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      flushPendingSave(false);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushPendingSave(false);
    };
  }, [flushPendingSave]);

  const commitConfigChange = useCallback(
    (updater: (prev: VisualizerConfig) => VisualizerConfig, coalesceKey?: string) => {
      const prev = configRef.current;
      const next = updater(prev);

      // During continuous widget/piano drag, update visual state at 60fps without flooding Undo or IndexedDB
      if (isWidgetInteractingRef.current) {
        setConfig(next);
        configRef.current = next;
        return;
      }

      const now = Date.now();
      const shouldCoalesce =
        Boolean(coalesceKey) &&
        lastPushMetaRef.current.key === coalesceKey &&
        now - lastPushMetaRef.current.time < 350;

      if (!shouldCoalesce) {
        const snapshot = structuredClone(prev);
        setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), snapshot]);
      }
      lastPushMetaRef.current = { time: now, key: coalesceKey ?? null };
      setRedoStack([]);
      setConfig(next);
      configRef.current = next;
      scheduleSave(localNameRef.current, next);
    },
    [scheduleSave]
  );

  const handleWidgetInteractionStart = useCallback(() => {
    isWidgetInteractingRef.current = true;
    widgetInteractionStartSnapRef.current = structuredClone(configRef.current);
  }, []);

  const handleWidgetInteractionEnd = useCallback(() => {
    isWidgetInteractingRef.current = false;
    const startSnap = widgetInteractionStartSnapRef.current;
    widgetInteractionStartSnapRef.current = null;
    if (startSnap) {
      setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), startSnap]);
      setRedoStack([]);
      lastPushMetaRef.current = { time: 0, key: null };
      scheduleSave(localNameRef.current, configRef.current);
    }
  }, [scheduleSave]);

  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const target = prevUndo[prevUndo.length - 1];
      const currentSnap = structuredClone(configRef.current);
      setRedoStack((prevRedo) => [...prevRedo.slice(-(MAX_UNDO_STEPS - 1)), currentSnap]);
      setConfig(target);
      configRef.current = target;
      scheduleSave(localNameRef.current, target);
      lastPushMetaRef.current = { time: 0, key: null };
      return prevUndo.slice(0, -1);
    });
  }, [scheduleSave]);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const target = prevRedo[prevRedo.length - 1];
      const currentSnap = structuredClone(configRef.current);
      setUndoStack((prevUndo) => [...prevUndo.slice(-(MAX_UNDO_STEPS - 1)), currentSnap]);
      setConfig(target);
      configRef.current = target;
      scheduleSave(localNameRef.current, target);
      lastPushMetaRef.current = { time: 0, key: null };
      return prevRedo.slice(0, -1);
    });
  }, [scheduleSave]);

  const showNotice = useCallback(
    (cn: string, en: string, canUndo = false) => {
      setPresetNotice({ cn, en, canUndo });
      window.setTimeout(() => {
        setPresetNotice((prev) => (prev && prev.cn === cn ? null : prev));
      }, canUndo ? 4500 : 3000);
    },
    []
  );

  const persistBookmarks = useCallback(
    (next: ProjectBookmark[]) => {
      setBookmarks(next);
      void onUpdateProject({
        ...projectRef.current,
        bookmarks: next,
        updatedAt: Date.now(),
      });
    },
    [onUpdateProject]
  );

  const handleAddBookmark = useCallback(() => {
    const t = Number(currentTimeRef.current.toFixed(2));
    setBookmarks((prev) => {
      const nextIndex = prev.length + 1;
      const newBm: ProjectBookmark = {
        id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timeSec: t,
        label: locale === 'cn' ? `段落 ${nextIndex}` : `Section ${nextIndex}`,
      };
      const next = [...prev, newBm].sort((a, b) => a.timeSec - b.timeSec);
      void onUpdateProject({
        ...projectRef.current,
        bookmarks: next,
        updatedAt: Date.now(),
      });
      return next;
    });
    showNotice('已添加段落书签（已同步至练习模式）', 'Added section bookmark (synced to Practice)');
  }, [locale, onUpdateProject, showNotice]);

  const handleRenameBookmark = useCallback(
    (id: string, label: string) => {
      const next = bookmarks.map((b) => (b.id === id ? { ...b, label } : b));
      persistBookmarks(next);
    },
    [bookmarks, persistBookmarks]
  );

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      const next = bookmarks.filter((b) => b.id !== id);
      persistBookmarks(next);
    },
    [bookmarks, persistBookmarks]
  );

  const updateConfig = <K extends keyof VisualizerConfig>(key: K, value: VisualizerConfig[K]) => {
    commitConfigChange((prev) => ({ ...prev, [key]: value }), String(key));
  };

  const applySwatch = (swatch: (typeof COLOR_SWATCHES)[number]) => {
    commitConfigChange((prev) => ({
      ...prev,
      primaryColor: swatch.primary,
      secondaryColor: swatch.secondary,
      glowColor: swatch.glow,
      backgroundColor: swatch.bg,
    }));
  };

  const handleNameChange = (val: string) => {
    setLocalName(val);
    scheduleSave(val, config);
  };

  const updatePackaging = (
    updater: (prev: CreatorPackagingConfig) => CreatorPackagingConfig,
    coalesceKey?: string
  ) => {
    commitConfigChange(
      (prev) => ({
        ...prev,
        creatorPackaging: updater(prev.creatorPackaging ?? {}),
      }),
      coalesceKey ?? 'creatorPackaging'
    );
  };

  const updateHandPip = (
    updater: (prev: HandPipConfig) => HandPipConfig,
    coalesceKey?: string
  ) => {
    const defaultPip: HandPipConfig = {
      enabled: false,
      source: 'webcam',
      position: 'top-right',
      scale: 0.3,
      opacity: 0.96,
      mirror: true,
      videoOffsetSec: 0,
    };
    commitConfigChange(
      (prev) => ({
        ...prev,
        handPip: updater(prev.handPip ?? defaultPip),
      }),
      coalesceKey ?? 'handPip'
    );
  };

  const stopPipMedia = useCallback((disableConfig = false) => {
    if (pipStreamRef.current) {
      pipStreamRef.current.getTracks().forEach((t) => t.stop());
      pipStreamRef.current = null;
    }
    if (pipVideoRef.current) {
      pipVideoRef.current.pause();
      pipVideoRef.current.srcObject = null;
      pipVideoRef.current.removeAttribute('src');
      pipVideoRef.current.load();
    }
    if (pipObjectUrlRef.current) {
      URL.revokeObjectURL(pipObjectUrlRef.current);
      pipObjectUrlRef.current = null;
    }
    setPipActiveSource('none');
    setPipFileName(null);
    setPipError(null);
    setPipReadyTick((t) => t + 1);
    if (disableConfig) {
      commitConfigChange(
        (prev) => ({
          ...prev,
          handPip: prev.handPip ? { ...prev.handPip, enabled: false } : undefined,
        }),
        'handPip'
      );
    }
  }, [commitConfigChange]);

  useEffect(() => {
    return () => {
      if (pipStreamRef.current) {
        pipStreamRef.current.getTracks().forEach((t) => t.stop());
        pipStreamRef.current = null;
      }
      if (pipObjectUrlRef.current) {
        URL.revokeObjectURL(pipObjectUrlRef.current);
        pipObjectUrlRef.current = null;
      }
    };
  }, []);

  const ensurePipVideoEl = (): HTMLVideoElement => {
    if (!pipVideoRef.current) {
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'auto';
      pipVideoRef.current = vid;
    }
    return pipVideoRef.current;
  };

  const handleStartWebcamPip = async () => {
    setPipError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPipError(
        L(
          '当前浏览器环境不支持摄像头采集（需 HTTPS 或本地安全上下文）。',
          'Webcam capture is unavailable in this browser context (requires HTTPS or localhost).'
        )
      );
      return;
    }
    try {
      stopPipMedia(false);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      pipStreamRef.current = stream;
      const vid = ensurePipVideoEl();
      vid.srcObject = stream;
      await vid.play();
      setPipActiveSource('webcam');
      setPipReadyTick((t) => t + 1);
      updateHandPip((prev) => ({
        ...prev,
        enabled: true,
        source: 'webcam',
      }));
      showNotice('已开启实拍手部摄像头画中画', 'Webcam hand PiP enabled');
    } catch {
      setPipError(
        L(
          '无法访问摄像头：请检查浏览器权限或确认未在沙箱中禁用摄像头。',
          'Could not access webcam: check camera permissions or iframe camera policy.'
        )
      );
    }
  };

  const handleImportHandVideoPip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPipError(null);
    try {
      stopPipMedia(false);
      const url = URL.createObjectURL(file);
      pipObjectUrlRef.current = url;
      const vid = ensurePipVideoEl();
      vid.srcObject = null;
      vid.src = url;
      vid.muted = true;
      vid.playsInline = true;
      await new Promise<void>((resolve, reject) => {
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onErr = () => {
          cleanup();
          reject(new Error('video load failed'));
        };
        const cleanup = () => {
          vid.removeEventListener('loadeddata', onLoaded);
          vid.removeEventListener('error', onErr);
        };
        vid.addEventListener('loadeddata', onLoaded, { once: true });
        vid.addEventListener('error', onErr, { once: true });
        vid.load();
      });
      const offset = configRef.current.handPip?.videoOffsetSec ?? 0;
      const targetSec = Math.max(0, Math.min(Math.max(0, vid.duration - 0.02), currentTimeRef.current + offset));
      vid.currentTime = targetSec;
      setPipActiveSource('video');
      setPipFileName(file.name);
      setPipReadyTick((t) => t + 1);
      updateHandPip((prev) => ({
        ...prev,
        enabled: true,
        source: 'video',
      }));
      showNotice('已导入实拍手部视频，支持同步预览与 MP4 合成导出', 'Imported hand video — ready for live preview & MP4 export');
    } catch {
      stopPipMedia(false);
      setPipError(
        L(
          '视频解码失败，请使用标准 MP4 (H.264) / WebM / MOV 视频文件。',
          'Failed to decode video. Please use standard MP4 (H.264), WebM, or MOV.'
        )
      );
    }
  };

  // Sync imported real-hand video file with Studio playback state, speed, and scrub time
  useEffect(() => {
    if (pipActiveSource !== 'video' || !pipVideoRef.current) return;
    const vid = pipVideoRef.current;
    if (!Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const offset = config.handPip?.videoOffsetSec ?? 0;
    const targetSec = Math.max(0, Math.min(Math.max(0, vid.duration - 0.02), currentTime + offset));
    vid.playbackRate = Math.max(0.25, Math.min(2, speed));
    if (isPlaying) {
      if (Math.abs(vid.currentTime - targetSec) > 0.25) {
        vid.currentTime = targetSec;
      }
      if (vid.paused) {
        void vid.play().catch(() => {});
      }
    } else {
      if (!vid.paused) vid.pause();
      if (Math.abs(vid.currentTime - targetSec) > 0.03) {
        const onSeeked = () => setPipReadyTick((t) => t + 1);
        vid.addEventListener('seeked', onSeeked, { once: true });
        vid.currentTime = targetSec;
      }
    }
  }, [pipActiveSource, isPlaying, speed, currentTime, config.handPip?.videoOffsetSec]);

  const handleUploadBgImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await downscaleBackgroundImage(file);
      updatePackaging((prev) => ({
        ...prev,
        backgroundMode: 'image',
        backgroundImageDataUrl: dataUrl,
        backgroundBlur: prev.backgroundBlur ?? 6,
        backgroundDim: prev.backgroundDim ?? 0.55,
      }));
      showNotice('已应用自定义舞台背景图', 'Applied custom stage background image');
    } catch {
      showNotice('图片读取失败，请更换 JPG/PNG/WebP 图片', 'Failed to load image file');
    }
  };

  const applySceneRecipe = (recipeId: 'bilibili-4k' | 'douyin-teach' | 'chroma-obs' | 'minimal-stage') => {
    commitConfigChange((prev) => {
      if (recipeId === 'bilibili-4k') {
        return {
          ...prev,
          aspectRatio: '16:9',
          layoutMode: prev.layoutMode === 'teaching' ? 'waterfall' : prev.layoutMode,
          showNoteBars: true,
          particlesEnabled: true,
          showKeyboard: true,
          creatorPackaging: {
            ...(prev.creatorPackaging ?? {}),
            backgroundMode: prev.creatorPackaging?.backgroundMode === 'image' ? 'image' : 'default',
            titleCard: {
              enabled: true,
              title: localNameRef.current.trim() || projectRef.current.name,
              subtitle: `Piano · ${projectRef.current.parsedMidi.bpm} BPM`,
              position: 'top-left',
              opacity: 0.92,
              fadeAfterSec: 8,
            },
          },
        };
      }
      if (recipeId === 'douyin-teach') {
        const nextWidgets = applyTeachingLayoutTemplate(prev.teachingWidgets, 'vertical-short');
        return {
          ...prev,
          aspectRatio: '9:16',
          layoutMode: 'teaching',
          showKeyboard: true,
          showKeyLabels: true,
          showNoteBars: false,
          particlesEnabled: false,
          teachingWidgets: nextWidgets,
        };
      }
      if (recipeId === 'chroma-obs') {
        return {
          ...prev,
          aspectRatio: prev.aspectRatio ?? '16:9',
          layoutMode: prev.layoutMode === 'teaching' ? 'waterfall' : prev.layoutMode,
          showNoteBars: true,
          ambientDustEnabled: false,
          lightBeamEnabled: false,
          creatorPackaging: {
            ...(prev.creatorPackaging ?? {}),
            backgroundMode: 'chroma-green',
          },
        };
      }
      // minimal-stage
      const curW = ensureTeachingWidgets(prev.teachingWidgets);
      return {
        ...prev,
        layoutMode: prev.layoutMode === 'teaching' ? 'waterfall' : prev.layoutMode,
        showNoteBars: true,
        particlesEnabled: true,
        backgroundStyle: 'pure-solid',
        teachingWidgets: {
          chord: { ...curW.chord, visible: false },
          staff: { ...curW.staff, visible: false },
          jianpu: { ...curW.jianpu, visible: false },
        },
        creatorPackaging: {
          ...(prev.creatorPackaging ?? {}),
          backgroundMode: 'default',
          titleCard: prev.creatorPackaging?.titleCard
            ? { ...prev.creatorPackaging.titleCard, enabled: false }
            : undefined,
          showBrandBadge: false,
        },
      };
    });
    const labels: Record<typeof recipeId, [string, string]> = {
      'bilibili-4k': ['已套用「B站 4K 横屏成片」场景配方', 'Applied Bilibili / YouTube 16:9 recipe'],
      'douyin-teach': ['已套用「抖音/小红书竖屏教学」场景配方', 'Applied 9:16 Vertical Teaching recipe'],
      'chroma-obs': ['已切换至「绿幕抠像通道 (#00FF00)」', 'Switched to Chroma Key Green Screen (#00FF00)'],
      'minimal-stage': ['已套用「极简纯享舞台」配方', 'Applied Minimal Clean Stage recipe'],
    };
    showNotice(labels[recipeId][0], labels[recipeId][1], true);
  };

  const handleResetPreset = () => {
    const basePreset = getPresetById(project.presetId, customPresets);
    const cloned = structuredClone(basePreset.config);
    setActivePresetTemplateId(basePreset.id);
    priorVisualStateRef.current = null;
    commitConfigChange(() => cloned);
    showNotice('已重置为初始预设', 'Reset to initial preset', true);
  };

  const handleApplyTeachingTemplate = (templateId: TeachingLayoutTemplateId) => {
    commitConfigChange((prev) => {
      const nextWidgets = applyTeachingLayoutTemplate(prev.teachingWidgets, templateId);
      const nextRatio: StageAspectRatio | undefined =
        templateId === 'vertical-short' ? '9:16' : prev.aspectRatio;
      return {
        ...prev,
        aspectRatio: nextRatio,
        teachingWidgets: nextWidgets,
      };
    });
  };

  const replaceTrackWithFile = async (file: File) => {
    try {
      const { parsedMidi, midiBytes, formatLabel } = await parseMusicFile(file);
      stopAllAudio();
      setIsPlaying(false);
      setCurrentTime(0);
      setClipStartSec(null);
      setClipEndSec(null);
      setLoopClip(false);
      setSaveStatus('saving');
      const cleanedConfig: VisualizerConfig = {
        ...configRef.current,
        hiddenTracks: undefined,
        trackHandOverrides: undefined,
        handSplitMidi: undefined,
      };
      setConfig(cleanedConfig);
      configRef.current = cleanedConfig;
      await onUpdateProject({
        ...projectRef.current,
        midiFileName: file.name,
        midiSourceType: 'upload',
        midiBytes,
        parsedMidi,
        config: cleanedConfig,
        updatedAt: Date.now(),
      });
      setSaveStatus('saved');
      showNotice(
        `已替换曲目 (${formatLabel})：${file.name}`,
        `Replaced track (${formatLabel}): ${file.name}`
      );
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : '乐谱文件解析失败，请确认格式有效',
        err instanceof Error ? err.message : 'Failed to parse score file'
      );
    }
  };

  const handleReplaceMidiFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await replaceTrackWithFile(file);
  };

  const teachingWidgets = ensureTeachingWidgets(config.teachingWidgets);

  const handleUpdateWidgets = (nextWidgets: TeachingWidgetsConfig) => {
    commitConfigChange((prev) => ({ ...prev, teachingWidgets: nextWidgets }), 'teachingWidgets');
  };

  const handleToggleWidget = (key: 'chord' | 'staff' | 'jianpu') => {
    const cur = ensureTeachingWidgets(config.teachingWidgets);
    const next: TeachingWidgetsConfig = {
      ...cur,
      [key]: {
        ...cur[key],
        visible: !cur[key].visible,
      },
    };
    commitConfigChange((prev) => ({ ...prev, teachingWidgets: next }));
  };

  const handleResetWidgets = () => {
    commitConfigChange((prev) => ({
      ...prev,
      teachingWidgets: cloneDefaultTeachingWidgets(true),
    }));
  };

  const switchLayoutMode = (targetLayout: VisualizerLayoutMode) => {
    commitConfigChange((prev) => {
      if (targetLayout === 'teaching') {
        const wasTeaching = prev.layoutMode === 'teaching';
        if (!wasTeaching) {
          priorVisualStateRef.current = {
            layoutMode: prev.layoutMode,
            showNoteBars: prev.showNoteBars ?? true,
          };
        }
        const curW = ensureTeachingWidgets(prev.teachingWidgets);
        const nextWidgets: TeachingWidgetsConfig = wasTeaching
          ? curW
          : {
              chord: { ...curW.chord, visible: true },
              staff: { ...curW.staff, visible: true },
              jianpu: { ...curW.jianpu, visible: true },
            };
        return {
          ...prev,
          layoutMode: 'teaching',
          showKeyboard: true,
          showKeyLabels: true,
          showNoteBars: false,
          particlesEnabled: false,
          teachingWidgets: nextWidgets,
        };
      }

      const leavingTeaching = prev.layoutMode === 'teaching';
      const curW = ensureTeachingWidgets(prev.teachingWidgets);
      const nextWidgets = leavingTeaching
        ? {
            chord: { ...curW.chord, visible: false },
            staff: { ...curW.staff, visible: false },
            jianpu: { ...curW.jianpu, visible: false },
          }
        : prev.teachingWidgets;

      const prior = priorVisualStateRef.current;
      if (leavingTeaching && prior) {
        priorVisualStateRef.current = null;
        return {
          ...prev,
          layoutMode: targetLayout,
          showNoteBars: prior.showNoteBars,
          particlesEnabled: true,
          teachingWidgets: nextWidgets,
        };
      }
      return {
        ...prev,
        layoutMode: targetLayout,
        particlesEnabled: true,
        showNoteBars: leavingTeaching ? true : prev.showNoteBars,
        teachingWidgets: nextWidgets,
      };
    });
  };

  const handleToggleTeachingMode = () => {
    if (config.layoutMode === 'teaching') {
      const targetLayout =
        priorVisualStateRef.current && priorVisualStateRef.current.layoutMode !== 'teaching'
          ? priorVisualStateRef.current.layoutMode
          : 'waterfall';
      switchLayoutMode(targetLayout);
    } else {
      switchLayoutMode('teaching');
    }
  };

  const handleApplyPresetTemplate = (presetId: string) => {
    const template = getPresetById(presetId, customPresets);
    setActivePresetTemplateId(template.id);
    priorVisualStateRef.current = null;
    commitConfigChange((prev) => {
      const switchingToTeaching = template.config.layoutMode === 'teaching';
      const leavingTeaching = prev.layoutMode === 'teaching' && !switchingToTeaching;
      const curW = ensureTeachingWidgets(prev.teachingWidgets);
      const nextTeachingWidgets: TeachingWidgetsConfig | undefined = switchingToTeaching
        ? structuredClone(template.config.teachingWidgets ?? cloneDefaultTeachingWidgets(true))
        : template.config.teachingWidgets
        ? structuredClone(template.config.teachingWidgets)
        : leavingTeaching
        ? {
            chord: { ...curW.chord, visible: false },
            staff: { ...curW.staff, visible: false },
            jianpu: { ...curW.jianpu, visible: false },
          }
        : prev.teachingWidgets;
      return {
        ...structuredClone(template.config),
        midiOriginalKey: prev.midiOriginalKey ?? 0,
        fingeringDisplayKey: prev.fingeringDisplayKey ?? 0,
        fingeringOctaveShift: prev.fingeringOctaveShift ?? 0,
        keyLabelScale: template.isCustom
          ? (template.config.keyLabelScale ?? 1)
          : (prev.keyLabelScale ?? 1),
        teachingWidgets: nextTeachingWidgets,
        hiddenTracks: prev.hiddenTracks,
        trackHandOverrides: prev.trackHandOverrides,
        handSplitMidi: prev.handSplitMidi,
        creatorPackaging: prev.creatorPackaging,
        handPip: prev.handPip,
      };
    });
  };

  const handleOpenSavePresetModal = () => {
    const basePreset = getPresetById(project.presetId, customPresets);
    setPresetNameInput(
      `${localName.trim() || getPresetDisplayName(basePreset, locale)} · ${L('自定义', 'Custom')}`
    );
    setIsSavePresetOpen(true);
  };

  const handleConfirmSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetNameInput.trim();
    if (!trimmed) return;
    const now = Date.now();
    const newPreset: VisualizerPreset = {
      id: `custom_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      subtitle: 'Custom Preset',
      description: L(
        `基于「${localName}」参数微调保存的本地自定义预设。`,
        `Custom preset tuned and saved locally from "${localName}".`
      ),
      styleLabel: buildPresetStyleLabel(config),
      config: structuredClone(config),
      isCustom: true,
      createdAt: now,
      updatedAt: now,
    };
    await onSaveCustomPreset(newPreset);
    setIsSavePresetOpen(false);
    setPresetNotice({
      cn: `已保存预设「${trimmed}」至本地`,
      en: `Saved preset "${trimmed}" locally`,
    });
    window.setTimeout(() => setPresetNotice(null), 3200);
  };

  const handleExportCurrentPreset = () => {
    exportPresetToFile(localName || L('自定义预设', 'Custom Preset'), config);
    setPresetNotice({
      cn: '已导出当前预设 JSON 文件',
      en: 'Exported preset JSON file',
    });
    window.setTimeout(() => setPresetNotice(null), 2800);
  };

  const startActiveAudio = useCallback(
    (atTimeSec: number, modeOverride?: ProjectAudioSource) => {
      const mode = modeOverride ?? audioSourceMode;
      const bytes = loadedCustomAudioBytesRef.current;
      const useCustom =
        mode === 'custom' &&
        Boolean(bytes && bytes.byteLength > 0) &&
        Boolean(customAudioPlayerRef.current?.hasBuffer());

      if (useCustom) {
        audioRef.current?.stop();
        customAudioPlayerRef.current?.start(atTimeSec);
      } else {
        customAudioPlayerRef.current?.stop();
        audioRef.current?.start(atTimeSec);
      }
    },
    [audioSourceMode]
  );

  const stopAllAudio = useCallback(() => {
    audioRef.current?.stop();
    customAudioPlayerRef.current?.stop();
  }, []);

  const handleSwitchAudioSource = async (nextSource: ProjectAudioSource) => {
    setAudioSourceMode(nextSource);
    if (isPlayingRef.current) {
      startActiveAudio(currentTimeRef.current, nextSource);
    }
    setSaveStatus('saving');
    await onUpdateProject({
      ...projectRef.current,
      name: localName.trim() || projectRef.current.name,
      config,
      preferredAudioSource: nextSource,
      updatedAt: Date.now(),
    });
    setSaveStatus('saved');
  };

  const handleAttachOrUpdateCustomAudio = async (
    payload: {
      bytes: Uint8Array;
      mimeType: string;
      name: string;
      offsetSec: number;
    } | null
  ) => {
    stopAllAudio();
    setIsPlaying(false);
    setSaveStatus('saving');
    if (payload) {
      setLoadedCustomAudioBytes(payload.bytes);
      setAudioSourceMode('custom');
      setCustomAudioOffsetSec(payload.offsetSec);
      await onUpdateProject({
        ...projectRef.current,
        name: localName.trim() || projectRef.current.name,
        config,
        hasCustomAudio: true,
        customAudioBytes: payload.bytes,
        customAudioMimeType: payload.mimeType,
        customAudioName: payload.name,
        customAudioOffsetSec: payload.offsetSec,
        preferredAudioSource: 'custom',
        updatedAt: Date.now(),
      });
    } else {
      setLoadedCustomAudioBytes(undefined);
      setAudioSourceMode('synth');
      setCustomAudioOffsetSec(0);
      await onUpdateProject({
        ...projectRef.current,
        name: localName.trim() || projectRef.current.name,
        config,
        hasCustomAudio: false,
        customAudioBytes: undefined,
        customAudioMimeType: undefined,
        customAudioName: undefined,
        customAudioOffsetSec: 0,
        preferredAudioSource: 'synth',
        updatedAt: Date.now(),
      });
    }
    setSaveStatus('saved');
  };

  const handleUploadCustomAudioInStudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    await handleAttachOrUpdateCustomAudio({
      bytes: new Uint8Array(buf),
      mimeType: file.type || 'audio/wav',
      name: file.name,
      offsetSec: customAudioOffsetSec,
    });
  };

  const handleOffsetChange = async (offsetSec: number) => {
    setCustomAudioOffsetSec(offsetSec);
    setSaveStatus('saving');
    await onUpdateProject({
      ...projectRef.current,
      name: localName.trim() || projectRef.current.name,
      config,
      customAudioOffsetSec: offsetSec,
      updatedAt: Date.now(),
    });
    setSaveStatus('saved');
  };

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      const pauseAt = currentTimeRef.current;
      setCurrentTime(pauseAt);
      timelineBarRef.current?.setTime(pauseAt);
      setIsPlaying(false);
      stopAllAudio();
    } else {
      const dur = projectRef.current.parsedMidi.duration;
      let startAt = currentTimeRef.current >= dur + 0.8 ? 0 : currentTimeRef.current;
      if (
        loopClipRef.current &&
        clipStartRef.current !== null &&
        clipEndRef.current !== null &&
        clipEndRef.current > clipStartRef.current + 0.25 &&
        (startAt < clipStartRef.current || startAt >= clipEndRef.current)
      ) {
        startAt = clipStartRef.current;
      }
      currentTimeRef.current = startAt;
      setCurrentTime(startAt);
      setSeekVersion((v) => v + 1);
      timelineBarRef.current?.setTime(startAt);
      setIsPlaying(true);
      startActiveAudio(startAt);
    }
  }, [startActiveAudio, stopAllAudio]);

  const handleRestart = useCallback(() => {
    const target =
      loopClipRef.current && clipStartRef.current !== null ? clipStartRef.current : 0;
    currentTimeRef.current = target;
    setCurrentTime(target);
    setSeekVersion((v) => v + 1);
    timelineBarRef.current?.setTime(target);
    if (isPlayingRef.current) {
      startActiveAudio(target);
    } else {
      audioRef.current?.seek(target);
      customAudioPlayerRef.current?.seek(target);
    }
  }, [startActiveAudio]);

  const handleScrub = useCallback(
    (val: number) => {
      const clamped = Math.max(0, Math.min(projectRef.current.parsedMidi.duration + 1.5, val));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      setSeekVersion((v) => v + 1);
      timelineBarRef.current?.setTime(clamped);
      if (isPlayingRef.current) {
        startActiveAudio(clamped);
      } else {
        audioRef.current?.seek(clamped);
        customAudioPlayerRef.current?.seek(clamped);
      }
    },
    [startActiveAudio]
  );

  const handleSetClipStart = useCallback(() => {
    const t = Number(currentTimeRef.current.toFixed(1));
    setClipStartSec(t);
    if (clipEndRef.current !== null && clipEndRef.current <= t + 0.25) {
      setClipEndSec(Number(Math.min(projectRef.current.parsedMidi.duration, t + 10).toFixed(1)));
    }
    showNotice(`已设片段起点 A (${t.toFixed(1)}s)`, `Set clip start A (${t.toFixed(1)}s)`);
  }, [showNotice]);

  const handleSetClipEnd = useCallback(() => {
    const t = Number(Math.max(0.5, currentTimeRef.current).toFixed(1));
    if (clipStartRef.current === null || clipStartRef.current >= t - 0.25) {
      setClipStartSec(Math.max(0, Number((t - 10).toFixed(1))));
    }
    setClipEndSec(t);
    setLoopClip(true);
    showNotice(`已设片段终点 B (${t.toFixed(1)}s) 并开启循环`, `Set clip end B (${t.toFixed(1)}s) & loop on`);
  }, [showNotice]);

  // Global Studio keyboard shortcuts (Space, arrows, 0/Home, M, F, H, [/], ?, Undo/Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSavePresetOpen) {
          setIsSavePresetOpen(false);
          return;
        }
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        if (isMoreMenuOpen) {
          setIsMoreMenuOpen(false);
          return;
        }
        if (cinemaMode) {
          setCinemaMode(false);
          return;
        }
      }
      if (isExportOpen || isSavePresetOpen) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const lower = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && lower === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleScrub(currentTimeRef.current - (e.shiftKey ? 1 : 5));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleScrub(currentTimeRef.current + (e.shiftKey ? 1 : 5));
      } else if (e.key === 'Home' || e.key === '0') {
        e.preventDefault();
        handleRestart();
      } else if (lower === 'm') {
        e.preventDefault();
        setMuted((v) => !v);
      } else if (lower === 'f') {
        e.preventDefault();
        setCinemaMode((v) => !v);
      } else if (lower === 'h') {
        e.preventDefault();
        setEditingWidgetHandles((v) => !v);
      } else if (lower === 'b') {
        e.preventDefault();
        handleAddBookmark();
      } else if (e.key === '[') {
        e.preventDefault();
        handleSetClipStart();
      } else if (e.key === ']') {
        e.preventDefault();
        handleSetClipEnd();
      } else if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleUndo,
    handleRedo,
    isSavePresetOpen,
    isShortcutsOpen,
    isMoreMenuOpen,
    isExportOpen,
    cinemaMode,
    togglePlay,
    handleScrub,
    handleRestart,
    handleAddBookmark,
    handleSetClipStart,
    handleSetClipEnd,
  ]);

  const handleAudioSync = useCallback(
    (t: number) => {
      currentTimeRef.current = t;
      if (
        loopClipRef.current &&
        clipStartRef.current !== null &&
        clipEndRef.current !== null &&
        clipEndRef.current > clipStartRef.current + 0.25 &&
        t >= clipEndRef.current
      ) {
        const loopStart = clipStartRef.current;
        currentTimeRef.current = loopStart;
        setCurrentTime(loopStart);
        setSeekVersion((v) => v + 1);
        timelineBarRef.current?.setTime(loopStart);
        startActiveAudio(loopStart);
        return;
      }
      if (isCustomAudioReady) {
        customAudioPlayerRef.current?.syncSongTime(t);
      } else {
        audioRef.current?.syncSongTime(t);
      }
      // Lightweight drift guard for local hand-video PiP during playback (no React state update)
      if (pipActiveSourceRef.current === 'video' && pipVideoRef.current && isPlayingRef.current) {
        const vid = pipVideoRef.current;
        if (Number.isFinite(vid.duration) && vid.duration > 0) {
          const offset = configRef.current.handPip?.videoOffsetSec ?? 0;
          const targetSec = Math.max(0, Math.min(Math.max(0, vid.duration - 0.02), t + offset));
          if (Math.abs(vid.currentTime - targetSec) > 0.35) {
            vid.currentTime = targetSec;
          }
        }
      }
    },
    [isCustomAudioReady, startActiveAudio]
  );

  // Imperative timeline clock update — zero React re-renders on StudioEditorView during playback
  const handleTimeUpdate = useCallback((t: number) => {
    currentTimeRef.current = t;
    timelineBarRef.current?.setTime(t);
  }, []);

  const handleEnded = useCallback(() => {
    if (
      loopClipRef.current &&
      clipStartRef.current !== null &&
      clipEndRef.current !== null &&
      clipEndRef.current > clipStartRef.current + 0.25
    ) {
      const start = clipStartRef.current;
      currentTimeRef.current = start;
      setCurrentTime(start);
      setSeekVersion((v) => v + 1);
      timelineBarRef.current?.setTime(start);
      startActiveAudio(start);
      return;
    }
    const endT = currentTimeRef.current;
    setCurrentTime(endT);
    timelineBarRef.current?.setTime(endT);
    setIsPlaying(false);
    stopAllAudio();
  }, [startActiveAudio, stopAllAudio]);

  const stageAspectRatio: StageAspectRatio = config.aspectRatio ?? 'auto';
  const exportInitialAspectRatio: ExportAspectRatio =
    stageAspectRatio === '9:16' || stageAspectRatio === '1:1' ? stageAspectRatio : '16:9';
  const activeClipRange =
    clipStartSec !== null && clipEndSec !== null && clipEndSec > clipStartSec + 0.25
      ? { startSec: clipStartSec, endSec: clipEndSec }
      : null;

  // Mathematically exact aspect-ratio box computed from measured outer stage bounds (never warps on widescreen or sidebar collapse)
  const stageBoxStyle: React.CSSProperties = (() => {
    if (stageAspectRatio === 'auto') {
      return { width: '100%', height: '100%' };
    }
    const ratio =
      stageAspectRatio === '16:9' ? 16 / 9 : stageAspectRatio === '9:16' ? 9 / 16 : 1;
    if (stageOuterBounds.w > 0 && stageOuterBounds.h > 0) {
      const fitW = Math.min(stageOuterBounds.w, stageOuterBounds.h * ratio);
      const fitH = fitW / ratio;
      return {
        width: `${Math.max(120, Math.floor(fitW))}px`,
        height: `${Math.max(120, Math.floor(fitH))}px`,
      };
    }
    return {
      aspectRatio: stageAspectRatio === '16:9' ? '16 / 9' : stageAspectRatio === '9:16' ? '9 / 16' : '1 / 1',
      maxWidth: '100%',
      maxHeight: '100%',
    };
  })();

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#08090D] text-zinc-100 overflow-hidden">
      {/* Hidden Replace Score / MIDI File Input */}
      <input
        ref={replaceMidiInputRef}
        type="file"
        accept={SUPPORTED_MUSIC_ACCEPT}
        onChange={handleReplaceMidiFile}
        className="hidden"
      />

      {/* Studio Top Bar */}
      <header className="h-14 px-3 sm:px-5 border-b border-white/[0.08] bg-[#0C0E14] flex items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopAllAudio();
              setIsPlaying(false);
              flushPendingSave(true);
              onBack();
            }}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{getBackLabel(fromView, locale)}</span>
          </button>

          <span className="text-white/15 select-none hidden sm:inline" aria-hidden="true">/</span>

          <input
            type="text"
            value={localName}
            onChange={(e) => handleNameChange(e.target.value)}
            aria-label={L('作品名称', 'Project name')}
            className="bg-transparent text-sm font-semibold text-white px-2 py-1 rounded-md border border-transparent hover:border-white/10 focus:border-[#F2B705] focus:bg-[#08090D] focus:outline-none truncate max-w-[140px] sm:max-w-[240px]"
          />

          <span className="hidden xl:inline-flex items-center gap-1 text-xs text-zinc-500 whitespace-nowrap shrink-0">
            {saveStatus === 'saving' ? (
              L('保存中...', 'Saving...')
            ) : (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                {L('已保存', 'Saved')}
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Undo / Redo History Controls (accessible on all viewports) */}
          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#08090D] p-0.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title={L('撤销参数调整 (Ctrl/Cmd+Z)', 'Undo parameter change (Ctrl/Cmd+Z)')}
              aria-label={L('撤销', 'Undo')}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title={L('重做参数调整 (Ctrl/Cmd+Shift+Z)', 'Redo parameter change (Ctrl/Cmd+Shift+Z)')}
              aria-label={L('重做', 'Redo')}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Instrument Timbre Picker */}
          <InstrumentSelector
            value={config.instrumentId}
            onChange={(nextId: InstrumentId) => {
              updateConfig('instrumentId', nextId);
              saveStoredInstrumentId(nextId);
              audioRef.current?.setInstrument(nextId);
              if (!isPlaying && !muted && !isCustomAudioReady) {
                audioRef.current?.playPreviewNote(60, 0.72);
              }
            }}
          />

          {/* Compact Aspect Ratio Select for Mobile / Narrow Viewports */}
          <select
            value={stageAspectRatio}
            onChange={(e) => updateConfig('aspectRatio', e.target.value as StageAspectRatio)}
            aria-label={L('画布画幅比例', 'Stage aspect ratio')}
            className="md:hidden h-8 px-1.5 rounded-lg bg-[#08090D] border border-white/[0.08] text-[11px] font-mono text-zinc-200 focus:border-[#F2B705] focus:outline-none"
          >
            <option value="auto">{L('自适应', 'Auto')}</option>
            <option value="16:9">16:9</option>
            <option value="9:16">9:16</option>
            <option value="1:1">1:1</option>
          </select>

          {/* Quick Aspect Ratio Switcher (Desktop) */}
          <div
            className="hidden md:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08]"
            role="group"
            aria-label={L('画布画幅比例', 'Stage aspect ratio')}
          >
            {(
              [
                { id: 'auto', label: L('自适应', 'Auto') },
                { id: '16:9', label: '16:9' },
                { id: '9:16', label: '9:16' },
                { id: '1:1', label: '1:1' },
              ] as { id: StageAspectRatio; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateConfig('aspectRatio', opt.id)}
                className={`px-2 py-1 text-[11px] font-mono rounded transition-colors whitespace-nowrap ${
                  stageAspectRatio === opt.id
                    ? 'bg-[#F2B705]/20 text-[#F2B705] font-medium'
                    : 'text-zinc-400 hover:text-white'
                }`}
                title={L(`切换画布预览与导出比例：${opt.label}`, `Preview & export aspect ratio: ${opt.label}`)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Right Inspector Collapse / Expand Toggle */}
          <button
            type="button"
            onClick={() => setCinemaMode((v) => !v)}
            className={`flex items-center justify-center w-8 h-8 rounded-lg border transition-colors shrink-0 ${
              cinemaMode
                ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
                : 'border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
            title={
              cinemaMode
                ? L('展开右侧操作面板 (F)', 'Expand right inspector panel (F)')
                : L('向右折叠操作面板 (F)', 'Collapse right inspector panel (F)')
            }
            aria-label={
              cinemaMode
                ? L('展开右侧操作面板', 'Expand right inspector panel')
                : L('向右折叠操作面板', 'Collapse right inspector panel')
            }
            aria-expanded={!cinemaMode}
          >
            {cinemaMode ? (
              <PanelRightOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelRightClose className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              stopAllAudio();
              setIsPlaying(false);
              flushPendingSave(false);
              onOpenInPractice();
            }}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-200 hover:text-white border border-white/[0.1] hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
            title={L('带着当前曲目与视觉参数前往练习模式', 'Open this song and visual settings in Practice mode')}
          >
            <GraduationCap className="w-3.5 h-3.5 text-[#F2B705]" />
            {L('去练琴', 'Practice')}
          </button>

          {/* More Actions Dropdown Menu */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setIsMoreMenuOpen((v) => !v)}
              className="w-8 h-8 rounded-lg border border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center justify-center transition-colors"
              aria-label={L('更多工程操作', 'More project actions')}
              aria-expanded={isMoreMenuOpen}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {isMoreMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl bg-[#12151F] border border-white/[0.12] shadow-2xl py-1.5 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    stopAllAudio();
                    setIsPlaying(false);
                    flushPendingSave(false);
                    onOpenInPractice();
                  }}
                  className="sm:hidden w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <GraduationCap className="w-3.5 h-3.5 text-[#F2B705]" />
                  {L('去练琴模式', 'Open in Practice Mode')}
                </button>
                <div className="sm:hidden my-1 border-t border-white/[0.07]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    replaceMidiInputRef.current?.click();
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <FileMusic className="w-3.5 h-3.5 text-[#F2B705]" />
                  {L('替换 MIDI 曲目（保留样式）', 'Replace MIDI File')}
                </button>
                {onDuplicateProject && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      void onDuplicateProject({
                        ...projectRef.current,
                        name: localName.trim() || projectRef.current.name,
                        config,
                        customAudioBytes: loadedCustomAudioBytes,
                      });
                    }}
                    className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                  >
                    <Copy className="w-3.5 h-3.5 text-zinc-400" />
                    {L('创建作品副本', 'Duplicate Project')}
                  </button>
                )}
                <div className="my-1 border-t border-white/[0.07]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    handleOpenSavePresetModal();
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-[#F2B705]" />
                  {L('保存当前样式为预设', 'Save Style as Preset')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    handleExportCurrentPreset();
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-400" />
                  {L('导出预设参数 JSON', 'Export Preset JSON')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setIsMoreMenuOpen(false);
                    try {
                      const shareUrl = encodePresetRecipeToUrl(localName || project.name, config);
                      await navigator.clipboard?.writeText(shareUrl);
                      showNotice('已复制风格配方分享链接', 'Copied shareable preset recipe link');
                    } catch {
                      showNotice('复制失败，请检查浏览器剪贴板权限', 'Clipboard copy failed');
                    }
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#F2B705]" />
                  {L('复制风格配方分享链接', 'Copy Shareable Style Link')}
                </button>
                <div className="my-1 border-t border-white/[0.07]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setIsSheetExportOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-400" />
                  {L('预览与导出乐谱 (PNG / PDF)', 'Preview & Export Sheet (PNG / PDF)')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setIsMoreMenuOpen(false);
                    try {
                      const currentProjectSnapshot: SavedProject = {
                        ...project,
                        name: localName || project.name,
                        presetId: activePresetTemplateId,
                        config,
                      };
                      const { blob, filename } = await exportSingleProjectPackage(currentProjectSnapshot);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = filename;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
                      showNotice(
                        `已导出单工程包「${filename}」`,
                        `Exported project package "${filename}"`
                      );
                    } catch {
                      showNotice('单工程包导出失败', 'Project package export failed');
                    }
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Package className="w-3.5 h-3.5 text-sky-400" />
                  {L('导出单工程包 (.chordvis.json)', 'Export Project Package (.chordvis.json)')}
                </button>
                <div className="my-1 border-t border-white/[0.07]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    handleResetPreset();
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                  {L('重置为初始预设', 'Reset to Initial Preset')}
                </button>
                <div className="my-1 border-t border-white/[0.07]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setIsShortcutsOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/[0.06] flex items-center justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <Keyboard className="w-3.5 h-3.5 text-zinc-400" />
                    {L('键盘快捷键指南', 'Keyboard Shortcuts')}
                  </span>
                  <kbd className="text-[10px] font-mono text-zinc-500">?</kbd>
                </button>
              </div>
            )}
          </div>

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:flex items-center justify-center w-8 h-8 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20 hover:bg-white/[0.06] transition-colors shrink-0"
            title={L('访问 GitHub 开源仓库', 'View source on GitHub')}
            aria-label={L('访问 Chordvis GitHub 开源仓库', 'Open Chordvis GitHub repository')}
          >
            <GitHubIcon className="w-4 h-4" />
          </a>

          <LanguageToggle compact />
          <button
            type="button"
            onClick={() => {
              if (isPlaying) {
                setIsPlaying(false);
                stopAllAudio();
              }
              setIsExportOpen(true);
            }}
            className="px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Film className="w-3.5 h-3.5" />
            {L('导出 MP4', 'Export MP4')}
          </button>
        </div>
      </header>

      {/* Main Studio Split: Stage + Collapsible Right Inspector */}
      <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left/Center Canvas Stage + Transport */}
        <div
          className={`flex flex-col min-w-0 bg-[#05060A] ${
            cinemaMode
              ? 'flex-1 min-h-0'
              : 'h-[45vh] min-h-[250px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink'
          }`}
        >
          <div
            className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden p-0 sm:p-2"
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              setStageDragOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setStageDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setStageDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (!file) return;
              if (!isSupportedMusicFileName(file.name)) {
                showNotice(
                  '支持拖放 .mid/.midi/.kar/.rmi/.musicxml/.xml/.mxl/.mscz/.mscx/.gp/.abc 替换曲目',
                  'Drop MIDI, MusicXML, MXL, MuseScore, Guitar Pro, or ABC to swap track'
                );
                return;
              }
              void replaceTrackWithFile(file);
            }}
          >
            {stageDragOver && (
              <div className="absolute inset-2 z-40 rounded-xl bg-[#08090D]/85 backdrop-blur-sm border-2 border-dashed border-[#F2B705] flex flex-col items-center justify-center gap-1.5 pointer-events-none px-4 text-center">
                <div className="text-sm font-semibold text-[#F2B705]">
                  {L('松开以替换当前乐谱曲目', 'Drop to replace current score track')}
                </div>
                <div className="text-[11px] text-zinc-400 font-mono">
                  .mid · .musicxml · .mxl · .mscz · .gp · .abc
                </div>
              </div>
            )}
            {/* Inner measurable viewport frame so aspect-ratio math matches exact inner content area */}
            <div ref={stageOuterRef} className="w-full h-full flex items-center justify-center">
              {/* Aspect-Ratio Locked Stage Box */}
              <div
                style={stageBoxStyle}
                className={`relative overflow-hidden ${
                  stageAspectRatio !== 'auto'
                    ? 'rounded-lg border border-white/[0.12] shadow-2xl bg-[#08090D]'
                    : 'w-full h-full'
                }`}
              >
                <VisualizerCanvas
                  parsedMidi={effectiveParsedMidi}
                  config={config}
                  currentTime={currentTime}
                  seekVersion={seekVersion}
                  isPlaying={isPlaying}
                  speed={speed}
                  uiTimeThrottleMs={45}
                  pipVideo={pipActiveSource !== 'none' ? pipVideoRef.current : null}
                  onAudioSync={handleAudioSync}
                  onTimeUpdate={handleTimeUpdate}
                  onCanvasReady={(el) => {
                    stageCanvasRef.current = el;
                  }}
                  onEnded={handleEnded}
                />

                {/* Interactive Drag & Resize Handles for Canvas-Native Score/Chord Widgets */}
                <TeachingWidgetHandles
                  config={config}
                  editingEnabled={editingWidgetHandles}
                  onChangeWidgets={handleUpdateWidgets}
                  onChangeKeyboardHeight={(ratio) => updateConfig('keyboardHeightRatio', ratio)}
                  onInteractionStart={handleWidgetInteractionStart}
                  onInteractionEnd={handleWidgetInteractionEnd}
                />

                {/* Initial paused play overlay hint */}
                {!isPlaying && currentTime === 0 && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="pointer-events-auto w-16 h-16 rounded-full bg-[#F2B705] text-[#08090D] flex items-center justify-center shadow-2xl hover:scale-105 transition-transform"
                      aria-label={L('开始播放预览', 'Start preview playback')}
                    >
                      <Play className="w-7 h-7 ml-0.5 fill-current" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Top-right Quick Teaching Stage & Canvas Widget Controls */}
            <div className="absolute top-3 right-3 z-30">
              <StageTeachingToolbar
                config={config}
                editingHandles={editingWidgetHandles}
                onToggleEditingHandles={() => setEditingWidgetHandles((v) => !v)}
                onToggleTeachingMode={handleToggleTeachingMode}
                onToggleWidget={handleToggleWidget}
                onResetWidgets={handleResetWidgets}
              />
            </div>
          </div>

          {/* Dismissible First-Visit Studio Micro-Guide Strip */}
          {!studioGuideDismissed && !cinemaMode && (
            <div className="px-4 py-1.5 bg-[#0D1019] border-t border-white/[0.06] flex items-center justify-between gap-3 text-[11px] text-zinc-400 shrink-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                <span className="text-[#F2B705] font-semibold whitespace-nowrap">
                  {L('快速上手', 'Quick Tips')}
                </span>
                <span className="truncate">
                  {L('1. 空格播放 · [ / ] 设 A-B 导出片段', '1. Space play · [ / ] set A-B clip')}
                </span>
                <span className="hidden sm:inline truncate">
                  {L('2. 乐谱浮层可在舞台直接拖拽与磁吸缩放', '2. Drag & resize score widgets directly on stage')}
                </span>
                <span className="hidden xl:inline truncate">
                  {L(
                    '3. 拖放 .mid / MusicXML / MuseScore / GP / ABC 至舞台即可替换曲目',
                    '3. Drop MIDI / MusicXML / MuseScore / GP / ABC onto stage to swap track'
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStudioGuideDismissed(true);
                  try {
                    localStorage.setItem('chordvis_studio_guide_dismissed_v1', '1');
                  } catch {
                    // ignore
                  }
                }}
                className="text-zinc-500 hover:text-white shrink-0 p-0.5 rounded"
                aria-label={L('不再提示', 'Dismiss tips')}
                title={L('不再显示引导条', 'Dismiss tips')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Upgraded Transport Bar with Note-Density Minimap & A-B Clip Loop */}
          <StudioTimelineBar
            ref={timelineBarRef}
            parsedMidi={effectiveParsedMidi}
            config={config}
            currentTime={currentTime}
            isPlaying={isPlaying}
            speed={speed}
            volume={volume}
            muted={muted}
            hasCustomAudio={hasCustomAudio}
            audioSourceMode={audioSourceMode}
            clipStartSec={clipStartSec}
            clipEndSec={clipEndSec}
            loopClip={loopClip}
            onTogglePlay={togglePlay}
            onRestart={handleRestart}
            onScrub={handleScrub}
            onChangeSpeed={setSpeed}
            onChangeVolume={(v) => {
              setVolume(v);
              if (v > 0 && muted) setMuted(false);
            }}
            onToggleMuted={() => setMuted((v) => !v)}
            onSwitchAudioSource={(src) => void handleSwitchAudioSource(src)}
            onSetClipStart={handleSetClipStart}
            onSetClipEnd={handleSetClipEnd}
            onToggleLoopClip={() => setLoopClip((v) => !v)}
            onClearClip={() => {
              setClipStartSec(null);
              setClipEndSec(null);
              setLoopClip(false);
            }}
            bookmarks={bookmarks}
            onAddBookmark={handleAddBookmark}
            onRenameBookmark={handleRenameBookmark}
            onDeleteBookmark={handleDeleteBookmark}
          />
        </div>

        {/* Docked Right-Edge Collapse / Expand Pull Tab (Desktop) */}
        <button
          type="button"
          onClick={() => setCinemaMode((v) => !v)}
          className={`hidden lg:flex items-center justify-center absolute top-1/2 -translate-y-1/2 z-30 h-14 rounded-l-xl border border-r-0 backdrop-blur-md shadow-lg transition-[right,background-color,border-color,color,width] duration-300 ease-out group ${
            cinemaMode
              ? 'right-0 w-7 bg-[#11131B]/95 border-[#F2B705]/40 text-[#F2B705] hover:bg-[#F2B705]/15 hover:border-[#F2B705]'
              : 'lg:right-[316px] 2xl:right-[352px] w-5 bg-[#0E1017]/95 border-white/[0.12] text-zinc-400 hover:w-6 hover:text-[#F2B705] hover:border-[#F2B705]/50 hover:bg-[#141722]'
          }`}
          title={
            cinemaMode
              ? L('展开右侧操作面板 (F)', 'Expand right inspector panel (F)')
              : L('向右折叠操作面板 (F)', 'Collapse right inspector panel (F)')
          }
          aria-label={
            cinemaMode
              ? L('展开右侧操作面板', 'Expand right inspector panel')
              : L('向右折叠操作面板', 'Collapse right inspector panel')
          }
          aria-expanded={!cinemaMode}
        >
          {cinemaMode ? (
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          )}
        </button>

        {/* Mobile Floating Drawer Trigger when Collapsed */}
        {cinemaMode && (
          <button
            type="button"
            onClick={() => setCinemaMode(false)}
            className="lg:hidden fixed bottom-16 right-4 z-30 flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#11131B]/95 border border-[#F2B705]/50 text-[#F2B705] text-xs font-semibold shadow-2xl backdrop-blur-md"
            aria-label={L('展开参数面板', 'Open parameter controls')}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{L('调参面板', 'Controls')}</span>
          </button>
        )}

        {/* Right Parameter Inspector Sidebar (316px laptop / 352px wide desktop, Collapsible Drawer on < lg) */}
        <div
          className={`transition-[width] duration-300 ease-out ${
            cinemaMode
              ? 'hidden lg:block lg:w-0 lg:shrink-0 overflow-hidden'
              : 'flex-1 min-h-0 w-full lg:flex-none lg:shrink-0 lg:w-[316px] 2xl:w-[352px] lg:h-full overflow-hidden lg:overflow-visible'
          }`}
        >
        <aside
          aria-hidden={cinemaMode}
          className={`w-full lg:w-[316px] 2xl:w-[352px] h-full border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#0E1017] flex flex-col transition-[transform,opacity] duration-300 ease-out ${
            cinemaMode
              ? 'lg:translate-x-full lg:opacity-0 lg:pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          {/* 4 Clean, High-Clarity Inspector Tabs */}
          <div className="grid grid-cols-4 border-b border-white/[0.08] shrink-0">
            {(
              [
                { id: 'visual', label: L('视觉', 'Visual'), icon: Sparkles },
                { id: 'colors', label: L('配色', 'Colors'), icon: Palette },
                { id: 'keys', label: L('琴键', 'Keys'), icon: LayoutGrid },
                { id: 'teaching-audio', label: L('教学与音频', 'Teach & Audio'), icon: BookOpen },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#F2B705] text-[#F2B705] bg-white/[0.02]'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="truncate max-w-full">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick 2-Level Preset Template Switcher */}
          <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0A0C12] flex items-center gap-2 shrink-0">
            <label htmlFor="studio-preset-template" className="text-[11px] text-zinc-400 whitespace-nowrap shrink-0">
              {L('预设模板', 'Preset')}
            </label>
            <select
              id="studio-preset-template"
              value={activePresetTemplateId}
              onChange={(e) => handleApplyPresetTemplate(e.target.value)}
              className="flex-1 min-w-0 bg-[#08090D] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#F2B705]"
            >
              {favoritePresetsList.length > 0 && (
                <optgroup
                  label={L(
                    `★ 我的收藏预设 (${favoritePresetsList.length})`,
                    `★ My Favorite Presets (${favoritePresetsList.length})`
                  )}
                >
                  {favoritePresetsList.map((fav) => (
                    <option key={`fav-${fav.id}`} value={fav.id}>
                      ★ {fav.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {PRESET_FAMILIES.map((family) => (
                <optgroup
                  key={family.id}
                  label={`${getFamilyDisplayName(family, locale)}${family.releaseOrder >= 3 ? ' · NEW' : ''} (${family.variants.length})`}
                >
                  {family.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {getPresetDisplayName(v, locale)} · {getPresetVariantDisplayName(v, locale)}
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
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <button
              type="button"
              onClick={() => {
                const next = toggleFavoritePresetId(activePresetTemplateId);
                setFavoritePresetIds(next);
                const isNowFav = next.includes(activePresetTemplateId);
                showNotice(
                  isNowFav ? '已收藏当前预设到置顶分组' : '已取消收藏当前预设',
                  isNowFav ? 'Added preset to ★ Favorites' : 'Removed preset from Favorites'
                );
              }}
              className={`p-1.5 rounded-md border transition-colors shrink-0 ${
                favoritePresetIds.includes(activePresetTemplateId)
                  ? 'border-[#F2B705]/60 bg-[#F2B705]/15 text-[#F2B705]'
                  : 'border-white/[0.1] bg-[#08090D] text-zinc-400 hover:text-white'
              }`}
              title={
                favoritePresetIds.includes(activePresetTemplateId)
                  ? L('取消收藏当前预设', 'Unfavorite current preset')
                  : L('收藏当前预设到置顶分组', 'Favorite current preset')
              }
              aria-label={L('收藏预设', 'Favorite preset')}
              aria-pressed={favoritePresetIds.includes(activePresetTemplateId)}
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  favoritePresetIds.includes(activePresetTemplateId) ? 'fill-[#F2B705]' : ''
                }`}
              />
            </button>
          </div>

          {/* Inspector Controls */}
          <div className="flex-1 overflow-y-auto studio-scroll p-4 2xl:p-5 space-y-5">
            {activeTab === 'visual' && (
              <>
                {/* One-Click Creator Scene Recipes */}
                <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#F2B705]" />
                      {L('一键成片场景配方', 'Quick Scene Recipes')}
                    </span>
                    <span className="text-[10px] text-zinc-500">{L('可撤销', 'Undoable')}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'bilibili-4k', label: L('16:9 横屏成片', '16:9 YouTube') },
                        { id: 'douyin-teach', label: L('9:16 竖屏教学', '9:16 Vertical') },
                        { id: 'chroma-obs', label: L('绿幕抠像通道', 'Chroma Green') },
                        { id: 'minimal-stage', label: L('极简纯享舞台', 'Clean Stage') },
                      ] as const
                    ).map((recipe) => (
                      <button
                        key={recipe.id}
                        type="button"
                        onClick={() => applySceneRecipe(recipe.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-[#0E1017] hover:border-[#F2B705]/60 hover:text-[#F2B705] text-[11px] font-medium text-zinc-200 text-left truncate transition-colors"
                      >
                        {recipe.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 21 Visual Engine Layouts */}
                <div>
                  <span className="block text-xs font-medium text-zinc-300 mb-2">
                    {L(
                      `视觉几何引擎（${PRESET_FAMILIES.length} 类效果）`,
                      `Visual Engine (${PRESET_FAMILIES.length} Layouts)`
                    )}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto studio-scroll pr-0.5">
                    {PRESET_FAMILIES.map((family) => ({
                      id: family.layoutMode,
                      label:
                        family.releaseOrder >= 3
                          ? `${getLayoutName(family.layoutMode, locale)} · NEW`
                          : getLayoutName(family.layoutMode, locale),
                    })).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => switchLayoutMode(m.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left truncate transition-colors ${
                          config.layoutMode === m.id
                            ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                            : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <ToggleControl
                    label={L('显示下落音符条', 'Show Falling Note Bars')}
                    checked={config.layoutMode !== 'teaching' && (config.showNoteBars ?? true)}
                    onChange={(v) => updateConfig('showNoteBars', v)}
                  />
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {config.layoutMode === 'teaching'
                      ? L(
                          '当前为「纯净教学」模式，已自动关闭全部粒子与下落音符条，仅保留钢琴与教学组件。',
                          'Clean Teaching mode is active — particles and falling bars are hidden, keeping only the piano and teaching widgets.'
                        )
                      : L(
                          '当前视觉模式默认开启粒子效果；若需零粒子教学舞台，可切换至「纯净教学」模式。',
                          'Particles are enabled in this visual layout. Switch to Clean Teaching mode for a zero-particle instructional stage.'
                        )}
                  </p>
                </div>

                {/* Note Style & Motion */}
                <div className="space-y-4">
                  <div>
                    <span className="block text-xs font-medium text-zinc-300 mb-2">
                      {L('音符材质样式', 'Note Bar Style')}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(NOTE_STYLE_NAMES) as NoteStyle[]).map((styleKey) => {
                        const active = (config.noteStyle ?? 'solid-glow') === styleKey;
                        return (
                          <button
                            key={styleKey}
                            type="button"
                            onClick={() => updateConfig('noteStyle', styleKey)}
                            className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                              active
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                            }`}
                          >
                            {getNoteStyleName(styleKey, locale)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <SliderControl
                    label={L('音符下落流速', 'Note Fall Speed')}
                    value={config.noteFallSpeed}
                    min={180}
                    max={640}
                    step={10}
                    display={`${config.noteFallSpeed} px/s`}
                    onChange={(v) => updateConfig('noteFallSpeed', v)}
                  />
                  <SliderControl
                    label={L('音符圆角半径', 'Note Corner Radius')}
                    value={config.noteCornerRadius}
                    min={0}
                    max={10}
                    step={0.5}
                    display={`${config.noteCornerRadius} px`}
                    onChange={(v) => updateConfig('noteCornerRadius', v)}
                  />
                </div>

                <div
                  className={`pt-3 border-t border-white/[0.08] space-y-5 transition-opacity ${
                    config.layoutMode !== 'teaching'
                      ? ''
                      : 'opacity-45 pointer-events-none'
                  }`}
                >
                  <div>
                    <span className="block text-xs font-medium text-zinc-300 mb-2">
                      {L('粒子形态', 'Particle Shape')}
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(Object.keys(PARTICLE_SHAPE_NAMES) as ParticleShape[]).map((shape) => {
                        const active = (config.particleShape ?? 'glow') === shape;
                        return (
                          <button
                            key={shape}
                            type="button"
                            onClick={() => updateConfig('particleShape', shape)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium text-center transition-colors ${
                              active
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                            }`}
                          >
                            {getParticleShapeName(shape, locale)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <SliderControl
                    label={L('粒子发射密度', 'Particle Density')}
                    value={config.particleDensity}
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    display={`${Math.round(config.particleDensity * 100)}%`}
                    onChange={(v) => updateConfig('particleDensity', v)}
                  />
                  <SliderControl
                    label={L('粒子光点大小', 'Particle Size')}
                    value={config.particleSize}
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    display={`${config.particleSize.toFixed(2)}x`}
                    onChange={(v) => updateConfig('particleSize', v)}
                  />
                  <SliderControl
                    label={L('喷射初速度', 'Launch Speed')}
                    value={config.particleSpeed}
                    min={0.4}
                    max={2.2}
                    step={0.05}
                    display={`${config.particleSpeed.toFixed(2)}x`}
                    onChange={(v) => updateConfig('particleSpeed', v)}
                  />
                  <SliderControl
                    label={L('重力 / 浮力方向', 'Gravity / Lift')}
                    value={config.particleGravity}
                    min={-1.5}
                    max={1.5}
                    step={0.05}
                    display={
                      config.particleGravity < -0.1
                        ? L(`上升余烬 (${config.particleGravity.toFixed(2)})`, `Rising Embers (${config.particleGravity.toFixed(2)})`)
                        : config.particleGravity > 0.1
                        ? L(`下坠火花 (${config.particleGravity.toFixed(2)})`, `Falling Sparks (${config.particleGravity.toFixed(2)})`)
                        : L('零重力悬浮', 'Zero-G Float')
                    }
                    onChange={(v) => updateConfig('particleGravity', v)}
                  />
                  <SliderControl
                    label={L('运动拖尾长度', 'Motion Trail')}
                    value={config.particleTrail}
                    min={0}
                    max={0.95}
                    step={0.05}
                    display={`${Math.round(config.particleTrail * 100)}%`}
                    onChange={(v) => updateConfig('particleTrail', v)}
                  />
                  <SliderControl
                    label={L('音符辉光强度', 'Note Glow Intensity')}
                    value={config.noteGlowIntensity}
                    min={0}
                    max={2.0}
                    step={0.05}
                    display={`${Math.round(config.noteGlowIntensity * 100)}%`}
                    onChange={(v) => updateConfig('noteGlowIntensity', v)}
                  />

                  <div className="pt-3 border-t border-white/[0.08] space-y-3">
                    <ToggleControl
                      label={L('击键冲击波光环', 'Keystrike Shockwaves')}
                      checked={config.shockwaveEnabled}
                      onChange={(v) => updateConfig('shockwaveEnabled', v)}
                    />
                    <ToggleControl
                      label={L('垂直光柱射束', 'Vertical Light Beams')}
                      checked={config.lightBeamEnabled}
                      onChange={(v) => updateConfig('lightBeamEnabled', v)}
                    />
                    <ToggleControl
                      label={L('舞台悬浮星尘', 'Ambient Stage Dust')}
                      checked={config.ambientDustEnabled}
                      onChange={(v) => updateConfig('ambientDustEnabled', v)}
                    />
                  </div>
                </div>

                {/* Velocity Sensitivity & Decay */}
                <div className="pt-3 border-t border-white/[0.08] space-y-4">
                  <span className="block text-xs font-semibold text-zinc-200">
                    {L('力度响应与余晖', 'Velocity & Decay')}
                  </span>
                  <SliderControl
                    label={L('力度响应灵敏度', 'Velocity Sensitivity')}
                    value={config.velocitySensitivity}
                    min={0.3}
                    max={2.0}
                    step={0.05}
                    display={`${config.velocitySensitivity.toFixed(2)}x`}
                    onChange={(v) => updateConfig('velocitySensitivity', v)}
                  />
                  <SliderControl
                    label={L('粒子爆发触发阈值', 'Burst Velocity Threshold')}
                    value={config.triggerThreshold}
                    min={0}
                    max={0.6}
                    step={0.02}
                    display={`Velocity ≥ ${Math.round(config.triggerThreshold * 127)}`}
                    onChange={(v) => updateConfig('triggerThreshold', v)}
                  />
                  <SliderControl
                    label={L('余晖衰减速度', 'Afterglow Decay')}
                    value={config.decaySpeed}
                    min={0.4}
                    max={2.0}
                    step={0.05}
                    display={`${config.decaySpeed.toFixed(2)}x`}
                    onChange={(v) => updateConfig('decaySpeed', v)}
                  />
                </div>
              </>
            )}

            {activeTab === 'colors' && (
              <>
                <div>
                  <span className="block text-xs font-medium text-zinc-300 mb-2">
                    {L('音符着色模式', 'Coloring Mode')}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'dual-hand', label: L('左右手双色', 'Dual-Hand Split') },
                        { id: 'pitch-spectrum', label: L('音高彩虹光谱', 'Pitch Spectrum') },
                        { id: 'velocity-heat', label: L('力度热力渐变', 'Velocity Heat') },
                        { id: 'monochrome-glow', label: L('单色流金层次', 'Monochrome Glow') },
                      ] as { id: ColorMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateConfig('colorMode', m.id)}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                          config.colorMode === m.id
                            ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                            : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <ColorControl
                    label={L('主色 (右手/高力度)', 'Primary (RH / Loud)')}
                    value={config.primaryColor}
                    onChange={(v) => updateConfig('primaryColor', v)}
                  />
                  <ColorControl
                    label={L('副色 (左手/低力度)', 'Secondary (LH / Soft)')}
                    value={config.secondaryColor}
                    onChange={(v) => updateConfig('secondaryColor', v)}
                  />
                  <ColorControl
                    label={L('冲击辉光色', 'Glow Highlight')}
                    value={config.glowColor}
                    onChange={(v) => updateConfig('glowColor', v)}
                  />
                  <ColorControl
                    label={L('舞台背景色', 'Stage Background')}
                    value={config.backgroundColor}
                    onChange={(v) => updateConfig('backgroundColor', v)}
                  />
                </div>

                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-zinc-300">
                      {L('舞台背景氛围', 'Stage Backdrop')}
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {L('防断层优化', 'Anti-Banding')}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'pure-solid', label: L('纯净底色', 'Pure Solid') },
                        { id: 'smooth-glow', label: L('柔和光晕', 'Smooth Glow') },
                        { id: 'horizon-wash', label: L('柔雾天幕', 'Horizon Wash') },
                      ] as const
                    ).map((opt) => {
                      const active = (config.backgroundStyle ?? 'pure-solid') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateConfig('backgroundStyle', opt.id)}
                          className={`px-2.5 py-2 rounded-lg border text-xs font-medium text-center transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                              : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.08]">
                  <span className="block text-xs font-medium text-zinc-300 mb-2.5">
                    {L('快捷配色方案', 'Quick Color Palettes')}
                  </span>
                  <div className="space-y-2">
                    {COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.labelEn}
                        type="button"
                        onClick={() => applySwatch(sw)}
                        className="w-full px-3 py-2 rounded-lg bg-[#08090D] border border-white/[0.08] hover:border-white/25 flex items-center justify-between transition-colors"
                      >
                        <span className="text-xs text-zinc-200">{L(sw.labelCn, sw.labelEn)}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: sw.primary }} />
                          <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: sw.secondary }} />
                          <span className="w-3.5 h-3.5 rounded-full border border-white/20" style={{ backgroundColor: sw.bg }} />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.08]">
                  <span className="block text-xs font-medium text-zinc-300 mb-2">
                    {L('画布预览与导出画幅比例', 'Stage & Export Aspect Ratio')}
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: L('自适应', 'Auto') },
                        { id: '16:9', label: '16:9' },
                        { id: '9:16', label: '9:16' },
                        { id: '1:1', label: '1:1' },
                      ] as { id: StageAspectRatio; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateConfig('aspectRatio', opt.id)}
                        className={`py-2 rounded-lg border text-xs font-mono font-medium transition-colors ${
                          stageAspectRatio === opt.id
                            ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                            : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Creator Packaging Suite: Collapsible Accordion with Active State Badge */}
                <InspectorSection
                  title={L('成片包装（背景图 / 绿幕 / 字幕牌）', 'Creator Packaging')}
                  icon={<ImageIcon className="w-3.5 h-3.5 text-[#F2B705]" />}
                  badge={(() => {
                    const bgMode = config.creatorPackaging?.backgroundMode ?? 'default';
                    const tags: string[] = [];
                    if (bgMode === 'chroma-green') tags.push(L('绿幕', 'Green'));
                    else if (bgMode === 'chroma-blue') tags.push(L('蓝幕', 'Blue'));
                    else if (bgMode === 'image') tags.push(L('背景图', 'BG Img'));
                    if (config.creatorPackaging?.titleCard?.enabled) tags.push(L('片头', 'Title'));
                    if (config.creatorPackaging?.showBrandBadge) tags.push(L('角标', 'Badge'));
                    return tags.length > 0 ? tags.join(' · ') : undefined;
                  })()}
                  defaultOpen={
                    (config.creatorPackaging?.backgroundMode ?? 'default') !== 'default' ||
                    Boolean(config.creatorPackaging?.titleCard?.enabled) ||
                    Boolean(config.creatorPackaging?.showBrandBadge)
                  }
                >
                  {/* Background Source Mode */}
                  <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                    <span className="block text-[11px] font-medium text-zinc-300">
                      {L('舞台背景模式', 'Stage Background Source')}
                    </span>
                    <input
                      ref={bgImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadBgImage}
                      className="hidden"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'default', label: L('默认暗夜底色', 'Default Dark') },
                          { id: 'image', label: L('自定义背景图', 'Custom Image') },
                          { id: 'chroma-green', label: L('绿幕 #00FF00', 'Chroma Green') },
                          { id: 'chroma-blue', label: L('蓝幕 #0000FF', 'Chroma Blue') },
                        ] as { id: PackagingBackgroundMode; label: string }[]
                      ).map((mode) => {
                        const active = (config.creatorPackaging?.backgroundMode ?? 'default') === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => {
                              if (mode.id === 'image' && !config.creatorPackaging?.backgroundImageDataUrl) {
                                bgImageInputRef.current?.click();
                              } else {
                                updatePackaging((prev) => ({ ...prev, backgroundMode: mode.id }));
                              }
                            }}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium text-left truncate transition-colors ${
                              active
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#0E1017] border-white/[0.08] text-zinc-300 hover:border-white/20'
                            }`}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>

                    {(config.creatorPackaging?.backgroundMode === 'image' ||
                      config.creatorPackaging?.backgroundImageDataUrl) && (
                      <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                        <div className="flex items-center gap-2">
                          {config.creatorPackaging?.backgroundImageDataUrl && (
                            <img
                              src={config.creatorPackaging.backgroundImageDataUrl}
                              alt=""
                              className="w-12 h-8 rounded object-cover border border-white/15 shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => bgImageInputRef.current?.click()}
                            className="flex-1 py-1.5 px-2.5 rounded-lg border border-white/[0.1] bg-[#0E1017] hover:border-[#F2B705]/60 text-[11px] text-zinc-200 flex items-center justify-center gap-1.5"
                          >
                            <Upload className="w-3 h-3 text-[#F2B705]" />
                            {config.creatorPackaging?.backgroundImageDataUrl
                              ? L('更换图片', 'Replace')
                              : L('上传背景图', 'Upload Image')}
                          </button>
                          {config.creatorPackaging?.backgroundImageDataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                updatePackaging((prev) => ({
                                  ...prev,
                                  backgroundMode: 'default',
                                  backgroundImageDataUrl: undefined,
                                }))
                              }
                              className="p-1.5 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-rose-300"
                              title={L('移除背景图', 'Remove image')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {config.creatorPackaging?.backgroundMode === 'image' && (
                          <>
                            <SliderControl
                              label={L('背景高斯模糊', 'Background Blur')}
                              value={config.creatorPackaging?.backgroundBlur ?? 6}
                              min={0}
                              max={24}
                              step={1}
                              display={`${config.creatorPackaging?.backgroundBlur ?? 6} px`}
                              onChange={(v) =>
                                updatePackaging((prev) => ({ ...prev, backgroundBlur: v }), 'bgBlur')
                              }
                            />
                            <SliderControl
                              label={L('暗幕压暗强度', 'Backdrop Dimming')}
                              value={Math.round((config.creatorPackaging?.backgroundDim ?? 0.55) * 100)}
                              min={0}
                              max={90}
                              step={5}
                              display={`${Math.round((config.creatorPackaging?.backgroundDim ?? 0.55) * 100)}%`}
                              onChange={(v) =>
                                updatePackaging((prev) => ({ ...prev, backgroundDim: v / 100 }), 'bgDim')
                              }
                            />
                          </>
                        )}
                      </div>
                    )}

                    {(config.creatorPackaging?.backgroundMode === 'chroma-green' ||
                      config.creatorPackaging?.backgroundMode === 'chroma-blue') && (
                      <p className="text-[11px] text-emerald-300/90 leading-relaxed">
                        {L(
                          '纯色抠像通道已就绪：导出 MP4 或录屏后，可在剪映 / Premiere / OBS 中一键色度抠图叠加到实拍视频上。',
                          'Chroma key backdrop active: key out the solid background in Premiere, CapCut, or OBS to overlay onto real footage.'
                        )}
                      </p>
                    )}
                  </div>

                  {/* Title / Credits Card */}
                  <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                    <ToggleControl
                      label={L('片头 / 常驻曲名字幕牌', 'Title / Credits Overlay')}
                      checked={Boolean(config.creatorPackaging?.titleCard?.enabled)}
                      onChange={(enabled) =>
                        updatePackaging((prev) => ({
                          ...prev,
                          titleCard: {
                            enabled,
                            title: prev.titleCard?.title || localName || project.name,
                            subtitle:
                              prev.titleCard?.subtitle ||
                              `Piano · ${project.parsedMidi.bpm} BPM`,
                            position: prev.titleCard?.position ?? 'top-left',
                            opacity: prev.titleCard?.opacity ?? 0.92,
                            fadeAfterSec: prev.titleCard?.fadeAfterSec ?? 0,
                          },
                        }))
                      }
                    />
                    {config.creatorPackaging?.titleCard?.enabled && (
                      <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                        <input
                          type="text"
                          value={config.creatorPackaging.titleCard.title}
                          onChange={(e) =>
                            updatePackaging(
                              (prev) => ({
                                ...prev,
                                titleCard: {
                                  ...(prev.titleCard ?? {
                                    enabled: true,
                                    title: '',
                                    subtitle: '',
                                    position: 'top-left',
                                    opacity: 0.92,
                                  }),
                                  title: e.target.value,
                                },
                              }),
                              'titleCardText'
                            )
                          }
                          placeholder={L('主标题（如曲目名称）', 'Main title (song name)')}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#0E1017] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#F2B705]"
                        />
                        <input
                          type="text"
                          value={config.creatorPackaging.titleCard.subtitle}
                          onChange={(e) =>
                            updatePackaging(
                              (prev) => ({
                                ...prev,
                                titleCard: {
                                  ...(prev.titleCard ?? {
                                    enabled: true,
                                    title: '',
                                    subtitle: '',
                                    position: 'top-left',
                                    opacity: 0.92,
                                  }),
                                  subtitle: e.target.value,
                                },
                              }),
                              'titleCardSub'
                            )
                          }
                          placeholder={L('副标题（作曲 / 演奏者 / 调式）', 'Subtitle (composer / performer)')}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#0E1017] border border-white/[0.1] text-xs text-zinc-200 focus:outline-none focus:border-[#F2B705]"
                        />
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'top-left', label: L('左上角', 'Top Left') },
                              { id: 'top-center', label: L('顶部居中', 'Top Center') },
                              { id: 'bottom-left', label: L('左下角', 'Bottom Left') },
                            ] as { id: TitleCardPosition; label: string }[]
                          ).map((pos) => {
                            const active =
                              (config.creatorPackaging?.titleCard?.position ?? 'top-left') === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                onClick={() =>
                                  updatePackaging((prev) => ({
                                    ...prev,
                                    titleCard: {
                                      ...(prev.titleCard ?? {
                                        enabled: true,
                                        title: localName,
                                        subtitle: '',
                                        position: pos.id,
                                        opacity: 0.92,
                                      }),
                                      position: pos.id,
                                    },
                                  }))
                                }
                                className={`py-1 rounded border text-[10px] font-medium transition-colors ${
                                  active
                                    ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                    : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                }`}
                              >
                                {pos.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-zinc-400">
                            {L('自动淡出', 'Auto Fade')}
                          </span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { sec: 0, label: L('常驻', 'Always') },
                                { sec: 6, label: '6s' },
                                { sec: 12, label: '12s' },
                              ] as const
                            ).map((opt) => {
                              const active =
                                (config.creatorPackaging?.titleCard?.fadeAfterSec ?? 0) === opt.sec;
                              return (
                                <button
                                  key={opt.sec}
                                  type="button"
                                  onClick={() =>
                                    updatePackaging((prev) => ({
                                      ...prev,
                                      titleCard: {
                                        ...(prev.titleCard ?? {
                                          enabled: true,
                                          title: localName,
                                          subtitle: '',
                                          position: 'top-left',
                                          opacity: 0.92,
                                        }),
                                        fadeAfterSec: opt.sec,
                                      },
                                    }))
                                  }
                                  className={`px-2 py-1 rounded border text-[10px] font-mono transition-colors ${
                                    active
                                      ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                      : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Optional Brand Badge */}
                  <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08]">
                    <ToggleControl
                      label={L('角落显示 Chordvis 轻量角标', 'Optional Chordvis Corner Badge')}
                      checked={Boolean(config.creatorPackaging?.showBrandBadge)}
                      onChange={(v) =>
                        updatePackaging((prev) => ({ ...prev, showBrandBadge: v }))
                      }
                    />
                  </div>
                </InspectorSection>

                {/* Real-Hand Video / Webcam PiP Overlay (Collapsible Accordion) */}
                <InspectorSection
                  title={L('实拍手部画中画 (PiP)', 'Real-Hand Video / Webcam PiP')}
                  icon={<Camera className="w-3.5 h-3.5 text-[#F2B705]" />}
                  badge={
                    pipActiveSource === 'webcam'
                      ? L('摄像头接入中', 'Webcam Live')
                      : pipActiveSource === 'video'
                      ? L('视频已绑定', 'Video Linked')
                      : undefined
                  }
                  defaultOpen={pipActiveSource !== 'none'}
                >
                  <div className="space-y-3" data-pip-tick={pipReadyTick}>
                  <input
                    ref={pipVideoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    onChange={(e) => void handleImportHandVideoPip(e)}
                    className="hidden"
                  />
                  {pipActiveSource !== 'none' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => stopPipMedia(true)}
                        className="text-[11px] text-rose-400 hover:text-rose-300 transition-colors"
                      >
                        {L('关闭画中画', 'Close PiP')}
                      </button>
                    </div>
                  )}

                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {L(
                      '支持开启顶拍摄像头实时叠画，或导入本地实拍手部视频并与瀑布流同步合成导出 MP4。',
                      'Overlay a live overhead webcam or import a local real-hand video to composite directly into your exported MP4.'
                    )}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStartWebcamPip()}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                        pipActiveSource === 'webcam'
                          ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                          : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{L('开启摄像头', 'Webcam')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => pipVideoInputRef.current?.click()}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                        pipActiveSource === 'video'
                          ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                          : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{L('导入实拍视频', 'Import Video')}</span>
                    </button>
                  </div>

                  {pipError && (
                    <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-300 leading-relaxed">
                      {pipError}
                    </div>
                  )}

                  {pipActiveSource !== 'none' && (
                    <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-emerald-400 font-medium truncate">
                          {pipActiveSource === 'webcam'
                            ? L('● 摄像头实时画面已接入', '● Live Webcam Connected')
                            : `● ${pipFileName || L('实拍手部视频', 'Hand Video')}`}
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-zinc-400 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={Boolean(config.handPip?.enabled)}
                            onChange={(e) =>
                              updateHandPip((prev) => ({ ...prev, enabled: e.target.checked }))
                            }
                            className="accent-[#F2B705]"
                          />
                          <span>{L('显示', 'Show')}</span>
                        </label>
                      </div>

                      {/* Position */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] text-zinc-400 block">
                          {L('画中画构图位置', 'Overlay Layout')}
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'top-band', label: L('顶部横幅 (顶拍)', 'Top Strip') },
                              { id: 'top-right', label: L('右上角悬浮', 'Top Right') },
                              { id: 'top-left', label: L('左上角悬浮', 'Top Left') },
                              { id: 'bottom-right', label: L('右下角悬浮', 'Bottom Right') },
                            ] as Array<{ id: HandPipPosition; label: string }>
                          ).map((pos) => {
                            const active = (config.handPip?.position ?? 'top-right') === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                onClick={() =>
                                  updateHandPip((prev) => ({ ...prev, position: pos.id }))
                                }
                                className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                    : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                }`}
                              >
                                {pos.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <SliderControl
                        label={
                          (config.handPip?.position ?? 'top-right') === 'top-band'
                            ? L('顶部画面高度占比', 'Top Strip Height')
                            : L('悬浮窗尺寸占比', 'PiP Window Size')
                        }
                        value={Math.round((config.handPip?.scale ?? 0.3) * 100)}
                        min={18}
                        max={52}
                        step={1}
                        display={`${Math.round((config.handPip?.scale ?? 0.3) * 100)}%`}
                        onChange={(v) =>
                          updateHandPip((prev) => ({ ...prev, scale: v / 100 }), 'handPipScale')
                        }
                      />

                      <SliderControl
                        label={L('画面不透明度', 'Overlay Opacity')}
                        value={Math.round((config.handPip?.opacity ?? 0.96) * 100)}
                        min={30}
                        max={100}
                        step={2}
                        display={`${Math.round((config.handPip?.opacity ?? 0.96) * 100)}%`}
                        onChange={(v) =>
                          updateHandPip((prev) => ({ ...prev, opacity: v / 100 }), 'handPipOpacity')
                        }
                      />

                      <ToggleControl
                        label={L('水平镜像翻转', 'Mirror Horizontally')}
                        checked={Boolean(config.handPip?.mirror ?? true)}
                        onChange={(v) => updateHandPip((prev) => ({ ...prev, mirror: v }))}
                      />

                      {pipActiveSource === 'video' && (
                        <SliderControl
                          label={L('视频对齐偏移 (秒)', 'Video Sync Offset (sec)')}
                          value={Number((config.handPip?.videoOffsetSec ?? 0).toFixed(2))}
                          min={-5}
                          max={5}
                          step={0.05}
                          display={`${(config.handPip?.videoOffsetSec ?? 0) >= 0 ? '+' : ''}${(config.handPip?.videoOffsetSec ?? 0).toFixed(2)}s`}
                          onChange={(v) =>
                            updateHandPip((prev) => ({ ...prev, videoOffsetSec: v }), 'handPipOffset')
                          }
                        />
                      )}
                    </div>
                  )}
                  </div>
                </InspectorSection>
              </>
            )}

            {activeTab === 'keys' && (
              <>
                {config.layoutMode !== 'radial' &&
                  config.layoutMode !== 'mirror' &&
                  config.layoutMode !== 'orbit' &&
                  config.layoutMode !== 'tunnel' &&
                  config.layoutMode !== 'kaleidoscope' &&
                  config.layoutMode !== 'vortex' && (
                    <div className="pt-3 border-t border-white/[0.08] space-y-4">
                      <ToggleControl
                        label={
                          config.layoutMode === 'scroll'
                            ? L('显示左侧钢琴键盘', 'Show Left Piano Keyboard')
                            : L('显示底部钢琴键盘', 'Show Bottom Piano Keyboard')
                        }
                        checked={config.showKeyboard}
                        onChange={(v) => updateConfig('showKeyboard', v)}
                      />
                      {config.showKeyboard && (
                        <>
                          <div className="pt-2 border-t border-white/[0.08] space-y-3">
                            <ToggleControl
                              label={L('显示琴键标签', 'Show Key Labels')}
                              checked={config.showKeyLabels ?? true}
                              onChange={(v) => updateConfig('showKeyLabels', v)}
                            />
                            <p className="text-[11px] text-zinc-500 leading-relaxed">
                              {L(
                                '绘制在琴键正上方，不影响琴键表面底部的 C1–C8 标记。',
                                'Rendered right above the keys without covering C1–C8 octave markings.'
                              )}
                            </p>
                            {(config.showKeyLabels ?? true) && (
                              <div className="space-y-3">
                                <div>
                                  <span className="block text-xs font-medium text-zinc-300 mb-2">
                                    {L('标签显示模式', 'Label Style')}
                                  </span>
                                  <div className="grid grid-cols-2 gap-2">
                                    {(
                                      [
                                        {
                                          id: 'fixed',
                                          label: L('固定调（音名）', 'Fixed (Note Names)'),
                                          sub: L('真实音高 C/C#/Db', 'Pitch names C/C#/Db'),
                                        },
                                        {
                                          id: 'jianpu',
                                          label: L('首调（简谱）', 'Movable (Jianpu)'),
                                          sub: L('随指法基准调换算', 'Follows key signature'),
                                        },
                                      ] as { id: KeyLabelMode; label: string; sub: string }[]
                                    ).map((opt) => {
                                      const active = (config.keyLabelMode ?? 'fixed') === opt.id;
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() => updateConfig('keyLabelMode', opt.id)}
                                          className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                                            active
                                              ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                              : 'bg-[#08090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                                          }`}
                                        >
                                          <div className="text-xs font-medium">{opt.label}</div>
                                          <div className="text-[11px] text-zinc-500 mt-0.5">{opt.sub}</div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                                <SliderControl
                                  label={L('音名标签大小', 'Key Label Size')}
                                  value={config.keyLabelScale ?? 1}
                                  min={0.6}
                                  max={2.2}
                                  step={0.05}
                                  display={`${Math.round((config.keyLabelScale ?? 1) * 100)}%`}
                                  onChange={(v) => updateConfig('keyLabelScale', v)}
                                />
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                <div className="pt-3 border-t border-white/[0.08]">
                  <KeyboardRangeHeightControl
                    config={config}
                    onChange={(patch) =>
                      commitConfigChange((prev) => ({ ...prev, ...patch }), 'keyboardRangeHeight')
                    }
                    showAutoOption
                    show1080pPxHint
                    showHeightControl={
                      config.showKeyboard &&
                      config.layoutMode !== 'radial' &&
                      config.layoutMode !== 'mirror' &&
                      config.layoutMode !== 'orbit' &&
                      config.layoutMode !== 'tunnel' &&
                      config.layoutMode !== 'kaleidoscope' &&
                      config.layoutMode !== 'vortex' &&
                      config.layoutMode !== 'helix'
                    }
                    heightLabel={
                      config.layoutMode === 'scroll'
                        ? L('钢琴键盘宽度', 'Keyboard Width')
                        : L('底部钢琴高度', 'Keyboard Height')
                    }
                  />
                </div>
                {/* Visual Fingering Offset integrated cleanly inside Keys tab */}
                {(() => {
                  const origKey = config.midiOriginalKey ?? 0;
                  const dispKey = config.fingeringDisplayKey ?? 0;
                  const octShift = config.fingeringOctaveShift ?? 0;
                  const visualShift = getVisualSemitoneShift(config);
                  const origLabel = getKeySignatureLabel(origKey, locale);
                  const dispLabel = getKeySignatureLabel(dispKey, locale);

                  return (
                    <div className="pt-4 border-t border-white/[0.08] space-y-4">
                      <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-1">
                        <div className="text-xs font-semibold text-white">
                          {L('指法显示反向偏移（纯视觉层）', 'Visual Fingering Offset (Display Only)')}
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-relaxed">
                          {L(
                            '适用于电钢开启移调录制的 MIDI。仅偏移画面音符与琴键高亮以还原指法，播放与导出声音保持原调。',
                            'For hardware-transposed MIDI. Visually shifts highlighted keys to match your hand fingering while keeping audio pitch unchanged.'
                          )}
                        </p>
                      </div>

                      <div>
                        <span className="block text-xs font-medium text-zinc-300 mb-2">
                          {L('MIDI 原始调（声音）', 'MIDI Original Key (Audio)')}
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {KEY_SIGNATURE_OPTIONS.map((k) => (
                            <button
                              key={k.value}
                              type="button"
                              onClick={() => updateConfig('midiOriginalKey', k.value)}
                              className={`py-1.5 px-1.5 rounded-lg border text-xs font-mono font-medium transition-colors ${
                                origKey === k.value
                                  ? 'bg-white/[0.1] border-white/60 text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                              }`}
                            >
                              {k.shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="block text-xs font-medium text-[#F2B705] mb-2">
                          {L('指法显示调（琴键与简谱基准）', 'Fingering Display Key (Jianpu Base)')}
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {KEY_SIGNATURE_OPTIONS.map((k) => (
                            <button
                              key={k.value}
                              type="button"
                              onClick={() => updateConfig('fingeringDisplayKey', k.value)}
                              className={`py-1.5 px-1.5 rounded-lg border text-xs font-mono font-medium transition-colors ${
                                dispKey === k.value
                                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                              }`}
                            >
                              {k.shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="block text-xs font-medium text-zinc-300 mb-2">
                          {L('八度修正', 'Octave Adjustment')}
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { val: -1, label: '-1 Oct' },
                              { val: 0, label: L('标准 (0)', 'Std (0)') },
                              { val: 1, label: '+1 Oct' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => updateConfig('fingeringOctaveShift', opt.val)}
                              className={`py-1.5 px-2 rounded-lg border text-[11px] font-mono transition-colors ${
                                octShift === opt.val
                                  ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                  : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {visualShift !== 0 && (
                        <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-400">{L('当前视觉偏移', 'Active Visual Offset')}</span>
                            <span className="font-mono font-semibold text-[#F2B705]">
                              {origLabel} → {dispLabel} ({visualShift > 0 ? `+${visualShift}` : visualShift})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              commitConfigChange((prev) => ({
                                ...prev,
                                midiOriginalKey: 0,
                                fingeringDisplayKey: 0,
                                fingeringOctaveShift: 0,
                              }));
                            }}
                            className="w-full py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.1] hover:bg-white/[0.05] transition-colors"
                          >
                            {L('恢复原位高亮（不偏移）', 'Reset Visual Offset')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}

            {activeTab === 'teaching-audio' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <ToggleControl
                    label={L('一键进入「纯净教学」舞台', 'Clean Teaching Stage')}
                    checked={config.layoutMode === 'teaching'}
                    onChange={() => handleToggleTeachingMode()}
                  />
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {L(
                      '开启后自动隐藏粒子与音符条，仅保留底部钢琴与可拖动/缩放教学组件，并原样录制进导出 MP4。',
                      'Hides particles and falling bars, leaving only the piano and draggable teaching widgets — recorded directly into MP4 exports.'
                    )}
                  </p>
                </div>

                {/* One-Click Teaching Layout Templates */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      {L('一键排版模板', 'One-Click Layout Templates')}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetWidgets}
                      className="text-[11px] text-[#F2B705] hover:underline whitespace-nowrap"
                    >
                      {L('重置默认', 'Reset')}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TEACHING_LAYOUT_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTeachingTemplate(tpl.id)}
                        className="p-2.5 rounded-lg bg-[#08090D] border border-white/[0.08] hover:border-[#F2B705]/70 text-left transition-colors"
                      >
                        <div className="text-xs font-medium text-zinc-100">
                          {L(tpl.cnName, tpl.enName)}
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-0.5 leading-snug">
                          {L(tpl.cnDesc, tpl.enDesc)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 1. Chord Widget Config */}
                <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <ToggleControl
                    label={L('和弦展示组件 (如 C Maj9)', 'Chord Display (e.g. C Maj9)')}
                    checked={teachingWidgets.chord.visible}
                    onChange={(v) =>
                      handleUpdateWidgets({
                        ...teachingWidgets,
                        chord: { ...teachingWidgets.chord, visible: v },
                      })
                    }
                  />
                  {teachingWidgets.chord.visible && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2">
                      <ToggleControl
                        label={L('显示和弦级数 (如 Imaj7)', 'Show Scale Degree (e.g. Imaj7)')}
                        checked={teachingWidgets.chord.showDegree}
                        onChange={(v) =>
                          handleUpdateWidgets({
                            ...teachingWidgets,
                            chord: { ...teachingWidgets.chord, showDegree: v },
                          })
                        }
                      />
                      <ToggleControl
                        label={L('显示构成音', 'Show Chord Tones')}
                        checked={teachingWidgets.chord.showNotes}
                        onChange={(v) =>
                          handleUpdateWidgets({
                            ...teachingWidgets,
                            chord: { ...teachingWidgets.chord, showNotes: v },
                          })
                        }
                      />
                    </div>
                  )}
                </div>

                {/* 2. Staff Widget Config */}
                <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <ToggleControl
                    label={L('五线谱组件', 'Staff Notation Widget')}
                    checked={teachingWidgets.staff.visible}
                    onChange={(v) =>
                      handleUpdateWidgets({
                        ...teachingWidgets,
                        staff: { ...teachingWidgets.staff, visible: v },
                      })
                    }
                  />
                  {teachingWidgets.staff.visible && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'grand', label: L('大谱表', 'Grand') },
                            { id: 'treble', label: L('高音谱', 'Treble') },
                            { id: 'bass', label: L('低音谱', 'Bass') },
                          ] as { id: TeachingStaffClefMode; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              handleUpdateWidgets({
                                ...teachingWidgets,
                                staff: { ...teachingWidgets.staff, clefs: opt.id },
                              })
                            }
                            className={`py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                              teachingWidgets.staff.clefs === opt.id
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <ToggleControl
                        label={L('左侧对齐显示音名 (C B E D)', 'Left-Aligned Note Names (C B E D)')}
                        checked={teachingWidgets.staff.showLeftNoteNames}
                        onChange={(v) =>
                          handleUpdateWidgets({
                            ...teachingWidgets,
                            staff: { ...teachingWidgets.staff, showLeftNoteNames: v },
                          })
                        }
                      />
                    </div>
                  )}
                </div>

                {/* 3. Jianpu + Chords Widget Config */}
                <div className="p-3 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <ToggleControl
                    label={L('简谱（带和弦）组件', 'Jianpu + Chords Widget')}
                    checked={teachingWidgets.jianpu.visible}
                    onChange={(v) =>
                      handleUpdateWidgets({
                        ...teachingWidgets,
                        jianpu: { ...teachingWidgets.jianpu, visible: v },
                      })
                    }
                  />
                  {teachingWidgets.jianpu.visible && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          {L('同屏显示小节数', 'Bars Per Line')}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {([2, 4, 8] as const).map((bars) => (
                            <button
                              key={bars}
                              type="button"
                              onClick={() =>
                                handleUpdateWidgets({
                                  ...teachingWidgets,
                                  jianpu: { ...teachingWidgets.jianpu, barsPerPage: bars },
                                })
                              }
                              className={`px-2 py-1 rounded border text-[11px] font-mono transition-colors ${
                                teachingWidgets.jianpu.barsPerPage === bars
                                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                  : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              {L(`${bars}小节`, `${bars} bars`)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          {L('简谱排版模式', 'Jianpu Layout')}
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'grand', label: L('双手双行', 'Two-Line') },
                              { id: 'melody', label: L('单行旋律', 'Melody Only') },
                            ] as { id: TeachingTaiwanVoice; label: string }[]
                          ).map((opt) => {
                            const isSelected =
                              opt.id === 'grand'
                                ? teachingWidgets.jianpu.voice === 'grand' ||
                                  teachingWidgets.jianpu.voice === 'all'
                                : teachingWidgets.jianpu.voice === 'melody' ||
                                  teachingWidgets.jianpu.voice === 'right';
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  handleUpdateWidgets({
                                    ...teachingWidgets,
                                    jianpu: { ...teachingWidgets.jianpu, voice: opt.id },
                                  })
                                }
                                className={`px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                    : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <ToggleControl
                        label={L('简谱上方显示和弦标记', 'Show Chords Above Jianpu')}
                        checked={teachingWidgets.jianpu.showChords}
                        onChange={(v) =>
                          handleUpdateWidgets({
                            ...teachingWidgets,
                            jianpu: { ...teachingWidgets.jianpu, showChords: v },
                          })
                        }
                      />
                      <ToggleControl
                        label={L('简谱节奏时值线 (_ / –)', 'Show Rhythm Beams (_ / –)')}
                        checked={teachingWidgets.jianpu.showRhythm ?? true}
                        onChange={(v) =>
                          handleUpdateWidgets({
                            ...teachingWidgets,
                            jianpu: { ...teachingWidgets.jianpu, showRhythm: v },
                          })
                        }
                      />
                    </div>
                  )}
                </div>

                {/* Real Piano / Custom Audio Track Section (unified in Teach & Audio tab) */}
                <div className="pt-4 border-t border-white/[0.08] space-y-4">
                  <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        {L('内置乐器音色', 'Built-in Instrument')}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        {L('实时回放与 MP4 导出同步生效', 'Applies to playback & MP4 export')}
                      </div>
                    </div>
                    <InstrumentSelector
                      value={config.instrumentId}
                      direction="up"
                      onChange={(nextId: InstrumentId) => {
                        updateConfig('instrumentId', nextId);
                        saveStoredInstrumentId(nextId);
                        audioRef.current?.setInstrument(nextId);
                        if (!isPlaying && !muted && !isCustomAudioReady) {
                          audioRef.current?.playPreviewNote(60, 0.72);
                        }
                      }}
                    />
                  </div>

                  <InspectorSection
                    title={L('作品音频轨（电钢原声 / 本地导入）', 'Project Audio Track (Real / Local)')}
                    badge={
                      loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0
                        ? audioSourceMode === 'custom'
                          ? L('原声轨生效', 'Real Audio')
                          : L('已绑定', 'Attached')
                        : undefined
                    }
                    defaultOpen={Boolean(loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0)}
                  >
                    <input
                      ref={customAudioInputRef}
                      type="file"
                      accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aac"
                      onChange={handleUploadCustomAudioInStudio}
                      className="hidden"
                    />

                    {loadedCustomAudioBytes && loadedCustomAudioBytes.byteLength > 0 ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSwitchAudioSource('custom')}
                            className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                              audioSourceMode === 'custom'
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {L('使用真实录音', 'Use Real Audio')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSwitchAudioSource('synth')}
                            className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                              audioSourceMode === 'synth'
                                ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {L('使用合成钢琴', 'Use Built-in Synth')}
                          </button>
                        </div>

                        <div className="text-[11px] space-y-1">
                          <div className="text-emerald-400 font-medium truncate">
                            {project.customAudioName || L('已绑定真实原声音轨.wav', 'Attached Real Audio.wav')}
                          </div>
                          <div className="font-mono text-zinc-500">
                            {(loadedCustomAudioBytes.byteLength / (1024 * 1024)).toFixed(2)} MB
                            {customAudioDuration ? ` · ${customAudioDuration.toFixed(1)}s` : ''}
                          </div>
                        </div>

                        <SliderControl
                          label={L('音画同步微调', 'A/V Sync Offset')}
                          value={Math.round(customAudioOffsetSec * 1000)}
                          min={-500}
                          max={500}
                          step={5}
                          display={`${
                            customAudioOffsetSec > 0 ? '+' : ''
                          }${Math.round(customAudioOffsetSec * 1000)} ms`}
                          onChange={(ms) => void handleOffsetChange(ms / 1000)}
                        />

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => customAudioInputRef.current?.click()}
                            className="py-1.5 px-2 rounded-lg border border-white/[0.1] bg-[#0E1017] hover:border-white/25 text-[11px] text-zinc-200 flex items-center justify-center gap-1"
                          >
                            <Upload className="w-3 h-3" />
                            {L('替换', 'Replace')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (loadedCustomAudioBytes) {
                                downloadAudioBytes(
                                  loadedCustomAudioBytes,
                                  project.customAudioName || `${localName || 'audio'}.wav`,
                                  project.customAudioMimeType || 'audio/wav'
                                );
                              }
                            }}
                            className="py-1.5 px-2 rounded-lg border border-white/[0.1] bg-[#0E1017] hover:border-white/25 text-[11px] text-zinc-200 flex items-center justify-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            {L('导出', 'Save')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAttachOrUpdateCustomAudio(null)}
                            className="py-1.5 px-2 rounded-lg border border-white/[0.08] text-[11px] text-zinc-400 hover:text-rose-300 flex items-center justify-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            {L('移除', 'Remove')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-zinc-500 leading-relaxed">
                          {L(
                            '可导入电钢录制或宿主软件（GarageBand / Logic 等）导出的真实钢琴音频 (.wav / .mp3 / .m4a)，用于舞台同步回放及 MP4 视频导出。',
                            'Import real piano recordings from a digital piano or DAW (.wav / .mp3 / .m4a) for synced playback and MP4 export.'
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => customAudioInputRef.current?.click()}
                          className="w-full py-2 px-3 rounded-lg border border-dashed border-white/20 hover:border-[#F2B705] text-xs text-zinc-200 hover:text-white flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Upload className="w-3.5 h-3.5 text-[#F2B705]" />
                          {L('导入本地真实音频替换合成音色', 'Import Real Audio Track')}
                        </button>
                      </div>
                    )}
                  </InspectorSection>

                  {/* Multi-Track MIDI Mixer & Custom Hand Split Point (Collapsible) */}
                  <InspectorSection
                    title={L('MIDI 音轨与左右手分界', 'MIDI Tracks & Hand Split')}
                    badge={
                      (config.hiddenTracks?.length ?? 0) > 0
                        ? L(`静音 ${config.hiddenTracks?.length} 轨`, `${config.hiddenTracks?.length} muted`)
                        : hasTrackOverrides
                        ? L('已自定义', 'Custom')
                        : trackInfos.length > 1
                        ? L(`${trackInfos.length} 轨`, `${trackInfos.length} tracks`)
                        : undefined
                    }
                    defaultOpen={hasTrackOverrides || trackInfos.length > 1}
                  >
                    <div className="space-y-3">
                      {hasTrackOverrides && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              commitConfigChange((prev) => ({
                                ...prev,
                                hiddenTracks: undefined,
                                trackHandOverrides: undefined,
                                handSplitMidi: undefined,
                              }))
                            }
                            className="text-[11px] text-[#F2B705] hover:underline"
                          >
                            {L('恢复默认音轨与分界', 'Reset Tracks & Split')}
                          </button>
                        </div>
                      )}

                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {trackInfos.map((trk) => {
                        const isHidden = (config.hiddenTracks ?? []).includes(trk.track);
                        const handOverride = config.trackHandOverrides?.[trk.track];
                        const progLabel = getGmProgramLabel(trk.program);
                        return (
                          <div
                            key={trk.track}
                            className={`p-2 rounded-lg border transition-colors ${
                              isHidden
                                ? 'bg-[#0C0E14]/60 border-white/[0.04] opacity-55'
                                : 'bg-[#0E1017] border-white/[0.08]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  commitConfigChange((prev) => {
                                    const cur = new Set(prev.hiddenTracks ?? []);
                                    if (cur.has(trk.track)) cur.delete(trk.track);
                                    else cur.add(trk.track);
                                    const arr = Array.from(cur);
                                    return {
                                      ...prev,
                                      hiddenTracks: arr.length > 0 ? arr : undefined,
                                    };
                                  })
                                }
                                className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                                  isHidden
                                    ? 'bg-white/[0.04] text-zinc-500 hover:text-zinc-200'
                                    : 'bg-[#F2B705]/15 text-[#F2B705] hover:bg-[#F2B705]/25'
                                }`}
                                title={
                                  isHidden
                                    ? L('显示并取消静音该音轨', 'Show & unmute track')
                                    : L('隐藏并静音该音轨', 'Hide & mute track')
                                }
                                aria-label={
                                  isHidden
                                    ? L('显示音轨', 'Show track')
                                    : L('隐藏音轨', 'Hide track')
                                }
                              >
                                {isHidden ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-medium text-zinc-200 truncate">
                                  {trk.name}
                                  {progLabel ? (
                                    <span className="ml-1.5 text-[10px] text-zinc-500 font-normal">
                                      ({progLabel})
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[10px] font-mono text-zinc-500">
                                  {trk.noteCount} {L('音符', 'notes')} · {L('均音', 'avg')}{' '}
                                  {midiToNoteLabel(trk.avgPitch)}
                                </div>
                              </div>
                              <div className="grid grid-cols-3 gap-0.5 bg-[#08090D] p-0.5 rounded-md border border-white/[0.06] shrink-0">
                                {(
                                  [
                                    { id: 'auto', label: L('自', 'A'), title: L('自动分配', 'Auto') },
                                    { id: 'left', label: L('左', 'L'), title: L('强制左手色', 'Force Left') },
                                    { id: 'right', label: L('右', 'R'), title: L('强制右手色', 'Force Right') },
                                  ] as const
                                ).map((opt) => {
                                  const active =
                                    opt.id === 'auto'
                                      ? !handOverride
                                      : handOverride === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      title={opt.title}
                                      onClick={() =>
                                        commitConfigChange((prev) => {
                                          const nextMap = { ...(prev.trackHandOverrides ?? {}) };
                                          if (opt.id === 'auto') {
                                            delete nextMap[trk.track];
                                          } else {
                                            nextMap[trk.track] = opt.id;
                                          }
                                          return {
                                            ...prev,
                                            trackHandOverrides:
                                              Object.keys(nextMap).length > 0 ? nextMap : undefined,
                                          };
                                        })
                                      }
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                        active
                                          ? opt.id === 'left'
                                            ? 'bg-sky-500/25 text-sky-300'
                                            : opt.id === 'right'
                                            ? 'bg-[#F2B705]/25 text-[#F2B705]'
                                            : 'bg-white/15 text-white'
                                          : 'text-zinc-500 hover:text-zinc-300'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Custom Hand Split Point Slider */}
                    <div className="pt-2 border-t border-white/[0.06] space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-zinc-400">
                          {L('左右手音高分界点', 'Pitch Hand Split Point')}
                        </span>
                        <span className="font-mono text-[#F2B705]">
                          {typeof config.handSplitMidi === 'number'
                            ? `${midiToNoteLabel(config.handSplitMidi)} (MIDI ${config.handSplitMidi})`
                            : L('自动 (默认 C4 / 分轨)', 'Auto (C4 / By Track)')}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={48}
                        max={72}
                        step={1}
                        value={config.handSplitMidi ?? 60}
                        onChange={(e) =>
                          commitConfigChange(
                            (prev) => ({ ...prev, handSplitMidi: Number(e.target.value) }),
                            'handSplitMidi'
                          )
                        }
                        className="studio-slider w-full"
                      />
                      <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                        <span>C3 (48)</span>
                        <span>C4 (60)</span>
                        <span>C5 (72)</span>
                      </div>
                    </div>
                    </div>
                  </InspectorSection>

                  <div className="pt-1 space-y-2 text-xs text-zinc-400">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="flex items-center gap-1.5 text-zinc-300 font-medium">
                        <Sliders className="w-3.5 h-3.5 text-[#F2B705]" />
                        {L('当前 MIDI 曲目信息', 'Current MIDI Track Info')}
                      </span>
                      <button
                        type="button"
                        onClick={() => replaceMidiInputRef.current?.click()}
                        className="text-[11px] text-[#F2B705] hover:underline"
                      >
                        {L('替换 MIDI', 'Replace MIDI')}
                      </button>
                    </div>
                    <div className="flex justify-between font-mono">
                      <span>{L('源文件', 'Source File')}</span>
                      <span className="text-zinc-200 truncate max-w-[180px]">{project.midiFileName}</span>
                    </div>
                    <div className="flex justify-between font-mono">
                      <span>{L('当前激活音符', 'Active Notes')}</span>
                      <span className="text-zinc-200">
                        {effectiveParsedMidi.notes.length}
                        {effectiveParsedMidi.notes.length !== project.parsedMidi.notes.length
                          ? ` / ${project.parsedMidi.notes.length}`
                          : ''}
                      </span>
                    </div>
                    <div className="flex justify-between font-mono">
                      <span>{L('基准速度', 'Tempo')}</span>
                      <span className="text-zinc-200">{project.parsedMidi.bpm} BPM</span>
                    </div>
                    <div className="flex justify-between font-mono">
                      <span>{L('拍号 / 音轨', 'Time Sig / Tracks')}</span>
                      <span className="text-zinc-200">
                        {project.parsedMidi.timeSignature[0]}/{project.parsedMidi.timeSignature[1]} ·{' '}
                        {L(`${trackInfos.length} 轨`, `${trackInfos.length} trk`)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
        </div>
      </div>

      {/* Lazy-Loaded MP4 Export Modal */}
      {isExportOpen && (
        <Suspense fallback={null}>
          <ExportModal
            isOpen={isExportOpen}
            projectName={localName}
            parsedMidi={effectiveParsedMidi}
            config={config}
            initialAspectRatio={exportInitialAspectRatio}
            clipRange={activeClipRange}
            customAudioBytes={loadedCustomAudioBytes}
            customAudioName={project.customAudioName}
            customAudioOffsetSec={customAudioOffsetSec}
            onInstrumentChange={(nextId: InstrumentId) => {
              updateConfig('instrumentId', nextId);
              saveStoredInstrumentId(nextId);
              audioRef.current?.setInstrument(nextId);
            }}
            preferredAudioSource={audioSourceMode}
            onAttachCustomAudio={(payload) => void handleAttachOrUpdateCustomAudio(payload)}
            onOffsetChange={(sec) => void handleOffsetChange(sec)}
            pipVideo={pipActiveSource !== 'none' ? pipVideoRef.current : null}
            onClose={() => setIsExportOpen(false)}
          />
        </Suspense>
      )}

      {/* Sheet Music Preview & Paginated Print / PNG Modal */}
      {isSheetExportOpen && (
        <Suspense fallback={null}>
          <SheetExportModal
            isOpen={isSheetExportOpen}
            parsedMidi={effectiveParsedMidi}
            config={config}
            title={localName || project.name}
            onClose={() => setIsSheetExportOpen(false)}
            onExported={(cn, en) => showNotice(cn, en)}
          />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Reference Modal */}
      {/* Universal Viewport Floating Feedback Toast (visible on mobile, laptop, desktop) */}
      {presetNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 lg:bottom-20 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#121520]/95 backdrop-blur-md border border-emerald-400/35 shadow-[0_14px_40px_rgba(0,0,0,0.6)] text-xs text-emerald-200"
        >
          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{L(presetNotice.cn, presetNotice.en)}</span>
          {presetNotice.canUndo && (
            <button
              type="button"
              onClick={() => {
                handleUndo();
                setPresetNotice(null);
              }}
              className="ml-1 px-2 py-0.5 rounded-md bg-[#F2B705]/15 border border-[#F2B705]/40 text-[#F2B705] hover:bg-[#F2B705]/25 font-semibold shrink-0 transition-colors"
            >
              {L('撤销', 'Undo')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPresetNotice(null)}
            className="ml-0.5 text-zinc-400 hover:text-white shrink-0"
            aria-label={L('关闭提示', 'Dismiss notice')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <ShortcutsHelpModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      {/* Save Custom Preset Modal */}
      {isSavePresetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-preset-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsSavePresetOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
              <h2 id="save-preset-modal-title" className="text-base font-semibold text-white">
                {L('保存当前效果为预设', 'Save Current Style as Preset')}
              </h2>
              <button
                type="button"
                onClick={() => setIsSavePresetOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                aria-label={L('关闭', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSavePreset} className="p-5 space-y-4">
              <div>
                <label htmlFor="custom-preset-name" className="block text-xs font-medium text-zinc-300 mb-2">
                  {L('预设名称', 'Preset Name')}
                </label>
                <input
                  id="custom-preset-name"
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder={L('例如：深夜流金 76键', 'e.g. Midnight Gold 76-Key')}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A0F] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#F2B705]"
                  autoFocus
                  required
                />
                <p className="text-[11px] text-zinc-500 mt-2">
                  {L(
                    `当前配置：${buildLocalizedPresetStyleLabel(config, locale)}，保存后将在画廊与新建作品中随时复用。`,
                    `Config: ${buildLocalizedPresetStyleLabel(config, locale)}. Saved presets can be reused in the Gallery and new projects.`
                  )}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setIsSavePresetOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                >
                  {L('取消', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531]"
                >
                  {L('保存至本地预设库', 'Save to Local Library')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const SliderControl: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step, display, onChange }) => (
  <div>
    <div className="flex items-center justify-between text-xs mb-2">
      <span className="text-zinc-300 font-medium">{label}</span>
      <span className="font-mono text-[#F2B705]">{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="studio-slider w-full"
    />
  </div>
);

const ToggleControl: React.FC<{
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <div className="flex items-center justify-between">
    <span className="text-xs font-medium text-zinc-300">{label}</span>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
        checked ? 'bg-[#F2B705]' : 'bg-zinc-700'
      }`}
      aria-pressed={checked}
    >
      <div
        className={`w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

const ColorControl: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="block p-2.5 rounded-lg bg-[#08090D] border border-white/[0.08] cursor-pointer hover:border-white/20 transition-colors">
    <span className="block text-[11px] text-zinc-400 mb-1.5 truncate">{label}</span>
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer p-0"
      />
      <span className="text-xs font-mono text-zinc-200 uppercase">{value}</span>
    </div>
  </label>
);

const InspectorSection: React.FC<{
  title: string;
  icon?: React.ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, icon, badge, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl bg-[#0A0C12] border border-white/[0.08] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {icon}
          <span className="text-xs font-semibold text-zinc-100 truncate">{title}</span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded bg-[#F2B705]/15 border border-[#F2B705]/35 text-[9px] font-semibold text-[#F2B705] whitespace-nowrap shrink-0">
              {badge}
            </span>
          )}
        </div>
        {open ? (
          <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        )}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-3">
          {children}
        </div>
      )}
    </div>
  );
};

export default StudioEditorView;
