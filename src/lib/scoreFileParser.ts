import { unzipSync } from 'fflate';
import {
  MidiControlEvent,
  MidiNote,
  MidiTempoSegment,
  MidiTrackInfo,
  ParsedMidi,
} from '../types/visualizer';
import { tl } from './i18n';
import { parseMidiFile } from './midiParser';
import { encodeParsedMidiToMidiBytes } from './midiWriter';

export type SupportedMusicFormat =
  | 'midi'
  | 'kar'
  | 'rmi'
  | 'musicxml'
  | 'mxl'
  | 'mscz'
  | 'mscx'
  | 'gp'
  | 'abc';

export interface MusicFileParseResult {
  parsedMidi: ParsedMidi;
  /** Standard SMF (.mid) bytes ready for IndexedDB storage, backups, and .mid export */
  midiBytes: Uint8Array;
  format: SupportedMusicFormat;
  formatLabel: string;
}

export const SUPPORTED_MUSIC_EXTENSIONS = [
  '.mid',
  '.midi',
  '.kar',
  '.rmi',
  '.musicxml',
  '.xml',
  '.mxl',
  '.mscz',
  '.mscx',
  '.gp',
  '.abc',
] as const;

export const SUPPORTED_MUSIC_ACCEPT = [
  ...SUPPORTED_MUSIC_EXTENSIONS,
  'audio/midi',
  'audio/x-midi',
  'application/vnd.recordare.musicxml+xml',
  'application/vnd.recordare.musicxml',
  'application/xml',
  'text/xml',
  'text/vnd.abc',
].join(',');

export const SUPPORTED_MUSIC_EXT_REGEX = /\.(mid|midi|kar|rmi|musicxml|xml|mxl|mscz|mscx|gp|abc)$/i;

export function isSupportedMusicFileName(fileName: string): boolean {
  return SUPPORTED_MUSIC_EXT_REGEX.test(fileName.trim());
}

export function stripMusicFileExtension(fileName: string): string {
  return fileName.replace(SUPPORTED_MUSIC_EXT_REGEX, '').trim();
}

export function getFormatBadgeLabel(format: SupportedMusicFormat): string {
  switch (format) {
    case 'midi':
      return 'MIDI';
    case 'kar':
      return 'KAR MIDI';
    case 'rmi':
      return 'RIFF MIDI';
    case 'musicxml':
      return 'MusicXML';
    case 'mxl':
      return 'MXL';
    case 'mscz':
      return 'MuseScore (.mscz)';
    case 'mscx':
      return 'MuseScore (.mscx)';
    case 'gp':
      return 'Guitar Pro (.gp)';
    case 'abc':
      return 'ABC Notation';
  }
}

// ---------------------------------------------------------------------------
// Shared Musical Timeline Builder (Quarter-Note Domain -> ParsedMidi)
// ---------------------------------------------------------------------------

interface ScoreRawNote {
  startQ: number;
  endQ: number;
  midi: number;
  velocity: number;
  track: number;
  channel: number;
  hand?: 'left' | 'right';
}

interface ScoreRawTempo {
  q: number;
  bpm: number;
}

interface ScoreRawSustain {
  q: number;
  value: number;
}

interface ScoreTrackMeta {
  track: number;
  name: string;
  program?: number;
  channel: number;
  preferredHand?: 'left' | 'right';
}

interface ScoreTimelineInput {
  name: string;
  timeSignature: [number, number];
  tempos: ScoreRawTempo[];
  notes: ScoreRawNote[];
  sustain: ScoreRawSustain[];
  tracks: ScoreTrackMeta[];
}

const TPQ = 480;

function buildParsedMidiFromQuarterTimeline(input: ScoreTimelineInput): ParsedMidi {
  const validNotes = input.notes.filter(
    (n) => Number.isFinite(n.startQ) && Number.isFinite(n.endQ) && n.midi >= 0 && n.midi <= 127
  );
  if (validNotes.length === 0) {
    throw new Error(
      tl('该乐谱文件中未检测到有效音符事件', 'No playable note events were found in this score file')
    );
  }

  // Shift timeline if any grace note dipped slightly below 0
  let minQ = 0;
  for (const n of validNotes) {
    if (n.startQ < minQ) minQ = n.startQ;
  }
  const shiftQ = minQ < 0 ? -minQ : 0;

  // Build sorted tempo map (quarter-note domain).
  // Keep initial tempos at q=0 anchored at 0 even when shiftQ > 0 (e.g. bar 1 starts with a grace note).
  const normalizedTempos = input.tempos
    .filter((t) => Number.isFinite(t.q) && Number.isFinite(t.bpm) && t.bpm >= 10 && t.bpm <= 600)
    .map((t) => ({ q: t.q <= 1e-6 ? 0 : Math.max(0, t.q + shiftQ), bpm: t.bpm }));
  const hasTempoAtZero = normalizedTempos.some((t) => t.q <= 1e-4);
  const rawTempos: ScoreRawTempo[] = hasTempoAtZero
    ? normalizedTempos
    : [{ q: 0, bpm: 120 }, ...normalizedTempos];
  rawTempos.sort((a, b) => a.q - b.q);

  const tempoSegs: Array<{ q: number; tick: number; startSec: number; usPerQuarter: number }> = [];
  for (const ev of rawTempos) {
    const us = Math.round(60_000_000 / Math.max(10, Math.min(480, ev.bpm)));
    const prev = tempoSegs[tempoSegs.length - 1];
    if (prev && Math.abs(prev.q - ev.q) < 1e-4) {
      prev.usPerQuarter = us;
    } else if (prev) {
      const dq = ev.q - prev.q;
      const dSec = dq * (prev.usPerQuarter / 1_000_000);
      tempoSegs.push({
        q: ev.q,
        tick: Math.round(ev.q * TPQ),
        startSec: prev.startSec + dSec,
        usPerQuarter: us,
      });
    } else {
      tempoSegs.push({
        q: 0,
        tick: 0,
        startSec: 0,
        usPerQuarter: us,
      });
    }
  }

  const qToSeconds = (q: number): number => {
    const clampedQ = Math.max(0, q);
    let low = 0;
    let high = tempoSegs.length - 1;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (tempoSegs[mid].q <= clampedQ + 1e-7) {
        idx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const seg = tempoSegs[idx];
    return seg.startSec + Math.max(0, clampedQ - seg.q) * (seg.usPerQuarter / 1_000_000);
  };

  // Track metadata lookup & pitch heuristics for notes without explicit hand
  const trackMetaMap = new Map<number, ScoreTrackMeta>();
  for (const tm of input.tracks) {
    trackMetaMap.set(tm.track, tm);
  }
  const melodicNotes = validNotes.filter((n) => n.channel !== 9);
  const chosenNotes = melodicNotes.length > 0 ? melodicNotes : validNotes;

  const trackPitches = new Map<number, number[]>();
  for (const n of chosenNotes) {
    const arr = trackPitches.get(n.track) ?? [];
    arr.push(n.midi);
    trackPitches.set(n.track, arr);
  }
  const trackAvg = new Map<number, number>();
  trackPitches.forEach((arr, tr) => {
    trackAvg.set(tr, arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length));
  });
  const distinctTracks = Array.from(trackAvg.keys());

  const notes: MidiNote[] = chosenNotes
    .map((raw, idx) => {
      const startSec = qToSeconds(raw.startQ + shiftQ);
      const endSec = qToSeconds(Math.max(raw.startQ + 0.03, raw.endQ) + shiftQ);
      const duration = Math.max(0.05, endSec - startSec);
      const meta = trackMetaMap.get(raw.track);

      let hand: 'left' | 'right';
      if (raw.hand) {
        hand = raw.hand;
      } else if (meta?.preferredHand) {
        hand = meta.preferredHand;
      } else if (distinctTracks.length === 2) {
        const sorted = [...distinctTracks].sort((a, b) => (trackAvg.get(a) ?? 60) - (trackAvg.get(b) ?? 60));
        hand = raw.track === sorted[0] ? 'left' : 'right';
      } else if (distinctTracks.length > 2) {
        hand = (trackAvg.get(raw.track) ?? raw.midi) < 58 ? 'left' : 'right';
      } else {
        hand = raw.midi >= 60 ? 'right' : 'left';
      }

      return {
        id: idx,
        midi: Math.max(21, Math.min(108, Math.round(raw.midi))),
        time: startSec,
        duration,
        velocity: Math.max(0.12, Math.min(1, raw.velocity)),
        track: raw.track,
        channel: raw.channel,
        hand,
      };
    })
    .sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Re-index ids after sort
  for (let i = 0; i < notes.length; i++) {
    notes[i].id = i;
  }

  const sustainEvents: MidiControlEvent[] = input.sustain
    .filter((s) => Number.isFinite(s.q))
    .map((s) => ({
      time: qToSeconds(s.q + shiftQ),
      type: 'sustain' as const,
      value: Math.max(0, Math.min(1, s.value)),
    }))
    .sort((a, b) => a.time - b.time);

  let maxEnd = 0;
  let minNote = 108;
  let maxNote = 21;
  for (const n of notes) {
    if (n.time + n.duration > maxEnd) maxEnd = n.time + n.duration;
    if (n.midi < minNote) minNote = n.midi;
    if (n.midi > maxNote) maxNote = n.midi;
  }

  const trackAgg = new Map<
    number,
    { count: number; pitchSum: number; leftCount: number; rightCount: number; channel: number }
  >();
  for (const n of notes) {
    let agg = trackAgg.get(n.track);
    if (!agg) {
      agg = { count: 0, pitchSum: 0, leftCount: 0, rightCount: 0, channel: n.channel };
      trackAgg.set(n.track, agg);
    }
    agg.count++;
    agg.pitchSum += n.midi;
    if (n.hand === 'left') agg.leftCount++;
    else agg.rightCount++;
  }

  const trackInfos: MidiTrackInfo[] = Array.from(trackAgg.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([trackIdx, agg], orderIdx) => {
      const meta = trackMetaMap.get(trackIdx);
      return {
        track: trackIdx,
        name: meta?.name || `Track ${orderIdx + 1}`,
        program: meta?.program,
        channel: agg.channel,
        noteCount: agg.count,
        avgPitch: Math.round(agg.pitchSum / Math.max(1, agg.count)),
        defaultHand: meta?.preferredHand ?? (agg.leftCount > agg.rightCount ? 'left' : 'right'),
      };
    });

  const tempoMap: MidiTempoSegment[] = tempoSegs.map((seg) => ({
    tick: seg.tick,
    startSec: seg.startSec,
    usPerQuarter: seg.usPerQuarter,
  }));

  const initialBpm = Math.round(60_000_000 / tempoSegs[0].usPerQuarter);

  return {
    name: input.name || 'Untitled Score',
    duration: Math.max(1, maxEnd),
    bpm: initialBpm,
    timeSignature: input.timeSignature,
    notes,
    sustainEvents,
    tracks: Math.max(1, trackInfos.length),
    minNote,
    maxNote,
    ticksPerQuarter: TPQ,
    tempoMap,
    trackInfos,
  };
}

// ---------------------------------------------------------------------------
// XML DOM Utilities (namespace-safe, works with browser DOMParser)
// ---------------------------------------------------------------------------

function parseXmlDocument(xmlText: string): Document {
  const cleaned = xmlText.replace(/^\uFEFF/, '').trim();
  if (typeof DOMParser === 'undefined') {
    throw new Error(tl('当前环境不支持 XML 解析', 'XML DOMParser is not available in this environment'));
  }
  const doc = new DOMParser().parseFromString(cleaned, 'application/xml');
  const parserErr = doc.getElementsByTagName('parsererror')[0];
  if (parserErr) {
    throw new Error(tl('XML 乐谱格式解析失败，文件可能已损坏', 'Invalid XML score structure'));
  }
  return doc;
}

