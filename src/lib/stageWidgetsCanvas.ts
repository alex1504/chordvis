import { tl } from './i18n';
import {
  KEY_SIGNATURE_OPTIONS,
  getVisualSemitoneShift,
  hasBottomPianoKeyboard,
} from './presets';
import {
  AnalyzedChordSlot,
  AnalyzedMeasure,
  AnalyzedMeasureScore,
  TaiwanBarToken,
  analyzeMidiMeasureScore,
  analyzeWindowChord,
  findBarIndexAtTime,
  formatAccidentalGlyph,
  getKeySignatureSpec,
  midiToKeySigStaffNote,
} from './scoreNotation';
import {
  MidiNote,
  ParsedMidi,
  TeachingStaffClefMode,
  TeachingTaiwanVoice,
  TeachingWidgetsConfig,
  VisualizerConfig,
} from '../types/visualizer';

export interface LiveTeachingCanvasState {
  heldOriginalMidis: number[];
  heldDisplayMidis: number[];
  liveMeasures: AnalyzedMeasure[];
  currentBarIndex: number;
  currentTimeInBeatTimeline: number;
  bpm: number;
  beatsPerBar: number;
}

interface WidgetPalette {
  isLight: boolean;
  cardBg: string;
  cardBorder: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  staffLine: string;
  barLine: string;
  accent: string;
  accentSoft: string;
  secondaryAccent: string;
}

const FLAT_TONICS = new Set([1, 3, 5, 6, 8, 10]);

// Cache analyzed scores & max note durations per ParsedMidi instance to guarantee fast 4K MP4 offline export
const scoreCache = new WeakMap<ParsedMidi, Map<string, AnalyzedMeasureScore>>();
const maxDurationCache = new WeakMap<ParsedMidi, number>();

function getSoundingMidisAt(
  parsedMidi: ParsedMidi,
  songTime: number,
  visualShift: number,
  padSec = 0,
  clampPiano = false
): number[] {
  const notes = parsedMidi.notes;
  if (notes.length === 0) return [];
  let maxDur = maxDurationCache.get(parsedMidi);
  if (maxDur === undefined) {
    maxDur = 0;
    for (let i = 0; i < notes.length; i++) {
      if (notes[i].duration > maxDur) maxDur = notes[i].duration;
    }
    maxDurationCache.set(parsedMidi, maxDur);
  }

  const minStart = songTime - padSec - maxDur - 0.05;
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].time < minStart) lo = mid + 1;
    else hi = mid;
  }

  const result: number[] = [];
  const seen = clampPiano ? new Set<number>() : null;
  for (let i = lo; i < notes.length; i++) {
    const n = notes[i];
    if (n.time > songTime + padSec) break;
    if (songTime >= n.time - padSec && songTime <= n.time + n.duration + padSec) {
      const m = clampPiano ? Math.max(21, Math.min(108, n.midi + visualShift)) : n.midi + visualShift;
      if (seen) {
        if (!seen.has(m)) {
          seen.add(m);
          result.push(m);
        }
      } else {
        result.push(m);
      }
    }
  }
  return result;
}

export function getCachedAnalyzedScore(
  parsedMidi: ParsedMidi,
  tonicPc: number,
  voice: TeachingTaiwanVoice,
  semitoneShift = 0
): AnalyzedMeasureScore {
  let inner = scoreCache.get(parsedMidi);
  if (!inner) {
    inner = new Map();
    scoreCache.set(parsedMidi, inner);
  }
  const shift = Math.round(semitoneShift);
  const key = `${tonicPc}:${voice}:${shift}`;
  let cached = inner.get(key);
  if (!cached) {
    cached = analyzeMidiMeasureScore(parsedMidi, tonicPc, {
      chordGranularity: 'half-bar',
      taiwanVoice: voice,
      semitoneShift: shift,
    });
    inner.set(key, cached);
  }
  return cached;
}

function parseHexLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function rgbaHex(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 242;
  const g = parseInt(full.slice(2, 4), 16) || 183;
  const b = parseInt(full.slice(4, 6), 16) || 5;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function resolveWidgetPalette(config: VisualizerConfig): WidgetPalette {
  const isLight = parseHexLuminance(config.backgroundColor) > 0.56;
  const accent = config.primaryColor || (isLight ? '#D97706' : '#F2B705');
  const secondary = config.secondaryColor || (isLight ? '#2563EB' : '#38BDF8');

  if (isLight) {
    return {
      isLight: true,
      cardBg: 'rgba(255, 255, 255, 0.78)',
      cardBorder: 'rgba(15, 23, 42, 0.11)',
      inkPrimary: '#111827',
      inkSecondary: '#334155',
      inkMuted: '#64748B',
      staffLine: 'rgba(15, 23, 42, 0.36)',
      barLine: 'rgba(15, 23, 42, 0.52)',
      accent,
      accentSoft: rgbaHex(accent, 0.14),
      secondaryAccent: secondary,
    };
  }

  return {
    isLight: false,
    cardBg: 'rgba(13, 16, 24, 0.78)',
    cardBorder: 'rgba(255, 255, 255, 0.11)',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#CBD5E1',
    inkMuted: '#64748B',
    staffLine: 'rgba(226, 232, 240, 0.30)',
    barLine: 'rgba(226, 232, 240, 0.48)',
    accent,
    accentSoft: rgbaHex(accent, 0.16),
    secondaryAccent: secondary,
  };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Format raw chord string into clean pedagogical display (e.g. Cmaj9 -> C Maj9, Am7 -> Am7) */
export function formatDisplayChordSymbol(raw: string): string {
  if (!raw || raw === 'N.C.' || raw === '—') return raw || '—';
  return raw
    .replace(/^([A-G][#b]?)maj9(.*)$/i, '$1 Maj9$2')
    .replace(/^([A-G][#b]?)maj7(.*)$/i, '$1 Maj7$2')
    .replace(/^([A-G][#b]?)add9(.*)$/i, '$1 add9$2');
}

/** Detect extended chord including Maj9 / m9 / 9 from instantaneous sounding MIDI pitches */
function detectRichLiveChord(
  midis: number[],
  tonicPc: number
): { symbol: string; degreeLabel: string; noteNames: string[] } {
  if (midis.length === 0) {
    return { symbol: '—', degreeLabel: '', noteNames: [] };
  }
  const preferFlat = FLAT_TONICS.has(tonicPc);
  const names = preferFlat
    ? ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
    : ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const sorted = [...midis].sort((a, b) => a - b);
  const bassPc = ((sorted[0] % 12) + 12) % 12;
  const pcs = Array.from(new Set(sorted.map((m) => ((m % 12) + 12) % 12)));
  const noteNames = pcs.map((pc) => names[pc]);

  if (pcs.length === 1) {
    return { symbol: names[pcs[0]], degreeLabel: '', noteNames };
  }

  // Check Maj9 / m9 / 9 voicings explicitly first (e.g. C E G B D -> C Maj9)
  for (const root of [bassPc, ...pcs]) {
    const relSet = new Set(pcs.map((pc) => ((pc - root + 12) % 12)));
    const has3 = relSet.has(4);
    const hasm3 = relSet.has(3);
    const has5 = relSet.has(7);
    const hasMaj7 = relSet.has(11);
    const hasMin7 = relSet.has(10);
    const has9 = relSet.has(2);
    const slash = root !== bassPc ? `/${names[bassPc]}` : '';

    if (has3 && hasMaj7 && has9 && (has5 || pcs.length >= 4)) {
      return {
        symbol: `${names[root]} Maj9${slash}`,
        degreeLabel: '',
        noteNames,
      };
    }
    if (hasm3 && hasMin7 && has9 && (has5 || pcs.length >= 4)) {
      return {
        symbol: `${names[root]}m9${slash}`,
        degreeLabel: '',
        noteNames,
      };
    }
    if (has3 && hasMin7 && has9 && (has5 || pcs.length >= 4)) {
      return {
        symbol: `${names[root]}9${slash}`,
        degreeLabel: '',
        noteNames,
      };
    }
  }

  const synNotes: MidiNote[] = sorted.map((m, idx) => ({
    id: idx,
    midi: m,
    time: 0,
    duration: 1,
    velocity: 0.9,
    track: 0,
    channel: 0,
    hand: m >= 60 ? 'right' : 'left',
  }));
  const res = analyzeWindowChord(synNotes, 0, 1, tonicPc);
  return {
    symbol: formatDisplayChordSymbol(res.symbol),
    degreeLabel: res.degreeLabel,
    noteNames: res.noteNames,
  };
}

/**
 * Rolling real-time Jianpu + Chord measure collector for LivePlayView.
 * Quantizes played notes onto a beat clock synced to BPM & beatsPerBar.
 */
export class LiveJianpuTracker {
  private originSec: number | null = null;
  private events: { midi: number; startSec: number; endSec: number | null }[] = [];
  private activeByMidi = new Map<number, { midi: number; startSec: number; endSec: number | null }>();
  private maxBarsKeep = 16;
  private version = 0;
  private cachedKey = '';
  private cachedSnapshot: {
    measures: AnalyzedMeasure[];
    currentBarIndex: number;
    currentRelTime: number;
  } | null = null;

  public reset(): void {
    this.originSec = null;
    this.events = [];
    this.activeByMidi.clear();
    this.version++;
    this.cachedKey = '';
    this.cachedSnapshot = null;
  }

  public noteOn(midi: number, nowSec: number): void {
    if (this.originSec === null) {
      this.originSec = nowSec;
    }
    const existing = this.activeByMidi.get(midi);
    if (existing && existing.endSec === null) {
      existing.endSec = nowSec;
    }
    const ev = { midi, startSec: nowSec, endSec: null };
    this.activeByMidi.set(midi, ev);
    this.events.push(ev);
    if (this.events.length > 180) {
      this.events = this.events.slice(-140);
    }
    this.version++;
  }

  public noteOff(midi: number, nowSec: number): void {
    const existing = this.activeByMidi.get(midi);
    if (existing && existing.endSec === null) {
      existing.endSec = Math.max(existing.startSec + 0.08, nowSec);
    }
    this.activeByMidi.delete(midi);
    this.version++;
  }

  public buildSnapshot(
    nowSec: number,
    bpm: number,
    beatsPerBar: number,
    tonicPc: number
  ): {
    measures: AnalyzedMeasure[];
    currentBarIndex: number;
    currentRelTime: number;
  } {
    const beatDur = 60 / Math.max(40, bpm);
    const barDur = beatDur * beatsPerBar;

    if (this.originSec === null || this.events.length === 0) {
      const emptyKey = `empty:${bpm}:${beatsPerBar}`;
      if (this.cachedKey === emptyKey && this.cachedSnapshot) {
        return this.cachedSnapshot;
      }
      const emptyMeasures: AnalyzedMeasure[] = Array.from({ length: 4 }, (_, b) => ({
        barIndex: b,
        barNumber: b + 1,
        startTime: b * barDur,
        endTime: (b + 1) * barDur,
        chords: [],
        tokens: [
          {
            id: `live-empty-rh-${b}`,
            time: b * barDur,
            endTime: (b + 1) * barDur,
            beatStart: 0,
            beatSpan: beatsPerBar,
            isRest: true,
            midi: null,
            digit: '0',
            accidental: '',
            octaveDots: 0,
            underlineCount: 0,
            dashCount: Math.max(0, beatsPerBar - 1),
            dotted: false,
          },
        ],
        bassTokens: [
          {
            id: `live-empty-lh-${b}`,
            time: b * barDur,
            endTime: (b + 1) * barDur,
            beatStart: 0,
            beatSpan: beatsPerBar,
            isRest: true,
            midi: null,
            digit: '0',
            accidental: '',
            octaveDots: 0,
            underlineCount: 0,
            dashCount: Math.max(0, beatsPerBar - 1),
            dotted: false,
          },
        ],
        notes: [],
      }));
      this.cachedKey = emptyKey;
      this.cachedSnapshot = { measures: emptyMeasures, currentBarIndex: 0, currentRelTime: 0 };
      return this.cachedSnapshot;
    }

    const relNow = Math.max(0, nowSec - this.originSec);
    const currentTotalBar = Math.floor(relNow / barDur);
    // Only recompute full measure score when notes change, bar changes, or held notes cross a new 16th-note boundary
    const activeQuarterSlot = this.activeByMidi.size > 0 ? Math.floor(relNow / (beatDur * 0.25)) : -1;
    const cacheKey = `${this.version}:${currentTotalBar}:${activeQuarterSlot}:${bpm}:${beatsPerBar}:${tonicPc}`;
    if (this.cachedKey === cacheKey && this.cachedSnapshot) {
      return {
        measures: this.cachedSnapshot.measures,
        currentBarIndex: this.cachedSnapshot.currentBarIndex,
        currentRelTime: relNow,
      };
    }

    const startBarOffset = Math.max(0, Math.floor(currentTotalBar / 4) * 4 - 4);
    const endBarOffset = Math.max(startBarOffset + 4, currentTotalBar + 1);
    const windowOriginOffset = Math.max(0, endBarOffset - this.maxBarsKeep);

    // Convert events into synthetic ParsedMidi relative to originSec
    const midiNotes: MidiNote[] = this.events.map((ev, idx) => {
      const t = Math.max(0, ev.startSec - this.originSec!);
      const end = ev.endSec !== null ? Math.max(t + 0.08, ev.endSec - this.originSec!) : Math.max(t + 0.15, relNow);
      return {
        id: idx,
        midi: ev.midi,
        time: t,
        duration: end - t,
        velocity: 0.85,
        track: 0,
        channel: 0,
        hand: ev.midi >= 60 ? 'right' : 'left',
      };
    });

    const syntheticMidi: ParsedMidi = {
      name: 'Live',
      duration: Math.max((endBarOffset + 1) * barDur, relNow + barDur),
      bpm,
      timeSignature: [beatsPerBar, 4],
      notes: midiNotes,
      sustainEvents: [],
      tracks: 1,
      minNote: 21,
      maxNote: 108,
    };

    const score = analyzeMidiMeasureScore(syntheticMidi, tonicPc, {
      chordGranularity: 'half-bar',
      taiwanVoice: 'grand',
    });

    const sliced = score.measures.slice(windowOriginOffset, endBarOffset);
    const normalizedBarIdx = Math.max(0, Math.min(sliced.length - 1, currentTotalBar - windowOriginOffset));

    this.cachedKey = cacheKey;
    this.cachedSnapshot = {
      measures: sliced,
      currentBarIndex: normalizedBarIdx,
      currentRelTime: relNow,
    };
    return this.cachedSnapshot;
  }
}

export function drawTeachingWidgetsOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  config: VisualizerConfig,
  parsedMidi: ParsedMidi | null,
  songTime: number,
  liveState?: LiveTeachingCanvasState | null
): void {
  const widgets: TeachingWidgetsConfig | undefined = config.teachingWidgets;
  if (!widgets) return;
  if (!widgets.chord.visible && !widgets.staff.visible && !widgets.jianpu.visible) return;

  const scale = Math.min(canvasW / 1920, canvasH / 1080);
  const palette = resolveWidgetPalette(config);
  const tonicPc = config.fingeringDisplayKey ?? 0;
  const visualShift = getVisualSemitoneShift(config);

  const stageLimitH =
    config.showKeyboard && hasBottomPianoKeyboard(config.layoutMode)
      ? canvasH * (1 - config.keyboardHeightRatio)
      : canvasH;

  const clampRect = (box: { x: number; y: number; width: number; height: number }) => {
    const w = Math.max(80 * scale, Math.min(canvasW * 0.96, box.width * canvasW));
    const h = Math.max(54 * scale, Math.min(stageLimitH * 0.94, box.height * canvasH));
    const x = Math.max(4 * scale, Math.min(canvasW - w - 4 * scale, box.x * canvasW));
    const y = Math.max(4 * scale, Math.min(Math.max(4 * scale, stageLimitH - h - 4 * scale), box.y * canvasH));
    return { x, y, w, h };
  };

  if (widgets.chord.visible) {
    const r = clampRect(widgets.chord);
    drawChordWidget(ctx, r.x, r.y, r.w, r.h, scale, palette, config, widgets.chord, parsedMidi, songTime, tonicPc, visualShift, liveState);
  }

  if (widgets.staff.visible) {
    const r = clampRect(widgets.staff);
    drawStaffWidget(ctx, r.x, r.y, r.w, r.h, scale, palette, config, widgets.staff, parsedMidi, songTime, tonicPc, visualShift, liveState);
  }

  if (widgets.jianpu.visible) {
    const r = clampRect(widgets.jianpu);
    drawJianpuWidget(ctx, r.x, r.y, r.w, r.h, scale, palette, widgets.jianpu, parsedMidi, songTime, tonicPc, visualShift, liveState);
  }
}

function drawChordWidget(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  palette: WidgetPalette,
  config: VisualizerConfig,
  opts: TeachingWidgetsConfig['chord'],
  parsedMidi: ParsedMidi | null,
  songTime: number,
  tonicPc: number,
  visualShift: number,
  liveState?: LiveTeachingCanvasState | null
): void {
  ctx.save();
  const radius = Math.max(8 * scale, Math.min(18 * scale, h * 0.1));
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.stroke();

  ctx.beginPath();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  let chordText = '—';
  let degreeText = '';
  let notesLine = '';
  let isLiveActive = false;

  if (liveState && (liveState.heldDisplayMidis.length > 0 || liveState.heldOriginalMidis.length > 0)) {
    isLiveActive = true;
    const liveMidis =
      liveState.heldDisplayMidis.length > 0
        ? liveState.heldDisplayMidis
        : liveState.heldOriginalMidis;
    const det = detectRichLiveChord(liveMidis, tonicPc);
    chordText = det.symbol;
    degreeText = det.degreeLabel;
    notesLine = det.noteNames.join(' · ');
  } else if (parsedMidi && parsedMidi.notes.length > 0) {
    const score = getCachedAnalyzedScore(parsedMidi, tonicPc, 'melody', visualShift);
    const barIdx = findBarIndexAtTime(score, songTime);
    const measure = score.measures[barIdx];
    let slot: AnalyzedChordSlot | null = measure?.chords[0] ?? null;
    if (measure) {
      for (let i = measure.chords.length - 1; i >= 0; i--) {
        if (songTime >= measure.chords[i].time - 0.04) {
          slot = measure.chords[i];
          break;
        }
      }
    }

    if (slot && slot.symbol !== 'N.C.') {
      chordText = formatDisplayChordSymbol(slot.symbol);
      degreeText = slot.degreeLabel;
      notesLine = slot.noteNames.join(' · ');
    } else {
      const soundingMidis = getSoundingMidisAt(parsedMidi, songTime, visualShift, 0, false);
      if (soundingMidis.length > 0) {
        const det = detectRichLiveChord(soundingMidis, tonicPc);
        chordText = det.symbol;
        degreeText = det.degreeLabel;
        notesLine = det.noteNames.join(' · ');
      }
    }
  }

  const showFooter = (opts.showNotes && notesLine) || (opts.showDegree && degreeText);
  const padX = Math.max(12 * scale, w * 0.07);
  const maxTextW = Math.max(40, w - padX * 2);

  // Main chord typography (clean geometric sans inspired by reference C Maj9)
  let mainSize = Math.min(h * (showFooter ? 0.44 : 0.56), w * 0.24);
  mainSize = Math.max(16 * scale, mainSize);
  ctx.font = `300 ${mainSize.toFixed(1)}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  const measuredW = ctx.measureText(chordText).width;
  if (measuredW > maxTextW) {
    mainSize = Math.max(14 * scale, mainSize * (maxTextW / measuredW));
    ctx.font = `300 ${mainSize.toFixed(1)}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isLiveActive ? palette.accent : palette.inkPrimary;
  const centerY = showFooter ? y + h * 0.43 : y + h * 0.52;
  ctx.fillText(chordText, x + w * 0.5, centerY);

  // Optional degree + chord tones footer
  if (showFooter && h >= 76 * scale) {
    const parts: string[] = [];
    if (opts.showDegree && degreeText) parts.push(degreeText);
    if (opts.showNotes && notesLine) parts.push(notesLine);
    const subText = parts.join('   ·   ');
    const subSize = Math.max(10 * scale, Math.min(16 * scale, h * 0.13));
    ctx.font = `500 ${subSize.toFixed(1)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = palette.inkMuted;
    ctx.fillText(subText, x + w * 0.5, y + h * 0.79, maxTextW);
  }

  // Subtle corner tag when idle
  if (chordText === '—' && config.layoutMode === 'teaching') {
    const hintSize = Math.max(10 * scale, Math.min(13 * scale, h * 0.11));
    ctx.font = `500 ${hintSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = palette.inkMuted;
    ctx.fillText(tl('和弦识别待机', 'Chord Recognition Standby'), x + w * 0.5, y + h * 0.78);
  }

  ctx.restore();
}

function drawStaffWidget(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  palette: WidgetPalette,
  config: VisualizerConfig,
  opts: TeachingWidgetsConfig['staff'],
  parsedMidi: ParsedMidi | null,
  songTime: number,
  tonicPc: number,
  visualShift: number,
  liveState?: LiveTeachingCanvasState | null
): void {
  ctx.save();
  const radius = Math.max(8 * scale, Math.min(18 * scale, h * 0.08));
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.stroke();

  ctx.beginPath();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const clefs: TeachingStaffClefMode = opts.clefs || 'grand';
  const showTreble = clefs === 'grand' || clefs === 'treble';
  const showBass = clefs === 'grand' || clefs === 'bass';
  const keySigInfo = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];
  const keySigSpec = getKeySignatureSpec(tonicPc);
  const keyHeader = tonicPc === 0 ? 'Key: C' : `Key: ${keySigInfo.shortLabel}`;

  // Layout staff coordinates proportionally to widget height
  const showLeftNames = opts.showLeftNoteNames ?? true;
  const leftNameColW = showLeftNames ? Math.min(w * 0.18, Math.max(42 * scale, h * 0.20)) : 0;
  const staffStartX = x + Math.max(14 * scale, w * 0.03) + leftNameColW;
  const staffEndX = x + w - Math.max(14 * scale, w * 0.035);

  const headerSize = Math.max(11 * scale, Math.min(19 * scale, h * 0.085));
  const topPad = Math.max(24 * scale, h * 0.14);
  const bottomPad = Math.max(14 * scale, h * 0.075);
  const availH = Math.max(40, h - topPad - bottomPad);

  // Treble bottom line = E4 (step=2), top line = F5 (step=10) -> 8 diatonic steps
  // Bass bottom line = G2 (step=-10), top line = A3 (step=-2) -> 8 diatonic steps
  const totalStepSpan = showTreble && showBass ? 28 : 13;
  const stepPx = availH / totalStepSpan;
  const trebleTopY = topPad + stepPx * 2.5 + y;
  const trebleBottomY = trebleTopY + stepPx * 8;
  const bassTopY = showTreble ? trebleBottomY + stepPx * 6.5 : trebleTopY;
  const bassBottomY = bassTopY + stepPx * 8;

  const yForTrebleStep = (step: number) => trebleBottomY - (step - 2) * stepPx;
  const yForBassStep = (step: number) => bassBottomY - (step - -10) * stepPx;

  // Draw Key header
  ctx.font = `400 ${headerSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = palette.inkSecondary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(keyHeader, staffStartX + 4 * scale, y + Math.max(8 * scale, h * 0.035));

  // Optional current measure badge at top-right if MIDI is loaded
  if (parsedMidi && (!liveState || liveState.heldOriginalMidis.length === 0)) {
    const score = getCachedAnalyzedScore(parsedMidi, tonicPc, 'melody', visualShift);
    const barIdx = findBarIndexAtTime(score, songTime);
    ctx.font = `500 ${(headerSize * 0.78).toFixed(1)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = palette.inkMuted;
    ctx.textAlign = 'right';
    ctx.fillText(`m.${barIdx + 1}`, staffEndX, y + Math.max(9 * scale, h * 0.04));
  }

  // Draw 5 staff lines for Treble & Bass
  ctx.strokeStyle = palette.staffLine;
  ctx.lineWidth = Math.max(1, Math.min(2, stepPx * 0.16));
  if (showTreble) {
    for (const s of [2, 4, 6, 8, 10]) {
      const ly = yForTrebleStep(s);
      ctx.beginPath();
      ctx.moveTo(staffStartX, ly);
      ctx.lineTo(staffEndX, ly);
      ctx.stroke();
    }
  }
  if (showBass) {
    for (const s of [-10, -8, -6, -4, -2]) {
      const ly = yForBassStep(s);
      ctx.beginPath();
      ctx.moveTo(staffStartX, ly);
      ctx.lineTo(staffEndX, ly);
      ctx.stroke();
    }
  }

  // Left vertical barline joining staff
  ctx.strokeStyle = palette.barLine;
  ctx.lineWidth = Math.max(1.2, 2 * scale);
  ctx.beginPath();
  ctx.moveTo(staffStartX, showTreble ? yForTrebleStep(10) : yForBassStep(-2));
  ctx.lineTo(staffStartX, showBass ? yForBassStep(-10) : yForTrebleStep(2));
  ctx.stroke();

  // Draw Clefs
  const clefX = staffStartX + Math.max(6 * scale, stepPx * 0.8);
  ctx.fillStyle = palette.inkPrimary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (showTreble) {
    const trebleClefSize = stepPx * 11.2;
    ctx.font = `400 ${trebleClefSize.toFixed(1)}px "Noto Music", "Apple Symbols", "Segoe UI Symbol", serif`;
    ctx.fillText('𝄞', clefX, yForTrebleStep(5));
  }
  if (showBass) {
    const bassClefSize = stepPx * 8.6;
    ctx.font = `400 ${bassClefSize.toFixed(1)}px "Noto Music", "Apple Symbols", "Segoe UI Symbol", serif`;
    ctx.fillText('𝄢', clefX + stepPx * 0.2, yForBassStep(-5.5));
  }

  // Draw Key Signature Accidentals using exact standard diatonic steps
  const accStartX = clefX + stepPx * 6.8;
  const accSpacing = stepPx * 1.5;
  if (keySigSpec.sigCount > 0) {
    const sym = keySigSpec.sigType === 'sharp' ? '♯' : '♭';
    ctx.font = `600 ${(stepPx * 3.1).toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = palette.inkSecondary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < keySigSpec.sigCount; i++) {
      const ax = accStartX + i * accSpacing;
      if (showTreble) ctx.fillText(sym, ax, yForTrebleStep(keySigSpec.trebleSigSteps[i]));
      if (showBass) ctx.fillText(sym, ax, yForBassStep(keySigSpec.bassSigSteps[i]));
    }
  }

  // Collect active MIDI notes to display (Live held keys take precedence, otherwise MIDI active at songTime)
  let rawActiveMidis: number[] = [];
  if (liveState && liveState.heldDisplayMidis.length > 0) {
    rawActiveMidis = Array.from(new Set(liveState.heldDisplayMidis));
  } else if (parsedMidi && parsedMidi.notes.length > 0) {
    rawActiveMidis = getSoundingMidisAt(parsedMidi, songTime, visualShift, 0.02, true);
  }

  if (rawActiveMidis.length === 0) {
    ctx.restore();
    return;
  }

  // Separate into Treble and Bass note lists with key-signature-aware accidentals & 2nd-interval stagger
  interface StaffPlottedNote {
    midi: number;
    clef: 'treble' | 'bass';
    step: number;
    accidental: '' | '#' | 'b' | 'n';
    letter: string;
    ny: number;
    staggerCol: 0 | 1;
  }

  const trebleNotes: StaffPlottedNote[] = [];
  const bassNotes: StaffPlottedNote[] = [];

  for (const m of rawActiveMidis.sort((a, b) => a - b)) {
    const info = midiToKeySigStaffNote(m, tonicPc);
    const useTreble = clefs === 'treble' || (clefs === 'grand' && m >= 60);
    if (useTreble && !showTreble) continue;
    if (!useTreble && !showBass) continue;
    const clef: 'treble' | 'bass' = useTreble ? 'treble' : 'bass';
    const ny = clef === 'treble' ? yForTrebleStep(info.diatonicStep) : yForBassStep(info.diatonicStep);
    const letter = info.noteName.replace(/\d+$/, '');
    const item: StaffPlottedNote = {
      midi: m,
      clef,
      step: info.diatonicStep,
      accidental: info.inlineAccidental,
      letter,
      ny,
      staggerCol: 0,
    };
    if (clef === 'treble') trebleNotes.push(item);
    else bassNotes.push(item);
  }

  // Assign horizontal stagger for adjacent 2nd intervals (step diff <= 1)
  const applySecondStagger = (list: StaffPlottedNote[]) => {
    list.sort((a, b) => a.step - b.step);
    for (let i = 1; i < list.length; i++) {
      if (list[i].step - list[i - 1].step <= 1 && list[i - 1].staggerCol === 0) {
        list[i].staggerCol = 1;
      }
    }
  };
  applySecondStagger(trebleNotes);
  applySecondStagger(bassNotes);

  const rx = Math.max(4.5 * scale, stepPx * 1.48);
  const ry = Math.max(3.2 * scale, stepPx * 0.96);
  const noteAnchorX = Math.max(
    accStartX + keySigSpec.sigCount * accSpacing + stepPx * 6,
    staffStartX + (staffEndX - staffStartX) * 0.68
  );

  const drawNoteList = (list: StaffPlottedNote[]) => {
    for (const item of list) {
      const nx = noteAnchorX + item.staggerCol * rx * 2.15;
      const ny = item.ny;

      // Ledger lines
      const ledgerSteps: number[] = [];
      if (item.clef === 'treble') {
        if (item.step <= 0) for (let s = 0; s >= item.step; s -= 2) ledgerSteps.push(s);
        else if (item.step >= 12) for (let s = 12; s <= item.step; s += 2) ledgerSteps.push(s);
      } else {
        if (item.step >= 0) for (let s = 0; s <= item.step; s += 2) ledgerSteps.push(s);
        else if (item.step <= -12) for (let s = -12; s >= item.step; s -= 2) ledgerSteps.push(s);
      }
      if (ledgerSteps.length > 0) {
        ctx.strokeStyle = palette.staffLine;
        ctx.lineWidth = Math.max(1.1, stepPx * 0.17);
        for (const ls of ledgerSteps) {
          const ly = item.clef === 'treble' ? yForTrebleStep(ls) : yForBassStep(ls);
          ctx.beginPath();
          ctx.moveTo(nx - rx * 1.65, ly);
          ctx.lineTo(nx + rx * 1.65, ly);
          ctx.stroke();
        }
      }

      // Key-signature-aware Accidental (♯ / ♭ / ♮) in front of notehead
      const accGlyph = formatAccidentalGlyph(item.accidental);
      if (accGlyph) {
        ctx.font = `700 ${(stepPx * 2.8).toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = palette.accent;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(accGlyph, nx - rx * 1.25 - item.staggerCol * rx * 0.2, ny);
      }

      // Whole-note oval
      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(-0.22);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = palette.inkPrimary;
      ctx.lineWidth = Math.max(1.8, stepPx * 0.42);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.62, ry * 0.56, 0, 0, Math.PI * 2);
      ctx.fillStyle = config.backgroundColor;
      ctx.fill();
      ctx.restore();

      // Left-margin note letter column
      if (showLeftNames && leftNameColW > 12) {
        const labelSize = Math.max(9.5 * scale, Math.min(16 * scale, stepPx * 2.45));
        ctx.font = `600 ${labelSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = item.staggerCol === 1 ? palette.accent : palette.inkSecondary;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const colCenter = x + Math.max(12 * scale, w * 0.025) + leftNameColW * 0.36;
        const labelX = colCenter + item.staggerCol * (labelSize * 0.95);
        ctx.fillText(item.letter, labelX, ny);
      }
    }
  };

  drawNoteList(trebleNotes);
  drawNoteList(bassNotes);

  ctx.restore();
}

interface PlacedJianpuToken {
  tk: TaiwanBarToken;
  isActive: boolean;
  inkColor: string;
  hasAcc: boolean;
  left: number;
  glyphW: number;
  totalW: number;
  accX: number;
  digitX: number;
  dotX: number;
  idealLeft: number;
  beatGroup: number;
}

function drawJianpuVoiceRow(params: {
  ctx: CanvasRenderingContext2D;
  tokens: TaiwanBarToken[];
  contentLeft: number;
  contentW: number;
  rowY: number;
  baseDigitSize: number;
  scale: number;
  beatsPerBar: number;
  activeCursorTime: number;
  showRhythm: boolean;
  primaryInk: string;
  mutedInk: string;
  activeInk: string;
  activeBg: string;
  fontWeight: number;
}): PlacedJianpuToken[] {
  const {
    ctx,
    tokens,
    contentLeft,
    contentW,
    rowY,
    baseDigitSize,
    scale,
    beatsPerBar,
    activeCursorTime,
    showRhythm,
    primaryInk,
    mutedInk,
    activeInk,
    activeBg,
    fontWeight,
  } = params;

  const contentRight = contentLeft + contentW;
  const minGapUnit = 0.16;
  const unitMetrics = tokens.map((tk) => {
    const hasAcc = Boolean(tk.accidental && !tk.isRest);
    const accUnit = hasAcc ? 0.44 : 0;
    const coreUnit = 0.54;
    const dotUnit = showRhythm && tk.dotted ? 0.24 : 0;
    const glyphUnitW = accUnit + coreUnit + dotUnit;
    const dashUnitW = showRhythm && tk.dashCount > 0 ? tk.dashCount * 0.72 : 0;
    return {
      hasAcc,
      accUnit,
      coreUnit,
      glyphUnitW,
      totalUnitW: glyphUnitW + dashUnitW,
    };
  });

  const totalRequiredUnits =
    unitMetrics.reduce((acc, m) => acc + m.totalUnitW, 0) +
    Math.max(0, tokens.length - 1) * minGapUnit;

  const barDigitSize =
    totalRequiredUnits * baseDigitSize > contentW * 0.98
      ? Math.max(8 * scale, (contentW * 0.98) / Math.max(0.5, totalRequiredUnits))
      : baseDigitSize;

  const minGapPx = Math.max(2 * scale, barDigitSize * minGapUnit);

  const placed: PlacedJianpuToken[] = tokens.map((tk, idx) => {
    const m = unitMetrics[idx];
    const glyphW = m.glyphUnitW * barDigitSize;
    const totalW = m.totalUnitW * barDigitSize;
    const normStart = Math.max(0, Math.min(0.96, tk.beatStart / Math.max(1, beatsPerBar)));
    const normSpan = Math.max(0.05, Math.min(1 - normStart, tk.beatSpan / Math.max(1, beatsPerBar)));
    const dashDiv = showRhythm ? 1 + tk.dashCount : 1;
    const idealCellW = (normSpan * contentW) / dashDiv;
    const idealCenter = contentLeft + normStart * contentW + idealCellW * 0.5;
    const idealLeft = Math.max(contentLeft, Math.min(contentRight - totalW, idealCenter - glyphW * 0.5));

    const isActive =
      !tk.isRest &&
      activeCursorTime >= tk.time - 0.03 &&
      activeCursorTime <= tk.endTime + 0.02;

    const inkColor = isActive ? activeInk : tk.isRest ? mutedInk : primaryInk;

    return {
      tk,
      isActive,
      inkColor,
      hasAcc: m.hasAcc,
      left: idealLeft,
      glyphW,
      totalW,
      accX: 0,
      digitX: 0,
      dotX: 0,
      idealLeft,
      beatGroup: Math.floor(tk.beatStart + 1e-4),
    };
  });

  // Forward collision push (left -> right)
  let cursorLeft = contentLeft;
  for (let i = 0; i < placed.length; i++) {
    placed[i].left = Math.max(cursorLeft, placed[i].idealLeft);
    cursorLeft = placed[i].left + placed[i].totalW + minGapPx;
  }

  // Backward clamp & pull (right -> left) if overflowing right barline
  if (placed.length > 0) {
    const last = placed[placed.length - 1];
    if (last.left + last.totalW > contentRight) {
      last.left = Math.max(contentLeft, contentRight - last.totalW);
      for (let i = placed.length - 2; i >= 0; i--) {
        const maxLeft = placed[i + 1].left - minGapPx - placed[i].totalW;
        if (placed[i].left > maxLeft) {
          placed[i].left = Math.max(contentLeft, maxLeft);
        }
      }
    }
  }

  // Finalize internal glyph anchor positions ([♯/♭ + digit + ·] balanced as one unit)
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const m = unitMetrics[i];
    p.accX = p.left + barDigitSize * 0.21;
    p.digitX = p.left + (m.accUnit + m.coreUnit * 0.5) * barDigitSize;
    p.dotX = p.digitX + m.coreUnit * 0.5 * barDigitSize + barDigitSize * 0.13;
  }

  // Draw active highlight backdrop, glyphs, dashes, and octave dots
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const { tk, isActive, inkColor } = p;

    if (isActive) {
      const padHighlight = Math.max(2.5 * scale, barDigitSize * 0.14);
      ctx.fillStyle = activeBg;
      roundRect(
        ctx,
        p.left - padHighlight,
        rowY - barDigitSize * 0.66,
        p.glyphW + padHighlight * 2,
        barDigitSize * 1.32,
        4 * scale
      );
      ctx.fill();
    }

    if (p.hasAcc) {
      ctx.font = `600 ${(barDigitSize * 0.5).toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = inkColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tk.accidental === '#' ? '♯' : '♭', p.accX, rowY - barDigitSize * 0.22);
    }

    ctx.font = `${fontWeight} ${barDigitSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tk.digit, p.digitX, rowY);

    if (showRhythm && tk.dotted) {
      ctx.beginPath();
      ctx.arc(p.dotX, rowY + barDigitSize * 0.04, Math.max(1.3, barDigitSize * 0.072), 0, Math.PI * 2);
      ctx.fill();
    }

    if (showRhythm && tk.dashCount > 0) {
      const nextLimit =
        i + 1 < placed.length ? placed[i + 1].left - minGapPx : contentRight;
      const dashAreaLeft = p.left + p.glyphW + Math.max(2 * scale, barDigitSize * 0.12);
      const dashAreaW = Math.max(
        tk.dashCount * barDigitSize * 0.55,
        Math.min(p.totalW - p.glyphW, nextLimit - dashAreaLeft)
      );
      const dashStep = dashAreaW / tk.dashCount;
      const dashHalfW = Math.min(dashStep * 0.34, barDigitSize * 0.32);
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = Math.max(1.1, barDigitSize * 0.068);
      for (let d = 0; d < tk.dashCount; d++) {
        const dx = dashAreaLeft + (d + 0.5) * dashStep;
        ctx.beginPath();
        ctx.moveTo(dx - dashHalfW, rowY);
        ctx.lineTo(dx + dashHalfW, rowY);
        ctx.stroke();
      }
    }

    if (!tk.isRest && tk.octaveDots !== 0) {
      const dotR = Math.max(1.25, barDigitSize * 0.07);
      ctx.fillStyle = inkColor;
      if (tk.octaveDots > 0) {
        for (let od = 0; od < tk.octaveDots; od++) {
          ctx.beginPath();
          ctx.arc(p.digitX, rowY - barDigitSize * (0.55 + od * 0.17), dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const baseUnderOffset = showRhythm ? tk.underlineCount * 0.17 : 0;
        for (let od = 0; od < Math.abs(tk.octaveDots); od++) {
          ctx.beginPath();
          ctx.arc(
            p.digitX,
            rowY + barDigitSize * (0.55 + baseUnderOffset + od * 0.17),
            dotR,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    }
  }

  // Connected Same-Beat Underlines (_ for 8th, = for 16th)
  if (showRhythm) {
    ctx.lineWidth = Math.max(1.1, barDigitSize * 0.066);
    for (let uLevel = 1; uLevel <= 2; uLevel++) {
      const uy = rowY + barDigitSize * (0.5 + (uLevel - 1) * 0.16);
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i];
        if (p.tk.underlineCount < uLevel) continue;

        const prevSameBeat =
          i > 0 &&
          placed[i - 1].tk.underlineCount >= uLevel &&
          placed[i - 1].beatGroup === p.beatGroup;
        const nextSameBeat =
          i + 1 < placed.length &&
          placed[i + 1].tk.underlineCount >= uLevel &&
          placed[i + 1].beatGroup === p.beatGroup;

        const segStart = prevSameBeat
          ? (placed[i - 1].left + placed[i - 1].glyphW + p.left) * 0.5
          : p.left;
        const segEnd = nextSameBeat
          ? (p.left + p.glyphW + placed[i + 1].left) * 0.5
          : p.left + p.glyphW;

        ctx.strokeStyle = p.inkColor;
        ctx.beginPath();
        ctx.moveTo(segStart, uy);
        ctx.lineTo(segEnd, uy);
        ctx.stroke();
      }
    }
  }

  return placed;
}

function drawJianpuGrandBrace(
  ctx: CanvasRenderingContext2D,
  bx: number,
  topY: number,
  botY: number,
  width: number,
  strokeColor: string,
  scale: number
): void {
  const midY = (topY + botY) * 0.5;
  const span = botY - topY;
  const tipX = bx;
  const bodyX = bx + width;

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.3, 1.9 * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(bodyX, topY);
  ctx.bezierCurveTo(
    bodyX - width * 0.78,
    topY + span * 0.06,
    bodyX - width * 0.25,
    midY - span * 0.08,
    tipX,
    midY
  );
  ctx.bezierCurveTo(
    bodyX - width * 0.25,
    midY + span * 0.08,
    bodyX - width * 0.78,
    botY - span * 0.06,
    bodyX,
    botY
  );
  ctx.stroke();
  ctx.restore();
}

function drawJianpuWidget(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  palette: WidgetPalette,
  opts: TeachingWidgetsConfig['jianpu'],
  parsedMidi: ParsedMidi | null,
  songTime: number,
  tonicPc: number,
  visualShift: number,
  liveState?: LiveTeachingCanvasState | null
): void {
  ctx.save();
  const radius = Math.max(8 * scale, Math.min(18 * scale, h * 0.1));
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.stroke();

  ctx.beginPath();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const resolvedVoice: TeachingTaiwanVoice = opts.voice || 'grand';
  const isTwoLine = resolvedVoice === 'grand' || resolvedVoice === 'all';

  let measures: AnalyzedMeasure[] = [];
  let activeBarIdx = 0;
  let activeCursorTime = songTime;
  let beatsPerBar = 4;
  let isFinalScoreEnd = false;

  if (liveState && liveState.liveMeasures.length > 0) {
    measures = liveState.liveMeasures;
    activeBarIdx = liveState.currentBarIndex;
    activeCursorTime = liveState.currentTimeInBeatTimeline;
    beatsPerBar = liveState.beatsPerBar;
  } else if (parsedMidi && parsedMidi.notes.length > 0) {
    const score = getCachedAnalyzedScore(parsedMidi, tonicPc, resolvedVoice, visualShift);
    measures = score.measures;
    beatsPerBar = score.beatsPerBar;
    activeBarIdx = findBarIndexAtTime(score, songTime);
    isFinalScoreEnd = true;
  }

  const barsPerPage = opts.barsPerPage === 2 ? 2 : opts.barsPerPage === 8 ? 8 : 4;
  const showRhythm = opts.showRhythm !== false;
  const pageStart = Math.floor(activeBarIdx / barsPerPage) * barsPerPage;
  const pageMeasures = measures.slice(pageStart, pageStart + barsPerPage);

  if (pageMeasures.length === 0) {
    ctx.font = `500 ${Math.max(12 * scale, h * 0.13).toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = palette.inkMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      tl('简谱（带和弦）待机 · 弹奏或加载 MIDI 曲目自动生成', 'Jianpu + Chords Standby · Play or load a MIDI track'),
      x + w * 0.5,
      y + h * 0.52
    );
    ctx.restore();
    return;
  }

  const padRight = Math.max(16 * scale, w * 0.022);
  const braceGap = isTwoLine ? Math.max(14 * scale, w * 0.018) : 0;
  const padLeft = Math.max(16 * scale, w * 0.022) + braceGap;
  const innerW = Math.max(80, w - padLeft - padRight);
  const barW = innerW / pageMeasures.length;

  const hasChords = opts.showChords ?? true;

  // Vertical layout geometry for Two-Line Grand Jianpu vs Single-Line Melody Jianpu
  const chordRowY = isTwoLine ? y + h * 0.16 : y + h * 0.24;
  const melodyRowY = isTwoLine
    ? hasChords
      ? y + h * 0.44
      : y + h * 0.32
    : hasChords
    ? y + h * 0.62
    : y + h * 0.52;
  const bassRowY = hasChords ? y + h * 0.77 : y + h * 0.72;

  const melodyBaseSize = isTwoLine
    ? Math.max(11.5 * scale, Math.min(34 * scale, h * (hasChords ? 0.18 : 0.21), barW * 0.135))
    : Math.max(14 * scale, Math.min(40 * scale, h * 0.27, barW * 0.14));
  const bassBaseSize = Math.max(10 * scale, melodyBaseSize * 0.8);
  const chordSize = Math.max(10.5 * scale, Math.min(24 * scale, melodyBaseSize * (isTwoLine ? 0.8 : 0.72)));

  const barLineTop = melodyRowY - melodyBaseSize * 0.72;
  const barLineBot = isTwoLine
    ? bassRowY + bassBaseSize * 0.82
    : melodyRowY + melodyBaseSize * 0.78;

  const bassActiveInk = palette.isLight ? '#0284C7' : palette.secondaryAccent || '#38BDF8';
  const bassActiveBg = palette.isLight ? 'rgba(2,132,199,0.14)' : 'rgba(56,189,248,0.18)';

  // Draw left Piano Grand Brace `{` + subtle left system barline for two-line mode
  if (isTwoLine) {
    const braceW = Math.max(7 * scale, braceGap * 0.56);
    drawJianpuGrandBrace(
      ctx,
      x + padLeft - braceW - 5 * scale,
      barLineTop,
      barLineBot,
      braceW,
      palette.inkSecondary,
      scale
    );
    ctx.strokeStyle = palette.barLine;
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.beginPath();
    ctx.moveTo(x + padLeft, barLineTop);
    ctx.lineTo(x + padLeft, barLineBot);
    ctx.stroke();
  }

  for (let bIdx = 0; bIdx < pageMeasures.length; bIdx++) {
    const measure = pageMeasures[bIdx];
    const bx = x + padLeft + bIdx * barW;
    const contentLeft = bx + Math.max(6 * scale, barW * 0.035);
    const contentW = Math.max(20, barW - Math.max(12 * scale, barW * 0.07));

    // Upper Row: Pure Melody (higher contrast, primary size, warm gold active highlight)
    const placedMelody = drawJianpuVoiceRow({
      ctx,
      tokens: measure.tokens,
      contentLeft,
      contentW,
      rowY: melodyRowY,
      baseDigitSize: melodyBaseSize,
      scale,
      beatsPerBar,
      activeCursorTime,
      showRhythm,
      primaryInk: palette.inkPrimary,
      mutedInk: palette.inkMuted,
      activeInk: palette.accent,
      activeBg: palette.accentSoft,
      fontWeight: 600,
    });

    // Lower Row (Two-Line Piano Grand Jianpu): Bass / LH Accompaniment aligned on the same beat timeline
    if (isTwoLine) {
      const bassSource =
        measure.bassTokens && measure.bassTokens.length > 0
          ? measure.bassTokens
          : [
              {
                id: `fallback-lh-rest-${measure.barIndex}`,
                time: measure.startTime,
                endTime: measure.endTime,
                beatStart: 0,
                beatSpan: beatsPerBar,
                isRest: true,
                midi: null,
                digit: '0' as const,
                accidental: '' as const,
                octaveDots: 0,
                underlineCount: 0 as const,
                dashCount: Math.max(0, Math.min(3, Math.round(beatsPerBar) - 1)),
                dotted: false,
              },
            ];

      drawJianpuVoiceRow({
        ctx,
        tokens: bassSource,
        contentLeft,
        contentW,
        rowY: bassRowY,
        baseDigitSize: bassBaseSize,
        scale,
        beatsPerBar,
        activeCursorTime,
        showRhythm,
        primaryInk: palette.inkSecondary,
        mutedInk: palette.inkMuted,
        activeInk: bassActiveInk,
        activeBg: bassActiveBg,
        fontWeight: 500,
      });
    }

    // Above-bar chord labels anchored cleanly to the upper melody row with collision avoidance
    if (hasChords) {
      const chordEntries: { text: string; centerX: number; halfW: number; isActive: boolean }[] = [];
      ctx.font = `600 ${chordSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      for (const p of placedMelody) {
        if (!p.tk.chordLabelAbove) continue;
        const text = formatDisplayChordSymbol(p.tk.chordLabelAbove);
        const tw = ctx.measureText(text).width;
        const anchorCenter = p.left + p.glyphW * 0.5;
        chordEntries.push({
          text,
          centerX: Math.max(
            bx + tw * 0.5 + 4 * scale,
            Math.min(bx + barW - tw * 0.5 - 4 * scale, anchorCenter)
          ),
          halfW: tw * 0.5,
          isActive: p.isActive,
        });
      }
      let prevChordRight = bx + 2 * scale;
      for (const ch of chordEntries) {
        const minCenter = prevChordRight + ch.halfW + 6 * scale;
        const drawCenter = Math.max(ch.centerX, minCenter);
        if (drawCenter + ch.halfW <= bx + barW - 2 * scale || chordEntries.length === 1) {
          ctx.fillStyle = ch.isActive ? palette.accent : palette.inkPrimary;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch.text, Math.min(bx + barW - ch.halfW - 3 * scale, drawCenter), chordRowY);
          prevChordRight = drawCenter + ch.halfW;
        }
      }
    }

    // Spanning right barline at end of each bar
    const rightX = bx + barW;
    const isVeryLastBar = isFinalScoreEnd && measure.barIndex === measures.length - 1;
    ctx.strokeStyle = palette.barLine;
    ctx.lineWidth = Math.max(1.2, 1.8 * scale);
    if (isVeryLastBar) {
      ctx.beginPath();
      ctx.moveTo(rightX - 4 * scale, barLineTop);
      ctx.lineTo(rightX - 4 * scale, barLineBot);
      ctx.stroke();
      ctx.lineWidth = Math.max(2.4, 3.6 * scale);
      ctx.beginPath();
      ctx.moveTo(rightX, barLineTop);
      ctx.lineTo(rightX, barLineBot);
      ctx.stroke();
    } else if (bIdx < pageMeasures.length - 1 || !isFinalScoreEnd) {
      ctx.beginPath();
      ctx.moveTo(rightX, barLineTop);
      ctx.lineTo(rightX, barLineBot);
      ctx.stroke();
    }

    // Subtle measure number tag on first bar of page
    if (bIdx === 0) {
      ctx.font = `500 ${Math.max(8.5 * scale, melodyBaseSize * 0.36).toFixed(1)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = palette.inkMuted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`m.${measure.barNumber}`, bx + 4 * scale, y + Math.max(6 * scale, h * 0.035));
    }
  }

  ctx.restore();
}
