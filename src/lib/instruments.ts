import { InstrumentId } from '../types/visualizer';
import { Locale, getCurrentLocale } from './i18n';

export interface InstrumentMeta {
  id: InstrumentId;
  nameCn: string;
  nameEn: string;
  descCn: string;
  descEn: string;
  sampled: boolean;
  hdBadge?: boolean;
}

export const DEFAULT_INSTRUMENT_ID: InstrumentId = 'piano';

const STORAGE_KEY = 'chordvis_selected_instrument_v1';

export const INSTRUMENTS: readonly InstrumentMeta[] = [
  {
    id: 'piano',
    nameCn: '钢琴',
    nameEn: 'Piano',
    descCn: '温暖的三角钢琴 · 高清',
    descEn: 'Warm acoustic grand · HD',
    sampled: true,
    hdBadge: true,
  },
  {
    id: 'upright',
    nameCn: '立式钢琴',
    nameEn: 'Upright',
    descCn: '细腻的立式钢琴 · 高清',
    descEn: 'Intimate upright · HD',
    sampled: true,
    hdBadge: true,
  },
  {
    id: 'digital',
    nameCn: '电子钢琴',
    nameEn: 'Digital',
    descCn: '干净的舞台电钢',
    descEn: 'Clean stage piano',
    sampled: false,
  },
  {
    id: 'rhodes',
    nameCn: 'Rhodes',
    nameEn: 'Rhodes',
    descCn: '柔和的电钢音色',
    descEn: 'Mellow electric piano',
    sampled: false,
  },
  {
    id: 'guitar',
    nameCn: '吉他',
    nameEn: 'Guitar',
    descCn: '尼龙弦吉他 · 高清',
    descEn: 'Acoustic nylon · HD',
    sampled: true,
    hdBadge: true,
  },
  {
    id: 'violin',
    nameCn: '小提琴',
    nameEn: 'Violin',
    descCn: '弓弦音色 · 高清',
    descEn: 'Bowed strings · HD',
    sampled: true,
    hdBadge: true,
  },
  {
    id: 'flute',
    nameCn: '长笛',
    nameEn: 'Flute',
    descCn: '带气息感的长笛 · 高清',
    descEn: 'Breathy wind · HD',
    sampled: true,
    hdBadge: true,
  },
  {
    id: 'marimba',
    nameCn: '马林巴',
    nameEn: 'Marimba',
    descCn: '温暖木质敲击',
    descEn: 'Woody mallet',
    sampled: false,
  },
  {
    id: 'bells',
    nameCn: '钟琴',
    nameEn: 'Bells',
    descCn: '清脆钟铃音色',
    descEn: 'Crystalline chimes',
    sampled: false,
  },
  {
    id: 'strings',
    nameCn: '弦乐',
    nameEn: 'Strings',
    descCn: '丰满弦乐群奏',
    descEn: 'Swelling ensemble',
    sampled: false,
  },
  {
    id: 'pad',
    nameCn: '氛围铺底',
    nameEn: 'Pad',
    descCn: '空灵持续铺底',
    descEn: 'Airy sustained pad',
    sampled: false,
  },
  {
    id: 'pluck',
    nameCn: '拨弦合成',
    nameEn: 'Pluck',
    descCn: '明亮拨弦音色',
    descEn: 'Bright percussive',
    sampled: false,
  },
  {
    id: 'bass',
    nameCn: '贝斯',
    nameEn: 'Bass',
    descCn: '浑厚低音持续',
    descEn: 'Round low sustain',
    sampled: false,
  },
] as const;

const INSTRUMENT_MAP = new Map<InstrumentId, InstrumentMeta>(
  INSTRUMENTS.map((item) => [item.id, item])
);

export function isValidInstrumentId(value: unknown): value is InstrumentId {
  return typeof value === 'string' && INSTRUMENT_MAP.has(value as InstrumentId);
}

export function normalizeInstrumentId(value?: unknown): InstrumentId {
  return isValidInstrumentId(value) ? value : DEFAULT_INSTRUMENT_ID;
}

export function getInstrumentMeta(id?: InstrumentId): InstrumentMeta {
  return INSTRUMENT_MAP.get(normalizeInstrumentId(id)) ?? INSTRUMENTS[0];
}

export function getInstrumentName(id?: InstrumentId, locale?: Locale): string {
  const meta = getInstrumentMeta(id);
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? meta.nameCn : meta.nameEn;
}

export function getInstrumentDescription(id?: InstrumentId, locale?: Locale): string {
  const meta = getInstrumentMeta(id);
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? meta.descCn : meta.descEn;
}