function directChildren(parent: Element, localName?: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const el = parent.children[i];
    if (!localName || el.localName === localName) {
      out.push(el);
    }
  }
  return out;
}

function firstChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    const el = parent.children[i];
    if (el.localName === localName) return el;
  }
  return null;
}

function childText(parent: Element, localName: string): string {
  const el = firstChild(parent, localName);
  return el?.textContent?.trim() ?? '';
}

function allDescendants(parent: Element | Document, localName: string): Element[] {
  const nodes = parent.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].localName === localName) out.push(nodes[i]);
  }
  return out;
}

function dynamicNameToVelocity(dyn: string): number {
  switch (dyn.toLowerCase()) {
    case 'pppp':
      return 0.16;
    case 'ppp':
      return 0.24;
    case 'pp':
      return 0.34;
    case 'p':
      return 0.46;
    case 'mp':
      return 0.58;
    case 'mf':
      return 0.7;
    case 'f':
      return 0.82;
    case 'ff':
      return 0.91;
    case 'fff':
      return 0.97;
    case 'ffff':
      return 1.0;
    case 'sfz':
    case 'sf':
    case 'fp':
      return 0.88;
    default:
      return 0.72;
  }
}

const STEP_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

// ---------------------------------------------------------------------------
// 1. RIFF MIDI (.rmi) Extractor
// ---------------------------------------------------------------------------

function extractRiffMidiBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 20) {
    throw new Error(tl('无效的 RIFF MIDI (.rmi) 文件', 'Invalid RIFF MIDI (.rmi) file'));
  }
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const form = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (tag !== 'RIFF' || form !== 'RMID') {
    throw new Error(tl('缺少 RIFF/RMID 文件头', 'Missing RIFF/RMID header'));
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize =
      bytes[offset + 4] |
      (bytes[offset + 5] << 8) |
      (bytes[offset + 6] << 16) |
      ((bytes[offset + 7] << 24) >>> 0);
    const dataStart = offset + 8;
    if (chunkId === 'data' && dataStart + 4 <= bytes.length) {
      const end = Math.min(bytes.length, dataStart + chunkSize);
      return bytes.slice(dataStart, end);
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  throw new Error(tl('RIFF MIDI 文件中未找到 MIDI 数据块', 'No embedded MIDI data chunk found in .rmi file'));
}

// ---------------------------------------------------------------------------
// 2. MusicXML (.musicxml / .xml) & MXL (.mxl) Parser
// ---------------------------------------------------------------------------

const MUSICXML_TYPE_QUARTERS: Record<string, number> = {
  maxima: 32,
  long: 16,
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
  '128th': 0.03125,
  '256th': 0.015625,
};

function parseMusicXmlPerMinute(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '.').trim();
  // Support ranges like "60-66" or "60–66" (take midpoint)
  const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[-–—~]\s*(\d+(?:\.\d+)?)/);
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1]);
    const b = parseFloat(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
      return (a + b) / 2;
    }
  }
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const val = parseFloat(numMatch[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function parseMusicXmlMetronomeBpm(metro: Element): number | null {
  const perMinEl = firstChild(metro, 'per-minute');
  if (!perMinEl) return null; // metric modulation (e.g. quarter = dotted-quarter) without numeric BPM
  const perMin = parseMusicXmlPerMinute(perMinEl.textContent || '');
  if (!perMin || perMin < 10) return null;
  const beatUnit = childText(metro, 'beat-unit').toLowerCase();
  const unitMult = MUSICXML_TYPE_QUARTERS[beatUnit] ?? 1;
  const dotCount = directChildren(metro, 'beat-unit-dot').length;
  const dotMult = dotCount === 1 ? 1.5 : dotCount === 2 ? 1.75 : dotCount >= 3 ? 1.875 : 1;
  return perMin * unitMult * dotMult;
}

const TEMPO_WORDS_BPM: Array<[RegExp, number]> = [
  [/\blarghissimo\b/i, 24],
  [/\bgrave\b/i, 36],
  [/\blarghetto\b/i, 58],
  [/\blargo\b|广板/i, 46],
  [/\blento\b|慢板/i, 52],
  [/\badagietto\b/i, 72],
  [/\badagio\b|柔板/i, 64],
  [/\bandantino\b|小行板/i, 88],
  [/\bandante\b|行板/i, 80],
  [/\bmarcia\s+moderato\b/i, 84],
  [/\ballegro\s+moderato\b/i, 118],
  [/\bmoderato\b|中板/i, 104],
  [/\ballegretto\b|小快板/i, 112],
  [/\ballegro\b|快板/i, 132],
  [/\bvivacissimo\b/i, 168],
  [/\bvivace\b|活板/i, 156],
  [/\bprestissimo\b|最急板/i, 200],
  [/\bpresto\b|急板/i, 176],
  [/^(?:very\s+)?slow(?:ly)?$/i, 64],
];

function parseMusicXmlTempoWords(raw: string): number | null {
  const text = raw.trim();
  if (!text || text.length > 64) return null;

  // Explicit metronome expressions inside <words>: "♩ = 68", "♩. = 60", "𝅗𝅥 = 54", "♪ = 120", "q = 72", "BPM 68"
  const symMatch = text.match(
    /([♩♪𝅝𝅗𝅥𝅘𝅥𝅘𝅥𝅮𝅘𝅥𝅯]|(?:dotted\s+)?(?:whole|half|quarter|eighth|16th)|(?:^|\b)(?:q|bpm|mm))(\.)?\s*(?:=|:|\s)\s*(?:ca\.?\s*)?(\d+(?:\.\d+)?)(?:\s*[-–—]\s*(\d+(?:\.\d+)?))?/i
  );
  if (symMatch) {
    const unitToken = symMatch[1].trim().toLowerCase();
    const hasDot = Boolean(symMatch[2]) || unitToken.startsWith('dotted');
    const v1 = parseFloat(symMatch[3]);
    const v2 = symMatch[4] ? parseFloat(symMatch[4]) : v1;
    const rate = Number.isFinite(v1) && Number.isFinite(v2) ? (v1 + v2) / 2 : v1;
    if (Number.isFinite(rate) && rate >= 15 && rate <= 400) {
      let mult = 1;
      if (unitToken === '𝅝' || unitToken.includes('whole')) mult = 4;
      else if (unitToken === '𝅗𝅥' || unitToken.includes('half')) mult = 2;
      else if (unitToken === '♪' || unitToken === '𝅘𝅥𝅮' || unitToken.includes('eighth')) mult = 0.5;
      else if (unitToken === '𝅘𝅥𝅯' || unitToken.includes('16th')) mult = 0.25;
      return rate * mult * (hasDot ? 1.5 : 1);
    }
  }

  for (const [re, bpm] of TEMPO_WORDS_BPM) {
    if (re.test(text)) return bpm;
  }
  return null;
}

function resolveMusicXmlNoteDurationQ(
  noteEl: Element,
  divisions: number,
  fallbackMeasureQ: number
): number {
  const durRaw = parseFloat(childText(noteEl, 'duration'));
  if (Number.isFinite(durRaw) && durRaw > 0 && divisions > 0) {
    return durRaw / divisions;
  }
  const restEl = firstChild(noteEl, 'rest');
  if (restEl && restEl.getAttribute('measure') === 'yes') {
    return fallbackMeasureQ;
  }
  const typeText = childText(noteEl, 'type').toLowerCase();
  const baseQ = MUSICXML_TYPE_QUARTERS[typeText];
  if (!baseQ) return 0;
  const dotCount = directChildren(noteEl, 'dot').length;
  const dotMult = dotCount === 1 ? 1.5 : dotCount === 2 ? 1.75 : dotCount >= 3 ? 1.875 : 1;
  let tupletMult = 1;
  const tmEl = firstChild(noteEl, 'time-modification');
  if (tmEl) {
    const actual = parseFloat(childText(tmEl, 'actual-notes'));
    const normal = parseFloat(childText(tmEl, 'normal-notes'));
    if (Number.isFinite(actual) && Number.isFinite(normal) && actual > 0 && normal > 0) {
      tupletMult = normal / actual;
    }
  }
  return baseQ * dotMult * tupletMult;
}

function expandMusicXmlMeasureOrderFromParts(
  partEntries: Array<{ id: string; measures: Element[] }>
): number[] {
  const maxMeasures = partEntries.reduce((m, p) => Math.max(m, p.measures.length), 0);
  if (maxMeasures === 0) return [];

  const getBarlinesAt = (idx: number): Element[] => {
    const out: Element[] = [];
    for (const p of partEntries) {
      const m = p.measures[idx];
      if (!m) continue;
      for (const bl of directChildren(m, 'barline')) out.push(bl);
    }
    return out;
  };

  const indices: number[] = [];
  let repeatStartIdx = 0;
  let repeatCountForStart = 0;
  let i = 0;
  const maxSteps = Math.max(maxMeasures * 3, 256);
  let steps = 0;

  while (i < maxMeasures && steps < maxSteps) {
    steps++;
    const barlines = getBarlinesAt(i);

    let hasForwardRepeat = false;
    let hasBackwardRepeat = false;
    let isFirstEnding = false;

    for (const bl of barlines) {
      const rep = firstChild(bl, 'repeat');
      if (rep) {
        const dir = rep.getAttribute('direction');
        if (dir === 'forward') hasForwardRepeat = true;
        if (dir === 'backward') hasBackwardRepeat = true;
      }
      const ending = firstChild(bl, 'ending');
      if (ending) {
        const num = (ending.getAttribute('number') || '').trim();
        if (num === '1' && ending.getAttribute('type') === 'start') {
          isFirstEnding = true;
        }
      }
    }

    if (hasForwardRepeat && i !== repeatStartIdx) {
      repeatStartIdx = i;
      repeatCountForStart = 0;
    }

    // Skip 1st ending on the 2nd pass
    if (isFirstEnding && repeatCountForStart > 0) {
      let skipIdx = i;
      while (skipIdx < maxMeasures) {
        const skipBars = getBarlinesAt(skipIdx);
        const endsFirst = skipBars.some((bl) => {
          const end = firstChild(bl, 'ending');
          return end && (end.getAttribute('type') === 'stop' || end.getAttribute('type') === 'discontinue');
        });
        skipIdx++;
        if (endsFirst) break;
      }
      i = skipIdx;
      continue;
    }

    indices.push(i);

    if (hasBackwardRepeat && repeatCountForStart < 1) {
      repeatCountForStart++;
      i = repeatStartIdx;
      continue;
    }

    i++;
  }

  return indices;
}

function parseMusicXmlText(xmlText: string, fallbackName: string): ParsedMidi {
  const doc = parseXmlDocument(xmlText);
  const root = doc.documentElement;
  if (!root || (root.localName !== 'score-partwise' && root.localName !== 'score-timewise')) {
    throw new Error(
      tl(
        '该 XML 文件不是标准的 MusicXML 乐谱（缺少 score-partwise / score-timewise 根节点）',
        'This XML file is not a valid MusicXML score'
      )
    );
  }

  // Extract title
  const workEl = firstChild(root, 'work');
  const workTitle = workEl ? childText(workEl, 'work-title') : '';
  const movementTitle = childText(root, 'movement-title');
  const title = workTitle || movementTitle || fallbackName;

  // Parse part-list metadata
  interface PartMetaInfo {
    id: string;
    name: string;
    channel: number;
    program?: number;
  }
  const partMetaMap = new Map<string, PartMetaInfo>();
  const partList = firstChild(root, 'part-list');
  let autoCh = 0;
  if (partList) {
    for (const sp of directChildren(partList, 'score-part')) {
      const id = sp.getAttribute('id') || `P${partMetaMap.size + 1}`;
      const name = childText(sp, 'part-name') || id;
      const midiInst = firstChild(sp, 'midi-instrument');
      let ch = autoCh++;
      if (ch === 9) ch = autoCh++;
      ch = ch % 16;
      let program: number | undefined;
      if (midiInst) {
        const chStr = childText(midiInst, 'midi-channel');
        if (chStr) {
          const parsedCh = parseInt(chStr, 10);
          if (Number.isFinite(parsedCh) && parsedCh >= 1 && parsedCh <= 16) {
            ch = parsedCh - 1;
          }
        }
        const progStr = childText(midiInst, 'midi-program');
        if (progStr) {
          const parsedProg = parseInt(progStr, 10);
          if (Number.isFinite(parsedProg) && parsedProg >= 1 && parsedProg <= 128) {
            program = parsedProg - 1;
          }
        }
      }
      partMetaMap.set(id, { id, name, channel: ch, program });
    }
  }

  // Normalize score-timewise vs score-partwise into per-part measure arrays
  const partEntries: Array<{ id: string; measures: Element[] }> = [];
  if (root.localName === 'score-partwise') {
    for (const partEl of directChildren(root, 'part')) {
      const id = partEl.getAttribute('id') || `P${partEntries.length + 1}`;
      partEntries.push({ id, measures: directChildren(partEl, 'measure') });
    }
  } else {
    // score-timewise: <measure><part id="...">...</part></measure>
    const byPart = new Map<string, Element[]>();
    for (const mEl of directChildren(root, 'measure')) {
      for (const pEl of directChildren(mEl, 'part')) {
        const id = pEl.getAttribute('id') || 'P1';
        const list = byPart.get(id) ?? [];
        list.push(pEl);
        byPart.set(id, list);
      }
    }
    byPart.forEach((measures, id) => partEntries.push({ id, measures }));
  }

  if (partEntries.length === 0) {
    throw new Error(tl('MusicXML 中未找到任何声部数据', 'No parts found in MusicXML file'));
  }

  // Pass 1: Linear pre-scan in score order to compute repeat-safe per-measure attributes
  // (divisions, time signature, transpose, clefs) and canonical shared measure durations across all parts.
  const maxMeasures = partEntries.reduce((m, p) => Math.max(m, p.measures.length), 0);
  interface MeasureInitState {
    divisions: number;
    timeNum: number;
    timeDen: number;
    transpose: number;
    clefs: Map<number, string>;
  }
  const partMeasureInit: MeasureInitState[][] = [];
  const sharedTimeNum: number[] = new Array(maxMeasures).fill(4);
  const sharedTimeDen: number[] = new Array(maxMeasures).fill(4);
  const sharedTimeSet: boolean[] = new Array(maxMeasures).fill(false);
  const sharedImplicit: boolean[] = new Array(maxMeasures).fill(false);
  const maxMeasureContentQ: number[] = new Array(maxMeasures).fill(0);
  let globalTimeSig: [number, number] = [4, 4];
  let hasSetGlobalTimeSig = false;

  for (let pIdx = 0; pIdx < partEntries.length; pIdx++) {
    const entry = partEntries[pIdx];
    let curDiv = 1;
    let curTimeNum = 4;
    let curTimeDen = 4;
    let curTranspose = 0;
    const curClefs = new Map<number, string>();
    const states: MeasureInitState[] = [];

    for (let mIdx = 0; mIdx < entry.measures.length; mIdx++) {
      const mEl = entry.measures[mIdx];
      if (mEl.getAttribute('implicit') === 'yes') {
        sharedImplicit[mIdx] = true;
      }

      // Inherit shared time signature from Part 1 if this part omits <time>
      if (pIdx > 0 && sharedTimeSet[mIdx]) {
        curTimeNum = sharedTimeNum[mIdx];
        curTimeDen = sharedTimeDen[mIdx];
      }

      states.push({
        divisions: curDiv,
        timeNum: curTimeNum,
        timeDen: curTimeDen,
        transpose: curTranspose,
        clefs: new Map(curClefs),
      });

      let scanCursorQ = 0;
      let scanMaxQ = 0;
      const expectedMeasureQ = () => curTimeNum * (4 / curTimeDen);

      for (const child of directChildren(mEl)) {
        const tag = child.localName;
        if (tag === 'attributes') {
          const divVal = parseFloat(childText(child, 'divisions'));
          if (Number.isFinite(divVal) && divVal > 0) curDiv = divVal;

          const timeEl = firstChild(child, 'time');
          if (timeEl) {
            const beats = parseInt(childText(timeEl, 'beats'), 10);
            const beatType = parseInt(childText(timeEl, 'beat-type'), 10);
            if (beats > 0 && beatType > 0) {
              curTimeNum = beats;
              curTimeDen = beatType;
              if (!hasSetGlobalTimeSig) {
                globalTimeSig = [beats, beatType];
                hasSetGlobalTimeSig = true;
              }
            }
          }

          const transposeEl = firstChild(child, 'transpose');
          if (transposeEl) {
            const chrom = parseInt(childText(transposeEl, 'chromatic'), 10) || 0;
            const octChange = parseInt(childText(transposeEl, 'octave-change'), 10) || 0;
            curTranspose = chrom + octChange * 12;
          }

          for (const clefEl of directChildren(child, 'clef')) {
            const stNum = parseInt(clefEl.getAttribute('number') || '1', 10) || 1;
            const sign = childText(clefEl, 'sign');
            if (sign) curClefs.set(stNum, sign);
          }
        } else if (tag === 'backup') {
          const dur = parseFloat(childText(child, 'duration')) || 0;
          scanCursorQ = Math.max(0, scanCursorQ - dur / curDiv);
        } else if (tag === 'forward') {
          const dur = parseFloat(childText(child, 'duration')) || 0;
          scanCursorQ += dur / curDiv;
          if (scanCursorQ > scanMaxQ) scanMaxQ = scanCursorQ;
        } else if (tag === 'note') {
          const isGrace = Boolean(firstChild(child, 'grace'));
          const isChord = Boolean(firstChild(child, 'chord'));
          if (!isGrace && !isChord) {
            const durQ = resolveMusicXmlNoteDurationQ(child, curDiv, expectedMeasureQ());
            scanCursorQ += durQ;
            if (scanCursorQ > scanMaxQ) scanMaxQ = scanCursorQ;
          }
        }
      }

      if (!sharedTimeSet[mIdx] || pIdx === 0) {
        sharedTimeNum[mIdx] = curTimeNum;
        sharedTimeDen[mIdx] = curTimeDen;
        sharedTimeSet[mIdx] = true;
      }
      if (scanMaxQ > maxMeasureContentQ[mIdx]) {
        maxMeasureContentQ[mIdx] = scanMaxQ;
      }
    }

    partMeasureInit.push(states);
  }

  // Canonical shared measure durations (prevents sparse measures from collapsing and keeps all parts in lockstep)
  const canonicalMeasureQ: number[] = new Array(maxMeasures).fill(4);
  for (let mIdx = 0; mIdx < maxMeasures; mIdx++) {
    const expectedQ = sharedTimeNum[mIdx] * (4 / sharedTimeDen[mIdx]);
    const contentQ = maxMeasureContentQ[mIdx];
    const isAnacrusisOrFinal =
      sharedImplicit[mIdx] ||
      ((mIdx === 0 || mIdx === maxMeasures - 1) && contentQ > 1e-3 && contentQ < expectedQ - 1e-3);
    canonicalMeasureQ[mIdx] = isAnacrusisOrFinal
      ? contentQ
      : Math.max(expectedQ, contentQ);
  }

  // Unified score-level repeat expansion across all parts
  const measureOrder = expandMusicXmlMeasureOrderFromParts(partEntries);

  const allNotes: ScoreRawNote[] = [];
  const allTempos: ScoreRawTempo[] = [];
  const allSustain: ScoreRawSustain[] = [];
  const trackMetaMap = new Map<number, ScoreTrackMeta>();
  let nextTrackId = 0;

  for (let pIdx = 0; pIdx < partEntries.length; pIdx++) {
    const entry = partEntries[pIdx];
    const pMeta = partMetaMap.get(entry.id) ?? {
      id: entry.id,
      name: `Part ${pIdx + 1}`,
      channel: pIdx === 9 ? 10 : pIdx % 16,
      program: 0,
    };

    // Detect if this part uses multiple staves (e.g. piano grand staff 1 & 2)
    const staffSet = new Set<number>();
    for (const mEl of entry.measures) {
      for (const attr of directChildren(mEl, 'attributes')) {
        const stCount = parseInt(childText(attr, 'staves'), 10);
        if (stCount >= 2) {
          for (let s = 1; s <= stCount; s++) staffSet.add(s);
        }
      }
      for (const nEl of directChildren(mEl, 'note')) {
        const st = parseInt(childText(nEl, 'staff'), 10);
        if (Number.isFinite(st) && st >= 1) staffSet.add(st);
      }
    }
    const isMultiStaff = staffSet.size >= 2;
    const staffTrackIds = new Map<number, number>();
    const getTrackIdForStaff = (staffNum: number, clefSign?: string): number => {
      const key = isMultiStaff ? staffNum : 1;
      const existing = staffTrackIds.get(key);
      if (existing !== undefined) return existing;
      const id = nextTrackId++;
      staffTrackIds.set(key, id);
      const preferredHand: 'left' | 'right' | undefined = isMultiStaff
        ? staffNum >= 2
          ? 'left'
          : 'right'
        : clefSign === 'F'
        ? 'left'
        : clefSign === 'G'
        ? 'right'
        : undefined;
      const suffix = isMultiStaff
        ? staffNum === 1
          ? ' (RH)'
          : staffNum === 2
          ? ' (LH)'
          : ` (Staff ${staffNum})`
        : '';
      trackMetaMap.set(id, {
        track: id,
        name: `${pMeta.name}${suffix}`,
        program: pMeta.program,
        channel: pMeta.channel,
        preferredHand,
      });
      return id;
    };

    let currentVelocity = 0.74;
    let measureStartQ = 0;
    const openTies = new Map<string, ScoreRawNote>();

    for (const mIdx of measureOrder) {
      const measureLenQ = canonicalMeasureQ[mIdx] ?? 4;
      const mEl = entry.measures[mIdx];
      if (!mEl) {
        measureStartQ += measureLenQ;
        continue;
      }

      // Restore repeat-safe linear state at the start of this measure
      const init = partMeasureInit[pIdx]?.[mIdx];
      let divisions = init?.divisions ?? 1;
      let transposeSemitones = init?.transpose ?? 0;
      const staffClefs = new Map<number, string>(init?.clefs ?? []);

      let cursorQ = 0;
      let prevNoteStartQ = 0;

      for (const child of directChildren(mEl)) {
        const tag = child.localName;

        if (tag === 'attributes') {
          const divVal = parseFloat(childText(child, 'divisions'));
          if (Number.isFinite(divVal) && divVal > 0) divisions = divVal;

          const transposeEl = firstChild(child, 'transpose');
          if (transposeEl) {
            const chrom = parseInt(childText(transposeEl, 'chromatic'), 10) || 0;
            const octChange = parseInt(childText(transposeEl, 'octave-change'), 10) || 0;
            transposeSemitones = chrom + octChange * 12;
          }

          for (const clefEl of directChildren(child, 'clef')) {
            const stNum = parseInt(clefEl.getAttribute('number') || '1', 10) || 1;
            const sign = childText(clefEl, 'sign');
            if (sign) staffClefs.set(stNum, sign);
          }
        } else if (tag === 'sound') {
          const tempoAttr = parseFloat(child.getAttribute('tempo') || '');
          if (Number.isFinite(tempoAttr) && tempoAttr >= 10 && tempoAttr <= 600) {
            allTempos.push({ q: measureStartQ + cursorQ, bpm: tempoAttr });
          }
          const dynAttr = parseFloat(child.getAttribute('dynamics') || '');
          if (Number.isFinite(dynAttr) && dynAttr > 0) {
            currentVelocity = Math.max(0.18, Math.min(1, (dynAttr / 100) * 0.72));
          }
        } else if (tag === 'direction') {
          const offsetDiv = parseFloat(childText(child, 'offset')) || 0;
          const dirQ = Math.max(0, measureStartQ + cursorQ + offsetDiv / divisions);

          // Check ALL <sound> children inside <direction> (not just the first)
          let directionHasExplicitTempo = false;
          for (const soundEl of directChildren(child, 'sound')) {
            const tempoAttr = parseFloat(soundEl.getAttribute('tempo') || '');
            if (Number.isFinite(tempoAttr) && tempoAttr >= 10 && tempoAttr <= 600) {
              allTempos.push({ q: dirQ, bpm: tempoAttr });
              directionHasExplicitTempo = true;
            }
            const dynAttr = parseFloat(soundEl.getAttribute('dynamics') || '');
            if (Number.isFinite(dynAttr) && dynAttr > 0) {
              currentVelocity = Math.max(0.18, Math.min(1, (dynAttr / 100) * 0.72));
            }
          }

          let wordsTempoCandidate: number | null = null;
          for (const dt of directChildren(child, 'direction-type')) {
            const metro = firstChild(dt, 'metronome');
            if (metro && !directionHasExplicitTempo) {
              const bpm = parseMusicXmlMetronomeBpm(metro);
              if (bpm && bpm >= 10 && bpm <= 600) {
                allTempos.push({ q: dirQ, bpm });
                directionHasExplicitTempo = true;
              }
            }
            if (!directionHasExplicitTempo && wordsTempoCandidate === null) {
              for (const wEl of directChildren(dt, 'words')) {
                const candidate = parseMusicXmlTempoWords(wEl.textContent || '');
                if (candidate && candidate >= 10 && candidate <= 600) {
                  wordsTempoCandidate = candidate;
                  break;
                }
              }
            }
            const dynEl = firstChild(dt, 'dynamics');
            if (dynEl && dynEl.children.length > 0) {
              currentVelocity = dynamicNameToVelocity(dynEl.children[0].localName);
            }
            const pedalEl = firstChild(dt, 'pedal');
            if (pedalEl) {
              const pType = pedalEl.getAttribute('type') || '';
              if (pType === 'start') {
                allSustain.push({ q: dirQ, value: 1 });
              } else if (pType === 'stop') {
                allSustain.push({ q: dirQ, value: 0 });
              } else if (pType === 'change') {
                allSustain.push({ q: Math.max(0, dirQ - 0.02), value: 0 });
                allSustain.push({ q: dirQ, value: 1 });
              }
            }
          }

          if (!directionHasExplicitTempo && wordsTempoCandidate !== null) {
            allTempos.push({ q: dirQ, bpm: wordsTempoCandidate });
          }
        } else if (tag === 'backup') {
          const dur = parseFloat(childText(child, 'duration')) || 0;
          cursorQ = Math.max(0, cursorQ - dur / divisions);
        } else if (tag === 'forward') {
          const dur = parseFloat(childText(child, 'duration')) || 0;
          cursorQ += dur / divisions;
        } else if (tag === 'note') {
          const isGrace = Boolean(firstChild(child, 'grace'));
          const isChord = Boolean(firstChild(child, 'chord'));
          const isRest = Boolean(firstChild(child, 'rest'));
          const durQ = isGrace
            ? 0.14
            : resolveMusicXmlNoteDurationQ(child, divisions, measureLenQ);

          const noteStartOffsetQ = isChord ? prevNoteStartQ : cursorQ;
          if (!isChord && !isGrace) {
            prevNoteStartQ = cursorQ;
            cursorQ += durQ;
          }

          if (isRest) continue;

          const pitchEl = firstChild(child, 'pitch');
          if (!pitchEl) continue; // unpitched percussion

          const step = childText(pitchEl, 'step').toUpperCase();
          const octave = parseInt(childText(pitchEl, 'octave'), 10);
          const alter = parseFloat(childText(pitchEl, 'alter')) || 0;
          if (!(step in STEP_SEMITONE) || !Number.isFinite(octave)) continue;

          const midi = Math.round((octave + 1) * 12 + STEP_SEMITONE[step] + alter + transposeSemitones);
          const staffNum = parseInt(childText(child, 'staff'), 10) || 1;
          const voiceStr = childText(child, 'voice') || '1';
          const clefSign = staffClefs.get(staffNum);
          const trackId = getTrackIdForStaff(staffNum, clefSign);

          let hand: 'left' | 'right' | undefined;
          if (isMultiStaff) {
            hand = staffNum >= 2 ? 'left' : 'right';
          } else if (clefSign === 'F') {
            hand = 'left';
          } else if (clefSign === 'G') {
            hand = 'right';
          }

          const startQ = measureStartQ + noteStartOffsetQ - (isGrace ? 0.14 : 0);
          const endQ = startQ + Math.max(0.05, durQ);

          // Check ties (<tie type="start|stop"/>)
          const tieEls = directChildren(child, 'tie');
          const hasTieStart = tieEls.some((t) => t.getAttribute('type') === 'start');
          const hasTieStop = tieEls.some((t) => t.getAttribute('type') === 'stop');
          const tieKey = `${staffNum}_${voiceStr}_${midi}`;
          const fallbackTieKey = `${staffNum}_${midi}`;

          if (hasTieStop) {
            const open = openTies.get(tieKey) ?? openTies.get(fallbackTieKey);
            if (open) {
              open.endQ = Math.max(open.endQ, endQ);
              if (!hasTieStart) {
                openTies.delete(tieKey);
                openTies.delete(fallbackTieKey);
              }
              continue;
            }
          }

          const dynAttr = parseFloat(child.getAttribute('dynamics') || '');
          const vel =
            Number.isFinite(dynAttr) && dynAttr > 0
              ? Math.max(0.18, Math.min(1, (dynAttr / 100) * 0.72))
              : currentVelocity;

          const noteObj: ScoreRawNote = {
            startQ,
            endQ,
            midi,
            velocity: vel,
            track: trackId,
            channel: pMeta.channel,
            hand,
          };
          allNotes.push(noteObj);

          if (hasTieStart) {
            openTies.set(tieKey, noteObj);
            openTies.set(fallbackTieKey, noteObj);
          }
        }
      }

      measureStartQ += measureLenQ;
    }
  }

  return buildParsedMidiFromQuarterTimeline({
    name: title,
    timeSignature: globalTimeSig,
    tempos: allTempos,
    notes: allNotes,
    sustain: allSustain,
    tracks: Array.from(trackMetaMap.values()),
  });
}

// ---------------------------------------------------------------------------
// 3. MuseScore Native (.mscx / .mscz) Parser
// ---------------------------------------------------------------------------

const MSCX_DURATION_Q: Record<string, number> = {
  '128th': 1 / 32,
  '64th': 1 / 16,
  '32nd': 1 / 8,
  '16th': 0.25,
  eighth: 0.5,
  quarter: 1,
  half: 2,
  whole: 4,
  breve: 8,
  long: 16,
};

function parseFractionToQuarters(frac: string): number | null {
  const m = frac.trim().match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  const den = parseInt(m[2], 10);
  if (!den) return null;
  return (num / den) * 4;
}

function parseMuseScoreXmlText(xmlText: string, fallbackName: string): ParsedMidi {
  const doc = parseXmlDocument(xmlText);
  const root = doc.documentElement;
  if (!root || root.localName !== 'museScore') {
    throw new Error(
      tl('该文件不是有效的 MuseScore (.mscx/.mscz) 乐谱', 'Invalid MuseScore (.mscx/.mscz) XML structure')
    );
  }

  const scoreEl = firstChild(root, 'Score') ?? root;

  // Title from metaTag workTitle or VBox/Text
  let title = '';
  for (const mt of directChildren(scoreEl, 'metaTag')) {
    if (mt.getAttribute('name') === 'workTitle' && mt.textContent?.trim()) {
      title = mt.textContent.trim();
      break;
    }
  }
  if (!title) title = fallbackName;

  // Parse Part -> Staff mapping
  interface MscxStaffMeta {
    staffId: string;
    partName: string;
    staffIndexInPart: number;
    staffCountInPart: number;
    channel: number;
    program?: number;
    clef?: string;
    isPercussion: boolean;
  }
  const staffMetaById = new Map<string, MscxStaffMeta>();
  let autoCh = 0;

  for (const partEl of directChildren(scoreEl, 'Part')) {
    const partName =
      childText(partEl, 'trackName') ||
      childText(partEl, 'Instrument') ||
      `Part ${staffMetaById.size + 1}`;
    const staffEls = directChildren(partEl, 'Staff');
    const instEl = firstChild(partEl, 'Instrument');
    const instName = instEl ? childText(instEl, 'longName') || childText(instEl, 'trackName') : '';
    const displayPartName = instName || partName;
    const isPercussion = Boolean(
      instEl && (childText(instEl, 'useDrumset') === '1' || childText(instEl, 'drumset') === '1')
    );

    let program: number | undefined;
    const chEl = instEl ? firstChild(instEl, 'Channel') : null;
    if (chEl) {
      const progEl = firstChild(chEl, 'program');
      const progVal = parseInt(progEl?.getAttribute('value') || '', 10);
      if (Number.isFinite(progVal) && progVal >= 0 && progVal <= 127) {
        program = progVal;
      }
    }

    let ch = isPercussion ? 9 : autoCh++;
    if (!isPercussion && ch === 9) ch = autoCh++;
    ch = ch % 16;

    staffEls.forEach((stEl, idx) => {
      const sid = stEl.getAttribute('id') || String(staffMetaById.size + 1);
      const clef = childText(stEl, 'defaultClef') || childText(stEl, 'defaultConcertClef') || undefined;
      staffMetaById.set(sid, {
        staffId: sid,
        partName: displayPartName,
        staffIndexInPart: idx,
        staffCountInPart: staffEls.length,
        channel: ch,
        program,
        clef,
        isPercussion,
      });
    });
  }

  const scoreStaves = directChildren(scoreEl, 'Staff');
  if (scoreStaves.length === 0) {
    throw new Error(tl('MuseScore 文件中未找到谱表数据', 'No staves found in MuseScore file'));
  }

  const allNotes: ScoreRawNote[] = [];
  const allTempos: ScoreRawTempo[] = [];
  const allSustain: ScoreRawSustain[] = [];
  const tracks: ScoreTrackMeta[] = [];
  let globalTimeSig: [number, number] = [4, 4];
  let hasGlobalTimeSig = false;

  scoreStaves.forEach((staffEl, staffOrderIdx) => {
    const sid = staffEl.getAttribute('id') || String(staffOrderIdx + 1);
    const meta = staffMetaById.get(sid);
    const trackId = staffOrderIdx;
    const isMultiStaff = (meta?.staffCountInPart ?? 1) >= 2;
    const preferredHand: 'left' | 'right' | undefined = isMultiStaff
      ? (meta?.staffIndexInPart ?? 0) >= 1
        ? 'left'
        : 'right'
      : meta?.clef?.startsWith('F')
      ? 'left'
      : meta?.clef?.startsWith('G')
      ? 'right'
      : undefined;

    const trackName = meta
      ? `${meta.partName}${isMultiStaff ? (meta.staffIndexInPart === 0 ? ' (RH)' : ' (LH)') : ''}`
      : `Staff ${staffOrderIdx + 1}`;

    const channel = meta?.channel ?? (staffOrderIdx === 9 ? 10 : staffOrderIdx % 16);
    tracks.push({
      track: trackId,
      name: trackName,
      program: meta?.program,
      channel,
      preferredHand,
    });

    let timeNum = 4;
    let timeDen = 4;
    let measureStartQ = 0;
    let currentVelocity = 0.74;
    const openTies = new Map<string, ScoreRawNote>();

    const measures = directChildren(staffEl, 'Measure');
    for (const mEl of measures) {
      // MuseScore 3/4 wraps events in <voice>; MuseScore 2 puts events directly inside <Measure>
      const voiceEls = directChildren(mEl, 'voice');
      const containers = voiceEls.length > 0 ? voiceEls : [mEl];
      const lenAttr = mEl.getAttribute('len');
      const explicitMeasureQ = lenAttr ? parseFractionToQuarters(lenAttr) : null;
      let maxVoiceQ = 0;

      containers.forEach((container, voiceIdx) => {
        let cursorQ = 0;
        let tupletRatio = 1;
        let tupletDepth = 0;

        for (const child of directChildren(container)) {
          const tag = child.localName;

          if (tag === 'TimeSig') {
            const sn = parseInt(childText(child, 'sigN'), 10);
            const sd = parseInt(childText(child, 'sigD'), 10);
            if (sn > 0 && sd > 0) {
              timeNum = sn;
              timeDen = sd;
              if (!hasGlobalTimeSig) {
                globalTimeSig = [sn, sd];
                hasGlobalTimeSig = true;
              }
            }
          } else if (tag === 'Tempo') {
            const tVal = parseFloat(childText(child, 'tempo'));
            if (Number.isFinite(tVal) && tVal > 0.1) {
              // MuseScore stores tempo in quarter notes per second
              allTempos.push({ q: measureStartQ + cursorQ, bpm: tVal * 60 });
            }
          } else if (tag === 'Dynamic') {
            const sub = childText(child, 'subtype');
            if (sub) currentVelocity = dynamicNameToVelocity(sub);
          } else if (tag === 'Spanner' && child.getAttribute('type') === 'Pedal') {
            const qPos = measureStartQ + cursorQ;
            if (firstChild(child, 'Pedal') || firstChild(child, 'next')) {
              allSustain.push({ q: qPos, value: 1 });
            } else if (firstChild(child, 'prev')) {
              allSustain.push({ q: qPos, value: 0 });
            }
          } else if (tag === 'Tuplet') {
            const normal = parseFloat(childText(child, 'normalNotes')) || 2;
            const actual = parseFloat(childText(child, 'actualNotes')) || 3;
            if (normal > 0 && actual > 0) {
              tupletRatio = normal / actual;
              tupletDepth++;
            }
          } else if (tag === 'endTuplet') {
            tupletDepth = Math.max(0, tupletDepth - 1);
            if (tupletDepth === 0) tupletRatio = 1;
          } else if (tag === 'location') {
            const frac = childText(child, 'fractions');
            const deltaQ = parseFractionToQuarters(frac);
            if (deltaQ !== null) {
              cursorQ = Math.max(0, cursorQ + deltaQ);
            }
          } else if (tag === 'Rest') {
            const durType = childText(child, 'durationType');
            const durFrac = childText(child, 'duration');
            let durQ = 0;
            if (durType === 'measure') {
              durQ =
                (durFrac ? parseFractionToQuarters(durFrac) : null) ??
                explicitMeasureQ ??
                timeNum * (4 / timeDen);
            } else {
              const base = MSCX_DURATION_Q[durType] ?? 1;
              const dots = parseInt(childText(child, 'dots'), 10) || 0;
              const dotMult = dots === 1 ? 1.5 : dots === 2 ? 1.75 : dots >= 3 ? 1.875 : 1;
              durQ = base * dotMult * tupletRatio;
            }
            cursorQ += durQ;
            if (cursorQ > maxVoiceQ) maxVoiceQ = cursorQ;
          } else if (tag === 'Chord') {
            const isGrace = Boolean(
              firstChild(child, 'appoggiatura') ||
                firstChild(child, 'acciaccatura') ||
                firstChild(child, 'grace4') ||
                firstChild(child, 'grace8after') ||
                firstChild(child, 'grace16') ||
                firstChild(child, 'grace32')
            );
            const durType = childText(child, 'durationType');
            const base = MSCX_DURATION_Q[durType] ?? 1;
            const dots = parseInt(childText(child, 'dots'), 10) || 0;
            const dotMult = dots === 1 ? 1.5 : dots === 2 ? 1.75 : dots >= 3 ? 1.875 : 1;
            const durQ = isGrace ? 0.12 : base * dotMult * tupletRatio;

            const startQ = measureStartQ + cursorQ - (isGrace ? 0.12 : 0);
            const endQ = startQ + Math.max(0.05, durQ);

            for (const noteEl of directChildren(child, 'Note')) {
              const pitchVal = parseInt(childText(noteEl, 'pitch'), 10);
              if (!Number.isFinite(pitchVal) || pitchVal < 0 || pitchVal > 127) continue;

              const velVal = parseInt(childText(noteEl, 'velocity'), 10);
              const vel =
                Number.isFinite(velVal) && velVal > 0
                  ? Math.max(0.15, Math.min(1, velVal / 127))
                  : currentVelocity;

              // Detect MuseScore 2/3/4 ties
              const spanners = directChildren(noteEl, 'Spanner').filter(
                (sp) => sp.getAttribute('type') === 'Tie'
              );
              const hasTieStart =
                Boolean(firstChild(noteEl, 'Tie')) ||
                spanners.some((sp) => Boolean(firstChild(sp, 'Tie') || firstChild(sp, 'next')));
              const hasTieStop =
                Boolean(firstChild(noteEl, 'endSpanner')) ||
                spanners.some((sp) => Boolean(firstChild(sp, 'prev')));

              const tieKey = `${voiceIdx}_${pitchVal}`;
              if (hasTieStop && openTies.has(tieKey)) {
                const open = openTies.get(tieKey)!;
                open.endQ = Math.max(open.endQ, endQ);
                if (!hasTieStart) openTies.delete(tieKey);
                continue;
              }

              const noteObj: ScoreRawNote = {
                startQ,
                endQ,
                midi: pitchVal,
                velocity: vel,
                track: trackId,
                channel,
                hand: preferredHand,
              };
              allNotes.push(noteObj);
              if (hasTieStart) {
                openTies.set(tieKey, noteObj);
              }
            }

            if (!isGrace) {
              cursorQ += durQ;
              if (cursorQ > maxVoiceQ) maxVoiceQ = cursorQ;
            }
          }
        }
      });

      const expectedMeasureQ = explicitMeasureQ ?? timeNum * (4 / timeDen);
      measureStartQ += explicitMeasureQ !== null ? explicitMeasureQ : Math.max(expectedMeasureQ, maxVoiceQ);
    }
  });

  return buildParsedMidiFromQuarterTimeline({
    name: title,
    timeSignature: globalTimeSig,
    tempos: allTempos,
    notes: allNotes,
    sustain: allSustain,
    tracks,
  });
}

// ---------------------------------------------------------------------------
// 4. Guitar Pro 7/8 (.gp -> Content/score.gpif XML) Parser
// ---------------------------------------------------------------------------

const GP_NOTE_VALUE_Q: Record<string, number> = {
  Whole: 4,
  Half: 2,
  Quarter: 1,
  Eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
  '128th': 0.03125,
};

function parseGuitarProGpifText(xmlText: string, fallbackName: string): ParsedMidi {
  const doc = parseXmlDocument(xmlText);
  const root = doc.documentElement;
  if (!root || root.localName !== 'GPIF') {
    throw new Error(tl('无效的 Guitar Pro (.gp) 乐谱内容', 'Invalid Guitar Pro (.gp) score.gpif XML'));
  }

  const scoreEl = firstChild(root, 'Score');
  const title = (scoreEl ? childText(scoreEl, 'Title') : '') || fallbackName;

  // Build ID lookup maps for Rhythms, Notes, Beats, Voices, Bars
  const rhythmMap = new Map<string, number>();
  const rhythmsEl = firstChild(root, 'Rhythms');
  if (rhythmsEl) {
    for (const rEl of directChildren(rhythmsEl, 'Rhythm')) {
      const id = rEl.getAttribute('id');
      if (!id) continue;
      const nv = childText(rEl, 'NoteValue');
      let q = GP_NOTE_VALUE_Q[nv] ?? 1;
      const dotEl = firstChild(rEl, 'AugmentationDot');
      const dotCount = parseInt(dotEl?.getAttribute('count') || '0', 10) || 0;
      if (dotCount === 1) q *= 1.5;
      else if (dotCount === 2) q *= 1.75;
      const tupEl = firstChild(rEl, 'PrimaryTuplet');
      if (tupEl) {
        const num = parseFloat(tupEl.getAttribute('num') || '1') || 1;
        const den = parseFloat(tupEl.getAttribute('den') || '1') || 1;
        if (num > 0 && den > 0) q *= den / num;
      }
      rhythmMap.set(id, q);
    }
  }

  interface GpNoteData {
    midi: number | null;
    stringIdx: number | null;
    fret: number | null;
    tieOrigin: boolean;
    tieDest: boolean;
  }
  const noteMap = new Map<string, GpNoteData>();
  const notesEl = firstChild(root, 'Notes');
  if (notesEl) {
    for (const nEl of directChildren(notesEl, 'Note')) {
      const id = nEl.getAttribute('id');
      if (!id) continue;
      let midi: number | null = null;
      let stringIdx: number | null = null;
      let fret: number | null = null;
      const propsEl = firstChild(nEl, 'Properties');
      if (propsEl) {
        for (const pEl of directChildren(propsEl, 'Property')) {
          const pName = pEl.getAttribute('name');
          if (pName === 'Midi') {
            const v = parseInt(childText(pEl, 'Number'), 10);
            if (Number.isFinite(v)) midi = v;
          } else if (pName === 'String') {
            const v = parseInt(childText(pEl, 'String'), 10);
            if (Number.isFinite(v)) stringIdx = v;
          } else if (pName === 'Fret') {
            const v = parseInt(childText(pEl, 'Fret'), 10);
            if (Number.isFinite(v)) fret = v;
          }
        }
      }
      const tieEl = firstChild(nEl, 'Tie');
      noteMap.set(id, {
        midi,
        stringIdx,
        fret,
        tieOrigin: tieEl?.getAttribute('origin') === 'true',
        tieDest: tieEl?.getAttribute('destination') === 'true',
      });
    }
  }

  interface GpBeatData {
    rhythmId: string;
    noteIds: string[];
    velocity: number;
    isGrace: boolean;
  }
  const beatMap = new Map<string, GpBeatData>();
  const beatsEl = firstChild(root, 'Beats');
  if (beatsEl) {
    for (const bEl of directChildren(beatsEl, 'Beat')) {
      const id = bEl.getAttribute('id');
      if (!id) continue;
      const rRef = firstChild(bEl, 'Rhythm')?.getAttribute('ref') || '';
      const notesStr = childText(bEl, 'Notes');
      const noteIds = notesStr ? notesStr.split(/\s+/).filter(Boolean) : [];
      const dynStr = childText(bEl, 'Dynamic');
      const isGrace = Boolean(childText(bEl, 'GraceNotes'));
      beatMap.set(id, {
        rhythmId: rRef,
        noteIds,
        velocity: dynStr ? dynamicNameToVelocity(dynStr) : 0.74,
        isGrace,
      });
    }
  }

  const voiceMap = new Map<string, string[]>();
  const voicesEl = firstChild(root, 'Voices');
  if (voicesEl) {
    for (const vEl of directChildren(voicesEl, 'Voice')) {
      const id = vEl.getAttribute('id');
      if (!id) continue;
      const beatsStr = childText(vEl, 'Beats');
      voiceMap.set(id, beatsStr ? beatsStr.split(/\s+/).filter(Boolean) : []);
    }
  }

  const barMap = new Map<string, string[]>();
  const barsEl = firstChild(root, 'Bars');
  if (barsEl) {
    for (const bEl of directChildren(barsEl, 'Bar')) {
      const id = bEl.getAttribute('id');
      if (!id) continue;
      const vStr = childText(bEl, 'Voices');
      barMap.set(
        id,
        vStr ? vStr.split(/\s+/).filter((v) => v && v !== '-1') : []
      );
    }
  }

  // Parse Tracks & string tunings
  interface GpTrackData {
    trackIdx: number;
    name: string;
    channel: number;
    program?: number;
    tuning: number[];
  }
  const gpTracks: GpTrackData[] = [];
  const tracksEl = firstChild(root, 'Tracks');
  if (tracksEl) {
    const trEls = directChildren(tracksEl, 'Track');
    trEls.forEach((trEl, idx) => {
      const name = childText(trEl, 'Name') || `Track ${idx + 1}`;
      let channel = idx === 9 ? 10 : idx % 16;
      let program: number | undefined;
      const midiEls = allDescendants(trEl, 'MIDI');
      if (midiEls.length > 0) {
        const ch = parseInt(childText(midiEls[0], 'PrimaryChannel'), 10);
        if (Number.isFinite(ch) && ch >= 0 && ch <= 15) channel = ch;
        const prog = parseInt(childText(midiEls[0], 'Program'), 10);
        if (Number.isFinite(prog) && prog >= 0 && prog <= 127) program = prog;
      }
      // Extract string tuning if present
      let tuning: number[] = [40, 45, 50, 55, 59, 64];
      const propEls = allDescendants(trEl, 'Property');
      for (const pEl of propEls) {
        if (pEl.getAttribute('name') === 'Tuning') {
          const pStr = childText(pEl, 'Pitches');
          if (pStr) {
            const nums = pStr
              .split(/\s+/)
              .map((x) => parseInt(x, 10))
              .filter((x) => Number.isFinite(x));
            if (nums.length > 0) {
              tuning = nums;
              break;
            }
          }
        }
      }
      gpTracks.push({ trackIdx: idx, name, channel, program, tuning });
    });
  }

  // Parse MasterTrack Tempo Automations keyed by masterBar index
  const tempoByBar = new Map<number, Array<{ posRatio: number; bpm: number }>>();
  const masterTrackEl = firstChild(root, 'MasterTrack');
  if (masterTrackEl) {
    for (const autoEl of allDescendants(masterTrackEl, 'Automation')) {
      if (childText(autoEl, 'Type') !== 'Tempo') continue;
      const barIdx = parseInt(childText(autoEl, 'Bar'), 10) || 0;
      const posRatio = parseFloat(childText(autoEl, 'Position')) || 0;
      const valParts = childText(autoEl, 'Value').split(/\s+/);
      const rawBpm = parseFloat(valParts[0] || '');
      const refUnit = parseInt(valParts[1] || '2', 10);
      if (Number.isFinite(rawBpm) && rawBpm > 10) {
        // GP tempo reference: 1=eighth, 2=quarter, 3=dotted quarter, 4=half, 5=dotted half
        const mult =
          refUnit === 1 ? 0.5 : refUnit === 3 ? 1.5 : refUnit === 4 ? 2 : refUnit === 5 ? 3 : 1;
        const list = tempoByBar.get(barIdx) ?? [];
        list.push({ posRatio, bpm: rawBpm * mult });
        tempoByBar.set(barIdx, list);
      }
    }
  }

  const masterBarsEl = firstChild(root, 'MasterBars');
  const masterBars = masterBarsEl ? directChildren(masterBarsEl, 'MasterBar') : [];
  if (masterBars.length === 0) {
    throw new Error(tl('Guitar Pro 文件中未找到小节数据', 'No MasterBars found in Guitar Pro file'));
  }

  const allNotes: ScoreRawNote[] = [];
  const allTempos: ScoreRawTempo[] = [];
  let globalTimeSig: [number, number] = [4, 4];
  let hasTimeSig = false;
  let measureStartQ = 0;
  const openTies = new Map<string, ScoreRawNote>();

  masterBars.forEach((mbEl, mbIdx) => {
    const timeStr = childText(mbEl, 'Time');
    let timeNum = globalTimeSig[0];
    let timeDen = globalTimeSig[1];
    if (timeStr && timeStr.includes('/')) {
      const [nStr, dStr] = timeStr.split('/');
      const n = parseInt(nStr, 10);
      const d = parseInt(dStr, 10);
      if (n > 0 && d > 0) {
        timeNum = n;
        timeDen = d;
        if (!hasTimeSig) {
          globalTimeSig = [n, d];
          hasTimeSig = true;
        }
      }
    }
    const barDurationQ = timeNum * (4 / timeDen);

    const barTempos = tempoByBar.get(mbIdx);
    if (barTempos) {
      for (const bt of barTempos) {
        allTempos.push({ q: measureStartQ + bt.posRatio * barDurationQ, bpm: bt.bpm });
      }
    }

    const barIds = childText(mbEl, 'Bars').split(/\s+/).filter(Boolean);
    barIds.forEach((barId, trIdx) => {
      const tr = gpTracks[trIdx] ?? {
        trackIdx: trIdx,
        name: `Track ${trIdx + 1}`,
        channel: trIdx === 9 ? 10 : trIdx % 16,
        tuning: [40, 45, 50, 55, 59, 64],
      };
      const voiceIds = barMap.get(barId) ?? [];
      voiceIds.forEach((vId, vIdx) => {
        const beatIds = voiceMap.get(vId) ?? [];
        let cursorQ = 0;
        for (const beatId of beatIds) {
          const beat = beatMap.get(beatId);
          if (!beat) continue;
          const durQ = beat.isGrace ? 0.1 : rhythmMap.get(beat.rhythmId) ?? 1;
          const startQ = measureStartQ + cursorQ - (beat.isGrace ? 0.1 : 0);
          const endQ = startQ + Math.max(0.05, durQ);

          for (const nId of beat.noteIds) {
            const nd = noteMap.get(nId);
            if (!nd) continue;
            let midi = nd.midi;
            if (midi === null && nd.stringIdx !== null && nd.fret !== null) {
              const basePitch = tr.tuning[nd.stringIdx];
              if (typeof basePitch === 'number') midi = basePitch + nd.fret;
            }
            if (midi === null || !Number.isFinite(midi)) continue;

            const tieKey = `${trIdx}_${vIdx}_${midi}`;
            if (nd.tieDest && openTies.has(tieKey)) {
              const open = openTies.get(tieKey)!;
              open.endQ = Math.max(open.endQ, endQ);
              if (!nd.tieOrigin) openTies.delete(tieKey);
              continue;
            }

            const noteObj: ScoreRawNote = {
              startQ,
              endQ,
              midi,
              velocity: beat.velocity,
              track: tr.trackIdx,
              channel: tr.channel,
            };
            allNotes.push(noteObj);
            if (nd.tieOrigin) openTies.set(tieKey, noteObj);
          }

          if (!beat.isGrace) {
            cursorQ += durQ;
          }
        }
      });
    });

    measureStartQ += barDurationQ;
  });

  return buildParsedMidiFromQuarterTimeline({
    name: title,
    timeSignature: globalTimeSig,
    tempos: allTempos,
    notes: allNotes,
    sustain: [],
    tracks: gpTracks.map((t) => ({
      track: t.trackIdx,
      name: t.name,
      program: t.program,
      channel: t.channel,
    })),
  });
}

// ---------------------------------------------------------------------------
// 5. ABC Notation (.abc) Parser (ABC 2.1)
// ---------------------------------------------------------------------------

const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

const MAJOR_FIFTHS: Record<string, number> = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  'F#': 6,
  'C#': 7,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Cb: -7,
};

const MODE_FIFTH_OFFSET: Record<string, number> = {
  maj: 0,
  major: 0,
  ion: 0,
  ionian: 0,
  m: -3,
  min: -3,
  minor: -3,
  aeo: -3,
  aeolian: -3,
  dor: -2,
  dorian: -2,
  phr: -4,
  phrygian: -4,
  lyd: 1,
  lydian: 1,
  mix: -1,
  mixolydian: -1,
  loc: -5,
  locrian: -5,
};

function getAbcKeyAccidentals(keySpec: string): Record<string, number> {
  const acc: Record<string, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  const cleaned = keySpec.trim().split(/\s+/)[0] || 'C';
  if (cleaned === 'none' || cleaned === 'HP' || cleaned === 'Hp') {
    if (cleaned === 'HP' || cleaned === 'Hp') {
      acc.F = 1;
      acc.C = 1;
    }
    return acc;
  }
  const m = cleaned.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!m) return acc;
  const tonic = m[1].toUpperCase() + m[2];
  const modeRaw = (m[3] || '').toLowerCase().trim();
  const baseFifths = MAJOR_FIFTHS[tonic] ?? 0;
  let offset = 0;
  for (const [k, v] of Object.entries(MODE_FIFTH_OFFSET)) {
    if (modeRaw === k || (modeRaw.length >= 3 && k.startsWith(modeRaw.slice(0, 3)))) {
      offset = v;
      break;
    }
  }
  const fifths = Math.max(-7, Math.min(7, baseFifths + offset));
  if (fifths > 0) {
    for (let i = 0; i < fifths; i++) acc[SHARP_ORDER[i]] = 1;
  } else if (fifths < 0) {
    for (let i = 0; i < -fifths; i++) acc[FLAT_ORDER[i]] = -1;
  }
  return acc;
}

