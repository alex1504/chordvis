import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Disc,
  Download,
  Headphones,
  HelpCircle,
  Keyboard,
  Layers,
  Maximize2,
  Mic,
  Minimize2,
  Music2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CustomAudioTrackPlayer, LivePianoAudioEngine, MidiAudioEngine } from '../lib/audioEngine';
import { DEMO_MIDI_TRACKS } from '../lib/demoMidis';
import {
  AudioInputDeviceInfo,
  HardwareAudioCaptureSession,
  downloadAudioBytes,
  listAudioInputDevices,
} from '../lib/hardwareAudioRecorder';
import {
  QWERTY_KEY_OFFSETS,
  WebMidiController,
  detectChordName,
  midiToNoteName,
} from '../lib/midiInput';
import { parseMidiFile } from '../lib/midiParser';
import { downloadMidiBytes, encodeRecordedNotesToMidiBytes } from '../lib/midiWriter';
import {
  KEY_SIGNATURE_OPTIONS,
  PRESET_FAMILIES,
  VISUALIZER_PRESETS,
  cloneDefaultTeachingWidgets,
  ensureTeachingWidgets,
  getPresetById,
} from '../lib/presets';
import { tl, useI18n } from '../lib/i18n';
import {
  getDemoTrackDisplay,
  getFamilyDisplayName,
  getKeySignatureLabel,
  getPresetDisplayName,
  getPresetStyleLabelLocalized,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import { LiveJianpuTracker, LiveTeachingCanvasState } from '../lib/stageWidgetsCanvas';
import { VisualizerEngine } from '../lib/visualizerEngine';
import { getStoredInstrumentId, saveStoredInstrumentId } from '../lib/instruments';
import {
  AppView,
  HandPipPosition,
  InstrumentId,
  KeyLabelMode,
  KeyRangeMode,
  LiveNoteBar,
  MidiInputDeviceInfo,
  ParsedMidi,
  RecordedMidiEvent,
  SavedProject,
  TeachingStaffClefMode,
  TeachingTaiwanVoice,
  TeachingWidgetsConfig,
  VisualizerConfig,
  VisualizerPreset,
} from '../types/visualizer';
import { InstrumentSelector } from './InstrumentSelector';
import { ShortcutsHelpModal } from './ShortcutsHelpModal';
import { StageTeachingToolbar, TeachingWidgetHandles } from './TeachingWidgetHandles';
import { TopNavHeader } from './TopNavHeader';

interface LivePlayViewProps {
  projects?: SavedProject[];
  customPresets: VisualizerPreset[];
  projectCount: number;
  activeProject?: SavedProject | null;
  onNavigate: (view: AppView, options?: { scrollToProjects?: boolean }) => void;
  onReturnToProject?: (project: SavedProject) => void;
  onSaveAsProject: (project: SavedProject) => Promise<void>;
}

type LoopBarLength = 0 | 2 | 4 | 8; // 0 = free recording
type LoopTransportState = 'idle' | 'count-in' | 'recording' | 'playing';
type QuantizeGridMode = 'off' | '1/8' | '1/16';

const QWERTY_LEGEND_ITEMS = [
  { key: 'Z–M', descCn: '下排白键 (C–B)', descEn: 'Lower white keys (C–B)' },
  { key: 'S D G H J', descCn: '下排黑键', descEn: 'Lower black keys' },
  { key: 'Q–P', descCn: '上排高八度白键', descEn: 'Upper octave white keys' },
  { key: '2 3 5 6 7 9 0', descCn: '上排黑键', descEn: 'Upper black keys' },
  { key: 'Space', descCn: '延音踏板 (Sustain)', descEn: 'Sustain pedal' },
];

export const LivePlayView: React.FC<LivePlayViewProps> = ({
  projects = [],
  customPresets,
  projectCount,
  activeProject,
  onNavigate,
  onReturnToProject,
  onSaveAsProject,
}) => {
  const { locale, L } = useI18n();
  const [selectedPresetId, setSelectedPresetId] = useState<string>(VISUALIZER_PRESETS[0].id);
  const [config, setConfig] = useState<VisualizerConfig>(() =>
    structuredClone(VISUALIZER_PRESETS[0].config)
  );
  const [rightTab, setRightTab] = useState<'loop' | 'visual'>('loop');
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);

  // Hardware WebMIDI & input state
  const [midiStatus, setMidiStatus] = useState<'idle' | 'ready' | 'unsupported' | 'denied'>('idle');
  const [midiStatusMsg, setMidiStatusMsg] = useState<{ cn: string; en: string }>({
    cn: '点击「连接 MIDI」或直接使用电脑键盘 / 鼠标弹奏',
    en: 'Click "Connect MIDI" or play using your computer keyboard / mouse',
  });
  const [midiDevices, setMidiDevices] = useState<MidiInputDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('all');

  // Input options
  const [qwertyEnabled, setQwertyEnabled] = useState(true);
  const [qwertyOctaveOffset, setQwertyOctaveOffset] = useState(0); // -1, 0, +1
  const [transposeSemitones, setTransposeSemitones] = useState(0); // -12..+12 live semitone transpose
  const [qwertyVelocity, setQwertyVelocity] = useState(0.82);
  const [showKeyHints, setShowKeyHints] = useState(true);
  const [volume, setVolume] = useState(0.85);
  const [instrumentId, setInstrumentId] = useState<InstrumentId>(() => getStoredInstrumentId());
  const [muted, setMuted] = useState(false);

  // Live performance readouts
  const [heldMidisList, setHeldMidisList] = useState<number[]>([]);
  const [sustainPressed, setSustainPressed] = useState(false);

  // Metronome & Loop Station
  const [bpm, setBpm] = useState(110);
  const [beatsPerBar, setBeatsPerBar] = useState<3 | 4 | 6>(4);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [quantizeGrid, setQuantizeGrid] = useState<QuantizeGridMode>('off');
  const [showMidiHelp, setShowMidiHelp] = useState(false);
  const [backingTrackKey, setBackingTrackKey] = useState<string>('none');
  const [backingPlaying, setBackingPlaying] = useState(false);
  const [backingVolume, setBackingVolume] = useState(0.45);
  const [liveGuideDismissed, setLiveGuideDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('chordvis_live_guide_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [currentBeatIndex, setCurrentBeatIndex] = useState(0); // 0..beatsPerBar-1
  const [currentBarIndex, setCurrentBarIndex] = useState(0);
  const [loopBars, setLoopBars] = useState<LoopBarLength>(4);
  const [loopState, setLoopState] = useState<LoopTransportState>('idle');
  const [countInBeatLeft, setCountInBeatLeft] = useState(0);

  // Recorded takes & notes
  const [recordedNotes, setRecordedNotes] = useState<RecordedMidiEvent[]>([]);
  const [recordedSustainEvents, setRecordedSustainEvents] = useState<
    Array<{ time: number; value: number; takeId: number }>
  >([]);
  const [takeCounter, setTakeCounter] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState<{ cn: string; en: string } | null>(null);
  const [hasSavedCurrentTake, setHasSavedCurrentTake] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // Hardware USB Audio (Digital Piano / Class-Compliant USB Audio)
  const [hwAudioEnabled, setHwAudioEnabled] = useState(false);
  const [hwDevices, setHwDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [selectedHwDeviceId, setSelectedHwDeviceId] = useState<string>('default');
  const [hwConnStatus, setHwConnStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [hwStatusMsg, setHwStatusMsg] = useState<{ cn: string; en: string }>({
    cn: '开启后可同步录制电钢 USB 立体声原声',
    en: 'Enable to record stereo USB audio directly from your digital piano',
  });
  const [hwDirectMonitor, setHwDirectMonitor] = useState(true);
  const [recordedWavBytes, setRecordedWavBytes] = useState<Uint8Array | null>(null);
  const [recordedWavDuration, setRecordedWavDuration] = useState(0);
  const [isAuditioningWav, setIsAuditioningWav] = useState(false);
  const [editingWidgetHandles, setEditingWidgetHandles] = useState(true);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const hasUnsavedRecording =
    !hasSavedCurrentTake && (recordedNotes.length > 0 || recordedWavBytes !== null);

  // Mark unsaved whenever new notes or WAV audio are recorded
  useEffect(() => {
    if (recordedNotes.length > 0 || recordedWavBytes !== null) {
      setHasSavedCurrentTake(false);
    }
  }, [recordedNotes.length, recordedWavBytes]);

  // Warn before accidental browser refresh/close if there is an unsaved live recording
  useEffect(() => {
    if (!hasUnsavedRecording) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedRecording]);

  // Auto-collapse QWERTY hint strip when a real MIDI piano connects or Clean Teaching mode is enabled
  useEffect(() => {
    if (midiDevices.length > 0 || config.layoutMode === 'teaching') {
      setShowKeyHints(false);
    }
  }, [midiDevices.length, config.layoutMode]);

  // Refs for real-time RAF & callbacks
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const liveJianpuRef = useRef<LiveJianpuTracker>(new LiveJianpuTracker());
  const audioRef = useRef<LivePianoAudioEngine | null>(null);
  const midiCtrlRef = useRef<WebMidiController | null>(null);
  const hwCaptureRef = useRef<HardwareAudioCaptureSession | null>(null);
  const hwMeterBarRef = useRef<HTMLDivElement | null>(null);
  const hwMeterTextRef = useRef<HTMLSpanElement | null>(null);
  const wavPreviewPlayerRef = useRef<CustomAudioTrackPlayer | null>(null);
  const hwAudioEnabledRef = useRef(hwAudioEnabled);
  hwAudioEnabledRef.current = hwAudioEnabled;

  const configRef = useRef(config);
  configRef.current = config;
  const transposeSemitonesRef = useRef(transposeSemitones);
  transposeSemitonesRef.current = transposeSemitones;

  const heldNotesMapRef = useRef<Map<number, { velocity: number; color: string; originalMidi?: number }>>(new Map());
  const heldSoundedCountsRef = useRef<Map<number, number>>(new Map());
  const activeBarsByMidiRef = useRef<Map<number, LiveNoteBar>>(new Map());
  const ascendingBarsRef = useRef<LiveNoteBar[]>([]);
  const barIdRef = useRef(1);
  const pointerHeldMapRef = useRef<Map<number, { soundedMidi: number; visualMidi: number }>>(
    new Map()
  );
  const qwertyKeyToVoiceRef = useRef<Map<string, { soundedMidi: number; visualMidi: number }>>(new Map());
  const midiInputToVoiceRef = useRef<Map<number, { soundedMidi: number; visualMidi: number }>>(new Map());

  // Recording / Loop timing refs
  const loopStateRef = useRef<LoopTransportState>('idle');
  loopStateRef.current = loopState;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const beatsPerBarRef = useRef(beatsPerBar);
  beatsPerBarRef.current = beatsPerBar;
  const loopBarsRef = useRef(loopBars);
  loopBarsRef.current = loopBars;
  const quantizeGridRef = useRef<QuantizeGridMode>(quantizeGrid);
  quantizeGridRef.current = quantizeGrid;
  const tapTempoTimesRef = useRef<number[]>([]);
  const backingAudioRef = useRef<MidiAudioEngine | null>(null);
  const backingRafRef = useRef<number>(0);
  const backingStartPerfRef = useRef<number>(0);
  const backingDurationRef = useRef<number>(0);
  const metronomeOnRef = useRef(metronomeOn);
  metronomeOnRef.current = metronomeOn;
  const takeCounterRef = useRef(takeCounter);
  takeCounterRef.current = takeCounter;

  const loopOriginPerfRef = useRef<number>(0);
  const lastMetronomeStepRef = useRef<number>(-1);
  const lastLoopCycleTimeRef = useRef<number>(0);
  const activeRecordNotesRef = useRef<Map<number, { startTime: number; velocity: number; takeId: number }>>(
    new Map()
  );
  const loopPlayedThisCycleRef = useRef<Set<number>>(new Set());
  const recordedNotesRef = useRef<RecordedMidiEvent[]>([]);
  recordedNotesRef.current = recordedNotes;
  const sustainPressedRef = useRef(false);
  sustainPressedRef.current = sustainPressed;

  // Live Webcam Hand PiP state & media stream
  const livePipVideoRef = useRef<HTMLVideoElement | null>(null);
  const livePipStreamRef = useRef<MediaStream | null>(null);
  const [liveWebcamOn, setLiveWebcamOn] = useState(false);
  const [liveWebcamError, setLiveWebcamError] = useState<string | null>(null);

  const stopLiveWebcam = useCallback(() => {
    if (livePipStreamRef.current) {
      livePipStreamRef.current.getTracks().forEach((t) => t.stop());
      livePipStreamRef.current = null;
    }
    if (livePipVideoRef.current) {
      livePipVideoRef.current.pause();
      livePipVideoRef.current.srcObject = null;
    }
    setLiveWebcamOn(false);
    setConfig((prev) => ({
      ...prev,
      handPip: prev.handPip ? { ...prev.handPip, enabled: false } : undefined,
    }));
  }, []);

  const toggleLiveWebcam = async () => {
    setLiveWebcamError(null);
    if (liveWebcamOn) {
      stopLiveWebcam();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setLiveWebcamError(
        L(
          '当前浏览器不支持摄像头访问（需 HTTPS 或本地安全上下文）。',
          'Webcam access is unavailable in this browser context.'
        )
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      livePipStreamRef.current = stream;
      if (!livePipVideoRef.current) {
        const vid = document.createElement('video');
        vid.muted = true;
        vid.playsInline = true;
        livePipVideoRef.current = vid;
      }
      livePipVideoRef.current.srcObject = stream;
      await livePipVideoRef.current.play();
      setLiveWebcamOn(true);
      setConfig((prev) => ({
        ...prev,
        handPip: {
          enabled: true,
          source: 'webcam',
          position: prev.handPip?.position ?? 'top-right',
          scale: prev.handPip?.scale ?? 0.3,
          opacity: prev.handPip?.opacity ?? 0.96,
          mirror: prev.handPip?.mirror ?? true,
          videoOffsetSec: 0,
        },
      }));
    } catch {
      setLiveWebcamError(
        L(
          '无法访问摄像头，请检查权限设置。',
          'Could not access webcam. Please check camera permissions.'
        )
      );
    }
  };

  useEffect(() => {
    return () => {
      if (livePipStreamRef.current) {
        livePipStreamRef.current.getTracks().forEach((t) => t.stop());
        livePipStreamRef.current = null;
      }
    };
  }, []);

  const loopDurationSec = useMemo(() => {
    if (loopBars === 0) {
      if (recordedNotes.length === 0) return 0;
      return Math.max(2, ...recordedNotes.map((n) => n.time + n.duration));
    }
    return (loopBars * beatsPerBar * 60) / bpm;
  }, [loopBars, beatsPerBar, bpm, recordedNotes]);

  const loopParsedMidi = useMemo<ParsedMidi | null>(() => {
    if (recordedNotes.length === 0) return null;
    const sorted = [...recordedNotes].sort((a, b) => a.time - b.time || a.midi - b.midi);
    let minN = 108;
    let maxN = 21;
    let maxEnd = 0;
    const notes = sorted.map((ev, idx) => {
      if (ev.midi < minN) minN = ev.midi;
      if (ev.midi > maxN) maxN = ev.midi;
      if (ev.time + ev.duration > maxEnd) maxEnd = ev.time + ev.duration;
      return {
        id: idx,
        midi: ev.midi,
        time: ev.time,
        duration: ev.duration,
        velocity: ev.velocity,
        track: 0,
        channel: 0,
        hand: (ev.midi >= 60 ? 'right' : 'left') as 'left' | 'right',
      };
    });
    const sustainEvents = [...recordedSustainEvents]
      .sort((a, b) => a.time - b.time)
      .map((s) => ({ time: s.time, type: 'sustain' as const, value: s.value }));
    return {
      name: 'Live Recording',
      duration: Math.max(loopDurationSec, maxEnd),
      bpm,
      timeSignature: [beatsPerBar, 4],
      notes,
      sustainEvents,
      tracks: 1,
      minNote: minN,
      maxNote: maxN,
    };
  }, [recordedNotes, recordedSustainEvents, loopDurationSec, bpm, beatsPerBar]);

  const loopParsedMidiRef = useRef<ParsedMidi | null>(null);
  loopParsedMidiRef.current = loopParsedMidi;

  const syncHeldMidisState = useCallback(() => {
    setHeldMidisList(Array.from(heldSoundedCountsRef.current.keys()).sort((a, b) => a - b));
  }, []);

  const getCurrentLoopRelativeTime = useCallback((): number => {
    const now = performance.now();
    const elapsed = (now - loopOriginPerfRef.current) / 1000;
    const dur =
      loopBarsRef.current > 0
        ? (loopBarsRef.current * beatsPerBarRef.current * 60) / bpmRef.current
        : 0;
    if (dur > 0) {
      return ((elapsed % dur) + dur) % dur;
    }
    return Math.max(0, elapsed);
  }, []);

  const wakeLoopRef = useRef<(() => void) | null>(null);
  const needsRenderRef = useRef<boolean>(true);
  const requestLiveRender = useCallback(() => {
    needsRenderRef.current = true;
    wakeLoopRef.current?.();
  }, []);

  const clampMidi = (m: number): number => Math.max(21, Math.min(108, Math.round(m)));

  const handleNoteOn = useCallback(
    (rawSoundedMidi: number, velocity: number, rawVisualMidi?: number) => {
      const soundedMidi = clampMidi(rawSoundedMidi);
      const visualMidi = clampMidi(rawVisualMidi ?? soundedMidi);
      audioRef.current?.noteOn(soundedMidi, velocity);

      const canvas = canvasRef.current;
      const w = canvas?.width || 1280;
      const h = canvas?.height || 720;
      const color =
        engineRef.current?.triggerLiveStrike(
          visualMidi,
          velocity,
          configRef.current,
          w,
          h,
          soundedMidi
        ) || configRef.current.primaryColor;

      heldNotesMapRef.current.set(visualMidi, {
        velocity,
        color,
        originalMidi: soundedMidi,
      });
      heldSoundedCountsRef.current.set(
        soundedMidi,
        (heldSoundedCountsRef.current.get(soundedMidi) ?? 0) + 1
      );
      syncHeldMidisState();

      // Track live Jianpu timeline using display pitch so Staff, Chord & Jianpu stay aligned
      const liveTime = performance.now() / 1000;
      liveJianpuRef.current.noteOn(visualMidi, liveTime);

      // Close previous live bar on same visual pitch if any
      const existingBar = activeBarsByMidiRef.current.get(visualMidi);
      if (existingBar && existingBar.endTime === null) {
        existingBar.endTime = liveTime;
      }

      const newBar: LiveNoteBar = {
        id: barIdRef.current++,
        midi: visualMidi,
        startTime: liveTime,
        endTime: null,
        velocity,
        color,
      };
      activeBarsByMidiRef.current.set(visualMidi, newBar);
      ascendingBarsRef.current.push(newBar);
      if (ascendingBarsRef.current.length > 260) {
        ascendingBarsRef.current = ascendingBarsRef.current.slice(-220);
      }

      // If recording, capture transposed sounding pitch relative to loop start
      if (loopStateRef.current === 'recording') {
        const recTime = getCurrentLoopRelativeTime();
        activeRecordNotesRef.current.set(soundedMidi, {
          startTime: recTime,
          velocity,
          takeId: takeCounterRef.current,
        });
      }
      requestLiveRender();
    },
    [getCurrentLoopRelativeTime, requestLiveRender, syncHeldMidisState]
  );

  const handleNoteOff = useCallback(
    (rawSoundedMidi: number, rawVisualMidi?: number) => {
      const soundedMidi = clampMidi(rawSoundedMidi);
      const visualMidi = clampMidi(rawVisualMidi ?? soundedMidi);
      audioRef.current?.noteOff(soundedMidi);
      heldNotesMapRef.current.delete(visualMidi);

      const nextCount = (heldSoundedCountsRef.current.get(soundedMidi) ?? 1) - 1;
      if (nextCount <= 0) {
        heldSoundedCountsRef.current.delete(soundedMidi);
      } else {
        heldSoundedCountsRef.current.set(soundedMidi, nextCount);
      }
      syncHeldMidisState();

      const liveTime = performance.now() / 1000;
      liveJianpuRef.current.noteOff(visualMidi, liveTime);
      const bar = activeBarsByMidiRef.current.get(visualMidi);
      if (bar && bar.endTime === null) {
        bar.endTime = liveTime;
        activeBarsByMidiRef.current.delete(visualMidi);
      }
      requestLiveRender();

      if (loopStateRef.current === 'recording') {
        const rec = activeRecordNotesRef.current.get(soundedMidi);
        if (rec) {
          activeRecordNotesRef.current.delete(soundedMidi);
          let endT = getCurrentLoopRelativeTime();
          if (endT < rec.startTime) {
            // Wrapped around loop boundary
            const cycleDur =
              loopBarsRef.current > 0
                ? (loopBarsRef.current * beatsPerBarRef.current * 60) / bpmRef.current
                : rec.startTime + 0.35;
            endT = cycleDur;
          }
          const beatSec = 60 / Math.max(40, bpmRef.current);
          const qMode = quantizeGridRef.current;
          let snappedStart = rec.startTime;
          if (qMode !== 'off') {
            const stepSec = qMode === '1/8' ? beatSec / 2 : beatSec / 4;
            snappedStart = Math.max(0, Math.round(rec.startTime / stepSec) * stepSec);
            if (loopBarsRef.current > 0) {
              const cycleDur = loopBarsRef.current * beatsPerBarRef.current * beatSec;
              if (snappedStart >= cycleDur - 0.01) snappedStart = 0;
            }
          }
          const duration = Math.max(0.08, endT - rec.startTime);
          setRecordedNotes((prev) => [
            ...prev,
            {
              midi: soundedMidi,
              time: snappedStart,
              duration,
              velocity: rec.velocity,
              takeId: rec.takeId,
            },
          ]);
        }
      }
    },
    [getCurrentLoopRelativeTime, requestLiveRender, syncHeldMidisState]
  );

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const list = tapTempoTimesRef.current;
    if (list.length > 0 && now - list[list.length - 1] > 2000) {
      list.length = 0;
    }
    list.push(now);
    if (list.length > 5) list.shift();
    if (list.length >= 2) {
      let sum = 0;
      for (let i = 1; i < list.length; i++) {
        sum += list[i] - list[i - 1];
      }
      const avgMs = sum / (list.length - 1);
      const nextBpm = Math.max(40, Math.min(210, Math.round(60000 / avgMs)));
      setBpm(nextBpm);
    }
  }, []);

  const handleQuantizeRecordedNotes = useCallback(
    (grid: '1/8' | '1/16') => {
      const beatSec = 60 / Math.max(40, bpm);
      const stepSec = grid === '1/8' ? beatSec / 2 : beatSec / 4;
      const cycleDur = loopBars > 0 ? loopBars * beatsPerBar * beatSec : null;
      setRecordedNotes((prev) =>
        prev.map((n) => {
          let snapped = Math.max(0, Math.round(n.time / stepSec) * stepSec);
          if (cycleDur && snapped >= cycleDur - 0.01) snapped = 0;
          return { ...n, time: snapped };
        })
      );
      setSaveFeedback({
        cn: `已将已录音符吸附对齐至 ${grid} 节拍网格`,
        en: `Quantized recorded notes to ${grid} beat grid`,
      });
    },
    [bpm, loopBars, beatsPerBar]
  );

  const stopBackingTrack = useCallback(() => {
    if (backingRafRef.current) {
      cancelAnimationFrame(backingRafRef.current);
      backingRafRef.current = 0;
    }
    backingAudioRef.current?.stop();
    setBackingPlaying(false);
  }, []);

  const toggleBackingTrack = useCallback(() => {
    if (backingPlaying) {
      stopBackingTrack();
      return;
    }
    if (backingTrackKey === 'none') return;
    let parsed: ParsedMidi | null = null;
    if (backingTrackKey.startsWith('demo:')) {
      const demo = DEMO_MIDI_TRACKS.find((d) => d.id === backingTrackKey.slice(5));
      if (demo) parsed = parseMidiFile(demo.getBytes(), demo.title);
    } else if (backingTrackKey.startsWith('proj:')) {
      const proj = projects.find((p) => p.id === backingTrackKey.slice(5));
      if (proj) parsed = proj.parsedMidi;
    }
    if (!parsed) return;
    if (!backingAudioRef.current) {
      backingAudioRef.current = new MidiAudioEngine();
    }
    const eng = backingAudioRef.current;
    eng.setInstrument(instrumentId);
    eng.setVolume(backingVolume, muted);
    eng.setNotes(parsed.notes, parsed.sustainEvents);
    backingDurationRef.current = parsed.duration;
    backingStartPerfRef.current = performance.now();
    void eng.start(0);
    setBackingPlaying(true);

    const pump = () => {
      const elapsed = (performance.now() - backingStartPerfRef.current) / 1000;
      if (elapsed >= backingDurationRef.current + 0.4) {
        stopBackingTrack();
        return;
      }
      eng.syncSongTime(elapsed);
      backingRafRef.current = requestAnimationFrame(pump);
    };
    backingRafRef.current = requestAnimationFrame(pump);
  }, [backingPlaying, backingTrackKey, backingVolume, instrumentId, muted, projects, stopBackingTrack]);

  useEffect(() => {
    backingAudioRef.current?.setVolume(backingVolume, muted);
  }, [backingVolume, muted]);

  useEffect(() => {
    return () => {
      if (backingRafRef.current) cancelAnimationFrame(backingRafRef.current);
      backingAudioRef.current?.dispose();
    };
  }, []);

  const handleSustainChange = useCallback(
    (pressed: boolean) => {
      const changed = sustainPressedRef.current !== pressed;
      sustainPressedRef.current = pressed;
      setSustainPressed(pressed);
      audioRef.current?.setSustain(pressed);
      if (changed && loopStateRef.current === 'recording') {
        const recTime = getCurrentLoopRelativeTime();
        setRecordedSustainEvents((prev) => [
          ...prev,
          { time: recTime, value: pressed ? 1 : 0, takeId: takeCounterRef.current },
        ]);
      }
    },
    [getCurrentLoopRelativeTime]
  );

  // Init Audio & WebMIDI
  useEffect(() => {
    const audio = new LivePianoAudioEngine();
    audio.setInstrument(instrumentId);
    audio.setVolume(volume, muted);
    audioRef.current = audio;

    const engine = new VisualizerEngine();
    engineRef.current = engine;

    const midiCtrl = new WebMidiController({
      onNoteOn: (rawMidi, vel) => {
        const soundedMidi = clampMidi(rawMidi + transposeSemitonesRef.current);
        midiInputToVoiceRef.current.set(rawMidi, {
          soundedMidi,
          visualMidi: soundedMidi,
        });
        handleNoteOn(soundedMidi, vel, soundedMidi);
      },
      onNoteOff: (rawMidi) => {
        const tracked = midiInputToVoiceRef.current.get(rawMidi);
        midiInputToVoiceRef.current.delete(rawMidi);
        const soundedMidi = tracked?.soundedMidi ?? clampMidi(rawMidi + transposeSemitonesRef.current);
        const visualMidi = tracked?.visualMidi ?? soundedMidi;
        handleNoteOff(soundedMidi, visualMidi);
      },
      onSustainChange: (pressed) => handleSustainChange(pressed),
      onDevicesChange: (devices) => {
        setMidiDevices(devices);
        if (devices.length > 0) {
          setMidiStatus('ready');
          setMidiStatusMsg({
            cn: `已连接 ${devices.length} 台 MIDI 设备`,
            en: `${devices.length} MIDI device(s) connected`,
          });
        }
      },
      onStatusChange: (st, msg) => {
        setMidiStatus(st);
        if (msg) setMidiStatusMsg({ cn: msg, en: msg });
      },
    });
    midiCtrlRef.current = midiCtrl;
    if (midiCtrl.isSupported()) {
      void midiCtrl.connect();
    } else {
      setMidiStatus('unsupported');
      setMidiStatusMsg({
        cn: '当前浏览器未开启 WebMIDI，可直接使用电脑键盘或点击琴键弹奏',
        en: 'WebMIDI is unavailable in this browser — play using your computer keyboard or mouse',
      });
    }

    return () => {
      midiCtrl.dispose();
      audio.dispose();
      hwCaptureRef.current?.disconnect();
      hwCaptureRef.current = null;
      wavPreviewPlayerRef.current?.dispose();
      wavPreviewPlayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    audioRef.current?.setVolume(volume, muted);
    wavPreviewPlayerRef.current?.setVolume(volume, muted);
  }, [volume, muted]);

  useEffect(() => {
    audioRef.current?.setInstrument(instrumentId);
  }, [instrumentId]);

  useEffect(() => {
    audioRef.current?.setPianoMuted(hwAudioEnabled && hwDirectMonitor);
  }, [hwAudioEnabled, hwDirectMonitor]);

  const updateMeterDom = useCallback((lvl: number, peak = 0) => {
    const pct = Math.min(100, Math.round(lvl * 100));
    if (hwMeterBarRef.current) {
      hwMeterBarRef.current.style.width = `${pct}%`;
      hwMeterBarRef.current.style.backgroundColor = peak >= 0.94 ? '#F43F5E' : '#F2B705';
    }
    if (hwMeterTextRef.current) {
      hwMeterTextRef.current.textContent =
        peak >= 0.94
          ? tl(`过载削波 (${pct}%)`, `Clipping (${pct}%)`)
          : tl(`电平 ${pct}%`, `Level ${pct}%`);
      hwMeterTextRef.current.style.color = peak >= 0.94 ? '#FB7185' : '';
    }
  }, []);

  const formatRateLabel = (sr: number) => `${(sr / 1000).toFixed(sr % 1000 === 0 ? 0 : 1)}kHz`;

  const connectHardwareAudio = useCallback(async (preferredDeviceId?: string) => {
    if (!hwCaptureRef.current) {
      hwCaptureRef.current = new HardwareAudioCaptureSession();
    }
    setHwConnStatus('connecting');
    setHwStatusMsg({
      cn: '正在请求浏览器音频输入权限...',
      en: 'Requesting browser audio input permission...',
    });
    try {
      let targetId = preferredDeviceId ?? selectedHwDeviceId;
      // Connect once to unlock full device labels if not yet named
      const info = await hwCaptureRef.current.connect(
        targetId === 'default' ? undefined : targetId,
        updateMeterDom
      );
      const devices = await listAudioInputDevices();
      setHwDevices(devices);

      // If no specific device was chosen yet, auto-switch to recognized digital piano / USB audio input if present
      const likelyPiano = devices.find((d) => d.isLikelyPiano);
      if ((!preferredDeviceId || targetId === 'default') && likelyPiano && !likelyPiano.label.includes(info.activeLabel)) {
        const reInfo = await hwCaptureRef.current.connect(likelyPiano.deviceId, updateMeterDom);
        setSelectedHwDeviceId(likelyPiano.deviceId);
        setHwConnStatus('connected');
        setHwStatusMsg({
          cn: `已连接：${reInfo.activeLabel} (${formatRateLabel(reInfo.sampleRate)})`,
          en: `Connected: ${reInfo.activeLabel} (${formatRateLabel(reInfo.sampleRate)})`,
        });
        return;
      }

      if (likelyPiano && targetId === 'default') {
        setSelectedHwDeviceId(likelyPiano.deviceId);
      }
      setHwConnStatus('connected');
      setHwStatusMsg({
        cn: `已连接：${info.activeLabel} (${formatRateLabel(info.sampleRate)})`,
        en: `Connected: ${info.activeLabel} (${formatRateLabel(info.sampleRate)})`,
      });
    } catch (err) {
      setHwConnStatus('error');
      updateMeterDom(0, 0);
      setHwStatusMsg(
        err instanceof Error
          ? { cn: `连接失败：${err.message}`, en: `Connection failed: ${err.message}` }
          : {
              cn: '未能访问麦克风/USB 音频输入，请检查浏览器权限',
              en: 'Could not access microphone/USB audio input — check browser permissions',
            }
      );
    }
  }, [selectedHwDeviceId, updateMeterDom]);

  const handleToggleHardwareAudio = async (enabled: boolean) => {
    setHwAudioEnabled(enabled);
    if (enabled) {
      await connectHardwareAudio();
    } else {
      hwCaptureRef.current?.disconnect();
      setHwConnStatus('idle');
      updateMeterDom(0, 0);
      setHwStatusMsg({
        cn: '已断开硬件音频采集',
        en: 'Hardware audio capture disconnected',
      });
    }
  };

  const handleSelectHwDevice = async (deviceId: string) => {
    setSelectedHwDeviceId(deviceId);
    if (hwAudioEnabled) {
      await connectHardwareAudio(deviceId);
    }
  };

  const handleToggleAuditionWav = async () => {
    if (!recordedWavBytes) return;
    if (!wavPreviewPlayerRef.current) {
      wavPreviewPlayerRef.current = new CustomAudioTrackPlayer();
    }
    const player = wavPreviewPlayerRef.current;
    if (isAuditioningWav) {
      player.stop();
      setIsAuditioningWav(false);
      return;
    }
    player.setVolume(volume, muted);
    if (!player.hasBuffer()) {
      await player.loadBytes(recordedWavBytes);
    }
    setIsAuditioningWav(true);
    player.start(0);
    window.setTimeout(() => {
      setIsAuditioningWav(false);
    }, Math.max(300, Math.round(recordedWavDuration * 1000) + 150));
  };

  // QWERTY Piano Keyboard listener
  useEffect(() => {
    if (!qwertyEnabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleSustainChange(true);
        return;
      }

      const key = e.key.toLowerCase();
      if (key in QWERTY_KEY_OFFSETS) {
        e.preventDefault();
        const rawMidi = 48 + qwertyOctaveOffset * 12 + QWERTY_KEY_OFFSETS[key];
        const soundedMidi = clampMidi(rawMidi + transposeSemitonesRef.current);
        qwertyKeyToVoiceRef.current.set(key, {
          soundedMidi,
          visualMidi: soundedMidi,
        });
        handleNoteOn(soundedMidi, qwertyVelocity, soundedMidi);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        handleSustainChange(false);
        return;
      }
      const key = e.key.toLowerCase();
      const heldVoice = qwertyKeyToVoiceRef.current.get(key);
      if (heldVoice !== undefined) {
        qwertyKeyToVoiceRef.current.delete(key);
        handleNoteOff(heldVoice.soundedMidi, heldVoice.visualMidi);
      }
    };

    const onBlur = () => {
      qwertyKeyToVoiceRef.current.forEach((v) => handleNoteOff(v.soundedMidi, v.visualMidi));
      qwertyKeyToVoiceRef.current.clear();
      handleSustainChange(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [qwertyEnabled, qwertyOctaveOffset, qwertyVelocity, handleNoteOn, handleNoteOff, handleSustainChange]);

  // Global workspace shortcuts (Shift+F / F when QWERTY off -> toggle right panel, ? -> shortcuts help) & fullscreen sync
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

  // Main Animation + Metronome + Loop Playback Loop
  useEffect(() => {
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
        needsRenderRef.current = true;
        scheduleNextFrame();
      }
    };

    let rafId = 0;
    let disposed = false;
    let lastPerf = performance.now();

    const shouldKeepRunning = (): boolean => {
      if (disposed) return false;
      if (needsRenderRef.current) return true;
      if (heldNotesMapRef.current.size > 0) return true;
      if (ascendingBarsRef.current.length > 0) return true;
      if (loopStateRef.current !== 'idle') return true;
      if (metronomeOnRef.current) return true;
      if (livePipVideoRef.current) return true;
      if (engineRef.current?.hasActiveAnimations()) return true;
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
      if (disposed || !canvas) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;

      const curState = loopStateRef.current;
      const curBpm = bpmRef.current;
      const curBeats = beatsPerBarRef.current;
      const beatSec = 60 / curBpm;

      // Metronome & Loop Transport Clock
      let loopPlayTime = 0;
      const isLoopAudioActive = curState === 'playing' || (curState === 'recording' && loopBarsRef.current > 0);

      if (curState === 'count-in') {
        const elapsed = (now - loopOriginPerfRef.current) / 1000;
        const step = Math.floor(elapsed / beatSec);
        if (step !== lastMetronomeStepRef.current) {
          lastMetronomeStepRef.current = step;
          if (step < curBeats) {
            audioRef.current?.playMetronomeClick(step === 0);
            setCurrentBeatIndex(step % curBeats);
            setCountInBeatLeft(curBeats - step);
          } else {
            // Transition into recording!
            loopOriginPerfRef.current = now;
            lastMetronomeStepRef.current = -1;
            lastLoopCycleTimeRef.current = 0;
            loopPlayedThisCycleRef.current.clear();
            if (hwAudioEnabledRef.current && hwCaptureRef.current?.isConnected()) {
              hwCaptureRef.current.startRecording();
            }
            setLoopState('recording');
            setCountInBeatLeft(0);
          }
        }
      } else if (curState === 'recording' || curState === 'playing' || metronomeOnRef.current) {
        if (loopOriginPerfRef.current === 0) {
          loopOriginPerfRef.current = now;
        }
        const elapsed = (now - loopOriginPerfRef.current) / 1000;
        const step = Math.floor(elapsed / beatSec);
        if (step !== lastMetronomeStepRef.current) {
          lastMetronomeStepRef.current = step;
          const beatInBar = step % curBeats;
          setCurrentBeatIndex(beatInBar);
          if (loopBarsRef.current > 0) {
            setCurrentBarIndex(Math.floor(step / curBeats) % loopBarsRef.current);
          } else {
            setCurrentBarIndex(Math.floor(step / curBeats));
          }
          if (metronomeOnRef.current || curState === 'recording') {
            if (metronomeOnRef.current) {
              audioRef.current?.playMetronomeClick(beatInBar === 0);
            }
          }
        }

        // Loop station playback scheduling
        const parsed = loopParsedMidiRef.current;
        if (isLoopAudioActive && parsed && parsed.duration > 0) {
          const dur =
            loopBarsRef.current > 0
              ? (loopBarsRef.current * curBeats * 60) / curBpm
              : Math.max(0.5, parsed.duration);
          loopPlayTime = ((elapsed % dur) + dur) % dur;

          // Detect wrap-around
          if (loopPlayTime < lastLoopCycleTimeRef.current) {
            loopPlayedThisCycleRef.current.clear();
            // Flush any held recording note across loop seam
            if (curState === 'recording') {
              activeRecordNotesRef.current.forEach((rec, midi) => {
                const segDur = Math.max(0.08, dur - rec.startTime);
                setRecordedNotes((prev) => [
                  ...prev,
                  { midi, time: rec.startTime, duration: segDur, velocity: rec.velocity, takeId: rec.takeId },
                ]);
                rec.startTime = 0;
              });
            }
          }
          lastLoopCycleTimeRef.current = loopPlayTime;

          // Sample-accurate Web Audio lookahead scheduling (0.12s ahead, zero setTimeout jitter)
          const lookaheadSec = 0.12;
          for (const note of parsed.notes) {
            const delta = note.time - loopPlayTime;
            if (delta >= -0.04 && delta <= lookaheadSec) {
              if (!loopPlayedThisCycleRef.current.has(note.id)) {
                loopPlayedThisCycleRef.current.add(note.id);
                audioRef.current?.scheduleNoteAt(
                  note.midi,
                  note.velocity,
                  Math.max(0, delta),
                  Math.max(0.08, note.duration)
                );
              }
            }
          }
        }
      }

      // Prune old ascending bars that drifted far off-screen
      const liveTime = now / 1000;
      if (ascendingBarsRef.current.length > 0) {
        ascendingBarsRef.current = ascendingBarsRef.current.filter(
          (b) => b.endTime === null || liveTime - b.endTime < 7
        );
      }

      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx && engineRef.current && canvas.width > 0 && canvas.height > 0) {
        const curCfg = configRef.current;
        const widgets = curCfg.teachingWidgets;
        let liveTeachingState: LiveTeachingCanvasState | null = null;
        if (
          widgets &&
          (widgets.chord.visible || widgets.staff.visible || widgets.jianpu.visible)
        ) {
          const heldDisplayMidis: number[] = [];
          const heldOriginalMidis: number[] = [];
          heldNotesMapRef.current.forEach((info, dispMidi) => {
            heldDisplayMidis.push(dispMidi);
            heldOriginalMidis.push(info.originalMidi ?? dispMidi);
          });

          let liveMeasures = [] as LiveTeachingCanvasState['liveMeasures'];
          let curBar = 0;
          let curRelTime = 0;
          if (widgets.jianpu.visible && !(isLoopAudioActive && loopParsedMidiRef.current)) {
            const snap = liveJianpuRef.current.buildSnapshot(
              liveTime,
              curBpm,
              curBeats,
              curCfg.fingeringDisplayKey ?? 0
            );
            liveMeasures = snap.measures;
            curBar = snap.currentBarIndex;
            curRelTime = snap.currentRelTime;
          }

          liveTeachingState = {
            heldOriginalMidis,
            heldDisplayMidis,
            liveMeasures,
            currentBarIndex: curBar,
            currentTimeInBeatTimeline: curRelTime,
            bpm: curBpm,
            beatsPerBar: curBeats,
          };
        }

        engineRef.current.renderLiveFrame(
          ctx,
          canvas.width,
          canvas.height,
          curCfg,
          liveTime,
          dt,
          heldNotesMapRef.current,
          ascendingBarsRef.current,
          loopParsedMidiRef.current,
          loopPlayTime,
          isLoopAudioActive,
          liveTeachingState,
          livePipVideoRef.current
        );
        needsRenderRef.current = false;
      }

      if (shouldKeepRunning()) {
        rafId = requestAnimationFrame(tick);
      }
    }

    wakeLoopRef.current = scheduleNextFrame;
    syncCanvasSize();
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(syncCanvasSize);
    });
    resizeObserver.observe(canvas);

    scheduleNextFrame();
    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
    };
  }, []);

  // Wake demand-driven live render loop whenever configuration or transport state changes
  useEffect(() => {
    requestLiveRender();
  }, [config, loopState, metronomeOn, liveWebcamOn, bpm, beatsPerBar, recordedNotes, locale, requestLiveRender]);

  // Canvas pointer piano playing (click + slide glissando)
  const hitTestCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return null;
    const rect = canvas.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
    return engine.hitTestKeyboard(normX, normY, configRef.current, loopParsedMidi);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const clickedMidi = hitTestCanvasPointer(e);
    if (clickedMidi !== null) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const soundedMidi = clampMidi(clickedMidi + transposeSemitonesRef.current);
      pointerHeldMapRef.current.set(e.pointerId, { soundedMidi, visualMidi: clickedMidi });
      handleNoteOn(soundedMidi, qwertyVelocity, clickedMidi);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prevHeld = pointerHeldMapRef.current.get(e.pointerId);
    if (!prevHeld) return;
    const clickedMidi = hitTestCanvasPointer(e);
    if (clickedMidi !== prevHeld.visualMidi) {
      handleNoteOff(prevHeld.soundedMidi, prevHeld.visualMidi);
      if (clickedMidi !== null) {
        const soundedMidi = clampMidi(clickedMidi + transposeSemitonesRef.current);
        pointerHeldMapRef.current.set(e.pointerId, { soundedMidi, visualMidi: clickedMidi });
        handleNoteOn(soundedMidi, qwertyVelocity, clickedMidi);
      } else {
        pointerHeldMapRef.current.delete(e.pointerId);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prevHeld = pointerHeldMapRef.current.get(e.pointerId);
    if (prevHeld) {
      handleNoteOff(prevHeld.soundedMidi, prevHeld.visualMidi);
      pointerHeldMapRef.current.delete(e.pointerId);
    }
  };

  // Loop Station Transport Actions
  const handleStartRecord = () => {
    wavPreviewPlayerRef.current?.stop();
    setIsAuditioningWav(false);

    const nextTake = takeCounter + 1;
    setTakeCounter(nextTake);
    takeCounterRef.current = nextTake;
    activeRecordNotesRef.current.clear();
    loopPlayedThisCycleRef.current.clear();
    loopOriginPerfRef.current = performance.now();
    lastMetronomeStepRef.current = -1;
    lastLoopCycleTimeRef.current = 0;

    if (loopBars > 0 && recordedNotes.length === 0) {
      setCountInBeatLeft(beatsPerBar);
      setLoopState('count-in');
    } else {
      if (hwAudioEnabledRef.current && hwCaptureRef.current?.isConnected()) {
        hwCaptureRef.current.startRecording();
      }
      if (sustainPressedRef.current) {
        setRecordedSustainEvents((prev) => [
          ...prev,
          { time: 0, value: 1, takeId: nextTake },
        ]);
      }
      setLoopState('recording');
    }
  };

  const handleStopTransport = () => {
    wavPreviewPlayerRef.current?.stop();
    setIsAuditioningWav(false);

    // Flush any active recorded notes & held sustain pedal
    if (loopState === 'recording') {
      const endT = getCurrentLoopRelativeTime();
      const flushed: RecordedMidiEvent[] = [];
      activeRecordNotesRef.current.forEach((rec, midi) => {
        flushed.push({
          midi,
          time: rec.startTime,
          duration: Math.max(0.08, endT - rec.startTime),
          velocity: rec.velocity,
          takeId: rec.takeId,
        });
      });
      activeRecordNotesRef.current.clear();
      if (flushed.length > 0) {
        setRecordedNotes((prev) => [...prev, ...flushed]);
      }
      if (sustainPressedRef.current) {
        setRecordedSustainEvents((prev) => [
          ...prev,
          { time: endT, value: 0, takeId: takeCounterRef.current },
        ]);
      }

      if (hwAudioEnabledRef.current && hwCaptureRef.current) {
        const audioRes = hwCaptureRef.current.stopRecording();
        if (audioRes && audioRes.wavBytes.byteLength > 44 && audioRes.durationSec > 0.15) {
          setRecordedWavBytes(audioRes.wavBytes);
          setRecordedWavDuration(audioRes.durationSec);
          if (!wavPreviewPlayerRef.current) {
            wavPreviewPlayerRef.current = new CustomAudioTrackPlayer();
          }
          void wavPreviewPlayerRef.current.loadBytes(audioRes.wavBytes);
        }
      }
    } else if (loopState === 'count-in') {
      hwCaptureRef.current?.cancelRecording();
    }
    setLoopState('idle');
    setCountInBeatLeft(0);
    setCurrentBeatIndex(0);
    setCurrentBarIndex(0);
    audioRef.current?.panic();
  };

  const handleTogglePlayLoop = () => {
    if (recordedNotes.length === 0) return;
    if (loopState === 'playing') {
      handleStopTransport();
    } else {
      loopPlayedThisCycleRef.current.clear();
      loopOriginPerfRef.current = performance.now();
      lastMetronomeStepRef.current = -1;
      lastLoopCycleTimeRef.current = 0;
      setLoopState('playing');
    }
  };

  const handleUndoLastTake = () => {
    if (recordedNotes.length === 0) return;
    const latestTakeId = Math.max(...recordedNotes.map((n) => n.takeId));
    setRecordedNotes((prev) => prev.filter((n) => n.takeId !== latestTakeId));
    setRecordedSustainEvents((prev) => prev.filter((s) => s.takeId !== latestTakeId));
  };

  const handleClearRecording = () => {
    handleStopTransport();
    setRecordedNotes([]);
    setRecordedSustainEvents([]);
    setTakeCounter(0);
    setRecordedWavBytes(null);
    setRecordedWavDuration(0);
    liveJianpuRef.current.reset();
  };

  const handleToggleMetronome = () => {
    const next = !metronomeOn;
    setMetronomeOn(next);
    if (next && loopState === 'idle') {
      loopOriginPerfRef.current = performance.now();
      lastMetronomeStepRef.current = -1;
    }
  };

  const handleExportMidi = () => {
    if (recordedNotes.length === 0) return;
    const bytes = encodeRecordedNotesToMidiBytes(
      recordedNotes,
      bpm,
      `Chordvis Live (${bpm} BPM)`,
      [beatsPerBar === 6 ? 6 : beatsPerBar, beatsPerBar === 6 ? 8 : 4],
      recordedSustainEvents
    );
    downloadMidiBytes(bytes, `chordvis-live-${new Date().toISOString().slice(0, 10)}.mid`);
    setSaveFeedback({
      cn: '已导出标准 .mid 文件（含延音踏板数据）',
      en: 'Exported standard .mid file (with sustain pedal)',
    });
    window.setTimeout(() => setSaveFeedback(null), 2800);
  };

  const handleExportRecordedWav = () => {
    if (!recordedWavBytes) return;
    downloadAudioBytes(
      recordedWavBytes,
      `chordvis-piano-audio-${new Date().toISOString().slice(0, 10)}.wav`,
      'audio/wav'
    );
    setSaveFeedback({
      cn: '已导出无损立体声 .wav 原声文件',
      en: 'Exported lossless stereo .wav audio',
    });
    window.setTimeout(() => setSaveFeedback(null), 2800);
  };

  const handleSaveAsStudioProject = async () => {
    if (recordedNotes.length === 0 && !recordedWavBytes) return;
    handleStopTransport();
    const timeStr = new Date().toLocaleTimeString(locale === 'en' ? 'en-US' : 'zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const title = L(`实时弹奏作品 ${timeStr}`, `Live Session ${timeStr}`);
    const bytes = encodeRecordedNotesToMidiBytes(
      recordedNotes,
      bpm,
      title,
      [beatsPerBar === 6 ? 6 : beatsPerBar, beatsPerBar === 6 ? 8 : 4],
      recordedSustainEvents
    );
    const parsedMidi = parseMidiFile(bytes, title);
    if (recordedWavBytes && parsedMidi.duration < recordedWavDuration) {
      parsedMidi.duration = recordedWavDuration;
    }
    const now = Date.now();
    const savedConfig = structuredClone(config);
    savedConfig.midiOriginalKey = savedConfig.fingeringDisplayKey ?? 0;
    savedConfig.instrumentId = instrumentId;

    const project: SavedProject = {
      id: `proj_live_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: title,
      presetId: selectedPresetId,
      midiSourceType: 'upload',
      midiFileName: `${title}.mid`,
      midiBytes: bytes,
      parsedMidi,
      config: savedConfig,
      hasCustomAudio: Boolean(recordedWavBytes),
      customAudioBytes: recordedWavBytes ?? undefined,
      customAudioMimeType: recordedWavBytes ? 'audio/wav' : undefined,
      customAudioName: recordedWavBytes
        ? L(`${title} · 硬件原声.wav`, `${title} - Hardware Audio.wav`)
        : undefined,
      customAudioOffsetSec: 0,
      preferredAudioSource: recordedWavBytes ? 'custom' : 'synth',
      createdAt: now,
      updatedAt: now,
    };
    setHasSavedCurrentTake(true);
    await onSaveAsProject(project);
  };

  const handleSwitchPreset = (presetId: string) => {
    const p = getPresetById(presetId, customPresets);
    setSelectedPresetId(p.id);
    setConfig((prev) => {
      const switchingToTeaching = p.config.layoutMode === 'teaching';
      const leavingTeaching = prev.layoutMode === 'teaching' && !switchingToTeaching;
      const curW = ensureTeachingWidgets(prev.teachingWidgets);
      const nextTeachingWidgets: TeachingWidgetsConfig | undefined = switchingToTeaching
        ? structuredClone(p.config.teachingWidgets ?? cloneDefaultTeachingWidgets(true))
        : p.config.teachingWidgets
        ? structuredClone(p.config.teachingWidgets)
        : leavingTeaching
        ? {
            chord: { ...curW.chord, visible: false },
            staff: { ...curW.staff, visible: false },
            jianpu: { ...curW.jianpu, visible: false },
          }
        : prev.teachingWidgets;
      return {
        ...structuredClone(p.config),
        keyRangeMode: prev.keyRangeMode,
        keyboardHeightRatio: prev.keyboardHeightRatio,
        showKeyLabels: prev.showKeyLabels,
        keyLabelMode: prev.keyLabelMode,
        keyLabelScale: prev.keyLabelScale,
        midiOriginalKey: prev.midiOriginalKey,
        fingeringDisplayKey: prev.fingeringDisplayKey,
        showNoteBars: switchingToTeaching ? false : (p.config.showNoteBars ?? true),
        particlesEnabled: !switchingToTeaching,
        teachingWidgets: nextTeachingWidgets,
        handPip: prev.handPip,
      };
    });
  };

  const liveTeachingWidgets = ensureTeachingWidgets(config.teachingWidgets);

  const handleUpdateTeachingWidgets = (next: TeachingWidgetsConfig) => {
    setConfig((prev) => ({ ...prev, teachingWidgets: next }));
  };

  const handleToggleTeachingWidget = (key: 'chord' | 'staff' | 'jianpu') => {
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
  };

  const handleResetTeachingWidgets = () => {
    setConfig((prev) => ({
      ...prev,
      teachingWidgets: cloneDefaultTeachingWidgets(true),
    }));
  };

  const handleToggleLiveTeachingMode = () => {
    setConfig((prev) => {
      const currentlyTeaching = prev.layoutMode === 'teaching';
      const curW = ensureTeachingWidgets(prev.teachingWidgets);
      if (currentlyTeaching) {
        return {
          ...prev,
          layoutMode: 'waterfall',
          showNoteBars: true,
          particlesEnabled: true,
          teachingWidgets: {
            chord: { ...curW.chord, visible: false },
            staff: { ...curW.staff, visible: false },
            jianpu: { ...curW.jianpu, visible: false },
          },
        };
      }
      return {
        ...prev,
        layoutMode: 'teaching',
        showKeyboard: true,
        showKeyLabels: true,
        showNoteBars: false,
        particlesEnabled: false,
        teachingWidgets: {
          chord: { ...curW.chord, visible: true },
          staff: { ...curW.staff, visible: true },
          jianpu: { ...curW.jianpu, visible: true },
        },
      };
    });
  };

  const activeChord = useMemo(() => detectChordName(heldMidisList), [heldMidisList]);
  const distinctTakes = useMemo(
    () => new Set(recordedNotes.map((n) => n.takeId)).size,
    [recordedNotes]
  );

  const transposeTargetPc = ((transposeSemitones % 12) + 12) % 12;
  const transposeKeyLabel =
    KEY_SIGNATURE_OPTIONS[transposeTargetPc]?.shortLabel ?? 'C';
  const formatTransposeBadge = (st: number): string => {
    if (st === 0) return L('0 (原调 C)', '0 (Original C)');
    return `${st > 0 ? `+${st}` : st} · ${transposeKeyLabel}`;
  };
  const applyTransposeTargetKey = (targetPc: number) => {
    let delta = (((targetPc % 12) + 12) % 12);
    if (delta > 6) delta -= 12;
    setTransposeSemitones(delta);
  };

  return (
    <div className="h-[100dvh] bg-[#08090D] text-zinc-100 flex flex-col overflow-hidden">
      <TopNavHeader
        currentView="live-play"
        projectCount={projectCount}
        activeProject={activeProject}
        onNavigate={(view, options) => {
          const proceed = () => {
            handleStopTransport();
            onNavigate(view, options);
          };
          if (hasUnsavedRecording) {
            setPendingNavAction(() => proceed);
          } else {
            proceed();
          }
        }}
        onReturnToProject={(proj) => {
          const proceed = () => {
            handleStopTransport();
            onReturnToProject?.(proj);
          };
          if (hasUnsavedRecording) {
            setPendingNavAction(() => proceed);
          } else {
            proceed();
          }
        }}
        rightSlot={
          <button
            type="button"
            disabled={recordedNotes.length === 0 && !recordedWavBytes}
            onClick={handleSaveAsStudioProject}
            className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              recordedNotes.length > 0 || recordedWavBytes
                ? 'bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531]'
                : 'bg-white/[0.06] text-zinc-500 cursor-not-allowed'
            }`}
            title={
              recordedNotes.length > 0 || recordedWavBytes
                ? L(
                    '将录音（含 MIDI 与硬件原声）保存为可视化工程并前往工作室导出 MP4',
                    'Save recording (MIDI + hardware audio) as a Studio project to export MP4'
                  )
                : L('请先在循环工作站录制一段演奏', 'Record a take in the Loop Station first')
            }
          >
            <Sparkles className="w-3.5 h-3.5" />
            {L('保存为可视化作品', 'Save to Studio')}
          </button>
        }
      />

      {/* Main Split Workspace: Stage + Collapsible Loop/Settings Sidebar */}
      <div className="relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left: Live Input Telemetry Strip + Interactive Particle Stage */}
        <div
          className={`flex flex-col min-w-0 bg-[#05060A] ${
            rightPanelCollapsed
              ? 'flex-1 min-h-0'
              : 'h-[45vh] min-h-[250px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink'
          }`}
        >
          {/* Compact Hardware & Chord Readout Toolbar */}
          <div className="px-4 py-2.5 bg-[#0E1017] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
            {/* MIDI Device Status + Refresh */}
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => midiCtrlRef.current?.refresh()}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#08090D] border border-white/[0.1] hover:border-white/25 text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={L('扫描并连接 WebMIDI 硬件设备', 'Scan and connect WebMIDI hardware')}
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#F2B705]" />
                {midiDevices.length > 0 ? L('MIDI 已连接', 'MIDI Connected') : L('连接 MIDI 设备', 'Connect MIDI')}
              </button>

              {midiDevices.length > 0 ? (
                <select
                  value={selectedDeviceId}
                  onChange={(e) => {
                    setSelectedDeviceId(e.target.value);
                    midiCtrlRef.current?.setSelectedDevice(e.target.value);
                  }}
                  aria-label={L('选择 MIDI 输入设备', 'Select MIDI input device')}
                  className="bg-[#08090D] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 max-w-[200px] focus:outline-none focus:border-[#F2B705]"
                >
                  <option value="all">
                    {L(`全部 MIDI 输入 (${midiDevices.length})`, `All MIDI Inputs (${midiDevices.length})`)}
                  </option>
                  {midiDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowMidiHelp((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors max-w-[280px]"
                    title={L('点击查看 USB MIDI 连接与排查指南', 'Click for USB MIDI setup & troubleshooting')}
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#F2B705] shrink-0" />
                    <span className="truncate">
                      {midiStatus === 'unsupported' || midiStatus === 'denied'
                        ? L(midiStatusMsg.cn, midiStatusMsg.en)
                        : L(
                            '未检测到电钢（点击查看连接排查 / 可用电脑键盘）',
                            'No MIDI piano detected (click for help / QWERTY ready)'
                          )}
                    </span>
                  </button>

                  {showMidiHelp && (
                    <div className="absolute left-0 mt-2 z-50 w-80 rounded-xl bg-[#121520] border border-white/[0.14] shadow-2xl p-3.5 text-xs space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">
                          {L('USB MIDI 硬件连接排查', 'USB MIDI Troubleshooting')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowMidiHelp(false)}
                          className="text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <ul className="space-y-1.5 text-[11px] text-zinc-300 leading-relaxed list-disc pl-4">
                        <li>
                          {L(
                            '请使用桌面版 Chrome 或 Edge（Safari / Firefox 默认不支持 Web MIDI API）。',
                            'Use desktop Chrome or Edge (Safari / Firefox do not support Web MIDI by default).'
                          )}
                        </li>
                        <li>
                          {L(
                            '确认电钢已开机并用数据线（非纯充电线）直连电脑，随后点击左侧「连接 MIDI 设备」重新扫描。',
                            'Ensure your piano is powered on via a data USB cable, then click "Connect MIDI" to rescan.'
                          )}
                        </li>
                        <li>
                          {L(
                            '没有实体键盘？现在即可直接按电脑键盘 Z–M / Q–U 或鼠标点击琴键即时演奏。',
                            'No hardware piano? Play immediately with QWERTY keys (Z–M / Q–U) or click the piano keys.'
                          )}
                        </li>
                      </ul>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            midiCtrlRef.current?.refresh();
                            setShowMidiHelp(false);
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-[#F2B705] text-[#08090D] font-semibold text-[11px]"
                        >
                          {L('重新扫描设备', 'Rescan MIDI')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setQwertyEnabled(true);
                            setShowKeyHints(true);
                            setShowMidiHelp(false);
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-white/[0.08] text-white text-[11px]"
                        >
                          {L('显示键盘键位', 'Show Keymap')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Live Chord + Held Notes + Quick Transpose + Sustain Readout */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-2 font-mono">
                <span className="text-zinc-500">{L('和弦 / 音符', 'Chord / Notes')}</span>
                <span className="text-white font-semibold min-w-[72px]">
                  {activeChord
                    ? activeChord
                    : heldMidisList.length > 0
                    ? heldMidisList.map(midiToNoteName).join(' · ')
                    : L('等待弹奏', 'Ready')}
                </span>
                {activeChord && (
                  <span className="text-zinc-400 hidden sm:inline">
                    ({heldMidisList.map(midiToNoteName).join(' ')})
                  </span>
                )}
              </div>

              <span className="text-zinc-700 hidden sm:inline" aria-hidden="true">
                |
              </span>

              {/* Quick Live Transpose Stepper */}
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-500 whitespace-nowrap">{L('移调', 'Transpose')}</span>
                <div className="flex items-center rounded-lg bg-[#08090D] border border-white/[0.1] overflow-hidden">
                  <button
                    type="button"
                    disabled={transposeSemitones <= -12}
                    onClick={() => setTransposeSemitones((v) => Math.max(-12, v - 1))}
                    className="px-2 py-1 text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-35 transition-colors font-mono"
                    title={L('降 1 个半音', 'Down 1 semitone')}
                    aria-label={L('移调降一个半音', 'Transpose down 1 semitone')}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransposeSemitones(0)}
                    className={`px-2 py-1 font-mono text-[11px] font-semibold tabular-nums border-x border-white/[0.08] whitespace-nowrap transition-colors ${
                      transposeSemitones !== 0
                        ? 'text-[#F2B705] bg-[#F2B705]/10 hover:bg-[#F2B705]/20'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                    title={
                      transposeSemitones !== 0
                        ? L('点击恢复原调 (0)', 'Click to reset transpose (0)')
                        : L('当前为原调 C', 'Original key (C)')
                    }
                  >
                    {transposeSemitones === 0
                      ? '0'
                      : `${transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones} (${transposeKeyLabel})`}
                  </button>
                  <button
                    type="button"
                    disabled={transposeSemitones >= 12}
                    onClick={() => setTransposeSemitones((v) => Math.min(12, v + 1))}
                    className="px-2 py-1 text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-35 transition-colors font-mono"
                    title={L('升 1 个半音', 'Up 1 semitone')}
                    aria-label={L('移调升一个半音', 'Transpose up 1 semitone')}
                  >
                    +
                  </button>
                </div>
              </div>

              <span className="text-zinc-700 hidden sm:inline" aria-hidden="true">
                |
              </span>

              <div
                className={`font-mono font-medium whitespace-nowrap ${
                  sustainPressed ? 'text-[#F2B705]' : 'text-zinc-500'
                }`}
              >
                {L('延音踏板：', 'Sustain: ')}
                {sustainPressed ? L('踩下 (ON)', 'ON') : L('松开', 'OFF')}
              </div>

              <InstrumentSelector
                value={instrumentId}
                compact
                onChange={(nextId: InstrumentId) => {
                  setInstrumentId(nextId);
                  saveStoredInstrumentId(nextId);
                  audioRef.current?.setInstrument(nextId);
                  if (!muted && !(hwAudioEnabled && hwDirectMonitor)) {
                    audioRef.current?.playPreviewNote(60, 0.74);
                  }
                }}
              />

              <button
                type="button"
                onClick={() => setMuted(!muted)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                aria-label={muted ? L('取消静音', 'Unmute') : L('静音', 'Mute')}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setIsShortcutsOpen(true)}
                className="flex items-center justify-center w-8 h-8 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                title={L('快捷键指南 (?)', 'Keyboard Shortcuts (?)')}
                aria-label={L('快捷键指南', 'Keyboard Shortcuts')}
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className={`flex items-center justify-center w-8 h-8 rounded-lg border transition-colors shrink-0 ${
                  isFullscreen
                    ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
                    : 'border-white/[0.08] text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                }`}
                title={isFullscreen ? L('退出全屏舞台', 'Exit fullscreen stage') : L('沉浸全屏弹奏', 'Fullscreen live stage')}
                aria-label={isFullscreen ? L('退出全屏', 'Exit fullscreen') : L('全屏', 'Fullscreen')}
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              {/* Right Panel Collapse / Expand Toggle */}
              <button
                type="button"
                onClick={() => setRightPanelCollapsed((v) => !v)}
                className={`flex items-center justify-center w-8 h-8 rounded-lg border transition-colors shrink-0 ${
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

          {/* Interactive Live Piano & Particle Stage */}
          <div className="flex-1 relative min-h-0 select-none">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className="block w-full h-full cursor-pointer touch-none"
              aria-label={L('实时弹奏粒子钢琴画布', 'Live play particle piano canvas')}
            />

            {/* Top-right Teaching Stage & Canvas Widget Toolbar */}
            <div className="absolute top-3 right-3 z-30">
              <StageTeachingToolbar
                config={config}
                editingHandles={editingWidgetHandles}
                onToggleEditingHandles={() => setEditingWidgetHandles((v) => !v)}
                onToggleTeachingMode={handleToggleLiveTeachingMode}
                onToggleWidget={handleToggleTeachingWidget}
                onResetWidgets={handleResetTeachingWidgets}
              />
            </div>

            {/* Interactive Drag & Resize Handles for Canvas-Native Teaching Widgets */}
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

            {/* Optional QWERTY Keymap Guide Strip + Independent Count-In Badge */}
            <div className="absolute top-3 left-3 max-w-[54%] flex flex-wrap items-center gap-2 z-20 pointer-events-none">
              {qwertyEnabled && showKeyHints ? (
                <div className="pointer-events-auto px-3 py-1.5 rounded-lg bg-[#08090D]/82 backdrop-blur-sm border border-white/[0.08] flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-300">
                  <span className="text-[#F2B705] font-medium flex items-center gap-1">
                    <Keyboard className="w-3.5 h-3.5" />
                    {L('键盘音域', 'Range')} C{3 + qwertyOctaveOffset}–G{5 + qwertyOctaveOffset}
                    {transposeSemitones !== 0 &&
                      ` · ${L('移调', 'Transpose')} ${transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones} (${transposeKeyLabel})`}
                  </span>
                  {QWERTY_LEGEND_ITEMS.map((item) => (
                    <span key={item.key} className="text-zinc-400">
                      <span className="font-mono text-zinc-200">{item.key}</span>{' '}
                      {L(item.descCn, item.descEn)}
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowKeyHints(false)}
                    className="ml-1 text-[10px] text-zinc-500 hover:text-white underline"
                  >
                    {L('收起', 'Hide')}
                  </button>
                </div>
              ) : (
                qwertyEnabled && (
                  <button
                    type="button"
                    onClick={() => setShowKeyHints(true)}
                    className="pointer-events-auto px-2.5 py-1 rounded-lg bg-[#08090D]/75 hover:bg-[#08090D]/95 backdrop-blur-sm border border-white/[0.1] text-[11px] text-zinc-400 hover:text-zinc-100 flex items-center gap-1.5 transition-colors"
                    title={L('展开电脑键盘弹奏键位提示', 'Show QWERTY keyboard playing guide')}
                  >
                    <Keyboard className="w-3.5 h-3.5 text-[#F2B705]" />
                    <span>{L('键位提示', 'Keymap')}</span>
                  </button>
                )
              )}

              {loopState === 'count-in' && (
                <div className="px-4 py-2 rounded-lg bg-[#F2B705] text-[#08090D] font-mono font-bold text-sm shadow-lg">
                  {L(`预备拍倒数：${countInBeatLeft}`, `Count-in: ${countInBeatLeft}`)}
                </div>
              )}
            </div>

            {saveFeedback && (
              <div className="absolute bottom-4 right-4 z-30 px-3.5 py-2 rounded-lg bg-[#11131B]/95 border border-[#F2B705]/50 text-xs text-[#F2B705] shadow-lg pointer-events-none">
                {L(saveFeedback.cn, saveFeedback.en)}
              </div>
            )}
          </div>

          {/* Dismissible First-Visit LivePlay Micro-Guide Strip */}
          {!liveGuideDismissed && !rightPanelCollapsed && (
            <div className="px-4 py-1.5 bg-[#0D1019] border-t border-white/[0.06] flex items-center justify-between gap-3 text-[11px] text-zinc-400 shrink-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                <span className="text-[#F2B705] font-semibold whitespace-nowrap">
                  {L('实时演奏提示', 'Live Tips')}
                </span>
                <span className="truncate">
                  {L('1. 接 USB 电钢或按 Z–M / Q–U 试弹', '1. Play USB MIDI or QWERTY keys')}
                </span>
                <span className="hidden sm:inline truncate">
                  {L('2. 支持 Tap 测速、节拍量化与多轨 Loop 叠录', '2. Use Tap Tempo, Quantize & Loop Overdub')}
                </span>
                <span className="hidden xl:inline truncate">
                  {L('3. 录完点右上角一键存为 Studio 作品导出 4K 视频', '3. Save take to Studio to export 4K MP4')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLiveGuideDismissed(true);
                  try {
                    localStorage.setItem('chordvis_live_guide_dismissed_v1', '1');
                  } catch {
                    // ignore
                  }
                }}
                className="text-zinc-500 hover:text-white shrink-0 p-0.5 rounded"
                aria-label={L('不再提示', 'Dismiss tips')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Docked Right-Edge Collapse / Expand Pull Tab (Desktop) */}
        <button
          type="button"
          onClick={() => setRightPanelCollapsed((v) => !v)}
          style={{ right: rightPanelCollapsed ? 0 : 360 }}
          className={`hidden lg:flex items-center justify-center absolute top-1/2 -translate-y-1/2 z-30 h-14 rounded-l-xl border border-r-0 backdrop-blur-md shadow-lg transition-[right,background-color,border-color,color,width] duration-300 ease-out group ${
            rightPanelCollapsed
              ? 'w-7 bg-[#11131B]/95 border-[#F2B705]/40 text-[#F2B705] hover:bg-[#F2B705]/15 hover:border-[#F2B705]'
              : 'w-5 bg-[#0E1017]/95 border-white/[0.12] text-zinc-400 hover:w-6 hover:text-[#F2B705] hover:border-[#F2B705]/50 hover:bg-[#141722]'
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

        {/* Right Dock: Loop Station & Live Visual Settings (Smooth Rightward Collapse on Desktop, Split Scroll on < lg) */}
        <div
          className={`transition-[width] duration-300 ease-out ${
            rightPanelCollapsed
              ? 'hidden lg:block lg:w-0 lg:shrink-0 overflow-hidden'
              : 'flex-1 min-h-0 w-full lg:flex-none lg:shrink-0 lg:w-[360px] lg:h-full overflow-hidden lg:overflow-visible'
          }`}
        >
        <aside
          aria-hidden={rightPanelCollapsed}
          className={`w-full lg:w-[360px] h-full bg-[#0E1017] border-t lg:border-t-0 lg:border-l border-white/[0.08] flex flex-col transition-[transform,opacity] duration-300 ease-out ${
            rightPanelCollapsed
              ? 'lg:translate-x-full lg:opacity-0 lg:pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          {/* Inspector Tabs */}
          <div className="grid grid-cols-2 border-b border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => setRightTab('loop')}
              className={`py-3 flex items-center justify-center gap-2 text-xs font-medium transition-colors border-b-2 ${
                rightTab === 'loop'
                  ? 'text-[#F2B705] border-[#F2B705] bg-white/[0.03]'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {L('循环工作站 & 录制', 'Loop & Record')}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('visual')}
              className={`py-3 flex items-center justify-center gap-2 text-xs font-medium transition-colors border-b-2 ${
                rightTab === 'visual'
                  ? 'text-[#F2B705] border-[#F2B705] bg-white/[0.03]'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              {L('舞台预设 & 琴键', 'Visual & Keys')}
            </button>
          </div>

          <div className="flex-1 lg:overflow-y-auto overflow-x-hidden studio-scroll p-5 space-y-5">
            {rightTab === 'loop' ? (
              <>
                {/* Metronome Card */}
                <div className="p-4 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3.5 overflow-hidden">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {L('节拍器 (Metronome)', 'Metronome')}
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleMetronome}
                      className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                        metronomeOn
                          ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                          : 'bg-[#0E1017] border-white/[0.1] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {metronomeOn
                        ? L('节拍器：开启', 'Metronome: On')
                        : L('节拍器：关闭', 'Metronome: Off')}
                    </button>
                  </div>

                  {/* Time signature selector row */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400">
                      {L('拍号选择', 'Time Signature')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {([3, 4, 6] as const).map((sig) => (
                        <button
                          key={sig}
                          type="button"
                          onClick={() => setBeatsPerBar(sig)}
                          className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                            beatsPerBar === sig
                              ? 'bg-white/[0.1] border-white/40 text-white'
                              : 'border-white/[0.06] text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {sig}/{sig === 6 ? '8' : '4'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Beat pulse visual indicators — responsive grid prevents overflow on 6/8 */}
                  <div
                    className={`grid gap-1.5 pt-0.5 ${
                      beatsPerBar === 3
                        ? 'grid-cols-3'
                        : beatsPerBar === 4
                        ? 'grid-cols-4'
                        : 'grid-cols-6'
                    }`}
                  >
                    {Array.from({ length: beatsPerBar }, (_, idx) => {
                      const active =
                        (metronomeOn || loopState !== 'idle') && currentBeatIndex === idx;
                      return (
                        <div
                          key={idx}
                          className={`h-7 rounded-md font-mono text-xs font-semibold flex items-center justify-center border transition-colors ${
                            active
                              ? idx === 0
                                ? 'bg-[#F2B705] border-[#F2B705] text-[#08090D]'
                                : 'bg-white/20 border-white/50 text-white'
                              : 'bg-[#0E1017] border-white/[0.08] text-zinc-500'
                          }`}
                        >
                          {idx + 1}
                        </div>
                      );
                    })}
                  </div>

                  {/* BPM Slider + Tap Tempo */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-400">{L('速度 (BPM)', 'Tempo (BPM)')}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleTapTempo}
                          className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-[#F2B705]/20 border border-white/[0.12] hover:border-[#F2B705]/50 text-[10px] font-semibold text-zinc-200 hover:text-[#F2B705] transition-colors"
                          title={L('按节拍连续点击自动测定 BPM', 'Tap repeatedly in rhythm to set BPM')}
                        >
                          {L('敲击测速 (Tap)', 'Tap Tempo')}
                        </button>
                        <span className="font-mono text-[#F2B705] font-semibold tabular-nums">{bpm} BPM</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={40}
                      max={210}
                      step={1}
                      value={bpm}
                      onChange={(e) => setBpm(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                  </div>

                  {/* MIDI Quantize Snap Controls */}
                  <div className="pt-2 border-t border-white/[0.06] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-400">
                        {L('录音节拍量化吸附', 'MIDI Quantize Grid')}
                      </span>
                      <div className="inline-flex rounded-md bg-[#0E1017] border border-white/[0.08] p-0.5">
                        {(
                          [
                            { id: 'off', label: L('关闭', 'Off') },
                            { id: '1/8', label: '1/8' },
                            { id: '1/16', label: '1/16' },
                          ] as { id: QuantizeGridMode; label: string }[]
                        ).map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => setQuantizeGrid(q.id)}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold transition-colors ${
                              quantizeGrid === q.id
                                ? 'bg-[#F2B705] text-[#08090D]'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {recordedNotes.length > 0 && (
                      <div className="flex items-center justify-end gap-1.5">
                        <span className="text-[10px] text-zinc-500">
                          {L('对齐已录层:', 'Snap recorded:')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleQuantizeRecordedNotes('1/8')}
                          className="px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10px] font-mono text-zinc-200"
                        >
                          1/8
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuantizeRecordedNotes('1/16')}
                          className="px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10px] font-mono text-zinc-200"
                        >
                          1/16
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Optional Backing Track Jam Player */}
                <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Music2 className="w-3.5 h-3.5 text-[#F2B705]" />
                      {L('伴奏轨跟弹 / 即兴合奏', 'Backing Track Jam')}
                    </span>
                    {backingPlaying && (
                      <span className="text-[10px] font-mono text-emerald-400">
                        {L('播放中', 'Playing')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={backingTrackKey}
                      onChange={(e) => {
                        stopBackingTrack();
                        setBackingTrackKey(e.target.value);
                      }}
                      className="flex-1 min-w-0 bg-[#0E1017] border border-white/[0.1] rounded-lg px-2 py-1.5 text-[11px] text-zinc-200 focus:outline-none focus:border-[#F2B705]"
                      aria-label={L('选择伴奏曲目', 'Select backing track')}
                    >
                      <option value="none">{L('不载入伴奏轨', 'No Backing Track')}</option>
                      {projects.length > 0 && (
                        <optgroup label={L('我的本地作品', 'My Saved Projects')}>
                          {projects.map((p) => (
                            <option key={p.id} value={`proj:${p.id}`}>
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label={L('内置示范曲', 'Built-in Demos')}>
                        {DEMO_MIDI_TRACKS.map((d) => {
                          const disp = getDemoTrackDisplay(d, locale);
                          return (
                            <option key={d.id} value={`demo:${d.id}`}>
                              {disp.title}
                            </option>
                          );
                        })}
                      </optgroup>
                    </select>
                    <button
                      type="button"
                      disabled={backingTrackKey === 'none'}
                      onClick={toggleBackingTrack}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors disabled:opacity-35 ${
                        backingPlaying
                          ? 'bg-rose-500/20 border border-rose-500/50 text-rose-300'
                          : 'bg-[#F2B705]/15 border border-[#F2B705]/45 text-[#F2B705]'
                      }`}
                    >
                      {backingPlaying ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                      {backingPlaying ? L('停止', 'Stop') : L('播放', 'Play')}
                    </button>
                  </div>
                  {backingTrackKey !== 'none' && (
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="shrink-0">{L('伴奏音量', 'Backing Vol')}</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={backingVolume}
                        onChange={(e) => setBackingVolume(parseFloat(e.target.value))}
                        className="studio-slider flex-1"
                      />
                      <span className="font-mono text-zinc-300 w-8 text-right">
                        {Math.round(backingVolume * 100)}%
                      </span>
                    </div>
                  )}
                </div>

                {/* Bar-Snapped Loop Station */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-200">
                      {L('小节循环与叠录 (Loop Station)', 'Loop Station & Overdub')}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400">
                      {loopState === 'idle' && L('待机', 'Idle')}
                      {loopState === 'count-in' &&
                        L(`预备拍 ${countInBeatLeft}`, `Count-in ${countInBeatLeft}`)}
                      {loopState === 'recording' &&
                        L(
                          `录制中 · 第 ${currentBarIndex + 1} 小节`,
                          `Rec · Bar ${currentBarIndex + 1}`
                        )}
                      {loopState === 'playing' &&
                        L(
                          `循环回放 · 第 ${currentBarIndex + 1} 小节`,
                          `Loop · Bar ${currentBarIndex + 1}`
                        )}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { val: 0, cn: '自由', en: 'Free' },
                        { val: 2, cn: '2 小节', en: '2 Bars' },
                        { val: 4, cn: '4 小节', en: '4 Bars' },
                        { val: 8, cn: '8 小节', en: '8 Bars' },
                      ] as { val: LoopBarLength; cn: string; en: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        disabled={loopState === 'recording' || loopState === 'count-in'}
                        onClick={() => setLoopBars(opt.val)}
                        className={`py-2 rounded-lg border text-xs font-medium transition-colors ${
                          loopBars === opt.val
                            ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                            : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                        } disabled:opacity-50`}
                      >
                        {L(opt.cn, opt.en)}
                      </button>
                    ))}
                  </div>

                  {/* Transport Controls */}
                  <div className="grid grid-cols-2 gap-2">
                    {loopState === 'recording' || loopState === 'count-in' ? (
                      <button
                        type="button"
                        onClick={handleStopTransport}
                        className="py-2.5 px-3 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        {L('停止录制', 'Stop Recording')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartRecord}
                        className="py-2.5 px-3 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Disc className="w-3.5 h-3.5" />
                        {recordedNotes.length > 0
                          ? L('叠录新一层', 'Overdub Layer')
                          : L('开始录制', 'Start Recording')}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={recordedNotes.length === 0 || loopState === 'recording' || loopState === 'count-in'}
                      onClick={handleTogglePlayLoop}
                      className="py-2.5 px-3 rounded-lg text-xs font-medium bg-[#08090D] border border-white/[0.12] hover:border-white/30 text-white transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                    >
                      {loopState === 'playing' ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-current" />
                          {L('暂停循环', 'Pause Loop')}
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {L('回放循环', 'Play Loop')}
                        </>
                      )}
                    </button>
                  </div>

                  {/* Layer Stack Readout & Undo/Clear */}
                  <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-400">
                        {L('已录叠层 / 音符数', 'Layers / Notes')}
                      </span>
                      <span className="font-mono text-zinc-200">
                        {L(
                          `${distinctTakes} 层 · ${recordedNotes.length} 音符`,
                          `${distinctTakes} layers · ${recordedNotes.length} notes`
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={recordedNotes.length === 0}
                        onClick={handleUndoLastTake}
                        className="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-medium border border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.04] flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        {L('撤销上一层', 'Undo Layer')}
                      </button>
                      <button
                        type="button"
                        disabled={recordedNotes.length === 0}
                        onClick={handleClearRecording}
                        className="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-medium border border-white/[0.08] text-zinc-400 hover:text-rose-300 hover:bg-white/[0.04] flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {L('清空录音', 'Clear All')}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Digital Piano / USB Audio Dual-Track Hardware Sync Capture */}
                <div className="p-4 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Mic className={`w-3.5 h-3.5 shrink-0 ${hwAudioEnabled ? 'text-[#F2B705]' : 'text-zinc-400'}`} />
                      <span className="text-xs font-semibold text-white truncate">
                        {L('电钢 / USB 硬件原声内录', 'Digital Piano / USB Audio Capture')}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={loopState === 'recording' || loopState === 'count-in'}
                      onClick={() => handleToggleHardwareAudio(!hwAudioEnabled)}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                        hwAudioEnabled ? 'bg-[#F2B705]' : 'bg-zinc-700'
                      } disabled:opacity-50`}
                      aria-pressed={hwAudioEnabled}
                      aria-label={L('开关硬件 USB 原声同步内录', 'Toggle USB hardware audio sync capture')}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          hwAudioEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {!hwAudioEnabled ? (
                    <p className="text-[11px] text-zinc-500 leading-relaxed">
                      {L(
                        '单根 Type-C 线直连 Mac 后开启此开关，录制时将同步采集电钢自身的 48kHz 立体声原声与 MIDI，用于作品回放与 MP4 导出。',
                        'Connect your digital piano via USB-C and enable this switch to simultaneously capture 48kHz stereo hardware audio with MIDI for playback and MP4 export.'
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={selectedHwDeviceId}
                          disabled={loopState === 'recording'}
                          onChange={(e) => handleSelectHwDevice(e.target.value)}
                          aria-label={L('选择 USB 音频输入设备', 'Select USB audio input device')}
                          className="flex-1 min-w-0 bg-[#0E1017] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#F2B705]"
                        >
                          {hwDevices.length === 0 ? (
                            <option value="default">
                              {L('默认音频输入设备', 'Default Audio Input')}
                            </option>
                          ) : (
                            hwDevices.map((d) => (
                              <option key={d.deviceId} value={d.deviceId}>
                                {d.isLikelyPiano ? `★ ${d.label}` : d.label}
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          onClick={() => connectHardwareAudio()}
                          className="p-1.5 rounded-lg bg-[#0E1017] border border-white/[0.1] hover:border-white/25 text-zinc-300 hover:text-white shrink-0"
                          title={L('刷新音频输入设备', 'Refresh audio input devices')}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Real-time USB stereo input meter */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span
                            className={`truncate ${
                              hwConnStatus === 'error'
                                ? 'text-rose-400'
                                : hwConnStatus === 'connected'
                                ? 'text-emerald-400'
                                : 'text-zinc-400'
                            }`}
                          >
                            {L(hwStatusMsg.cn, hwStatusMsg.en)}
                          </span>
                          <span
                            ref={hwMeterTextRef}
                            className="font-mono text-zinc-500 tabular-nums shrink-0 ml-2"
                          >
                            {L('电平 0%', 'Level 0%')}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            ref={hwMeterBarRef}
                            className="h-full bg-[#F2B705] transition-[width] duration-75"
                            style={{ width: '0%' }}
                          />
                        </div>
                      </div>

                      {/* Hardware direct monitoring mute toggle */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Headphones className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className="text-[11px] text-zinc-300 truncate">
                            {L(
                              '硬件直出监听（静音网页琴声防双响）',
                              'Direct Monitor (Mute Web Piano)'
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHwDirectMonitor(!hwDirectMonitor)}
                          className={`w-9 h-4.5 rounded-full transition-colors p-0.5 shrink-0 ${
                            hwDirectMonitor ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                          aria-pressed={hwDirectMonitor}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                              hwDirectMonitor ? 'translate-x-4.5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {loopBars > 0 && (
                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 space-y-2">
                          <p className="text-[11px] text-amber-200/90 leading-relaxed">
                            {L(
                              `当前设定为 ${loopBars} 小节循环录制；硬件 USB 原声更适合完整单遍连续录音，不会在循环节点分段对齐。`,
                              `Currently set to ${loopBars}-bar loop mode. USB hardware audio works best in continuous Free recording rather than bar-loop overdubbing.`
                            )}
                          </p>
                          <button
                            type="button"
                            disabled={loopState === 'recording' || loopState === 'count-in'}
                            onClick={() => setLoopBars(0)}
                            className="w-full py-1.5 px-2.5 rounded-md bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-[11px] font-medium text-amber-200 transition-colors disabled:opacity-50"
                          >
                            {L('切换为自由录制模式', 'Switch to Free Recording Mode')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Captured WAV Track Readout & Actions */}
                  {recordedWavBytes && (
                    <div className="pt-2.5 border-t border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-emerald-400 font-medium">
                          {L('已捕获立体声原声 WAV', 'Stereo Hardware WAV Captured')}
                        </span>
                        <span className="font-mono text-zinc-300 tabular-nums">
                          {recordedWavDuration.toFixed(1)}s · {(recordedWavBytes.byteLength / (1024 * 1024)).toFixed(1)} MB
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleAuditionWav}
                          className="py-1.5 px-2 rounded-lg border border-white/[0.1] bg-[#0E1017] hover:border-white/25 text-[11px] text-white flex items-center justify-center gap-1"
                        >
                          {isAuditioningWav ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              {L('停止', 'Stop')}
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3 fill-current text-[#F2B705]" />
                              {L('试听原声', 'Preview')}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleExportRecordedWav}
                          className="py-1.5 px-2 rounded-lg border border-white/[0.1] bg-[#0E1017] hover:border-white/25 text-[11px] text-zinc-200 flex items-center justify-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          {L('导 WAV', 'WAV')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            wavPreviewPlayerRef.current?.stop();
                            setIsAuditioningWav(false);
                            setRecordedWavBytes(null);
                            setRecordedWavDuration(0);
                          }}
                          className="py-1.5 px-2 rounded-lg border border-white/[0.08] text-[11px] text-zinc-400 hover:text-rose-300 flex items-center justify-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          {L('清除', 'Clear')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Export MIDI / Open in Studio */}
                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  <span className="block text-xs font-semibold text-zinc-200">
                    {L('导出与后期渲染', 'Export & Post-Production')}
                  </span>
                  <button
                    type="button"
                    disabled={recordedNotes.length === 0}
                    onClick={handleExportMidi}
                    className="w-full py-2.5 px-3 rounded-lg text-xs font-medium bg-[#08090D] border border-white/[0.12] hover:border-white/30 text-white transition-colors flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5 text-[#F2B705]" />
                    {L('导出标准 MIDI 文件 (.mid)', 'Export Standard MIDI (.mid)')}
                  </button>
                  <button
                    type="button"
                    disabled={recordedNotes.length === 0 && !recordedWavBytes}
                    onClick={handleSaveAsStudioProject}
                    className="w-full py-2.5 px-3 rounded-lg text-xs font-semibold bg-white/[0.08] hover:bg-[#F2B705] text-white hover:text-[#08090D] transition-colors flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    <Music2 className="w-3.5 h-3.5" />
                    {L(
                      '保存为可视化作品（调参 / 导出 MP4）',
                      'Save as Visualizer Project (Tune / Export MP4)'
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Visual Preset Picker */}
                <div>
                  <label
                    htmlFor="live-preset-select"
                    className="block text-xs font-semibold text-zinc-200 mb-2"
                  >
                    {L('粒子可视化预设', 'Visualizer Preset')}
                  </label>
                  <select
                    id="live-preset-select"
                    value={selectedPresetId}
                    onChange={(e) => handleSwitchPreset(e.target.value)}
                    className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#F2B705]"
                  >
                    {PRESET_FAMILIES.map((family) => (
                      <optgroup
                        key={family.id}
                        label={L(
                          `${getFamilyDisplayName(family, locale)}${family.releaseOrder >= 3 ? ' · NEW' : ''}（${family.variants.length}款）`,
                          `${getFamilyDisplayName(family, locale)}${family.releaseOrder >= 3 ? ' · NEW' : ''} (${family.variants.length})`
                        )}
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

                {/* Note Bar Switch */}
                <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200">
                      {L('显示上飘音符条', 'Show Rising Note Bars')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          showNoteBars: !(prev.showNoteBars ?? true),
                        }))
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                        config.layoutMode !== 'teaching' && (config.showNoteBars ?? true)
                          ? 'bg-[#F2B705]'
                          : 'bg-zinc-700'
                      }`}
                      aria-pressed={config.layoutMode !== 'teaching' && (config.showNoteBars ?? true)}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          config.layoutMode !== 'teaching' && (config.showNoteBars ?? true)
                            ? 'translate-x-5'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {config.layoutMode === 'teaching'
                      ? L(
                          '当前为「纯净教学」预设，已自动关闭全部粒子与音符条，专注展示底部音名与中央教学组件。',
                          'Clean Teaching preset is active — particles and note bars are hidden to focus on key labels and center teaching widgets.'
                        )
                      : L(
                          '可控制上飘音符条显隐，或点击画布右上角一键切换「纯净教学」。',
                          'Toggle rising note bars, or click Clean Teaching at the top-right of the stage.'
                        )}
                  </p>
                </div>

                {/* Canvas-Native Teaching Widgets (saved into Studio & MP4 export) */}
                <div className="p-3.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      {L('教学画布组件（可拖动/缩放）', 'Canvas Teaching Widgets (Drag/Resize)')}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetTeachingWidgets}
                      className="text-[11px] text-[#F2B705] hover:underline whitespace-nowrap"
                    >
                      {L('重置排版', 'Reset Layout')}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { key: 'chord', cn: '和弦组件', en: 'Chord', active: liveTeachingWidgets.chord.visible },
                        { key: 'staff', cn: '五线谱', en: 'Staff', active: liveTeachingWidgets.staff.visible },
                        { key: 'jianpu', cn: '简谱+和弦', en: 'Jianpu', active: liveTeachingWidgets.jianpu.visible },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleToggleTeachingWidget(item.key)}
                        className={`py-2 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                          item.active
                            ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                            : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {L(item.cn, item.en)}
                      </button>
                    ))}
                  </div>

                  {liveTeachingWidgets.staff.visible && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          {L('五线谱谱表', 'Staff Clef')}
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'grand', cn: '大谱表', en: 'Grand' },
                              { id: 'treble', cn: '高音', en: 'Treble' },
                              { id: 'bass', cn: '低音', en: 'Bass' },
                            ] as { id: TeachingStaffClefMode; cn: string; en: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                handleUpdateTeachingWidgets({
                                  ...liveTeachingWidgets,
                                  staff: { ...liveTeachingWidgets.staff, clefs: opt.id },
                                })
                              }
                              className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                                liveTeachingWidgets.staff.clefs === opt.id
                                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                  : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              {L(opt.cn, opt.en)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {liveTeachingWidgets.jianpu.visible && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          {L('简谱小节数', 'Jianpu Bars')}
                        </span>
                        <div className="flex items-center gap-1">
                          {([2, 4, 8] as const).map((bars) => (
                            <button
                              key={bars}
                              type="button"
                              onClick={() =>
                                handleUpdateTeachingWidgets({
                                  ...liveTeachingWidgets,
                                  jianpu: { ...liveTeachingWidgets.jianpu, barsPerPage: bars },
                                })
                              }
                              className={`px-2 py-1 rounded border text-[11px] font-mono ${
                                liveTeachingWidgets.jianpu.barsPerPage === bars
                                  ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                  : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                              }`}
                            >
                              {L(`${bars}小节`, `${bars}B`)}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => liveJianpuRef.current.reset()}
                            className="px-2 py-1 rounded border border-white/[0.08] text-[11px] text-zinc-400 hover:text-white"
                            title={L('清空当前实时简谱记录重头记谱', 'Clear live Jianpu notation history')}
                          >
                            {L('清零', 'Clear')}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          {L('简谱排版模式', 'Jianpu Layout')}
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'grand', cn: '双手双行', en: 'Two-Line' },
                              { id: 'melody', cn: '单行旋律', en: 'Melody' },
                            ] as { id: TeachingTaiwanVoice; cn: string; en: string }[]
                          ).map((opt) => {
                            const isSelected =
                              opt.id === 'grand'
                                ? liveTeachingWidgets.jianpu.voice === 'grand' ||
                                  liveTeachingWidgets.jianpu.voice === 'all'
                                : liveTeachingWidgets.jianpu.voice === 'melody' ||
                                  liveTeachingWidgets.jianpu.voice === 'right';
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  handleUpdateTeachingWidgets({
                                    ...liveTeachingWidgets,
                                    jianpu: { ...liveTeachingWidgets.jianpu, voice: opt.id },
                                  })
                                }
                                className={`px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                                    : 'bg-[#0E1017] border-white/[0.08] text-zinc-400 hover:text-white'
                                }`}
                              >
                                {L(opt.cn, opt.en)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[11px] text-zinc-300">
                          {L('简谱上方显示和弦标记', 'Show Chord Labels Above Jianpu')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTeachingWidgets({
                              ...liveTeachingWidgets,
                              jianpu: {
                                ...liveTeachingWidgets.jianpu,
                                showChords: !liveTeachingWidgets.jianpu.showChords,
                              },
                            })
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            liveTeachingWidgets.jianpu.showChords ? 'bg-[#F2B705]' : 'bg-zinc-700'
                          }`}
                          aria-pressed={liveTeachingWidgets.jianpu.showChords}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              liveTeachingWidgets.jianpu.showChords ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[11px] text-zinc-300">
                          {L('简谱节奏时值线 (_ / –)', 'Jianpu Rhythm Marks (_ / –)')}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTeachingWidgets({
                              ...liveTeachingWidgets,
                              jianpu: {
                                ...liveTeachingWidgets.jianpu,
                                showRhythm: !(liveTeachingWidgets.jianpu.showRhythm ?? true),
                              },
                            })
                          }
                          className={`w-9 h-5 rounded-full transition-colors p-0.5 ${
                            (liveTeachingWidgets.jianpu.showRhythm ?? true)
                              ? 'bg-[#F2B705]'
                              : 'bg-zinc-700'
                          }`}
                          aria-pressed={liveTeachingWidgets.jianpu.showRhythm ?? true}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white transition-transform ${
                              (liveTeachingWidgets.jianpu.showRhythm ?? true)
                                ? 'translate-x-4'
                                : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Key Range */}
                <div>
                  <span className="block text-xs font-medium text-zinc-300 mb-2">
                    {L('钢琴键数', 'Piano Key Range')}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'full88', cn: '88 键', en: '88 Keys' },
                        { id: 'keys76', cn: '76 键', en: '76 Keys' },
                        { id: 'keys61', cn: '61 键', en: '61 Keys' },
                      ] as { id: KeyRangeMode; cn: string; en: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setConfig((prev) => ({ ...prev, keyRangeMode: opt.id }))}
                        className={`py-2 rounded-lg border text-xs font-medium transition-colors ${
                          config.keyRangeMode === opt.id
                            ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                            : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                        }`}
                      >
                        {L(opt.cn, opt.en)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Keyboard Height */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-zinc-300 font-medium">
                      {L('底部钢琴高度', 'Keyboard Height')}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[#F2B705]">
                        {Math.round(config.keyboardHeightRatio * 100)}%
                      </span>
                      {Math.abs(config.keyboardHeightRatio - 0.19) > 0.005 && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({ ...prev, keyboardHeightRatio: 0.19 }))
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
                    min={0.08}
                    max={0.38}
                    step={0.01}
                    value={config.keyboardHeightRatio}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        keyboardHeightRatio: parseFloat(e.target.value),
                      }))
                    }
                    className="studio-slider w-full"
                  />
                </div>

                {/* Live Webcam Hand PiP */}
                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#F2B705]" />
                      {L('实拍手部摄像头 (PiP)', 'Live Hand Webcam (PiP)')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void toggleLiveWebcam()}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        liveWebcamOn
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                          : 'bg-[#F2B705]/15 border-[#F2B705]/45 text-[#F2B705] hover:bg-[#F2B705]/25'
                      }`}
                    >
                      {liveWebcamOn ? L('关闭画面', 'Turn Off') : L('开启摄像头', 'Enable')}
                    </button>
                  </div>
                  {liveWebcamError && (
                    <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-[11px] text-rose-300">
                      {liveWebcamError}
                    </div>
                  )}
                  {liveWebcamOn && (
                    <div className="p-2.5 rounded-xl bg-[#08090D] border border-white/[0.08] space-y-2.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'top-band', label: L('顶部横幅', 'Top Strip') },
                            { id: 'top-right', label: L('右上角', 'Top Right') },
                            { id: 'top-left', label: L('左上角', 'Top Left') },
                            { id: 'bottom-right', label: L('右下角', 'Bottom Right') },
                          ] as Array<{ id: HandPipPosition; label: string }>
                        ).map((pos) => {
                          const active = (config.handPip?.position ?? 'top-right') === pos.id;
                          return (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() =>
                                setConfig((prev) => ({
                                  ...prev,
                                  handPip: {
                                    enabled: true,
                                    source: 'webcam',
                                    position: pos.id,
                                    scale: prev.handPip?.scale ?? 0.3,
                                    opacity: prev.handPip?.opacity ?? 0.96,
                                    mirror: prev.handPip?.mirror ?? true,
                                    videoOffsetSec: 0,
                                  },
                                }))
                              }
                              className={`py-1 px-2 rounded-md border text-[11px] transition-colors ${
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
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span>{L('画面大小', 'Size')}</span>
                        <span className="font-mono text-[#F2B705]">
                          {Math.round((config.handPip?.scale ?? 0.3) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={18}
                        max={52}
                        step={1}
                        value={Math.round((config.handPip?.scale ?? 0.3) * 100)}
                        onChange={(e) => {
                          const nextScale = Number(e.target.value) / 100;
                          setConfig((prev) => ({
                            ...prev,
                            handPip: {
                              enabled: true,
                              source: 'webcam',
                              position: prev.handPip?.position ?? 'top-right',
                              scale: nextScale,
                              opacity: prev.handPip?.opacity ?? 0.96,
                              mirror: prev.handPip?.mirror ?? true,
                              videoOffsetSec: 0,
                            },
                          }));
                        }}
                        className="studio-slider w-full"
                      />
                      <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer">
                        <span>{L('水平镜像翻转', 'Mirror Horizontally')}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(config.handPip?.mirror ?? true)}
                          onChange={(e) => {
                            const nextMirror = e.target.checked;
                            setConfig((prev) => ({
                              ...prev,
                              handPip: {
                                enabled: true,
                                source: 'webcam',
                                position: prev.handPip?.position ?? 'top-right',
                                scale: prev.handPip?.scale ?? 0.3,
                                opacity: prev.handPip?.opacity ?? 0.96,
                                mirror: nextMirror,
                                videoOffsetSec: 0,
                              },
                            }));
                          }}
                          className="accent-[#F2B705]"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Live Performance Transposition */}
                <div className="pt-3 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-200">
                      {L('实时移调 (Transpose)', 'Live Transpose')}
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          transposeSemitones !== 0 ? 'text-[#F2B705]' : 'text-zinc-400'
                        }`}
                      >
                        {formatTransposeBadge(transposeSemitones)}
                      </span>
                      {transposeSemitones !== 0 && (
                        <button
                          type="button"
                          onClick={() => setTransposeSemitones(0)}
                          className="text-[11px] text-zinc-400 hover:text-white underline"
                        >
                          {L('归零', 'Reset')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Semitone -12..+12 stepper & slider */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={transposeSemitones <= -12}
                      onClick={() => setTransposeSemitones((v) => Math.max(-12, v - 1))}
                      className="px-2.5 py-1.5 rounded-lg bg-[#08090D] border border-white/[0.1] hover:border-white/25 text-xs font-mono text-zinc-200 disabled:opacity-35"
                    >
                      −1
                    </button>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={transposeSemitones}
                      onChange={(e) => setTransposeSemitones(Number(e.target.value))}
                      className="studio-slider flex-1"
                      aria-label={L('半音移调 (-12 到 +12)', 'Semitone transpose (-12 to +12)')}
                    />
                    <button
                      type="button"
                      disabled={transposeSemitones >= 12}
                      onClick={() => setTransposeSemitones((v) => Math.min(12, v + 1))}
                      className="px-2.5 py-1.5 rounded-lg bg-[#08090D] border border-white/[0.1] hover:border-white/25 text-xs font-mono text-zinc-200 disabled:opacity-35"
                    >
                      +1
                    </button>
                  </div>

                  {/* Quick target key selector (C -> Target Key) */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400 whitespace-nowrap">
                      {L('C 键指法移至', 'Transpose C to')}
                    </span>
                    <select
                      value={transposeTargetPc}
                      onChange={(e) => applyTransposeTargetKey(Number(e.target.value))}
                      aria-label={L('快捷目标调性', 'Quick target key')}
                      className="flex-1 bg-[#08090D] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#F2B705]"
                    >
                      {KEY_SIGNATURE_OPTIONS.map((k) => {
                        let d = k.value;
                        if (d > 6) d -= 12;
                        const deltaText =
                          d === 0
                            ? L('原调', 'Original')
                            : L(`${d > 0 ? `+${d}` : d} 半音`, `${d > 0 ? `+${d}` : d} st`);
                        return (
                          <option key={k.value} value={k.value}>
                            {getKeySignatureLabel(k.value, locale)} ({deltaText})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {L(
                      '支持 WebMIDI 键盘、电脑键盘与点击琴键实时移调发声；循环录音与和弦识别同步记录移调音高。',
                      'Transposes WebMIDI, QWERTY, and pointer input in real time; loop recording and chord detection capture the transposed pitch.'
                    )}
                  </p>
                </div>

                {/* Key Labels Toggle + Mode */}
                <div className="pt-3 border-t border-white/[0.08] space-y-3">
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
                            onClick={() =>
                              setConfig((prev) => ({ ...prev, keyLabelMode: opt.id }))
                            }
                            className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                              (config.keyLabelMode ?? 'fixed') === opt.id
                                ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                                : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:border-white/20'
                            }`}
                          >
                            {L(opt.cn, opt.en)}
                          </button>
                        ))}
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-zinc-300 font-medium">
                            {L('音名标签大小', 'Key Label Size')}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[#F2B705]">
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
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="live-fingering-key"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          {L(
                            '指法基准调（首调简谱基准 / 琴键高亮调）',
                            'Fingering Key (Movable Do / Key Highlight)'
                          )}
                        </label>
                        <select
                          id="live-fingering-key"
                          value={config.fingeringDisplayKey ?? 0}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              fingeringDisplayKey: Number(e.target.value),
                            }))
                          }
                          className="w-full bg-[#08090D] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                        >
                          {KEY_SIGNATURE_OPTIONS.map((k) => (
                            <option key={k.value} value={k.value}>
                              {getKeySignatureLabel(k.value, locale)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* QWERTY Keyboard Input Options */}
                <div className="pt-3 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      {L('电脑键盘弹奏 (QWERTY)', 'Computer Keyboard (QWERTY)')}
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
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-400">
                          {L('八度移位', 'Octave Shift')}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {([-1, 0, 1] as const).map((oct) => (
                            <button
                              key={oct}
                              type="button"
                              onClick={() => setQwertyOctaveOffset(oct)}
                              className={`px-2.5 py-1 rounded border text-xs font-mono ${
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

                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-zinc-400">
                            {L('键盘/点击击键力度', 'Keyboard / Click Velocity')}
                          </span>
                          <span className="font-mono text-[#F2B705]">
                            {Math.round(qwertyVelocity * 127)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.3}
                          max={1.0}
                          step={0.05}
                          value={qwertyVelocity}
                          onChange={(e) => setQwertyVelocity(parseFloat(e.target.value))}
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-400">
                          {L('显示画布上方键位提示', 'Show Keymap Overlay')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowKeyHints(!showKeyHints)}
                          className="text-xs text-[#F2B705] hover:underline"
                        >
                          {showKeyHints ? L('隐藏提示', 'Hide') : L('显示提示', 'Show')}
                        </button>
                      </div>
                    </>
                  )}

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-400">{L('监听主音量', 'Master Volume')}</span>
                      <span className="font-mono text-zinc-200">
                        {muted ? L('静音', 'Muted') : `${Math.round(volume * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={muted ? 0 : volume}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setVolume(v);
                        if (muted && v > 0) setMuted(false);
                      }}
                      className="studio-slider w-full"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.panic();
                      heldNotesMapRef.current.clear();
                      heldSoundedCountsRef.current.clear();
                      activeBarsByMidiRef.current.clear();
                      qwertyKeyToVoiceRef.current.clear();
                      midiInputToVoiceRef.current.clear();
                      pointerHeldMapRef.current.clear();
                      syncHeldMidisState();
                    }}
                    className="w-full py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.1] hover:bg-white/[0.04] flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {L('重置挂起音符 (All Notes Off)', 'All Notes Off (Panic Reset)')}
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
        </div>
      </div>

      {/* Unsaved Recording Leave Guard Modal */}
      {pendingNavAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-live-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingNavAction(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08]">
              <h2 id="unsaved-live-modal-title" className="text-base font-semibold text-white">
                {L('您有尚未保存的实时录音', 'You Have an Unsaved Recording')}
              </h2>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                {L(
                  `当前已录制 ${recordedNotes.length} 个音符${
                    recordedWavBytes ? '及硬件原声 WAV' : ''
                  }。直接离开将会丢失本次即兴录音，是否先保存为工作室作品？`,
                  `You have ${recordedNotes.length} recorded note(s)${
                    recordedWavBytes ? ' and hardware WAV audio' : ''
                  }. Leaving now will discard this session. Save it as a Studio project first?`
                )}
              </p>
            </div>
            <div className="px-6 py-4 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingNavAction(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                {L('留在当前页', 'Stay Here')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingNavAction;
                  setPendingNavAction(null);
                  setHasSavedCurrentTake(true);
                  action();
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-rose-300 border border-rose-500/30 hover:bg-rose-500/10 transition-colors"
              >
                {L('放弃录音并离开', 'Discard & Leave')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingNavAction(null);
                  void handleSaveAsStudioProject();
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors"
              >
                {L('保存并前往工作室', 'Save to Studio')}
              </button>
            </div>
          </div>
        </div>
      )}
      <ShortcutsHelpModal
        isOpen={isShortcutsOpen}
        context="live"
        onClose={() => setIsShortcutsOpen(false)}
      />
    </div>
  );
};

export default LivePlayView;