export function getStoredInstrumentId(): InstrumentId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizeInstrumentId(raw);
  } catch {
    return DEFAULT_INSTRUMENT_ID;
  }
}

export function saveStoredInstrumentId(id: InstrumentId): void {
  try {
    localStorage.setItem(STORAGE_KEY, normalizeInstrumentId(id));
  } catch {
    // Ignore private-mode storage errors
  }
}

// ── HD Sample Registry & Lazy Decoder Cache ───────────────────────────────────
// MIT-licensed samples from nbrosowsky/tonejs-instruments (bundled locally under
// public/instrument-samples/ for zero CDN dependency and instant offline MP4 export).

export interface SampleSpec {
  folder: string;
  files: readonly string[];
  gain: number;
  attackSec: number;
  releaseSec: number;
  reverbWet: number;
  lowpassHz?: number;
  warmShelfDb?: number;
  stereoWidth: number;
}

const PIANO_SAMPLE_FILES = [
  'A1.mp3',
  'C2.mp3',
  'A2.mp3',
  'C3.mp3',
  'A3.mp3',
  'C4.mp3',
  'A4.mp3',
  'C5.mp3',
  'A5.mp3',
  'C6.mp3',
  'A6.mp3',
  'C7.mp3',
  'A7.mp3',
  'C8.mp3',
] as const;

export const SAMPLED_SPECS: Partial<Record<InstrumentId, SampleSpec>> = {
  piano: {
    folder: 'piano',
    files: PIANO_SAMPLE_FILES,
    gain: 0.72,
    attackSec: 0.002,
    releaseSec: 0.88,
    reverbWet: 0.25,
    stereoWidth: 0.42,
  },
  upright: {
    folder: 'piano',
    files: PIANO_SAMPLE_FILES,
    gain: 0.74,
    attackSec: 0.004,
    releaseSec: 0.62,
    reverbWet: 0.14,
    lowpassHz: 4600,
    warmShelfDb: 3.2,
    stereoWidth: 0.2,
  },
  guitar: {
    folder: 'guitar-acoustic',
    files: [
      'A2.mp3',
      'A3.mp3',
      'A4.mp3',
      'As2.mp3',
      'As3.mp3',
      'As4.mp3',
      'B2.mp3',
      'B3.mp3',
      'B4.mp3',
      'C3.mp3',
      'C4.mp3',
      'C5.mp3',
      'Cs3.mp3',
      'Cs4.mp3',
      'Cs5.mp3',
      'D2.mp3',
      'D3.mp3',
      'D4.mp3',
      'D5.mp3',
      'Ds2.mp3',
      'Ds3.mp3',
      'Ds4.mp3',
      'E2.mp3',
      'E3.mp3',
      'E4.mp3',
      'F2.mp3',
      'F3.mp3',
      'F4.mp3',
      'Fs2.mp3',
      'Fs3.mp3',
      'Fs4.mp3',
      'G2.mp3',
      'G3.mp3',
      'G4.mp3',
      'Gs2.mp3',
      'Gs3.mp3',
      'Gs4.mp3',
    ],
    gain: 0.78,
    attackSec: 0.002,
    releaseSec: 0.68,
    reverbWet: 0.18,
    stereoWidth: 0.24,
  },
  violin: {
    folder: 'violin',
    files: [
      'A3.mp3',
      'A4.mp3',
      'A5.mp3',
      'A6.mp3',
      'C4.mp3',
      'C5.mp3',
      'C6.mp3',
      'C7.mp3',
      'E4.mp3',
      'E5.mp3',
      'E6.mp3',
      'G3.mp3',
      'G4.mp3',
      'G5.mp3',
      'G6.mp3',
    ],
    gain: 0.66,
    attackSec: 0.025,
    releaseSec: 0.92,
    reverbWet: 0.28,
    stereoWidth: 0.3,
  },
  flute: {
    folder: 'flute',
    files: [
      'A4.mp3',
      'A5.mp3',
      'A6.mp3',
      'C4.mp3',
      'C5.mp3',
      'C6.mp3',
      'C7.mp3',
      'E4.mp3',
      'E5.mp3',
      'E6.mp3',
    ],
    gain: 0.62,
    attackSec: 0.018,
    releaseSec: 0.58,
    reverbWet: 0.24,
    stereoWidth: 0.22,
  },
};

export interface DecodedSampleEntry {
  midi: number;
  buffer: AudioBuffer;
}