function parseAbcTempoToBpm(spec: string, defaultUnitQ: number): number | null {
  const trimmed = spec.replace(/"[^"]*"/g, '').trim();
  // e.g. "1/4=120" or "3/8=90"
  const eqMatch = trimmed.match(/(\d+)\s*\/\s*(\d+)\s*=\s*(\d+(?:\.\d+)?)/);
  if (eqMatch) {
    const unitQ = (parseInt(eqMatch[1], 10) / parseInt(eqMatch[2], 10)) * 4;
    const rate = parseFloat(eqMatch[3]);
    if (unitQ > 0 && rate > 0) return rate * unitQ;
  }
  const numMatch = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    const rate = parseFloat(numMatch[1]);
    if (rate > 10) return rate * (defaultUnitQ > 0 ? 1 : 1);
  }
  return null;
}

function parseAbcNotationText(abcText: string, fallbackName: string): ParsedMidi {
  const lines = abcText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');

  let title = '';
  let timeSig: [number, number] = [4, 4];
  let unitQ = 0.5; // default L:1/8 -> 0.5 quarter notes
  let hasExplicitL = false;
  let baseKeyAcc = getAbcKeyAccidentals('C');
  const allTempos: ScoreRawTempo[] = [];

  interface VoiceState {
    id: string;
    trackId: number;
    name: string;
    preferredHand?: 'left' | 'right';
    cursorQ: number;
    keyAcc: Record<string, number>;
    unitQ: number;
    measureAcc: Map<string, number>;
    openTies: Map<number, ScoreRawNote>;
    bodyChunks: string[];
  }

  const voices = new Map<string, VoiceState>();
  let currentVoiceId = '1';
  let inBody = false;

  const ensureVoice = (id: string, metaLine?: string): VoiceState => {
    const cleanId = id.trim() || '1';
    let v = voices.get(cleanId);
    if (!v) {
      const idx = voices.size;
      const lowerMeta = (metaLine || '').toLowerCase();
      let preferredHand: 'left' | 'right' | undefined;
      if (lowerMeta.includes('clef=bass') || lowerMeta.includes('bass') || lowerMeta.includes('left')) {
        preferredHand = 'left';
      } else if (lowerMeta.includes('clef=treble') || lowerMeta.includes('right')) {
        preferredHand = 'right';
      }
      const nameMatch = metaLine?.match(/name="([^"]+)"|nm="([^"]+)"/i);
      const label = nameMatch?.[1] || nameMatch?.[2] || `Voice ${cleanId}`;
      v = {
        id: cleanId,
        trackId: idx,
        name: label,
        preferredHand,
        cursorQ: 0,
        keyAcc: { ...baseKeyAcc },
        unitQ,
        measureAcc: new Map(),
        openTies: new Map(),
        bodyChunks: [],
      };
      voices.set(cleanId, v);
    } else if (metaLine) {
      const lowerMeta = metaLine.toLowerCase();
      if (lowerMeta.includes('clef=bass')) v.preferredHand = 'left';
      else if (lowerMeta.includes('clef=treble')) v.preferredHand = 'right';
    }
    return v;
  };

  for (const rawLine of lines) {
    // Strip comments (outside quoted strings)
    const line = rawLine.replace(/(^|[^\\])%.*$/, '$1').trim();
    if (!line) continue;

    // Lyrics & symbol lines ignored
    if (/^[wWs]:/.test(line)) continue;

    // Header / field line
    const fieldMatch = line.match(/^([A-Za-z]):\s*(.*)$/);
    if (fieldMatch) {
      const key = fieldMatch[1];
      const val = fieldMatch[2].trim();
      if (key === 'T' && !title && val) {
        title = val;
      } else if (key === 'M') {
        if (val === 'C') timeSig = [4, 4];
        else if (val === 'C|') timeSig = [2, 2];
        else {
          const m = val.match(/^(\d+)\s*\/\s*(\d+)$/);
          if (m) timeSig = [parseInt(m[1], 10) || 4, parseInt(m[2], 10) || 4];
        }
        if (!hasExplicitL) {
          unitQ = timeSig[0] / timeSig[1] < 0.75 ? 0.25 : 0.5;
        }
      } else if (key === 'L') {
        const m = val.match(/^(\d+)\s*\/\s*(\d+)$/);
        if (m) {
          const num = parseInt(m[1], 10);
          const den = parseInt(m[2], 10);
          if (num > 0 && den > 0) {
            unitQ = (num / den) * 4;
            hasExplicitL = true;
            if (inBody) {
              ensureVoice(currentVoiceId).bodyChunks.push(`[L:${val}]`);
            }
          }
        }
      } else if (key === 'Q') {
        const bpm = parseAbcTempoToBpm(val, unitQ);
        if (bpm) {
          if (!inBody) {
            allTempos.push({ q: 0, bpm });
          } else {
            ensureVoice(currentVoiceId).bodyChunks.push(`[Q:${val}]`);
          }
        }
      } else if (key === 'V') {
        const vid = val.split(/\s+/)[0] || '1';
        currentVoiceId = vid;
        ensureVoice(vid, val);
      } else if (key === 'K') {
        if (!inBody) {
          baseKeyAcc = getAbcKeyAccidentals(val);
          inBody = true;
        } else {
          ensureVoice(currentVoiceId).bodyChunks.push(`[K:${val}]`);
        }
      }
      continue;
    }

    // Music body line
    inBody = true;
    const v = ensureVoice(currentVoiceId);
    v.bodyChunks.push(line);
  }

  if (voices.size === 0) {
    throw new Error(tl('ABC 乐谱中未找到音符内容', 'No music body found in ABC file'));
  }

  // Expand simple repeats (|: ... :|) cleanly per voice string
  const expandRepeats = (src: string): string => {
    // Replace |: body :| with body | body (single pass)
    return src.replace(/\|:([^]*?):\|/g, (_m, inner: string) => `| ${inner} | ${inner} |`);
  };

  const allNotes: ScoreRawNote[] = [];

  voices.forEach((voice) => {
    voice.keyAcc = { ...baseKeyAcc };
    voice.unitQ = unitQ;
    const body = expandRepeats(voice.bodyChunks.join(' '));
    let i = 0;
    let tupletRemaining = 0;
    let tupletMult = 1;
    let pendingBrokenRatio: number | null = null;
    let lastEventNotes: ScoreRawNote[] = [];
    let lastEventStartQ = 0;
    let lastEventDurQ = 0;

    const readDurationMultiplier = (): number => {
      let numStr = '';
      while (i < body.length && /\d/.test(body[i])) {
        numStr += body[i++];
      }
      let num = numStr ? parseInt(numStr, 10) : 1;
      let den = 1;
      while (i < body.length && body[i] === '/') {
        i++;
        let denStr = '';
        while (i < body.length && /\d/.test(body[i])) {
          denStr += body[i++];
        }
        den *= denStr ? parseInt(denStr, 10) : 2;
      }
      return num / Math.max(1, den);
    };

    const parseSinglePitchToken = (): number | null => {
      let explicitAcc: number | null = null;
      if (body[i] === '^') {
        explicitAcc = 1;
        i++;
        if (body[i] === '^') {
          explicitAcc = 2;
          i++;
        }
      } else if (body[i] === '_') {
        explicitAcc = -1;
        i++;
        if (body[i] === '_') {
          explicitAcc = -2;
          i++;
        }
      } else if (body[i] === '=') {
        explicitAcc = 0;
        i++;
      }

      if (i >= body.length || !/[A-Ga-g]/.test(body[i])) return null;
      const letter = body[i++];
      const isLower = letter >= 'a' && letter <= 'g';
      const step = letter.toUpperCase();
      let octave = isLower ? 5 : 4;

      while (i < body.length && (body[i] === "'" || body[i] === ',')) {
        if (body[i] === "'") octave++;
        else octave--;
        i++;
      }

      const accKey = `${step}${octave}`;
      let semitoneAlter: number;
      if (explicitAcc !== null) {
        semitoneAlter = explicitAcc;
        voice.measureAcc.set(accKey, explicitAcc);
      } else if (voice.measureAcc.has(accKey)) {
        semitoneAlter = voice.measureAcc.get(accKey)!;
      } else {
        semitoneAlter = voice.keyAcc[step] ?? 0;
      }

      return (octave + 1) * 12 + (STEP_SEMITONE[step] ?? 0) + semitoneAlter;
    };

    while (i < body.length) {
      const ch = body[i];

      // Whitespace, slurs, decorations, bar-joiners
      if (/\s/.test(ch) || ch === ')' || ch === '~' || ch === '.' || ch === '\\') {
        i++;
        continue;
      }

      // Skip quoted chord symbols like "Cmaj7"
      if (ch === '"') {
        i++;
        while (i < body.length && body[i] !== '"') i++;
        if (i < body.length) i++;
        continue;
      }

      // Skip !decoration! or +decoration+
      if (ch === '!' || ch === '+') {
        const delim = ch;
        i++;
        while (i < body.length && body[i] !== delim) i++;
        if (i < body.length) i++;
        continue;
      }

      // Skip grace note braces {abc}
      if (ch === '{') {
        i++;
        while (i < body.length && body[i] !== '}') i++;
        if (i < body.length) i++;
        continue;
      }

      // Barline resets measure accidentals
      if (ch === '|' || (ch === ':' && (body[i + 1] === '|' || body[i + 1] === ':'))) {
        voice.measureAcc.clear();
        i++;
        while (i < body.length && (body[i] === '|' || body[i] === ':' || body[i] === ']')) i++;
        continue;
      }

      // Tuplets: (3, (2, (3:2:3 etc.
      if (ch === '(') {
        const tupMatch = body.slice(i).match(/^\((\d)(?::(\d*))?(?::(\d*))?/);
        if (tupMatch) {
          const p = parseInt(tupMatch[1], 10);
          const defaultQ = p === 2 ? 3 : p === 3 ? 2 : p === 4 ? 3 : p === 6 ? 2 : 2;
          const q = tupMatch[2] ? parseInt(tupMatch[2], 10) || defaultQ : defaultQ;
          const r = tupMatch[3] ? parseInt(tupMatch[3], 10) || p : p;
          tupletMult = q / p;
          tupletRemaining = r;
          i += tupMatch[0].length;
          continue;
        }
        i++;
        continue;
      }

      // Broken rhythm modifiers > < >> <<
      if (ch === '>' || ch === '<') {
        let count = 0;
        while (i < body.length && body[i] === ch) {
          count++;
          i++;
        }
        const factor = count >= 2 ? 0.75 : 0.5;
        if (lastEventDurQ > 0) {
          const prevScale = ch === '>' ? 1 + factor : 1 - factor;
          const deltaQ = lastEventDurQ * (prevScale - 1);
          for (const ln of lastEventNotes) {
            ln.endQ = Math.max(ln.startQ + 0.04, ln.endQ + deltaQ);
          }
          voice.cursorQ = Math.max(lastEventStartQ + 0.04, voice.cursorQ + deltaQ);
        }
        pendingBrokenRatio = ch === '>' ? 1 - factor : 1 + factor;
        continue;
      }

      // Inline field [K:G], [M:3/4], [L:1/16], [Q:1/4=110], [V:2]
      if (ch === '[' && i + 2 < body.length && /[A-Za-z]/.test(body[i + 1]) && body[i + 2] === ':') {
        const closeIdx = body.indexOf(']', i + 3);
        if (closeIdx !== -1) {
          const fKey = body[i + 1];
          const fVal = body.slice(i + 3, closeIdx).trim();
          if (fKey === 'K') {
            voice.keyAcc = getAbcKeyAccidentals(fVal);
          } else if (fKey === 'L') {
            const lm = fVal.match(/^(\d+)\s*\/\s*(\d+)$/);
            if (lm) voice.unitQ = (parseInt(lm[1], 10) / parseInt(lm[2], 10)) * 4;
          } else if (fKey === 'Q') {
            const bpm = parseAbcTempoToBpm(fVal, voice.unitQ);
            if (bpm) allTempos.push({ q: voice.cursorQ, bpm });
          }
          i = closeIdx + 1;
          continue;
        }
      }

      // Chord [...]
      if (ch === '[') {
        i++;
        const chordPitches: Array<{ midi: number; localMult: number }> = [];
        while (i < body.length && body[i] !== ']') {
          if (/\s/.test(body[i])) {
            i++;
            continue;
          }
          const startPos = i;
          const midi = parseSinglePitchToken();
          if (midi !== null) {
            const localMult = readDurationMultiplier();
            chordPitches.push({ midi, localMult });
          } else if (i === startPos) {
            i++;
          }
        }
        if (i < body.length && body[i] === ']') i++;
        const outerMult = readDurationMultiplier();
        const isTied = body[i] === '-';
        if (isTied) i++;

        let durQ = voice.unitQ * outerMult * (chordPitches[0]?.localMult ?? 1);
        if (tupletRemaining > 0) {
          durQ *= tupletMult;
          tupletRemaining--;
        }
        if (pendingBrokenRatio !== null) {
          durQ *= pendingBrokenRatio;
          pendingBrokenRatio = null;
        }

        const startQ = voice.cursorQ;
        const endQ = startQ + Math.max(0.05, durQ);
        const created: ScoreRawNote[] = [];

        for (const cp of chordPitches) {
          const open = voice.openTies.get(cp.midi);
          if (open && Math.abs(open.endQ - startQ) < 0.08) {
            open.endQ = Math.max(open.endQ, endQ);
            created.push(open);
            if (!isTied) voice.openTies.delete(cp.midi);
            continue;
          }
          const noteObj: ScoreRawNote = {
            startQ,
            endQ,
            midi: cp.midi,
            velocity: 0.74,
            track: voice.trackId,
            channel: voice.trackId === 9 ? 10 : voice.trackId % 16,
            hand: voice.preferredHand,
          };
          allNotes.push(noteObj);
          created.push(noteObj);
          if (isTied) voice.openTies.set(cp.midi, noteObj);
        }

        lastEventNotes = created;
        lastEventStartQ = startQ;
        lastEventDurQ = durQ;
        voice.cursorQ += durQ;
        continue;
      }

      // Rests: z, x, Z (multi-measure rest)
      if (ch === 'z' || ch === 'x' || ch === 'Z') {
        i++;
        const mult = readDurationMultiplier();
        let durQ = ch === 'Z' ? timeSig[0] * (4 / timeSig[1]) * mult : voice.unitQ * mult;
        if (tupletRemaining > 0) {
          durQ *= tupletMult;
          tupletRemaining--;
        }
        if (pendingBrokenRatio !== null) {
          durQ *= pendingBrokenRatio;
          pendingBrokenRatio = null;
        }
        lastEventNotes = [];
        lastEventStartQ = voice.cursorQ;
        lastEventDurQ = durQ;
        voice.cursorQ += durQ;
        continue;
      }

      // Single Note
      if (/[\^_=A-Ga-g]/.test(ch)) {
        const before = i;
        const midi = parseSinglePitchToken();
        if (midi !== null) {
          const mult = readDurationMultiplier();
          const isTied = body[i] === '-';
          if (isTied) i++;

          let durQ = voice.unitQ * mult;
          if (tupletRemaining > 0) {
            durQ *= tupletMult;
            tupletRemaining--;
          }
          if (pendingBrokenRatio !== null) {
            durQ *= pendingBrokenRatio;
            pendingBrokenRatio = null;
          }

          const startQ = voice.cursorQ;
          const endQ = startQ + Math.max(0.05, durQ);
          let noteRef: ScoreRawNote;

          const open = voice.openTies.get(midi);
          if (open && Math.abs(open.endQ - startQ) < 0.08) {
            open.endQ = Math.max(open.endQ, endQ);
            noteRef = open;
            if (!isTied) voice.openTies.delete(midi);
          } else {
            noteRef = {
              startQ,
              endQ,
              midi,
              velocity: 0.74,
              track: voice.trackId,
              channel: voice.trackId === 9 ? 10 : voice.trackId % 16,
              hand: voice.preferredHand,
            };
            allNotes.push(noteRef);
            if (isTied) voice.openTies.set(midi, noteRef);
          }

          lastEventNotes = [noteRef];
          lastEventStartQ = startQ;
          lastEventDurQ = durQ;
          voice.cursorQ += durQ;
          continue;
        }
        if (i === before) i++;
        continue;
      }

      i++;
    }
  });

  const tracks: ScoreTrackMeta[] = Array.from(voices.values()).map((v) => ({
    track: v.trackId,
    name: v.name,
    program: 0,
    channel: v.trackId === 9 ? 10 : v.trackId % 16,
    preferredHand: v.preferredHand,
  }));

  return buildParsedMidiFromQuarterTimeline({
    name: title || fallbackName,
    timeSignature: timeSig,
    tempos: allTempos,
    notes: allNotes,
    sustain: [],
    tracks,
  });
}

// ---------------------------------------------------------------------------
// ZIP Archive Helper (.mxl, .mscz, .gp)
// ---------------------------------------------------------------------------

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function resolveContainerRootPath(files: Record<string, Uint8Array>): string | null {
  const containerKey = Object.keys(files).find(
    (k) => k.toLowerCase() === 'meta-inf/container.xml'
  );
  if (!containerKey) return null;
  try {
    const xml = decodeUtf8(files[containerKey]);
    const doc = parseXmlDocument(xml);
    const rootFiles = allDescendants(doc, 'rootfile');
    for (const rf of rootFiles) {
      const fullPath = rf.getAttribute('full-path')?.trim();
      if (fullPath && files[fullPath]) return fullPath;
      // Case-insensitive fallback
      if (fullPath) {
        const matched = Object.keys(files).find(
          (k) => k.toLowerCase() === fullPath.toLowerCase()
        );
        if (matched) return matched;
      }
    }
  } catch {
    // ignore malformed container.xml and fall back to scanning entries
  }
  return null;
}

function parseZipScoreContainer(
  bytes: Uint8Array,
  ext: string,
  fallbackName: string
): { parsedMidi: ParsedMidi; format: SupportedMusicFormat } {
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes, {
      filter(file) {
        // Safety cap against corrupted/huge non-score files
        return file.originalSize <= 32 * 1024 * 1024;
      },
    });
  } catch {
    throw new Error(tl('压缩乐谱解压失败，请确认文件完整', 'Failed to unzip compressed score archive'));
  }

  const keys = Object.keys(unzipped);

  // 1. Guitar Pro 7/8 (.gp -> Content/score.gpif)
  const gpifKey = keys.find((k) => k.toLowerCase().endsWith('score.gpif'));
  if (gpifKey) {
    return {
      parsedMidi: parseGuitarProGpifText(decodeUtf8(unzipped[gpifKey]), fallbackName),
      format: 'gp',
    };
  }

  // 2. Check META-INF/container.xml rootfile
  const rootPath = resolveContainerRootPath(unzipped);
  if (rootPath) {
    const xmlText = decodeUtf8(unzipped[rootPath]);
    if (rootPath.toLowerCase().endsWith('.mscx') || xmlText.includes('<museScore')) {
      return {
        parsedMidi: parseMuseScoreXmlText(xmlText, fallbackName),
        format: 'mscz',
      };
    }
    return {
      parsedMidi: parseMusicXmlText(xmlText, fallbackName),
      format: 'mxl',
    };
  }

  // 3. Fallback scan for .mscx or .musicxml / .xml
  const mscxKey = keys.find((k) => k.toLowerCase().endsWith('.mscx'));
  if (mscxKey) {
    return {
      parsedMidi: parseMuseScoreXmlText(decodeUtf8(unzipped[mscxKey]), fallbackName),
      format: 'mscz',
    };
  }

  const xmlKey = keys.find(
    (k) =>
      !k.toLowerCase().startsWith('meta-inf/') &&
      (k.toLowerCase().endsWith('.musicxml') || k.toLowerCase().endsWith('.xml'))
  );
  if (xmlKey) {
    const xmlText = decodeUtf8(unzipped[xmlKey]);
    if (xmlText.includes('<museScore')) {
      return {
        parsedMidi: parseMuseScoreXmlText(xmlText, fallbackName),
        format: ext === 'mscz' ? 'mscz' : 'mxl',
      };
    }
    return {
      parsedMidi: parseMusicXmlText(xmlText, fallbackName),
      format: 'mxl',
    };
  }

  throw new Error(
    tl(
      '压缩包中未找到可识别的 MusicXML / MuseScore / Guitar Pro 乐谱文件',
      'No MusicXML, MuseScore, or Guitar Pro score entry found inside archive'
    )
  );
}

// ---------------------------------------------------------------------------
// Unified Public Entry Point
// ---------------------------------------------------------------------------

function hasMagicHeader(bytes: Uint8Array, ascii: string): boolean {
  if (bytes.length < ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Parses any supported symbolic music/score file 100% client-side in the browser:
 * - Standard MIDI (.mid, .midi), Karaoke MIDI (.kar), RIFF MIDI (.rmi)
 * - MusicXML (.musicxml, .xml) & Compressed MusicXML (.mxl)
 * - MuseScore 2/3/4 (.mscz, .mscx)
 * - Guitar Pro 7/8 (.gp)
 * - ABC Notation (.abc)
 *
 * Returns both the normalized ParsedMidi and standard SMF (.mid) bytes so all downstream
 * visualization, playback, practice, teaching overlays, IndexedDB persistence, and 4K MP4
 * export pipelines work seamlessly with zero special cases.
 */
export function parseMusicFileBytes(
  bytes: Uint8Array,
  fileName = 'Untitled Score'
): MusicFileParseResult {
  if (!bytes || bytes.length < 4) {
    throw new Error(tl('无效的乐谱文件：文件内容为空或过短', 'Invalid score file: file is empty or too short'));
  }

  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const baseName = stripMusicFileExtension(fileName) || 'Untitled Score';

  // 1. Standard MIDI / KAR (magic "MThd")
  if (hasMagicHeader(bytes, 'MThd')) {
    const parsedMidi = parseMidiFile(bytes, baseName);
    const format: SupportedMusicFormat = ext === 'kar' ? 'kar' : 'midi';
    return {
      parsedMidi,
      midiBytes: bytes,
      format,
      formatLabel: getFormatBadgeLabel(format),
    };
  }

  // 2. RIFF MIDI (magic "RIFF....RMID")
  if (hasMagicHeader(bytes, 'RIFF') && bytes.length >= 12 &&
      String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'RMID') {
    const innerMidi = extractRiffMidiBytes(bytes);
    const parsedMidi = parseMidiFile(innerMidi, baseName);
    return {
      parsedMidi,
      midiBytes: innerMidi,
      format: 'rmi',
      formatLabel: getFormatBadgeLabel('rmi'),
    };
  }

  // 3. ZIP containers: .mxl (MusicXML), .mscz (MuseScore), .gp (Guitar Pro 7/8)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    const { parsedMidi, format } = parseZipScoreContainer(bytes, ext, baseName);
    const midiBytes = encodeParsedMidiToMidiBytes(parsedMidi);
    return {
      parsedMidi,
      midiBytes,
      format,
      formatLabel: getFormatBadgeLabel(format),
    };
  }

  // 4. Text-based formats: MusicXML (.musicxml/.xml), MuseScore (.mscx), ABC (.abc)
  const text = decodeUtf8(bytes).replace(/^\uFEFF/, '');
  const trimmedStart = text.trimStart();

  if (
    ext === 'mscx' ||
    (trimmedStart.startsWith('<') && trimmedStart.includes('<museScore'))
  ) {
    const parsedMidi = parseMuseScoreXmlText(text, baseName);
    const midiBytes = encodeParsedMidiToMidiBytes(parsedMidi);
    return {
      parsedMidi,
      midiBytes,
      format: 'mscx',
      formatLabel: getFormatBadgeLabel('mscx'),
    };
  }

  if (
    ext === 'musicxml' ||
    ext === 'xml' ||
    trimmedStart.startsWith('<?xml') ||
    trimmedStart.includes('<score-partwise') ||
    trimmedStart.includes('<score-timewise')
  ) {
    const parsedMidi = parseMusicXmlText(text, baseName);
    const midiBytes = encodeParsedMidiToMidiBytes(parsedMidi);
    return {
      parsedMidi,
      midiBytes,
      format: 'musicxml',
      formatLabel: getFormatBadgeLabel('musicxml'),
    };
  }

  if (ext === 'abc' || /(?:^|\n)[XTMKL]:/.test(trimmedStart.slice(0, 500))) {
    const parsedMidi = parseAbcNotationText(text, baseName);
    const midiBytes = encodeParsedMidiToMidiBytes(parsedMidi);
    return {
      parsedMidi,
      midiBytes,
      format: 'abc',
      formatLabel: getFormatBadgeLabel('abc'),
    };
  }

  throw new Error(
    tl(
      '不支持的文件格式。目前支持：MIDI (.mid/.midi/.kar/.rmi)、MusicXML (.musicxml/.xml/.mxl)、MuseScore (.mscz/.mscx)、Guitar Pro (.gp) 与 ABC (.abc)',
      'Unsupported format. Supported: MIDI (.mid/.midi/.kar/.rmi), MusicXML (.musicxml/.xml/.mxl), MuseScore (.mscz/.mscx), Guitar Pro (.gp), and ABC (.abc).'
    )
  );
}

export async function parseMusicFile(file: File): Promise<MusicFileParseResult> {
  const buf = await file.arrayBuffer();
  return parseMusicFileBytes(new Uint8Array(buf), file.name);
}