const NOTE_LETTER_TO_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function sampleFilenameToMidi(file: string): number {
  const m = file.match(/^([A-G])(s?)(\d)\.mp3$/i);
  if (!m) return 60;
  const pc = (NOTE_LETTER_TO_PC[m[1].toUpperCase()] ?? 0) + (m[2] ? 1 : 0);
  const octave = Number(m[3]);
  return (octave + 1) * 12 + pc;
}

const folderEntriesCache = new Map<string, DecodedSampleEntry[]>();
const pendingFolderLoads = new Map<string, Promise<DecodedSampleEntry[]>>();
const loadingFolders = new Set<string>();
const loadStateListeners = new Set<() => void>();

function notifyLoadStateListeners(): void {
  loadStateListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeInstrumentLoadState(listener: () => void): () => void {
  loadStateListeners.add(listener);
  return () => {
    loadStateListeners.delete(listener);
  };
}

export function isInstrumentSampleLoading(id: InstrumentId): boolean {
  const spec = SAMPLED_SPECS[id];
  if (!spec) return false;
  return loadingFolders.has(spec.folder);
}

export function isInstrumentSampleReady(id: InstrumentId): boolean {
  const spec = SAMPLED_SPECS[id];
  if (!spec) return true;
  const cached = folderEntriesCache.get(spec.folder);
  return Boolean(cached && cached.length > 0);
}

export function getLoadedInstrumentSamples(id: InstrumentId): DecodedSampleEntry[] | null {
  const spec = SAMPLED_SPECS[id];
  if (!spec) return null;
  const cached = folderEntriesCache.get(spec.folder);
  return cached && cached.length > 0 ? cached : null;
}

export function findNearestSample(
  entries: DecodedSampleEntry[],
  targetMidi: number
): DecodedSampleEntry | null {
  if (entries.length === 0) return null;
  let best = entries[0];
  let bestDist = Math.abs(entries[0].midi - targetMidi);
  for (let i = 1; i < entries.length; i++) {
    const dist = Math.abs(entries[i].midi - targetMidi);
    if (dist < bestDist) {
      bestDist = dist;
      best = entries[i];
    }
  }
  return best;
}

let sharedDecodeCtx: BaseAudioContext | null = null;

function getDecodeContext(provided?: BaseAudioContext): BaseAudioContext | null {
  if (provided) return provided;
  if (sharedDecodeCtx) return sharedDecodeCtx;
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (AudioCtx) {
    try {
      sharedDecodeCtx = new AudioCtx();
      return sharedDecodeCtx;
    } catch {
      // Fallback to OfflineAudioContext for decoding without hardware stream
    }
  }
  if (typeof OfflineAudioContext !== 'undefined') {
    sharedDecodeCtx = new OfflineAudioContext(2, 1, 48000);
    return sharedDecodeCtx;
  }
  return null;
}

function getSampleBaseUrl(): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  return `${base}/instrument-samples`;
}

export async function preloadInstrumentSamples(
  id: InstrumentId,
  ctx?: BaseAudioContext
): Promise<DecodedSampleEntry[] | null> {
  const spec = SAMPLED_SPECS[id];
  if (!spec) return null;

  const existing = folderEntriesCache.get(spec.folder);
  if (existing && existing.length > 0) {
    return existing;
  }

  const inflight = pendingFolderLoads.get(spec.folder);
  if (inflight) {
    return inflight;
  }

  const decodeCtx = getDecodeContext(ctx);
  if (!decodeCtx) return null;

  loadingFolders.add(spec.folder);
  notifyLoadStateListeners();

  const baseUrl = `${getSampleBaseUrl()}/${spec.folder}`;
  const loadPromise = (async (): Promise<DecodedSampleEntry[]> => {
    const decodedList: DecodedSampleEntry[] = [];
    const results = await Promise.allSettled(
      spec.files.map(async (file) => {
        const res = await fetch(`${baseUrl}/${file}`);
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${file}`);
        const arrayBuf = await res.arrayBuffer();
        const audioBuf = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
        return {
          midi: sampleFilenameToMidi(file),
          buffer: audioBuf,
        };
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled') {
        decodedList.push(r.value);
      }
    }

    decodedList.sort((a, b) => a.midi - b.midi);
    if (decodedList.length > 0) {
      folderEntriesCache.set(spec.folder, decodedList);
    }
    return decodedList;
  })()
    .catch(() => [])
    .finally(() => {
      pendingFolderLoads.delete(spec.folder);
      loadingFolders.delete(spec.folder);
      notifyLoadStateListeners();
    });

  pendingFolderLoads.set(spec.folder, loadPromise);
  return loadPromise;
}
