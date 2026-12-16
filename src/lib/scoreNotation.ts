import { MidiNote, ParsedMidi, TeachingTaiwanVoice } from '../types/visualizer';

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_TONICS = new Set([1, 3, 5, 6, 8, 10]);

export interface StaffNoteInfo {
  midi: number;
  diatonicStep: number; // 0 = C4 (middle C), +1 per diatonic letter upward
  accidental: '' | '#' | 'b';
  noteName: string;
}

const SHARP_DIATONIC_STEP_IN_OCTAVE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const SHARP_ACCIDENTALS: ('' | '#' | 'b')[] = ['', '#', '', '#', '', '', '#', '', '#', '', '#', ''];

const FLAT_DIATONIC_STEP_IN_OCTAVE = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];
const FLAT_ACCIDENTALS: ('' | '#' | 'b')[] = ['', 'b', '', 'b', '', '', 'b', '', 'b', '', 'b', ''];

export function midiToStaffNote(midi: number, preferFlat = false): StaffNoteInfo {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const octave = Math.floor(clamped / 12) - 1;
  const stepOffset = preferFlat
    ? FLAT_DIATONIC_STEP_IN_OCTAVE[pc]
    : SHARP_DIATONIC_STEP_IN_OCTAVE[pc];
  const accidental = preferFlat ? FLAT_ACCIDENTALS[pc] : SHARP_ACCIDENTALS[pc];
  const diatonicStep = (octave - 4) * 7 + stepOffset;
  const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;
  return {
    midi: clamped,
    diatonicStep,
    accidental,
    noteName: `${names[pc]}${octave}`,
  };
}

export interface KeySignatureSpec {
  tonicPc: number;
  label: string;
  preferFlat: boolean;
  sigType: 'none' | 'sharp' | 'flat';
  sigCount: number;
  letterAlterations: number[];
  trebleSigSteps: number[];
  bassSigSteps: number[];
  scalePcs: number[];
}

const TREBLE_SHARP_STEPS = [10, 7, 11, 8, 5, 9, 6]; // F5, C5, G5, D5, A4, E5, B4
const BASS_SHARP_STEPS = [-4, -7, -3, -6, -9, -5, -8]; // F3, C3, G3, D3, A2, E3, B2
const SHARP_LETTER_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F, C, G, D, A, E, B

const TREBLE_FLAT_STEPS = [6, 9, 5, 8, 4, 7, 3]; // B4, E5, A4, D5, G4, C5, F4
const BASS_FLAT_STEPS = [-8, -5, -9, -6, -10, -7, -11]; // B2, E3, A2, D3, G2, C3, F2
const FLAT_LETTER_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B, E, A, D, G, C, F

const KEY_SIG_COUNTS: Record<number, { type: 'none' | 'sharp' | 'flat'; count: number }> = {
  0: { type: 'none', count: 0 }, // C
  1: { type: 'flat', count: 5 }, // Db
  2: { type: 'sharp', count: 2 }, // D
  3: { type: 'flat', count: 3 }, // Eb
  4: { type: 'sharp', count: 4 }, // E
  5: { type: 'flat', count: 1 }, // F
  6: { type: 'flat', count: 6 }, // Gb
  7: { type: 'sharp', count: 1 }, // G
  8: { type: 'flat', count: 4 }, // Ab
  9: { type: 'sharp', count: 3 }, // A
  10: { type: 'flat', count: 2 }, // Bb
  11: { type: 'sharp', count: 5 }, // B
};

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
const NATURAL_LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

export function getKeySignatureSpec(tonicPc: number): KeySignatureSpec {
  const pc = ((tonicPc % 12) + 12) % 12;
  const cfg = KEY_SIG_COUNTS[pc] ?? { type: 'none', count: 0 };
  const letterAlterations = [0, 0, 0, 0, 0, 0, 0];

  if (cfg.type === 'sharp') {
    for (let i = 0; i < cfg.count; i++) {
      letterAlterations[SHARP_LETTER_ORDER[i]] = 1;
    }
  } else if (cfg.type === 'flat') {
    for (let i = 0; i < cfg.count; i++) {
      letterAlterations[FLAT_LETTER_ORDER[i]] = -1;
    }
  }

  const trebleSigSteps =
    cfg.type === 'sharp'
      ? TREBLE_SHARP_STEPS.slice(0, cfg.count)
      : cfg.type === 'flat'
      ? TREBLE_FLAT_STEPS.slice(0, cfg.count)
      : [];
  const bassSigSteps =
    cfg.type === 'sharp'
      ? BASS_SHARP_STEPS.slice(0, cfg.count)
      : cfg.type === 'flat'
      ? BASS_FLAT_STEPS.slice(0, cfg.count)
      : [];

  return {
    tonicPc: pc,
    label: `${pc}`,
    preferFlat: cfg.type === 'flat',
    sigType: cfg.type,
    sigCount: cfg.count,
    letterAlterations,
    trebleSigSteps,
    bassSigSteps,
    scalePcs: MAJOR_SCALE_INTERVALS.map((iv) => (pc + iv) % 12),
  };
}

export interface KeySigStaffNote {
  midi: number;
  diatonicStep: number; // 0 = C4
  inlineAccidental: '' | '#' | 'b' | 'n'; // accidental drawn next to notehead relative to key sig
  noteName: string;
}

export function midiToKeySigStaffNote(midi: number, keyTonicPc = 0): KeySigStaffNote {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const spec = getKeySignatureSpec(keyTonicPc);
  const preferFlat = spec.preferFlat;
  const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;
  const baseOctave = Math.floor(clamped / 12) - 1;
  const noteName = `${names[pc]}${baseOctave}`;

  let chosenLetter = -1;
  let octaveAdjust = 0;
  for (let letter = 0; letter < 7; letter++) {
    const keyPc = (NATURAL_LETTER_PC[letter] + spec.letterAlterations[letter] + 12) % 12;
    if (keyPc === pc) {
      chosenLetter = letter;
      if (letter === 0 && spec.letterAlterations[letter] === -1 && pc === 11) {
        octaveAdjust = 1;
      } else if (letter === 6 && spec.letterAlterations[letter] === 1 && pc === 0) {
        octaveAdjust = -1;
      }
      break;
    }
  }

  if (chosenLetter >= 0) {
    const octave = baseOctave + octaveAdjust;
    const diatonicStep = (octave - 4) * 7 + chosenLetter;
    return {
      midi: clamped,
      diatonicStep,
      inlineAccidental: '',
      noteName,
    };
  }

  const stepOffset = preferFlat
    ? FLAT_DIATONIC_STEP_IN_OCTAVE[pc]
    : SHARP_DIATONIC_STEP_IN_OCTAVE[pc];
  const naturalPc = NATURAL_LETTER_PC[stepOffset];
  const targetAlt =
    pc === naturalPc ? 0 : (pc - naturalPc + 12) % 12 === 1 ? 1 : -1;
  const keySigAlt = spec.letterAlterations[stepOffset];

  let inlineAccidental: '' | '#' | 'b' | 'n' = '';
  if (targetAlt !== keySigAlt) {
    if (targetAlt === 0) inlineAccidental = 'n';
    else if (targetAlt === 1) inlineAccidental = '#';
    else inlineAccidental = 'b';
  }

  const diatonicStep = (baseOctave - 4) * 7 + stepOffset;
  return {
    midi: clamped,
    diatonicStep,
    inlineAccidental,
    noteName,
  };
}

export function formatAccidentalGlyph(acc: '' | '#' | 'b' | 'n'): string {
  if (acc === '#') return '♯';
  if (acc === 'b') return '♭';
  if (acc === 'n') return '♮';
  return '';
}

export interface TaiwanJianpuPitch {
  digit: '1' | '2' | '3' | '4' | '5' | '6' | '7';
  accidental: '' | '#' | 'b';
  octaveDots: number; // -2..+2
}

const JIANPU_DEGREE_LOOKUP: { digit: TaiwanJianpuPitch['digit']; acc: '' | '#' | 'b' }[] = [
  { digit: '1', acc: '' },
  { digit: '1', acc: '#' },
  { digit: '2', acc: '' },
  { digit: '3', acc: 'b' },
  { digit: '3', acc: '' },
  { digit: '4', acc: '' },
  { digit: '4', acc: '#' },
  { digit: '5', acc: '' },
  { digit: '6', acc: 'b' },
  { digit: '6', acc: '' },
  { digit: '7', acc: 'b' },
  { digit: '7', acc: '' },
];

export function midiToTaiwanJianpu(midi: number, tonicPc = 0): TaiwanJianpuPitch {
  const refTonicMidi = 60 + (tonicPc > 6 ? tonicPc - 12 : tonicPc);
  const rel = Math.round(midi) - refTonicMidi;
  const degree = ((rel % 12) + 12) % 12;
  const octaveDots = Math.max(-2, Math.min(2, Math.floor(rel / 12)));
  const info = JIANPU_DEGREE_LOOKUP[degree];
  return {
    digit: info.digit,
    accidental: info.acc,
    octaveDots,
  };
}

export interface AnalyzedChordSlot {
  beatOffset: number;
  time: number;
  endTime: number;
  symbol: string;
  degreeLabel: string;
  noteNames: string[];
  rootPc: number | null;
}

export interface TaiwanBarToken {
  id: string;
  time: number;
  endTime: number;
  beatStart: number;
  beatSpan: number;
  isRest: boolean;
  midi: number | null;
  digit: '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7';
  accidental: '' | '#' | 'b';
  octaveDots: number;
  underlineCount: 0 | 1 | 2;
  dashCount: number;
  dotted: boolean;
  chordLabelAbove?: string;
  degreeLabelAbove?: string;
}

export interface AnalyzedMeasure {
  barIndex: number; // 0-based
  barNumber: number; // 1-based
  startTime: number;
  endTime: number;
  chords: AnalyzedChordSlot[];
  tokens: TaiwanBarToken[]; // Upper melody / right-hand voice
  bassTokens: TaiwanBarToken[]; // Lower bass / left-hand accompaniment voice
  notes: MidiNote[];
}

export interface AnalyzedMeasureScore {
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  beatDuration: number;
  barDuration: number;
  tonicPc: number;
  measures: AnalyzedMeasure[];
}

const CHORD_TEMPLATES: { intervals: number[]; suffix: string; priority: number }[] = [
  { intervals: [0, 4, 7], suffix: '', priority: 10 },
  { intervals: [0, 3, 7], suffix: 'm', priority: 10 },
  { intervals: [0, 4, 7, 10], suffix: '7', priority: 9 },
  { intervals: [0, 4, 7, 11], suffix: 'maj7', priority: 9 },
  { intervals: [0, 3, 7, 10], suffix: 'm7', priority: 9 },
  { intervals: [0, 5, 7], suffix: 'sus4', priority: 7 },
  { intervals: [0, 2, 7], suffix: 'sus2', priority: 7 },
  { intervals: [0, 4, 7, 9], suffix: '6', priority: 6 },
  { intervals: [0, 3, 7, 9], suffix: 'm6', priority: 6 },
  { intervals: [0, 2, 4, 7], suffix: 'add9', priority: 7 },
  { intervals: [0, 3, 6], suffix: 'dim', priority: 6 },
  { intervals: [0, 3, 6, 10], suffix: 'm7b5', priority: 6 },
  { intervals: [0, 4, 8], suffix: 'aug', priority: 5 },
  { intervals: [0, 7], suffix: '5', priority: 4 },
];

const ROMAN_DEGREE_MAJOR = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];

function getChordDegreeLabel(rootPc: number, suffix: string, tonicPc: number): string {
  const rel = ((rootPc - tonicPc) % 12 + 12) % 12;
  const baseRoman = ROMAN_DEGREE_MAJOR[rel];
  const isMinorQuality = suffix.startsWith('m') && !suffix.startsWith('maj');
  const roman = isMinorQuality ? baseRoman.toLowerCase() : baseRoman;
  const cleanSuffix = isMinorQuality ? suffix.slice(1) : suffix;
  return `${roman}${cleanSuffix}`;
}

export function analyzeWindowChord(
  notes: MidiNote[],
  winStart: number,
  winEnd: number,
  tonicPc: number
): { symbol: string; degreeLabel: string; noteNames: string[]; rootPc: number | null } {
  const preferFlat = FLAT_TONICS.has(tonicPc);
  const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;

  const pcWeights = new Array<number>(12).fill(0);
  let lowestMidi = 999;
  let totalWeight = 0;

  for (const n of notes) {
    const nEnd = n.time + n.duration;
    if (nEnd <= winStart || n.time >= winEnd) continue;
    const overlap = Math.min(nEnd, winEnd) - Math.max(n.time, winStart);
    if (overlap <= 0.01) continue;

    const pc = ((n.midi % 12) + 12) % 12;
    // Lower register notes carry stronger harmonic weight
    const pitchWeight = n.midi < 60 ? 1.55 : 1.0;
    const w = overlap * (0.6 + n.velocity * 0.6) * pitchWeight;
    pcWeights[pc] += w;
    totalWeight += w;
    if (n.midi < lowestMidi) {
      lowestMidi = n.midi;
    }
  }

  if (totalWeight <= 0 || lowestMidi > 127) {
    return { symbol: 'N.C.', degreeLabel: '', noteNames: [], rootPc: null };
  }

  const bassPc = ((lowestMidi % 12) + 12) % 12;
  const rankedPcs = pcWeights
    .map((w, pc) => ({ pc, w }))
    .filter((x) => x.w > totalWeight * 0.06)
    .sort((a, b) => b.w - a.w);

  const activePcs = rankedPcs.slice(0, 4).map((x) => x.pc);
  if (!activePcs.includes(bassPc)) {
    activePcs.push(bassPc);
  }

  const noteNames = Array.from(new Set(activePcs)).map((pc) => names[pc]);
  if (activePcs.length === 1) {
    return {
      symbol: names[activePcs[0]],
      degreeLabel: getChordDegreeLabel(activePcs[0], '', tonicPc),
      noteNames,
      rootPc: activePcs[0],
    };
  }

  let bestScore = -1;
  let bestRoot = bassPc;
  let bestSuffix = '';

  const candidateRoots = Array.from(new Set([bassPc, ...activePcs]));
  for (const root of candidateRoots) {
    for (const tpl of CHORD_TEMPLATES) {
      let score = 0;
      let matchedCount = 0;
      for (const iv of tpl.intervals) {
        const targetPc = (root + iv) % 12;
        if (pcWeights[targetPc] > totalWeight * 0.05) {
          matchedCount++;
          score += (pcWeights[targetPc] / totalWeight) * 10;
        }
      }
      if (matchedCount < Math.min(2, tpl.intervals.length)) continue;
      const missingPenalty = (tpl.intervals.length - matchedCount) * 4.5;
      const rootBonus = root === bassPc ? 2.4 : 0;
      const tonicBonus = ((root - tonicPc + 12) % 12) === 0 ? 0.6 : 0;
      const finalScore = score + tpl.priority * 0.35 + rootBonus + tonicBonus - missingPenalty;
      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestRoot = root;
        bestSuffix = tpl.suffix;
      }
    }
  }

  const slash =
    bestRoot !== bassPc && pcWeights[bassPc] > totalWeight * 0.14
      ? `/${names[bassPc]}`
      : '';
  const symbol = `${names[bestRoot]}${bestSuffix}${slash}`;
  const degreeLabel = getChordDegreeLabel(bestRoot, bestSuffix, tonicPc);

  return { symbol, degreeLabel, noteNames, rootPc: bestRoot };
}

function durationBeatsToNotation(beatSpan: number): {
  underlineCount: 0 | 1 | 2;
  dashCount: number;
  dotted: boolean;
} {
  if (beatSpan >= 3.6) return { underlineCount: 0, dashCount: 3, dotted: false };
  if (beatSpan >= 2.7) return { underlineCount: 0, dashCount: 2, dotted: false };
  if (beatSpan >= 1.75) return { underlineCount: 0, dashCount: 1, dotted: false };
  if (beatSpan >= 1.35) return { underlineCount: 0, dashCount: 0, dotted: true };
  if (beatSpan >= 0.72) return { underlineCount: 0, dashCount: 0, dotted: false };
  if (beatSpan >= 0.36) return { underlineCount: 1, dashCount: 0, dotted: false };
  return { underlineCount: 2, dashCount: 0, dotted: false };
}

/**
 * Separates a measure's notes into a clean upper melody stream (RH / skyline)
 * and a clean lower bass/accompaniment stream (LH / bassline).
 * Never pulls left-hand bass notes up into the melody line when the right hand rests.
 */
function splitBarVoices(
  barNotes: MidiNote[],
  hasLeftAndRightInPiece: boolean
): { melodyNotes: MidiNote[]; bassNotes: MidiNote[] } {
  const rhPool: MidiNote[] = [];
  const lhPool: MidiNote[] = [];

  for (const n of barNotes) {
    if (hasLeftAndRightInPiece) {
      if (n.hand === 'right') rhPool.push(n);
      else lhPool.push(n);
    } else {
      if (n.midi >= 60) rhPool.push(n);
      else lhPool.push(n);
    }
  }

  // Upper Melody: Skyline extraction (top pitch within 65ms window) + sustain protection
  // so quieter inner-voice accompaniment notes don't interrupt a sustained high melody note.
  const rhSorted = [...rhPool].sort((a, b) => a.time - b.time || b.midi - a.midi);
  const melodyNotes: MidiNote[] = [];
  for (const n of rhSorted) {
    const prev = melodyNotes[melodyNotes.length - 1];
    if (prev && Math.abs(n.time - prev.time) <= 0.065) {
      if (n.midi > prev.midi) {
        melodyNotes[melodyNotes.length - 1] = n;
      }
      continue;
    }
    if (
      prev &&
      prev.time + prev.duration > n.time + 0.06 &&
      n.midi <= prev.midi - 7 &&
      n.velocity <= prev.velocity * 0.92
    ) {
      // Quiet lower inner harmony while upper melody is still sustaining -> skip from melody line
      continue;
    }
    melodyNotes.push(n);
  }

  // Lower Bass / Accompaniment: keep lowest pitch (bass root) on simultaneous LH block chords,
  // while preserving sequential broken-chord / arpeggio motion.
  const lhSorted = [...lhPool].sort((a, b) => a.time - b.time || a.midi - b.midi);
  const bassNotes: MidiNote[] = [];
  for (const n of lhSorted) {
    const prev = bassNotes[bassNotes.length - 1];
    if (prev && Math.abs(n.time - prev.time) <= 0.065) {
      if (n.midi < prev.midi) {
        bassNotes[bassNotes.length - 1] = n;
      }
      continue;
    }
    bassNotes.push(n);
  }

  return { melodyNotes, bassNotes };
}

function buildBarTokensFromVoice(params: {
  voiceNotes: MidiNote[];
  barIndex: number;
  barStart: number;
  barEnd: number;
  beatDuration: number;
  beatsPerBar: number;
  tonicPc: number;
  chords?: AnalyzedChordSlot[];
  preferHighest: boolean;
  prefix: string;
}): TaiwanBarToken[] {
  const {
    voiceNotes,
    barIndex,
    barStart,
    barEnd,
    beatDuration,
    beatsPerBar,
    tonicPc,
    chords,
    preferHighest,
    prefix,
  } = params;

  const tokens: TaiwanBarToken[] = [];
  let cursorBeat = 0;

  if (voiceNotes.length === 0) {
    tokens.push({
      id: `${prefix}-b${barIndex}-rest-full`,
      time: barStart,
      endTime: barEnd,
      beatStart: 0,
      beatSpan: beatsPerBar,
      isRest: true,
      midi: null,
      digit: '0',
      accidental: '',
      octaveDots: 0,
      underlineCount: 0,
      dashCount: Math.max(0, Math.min(3, Math.round(beatsPerBar) - 1)),
      dotted: false,
      chordLabelAbove: chords && chords[0]?.symbol !== 'N.C.' ? chords[0]?.symbol : undefined,
      degreeLabelAbove: chords ? chords[0]?.degreeLabel || undefined : undefined,
    });
    return tokens;
  }

  let lastSnappedBeat = -1;
  for (let i = 0; i < voiceNotes.length; i++) {
    const note = voiceNotes[i];
    const rawBeat = Math.max(0, (note.time - barStart) / beatDuration);
    let snappedBeat = Math.min(beatsPerBar - 0.25, Math.round(rawBeat * 4) / 4);

    // Prevent two notes from stacking on the exact same 16th-note beat slot
    if (snappedBeat <= lastSnappedBeat + 1e-4) {
      const prevTok = tokens[tokens.length - 1];
      if (prevTok && !prevTok.isRest && note.time - prevTok.time < 0.14) {
        const shouldReplace =
          prevTok.midi === null ||
          (preferHighest ? note.midi > prevTok.midi : note.midi < prevTok.midi);
        if (shouldReplace) {
          const jpReplace = midiToTaiwanJianpu(note.midi, tonicPc);
          prevTok.midi = note.midi;
          prevTok.digit = jpReplace.digit;
          prevTok.accidental = jpReplace.accidental;
          prevTok.octaveDots = jpReplace.octaveDots;
        }
        continue;
      }
      const nudged = lastSnappedBeat + 0.25;
      if (nudged > beatsPerBar - 0.25) {
        continue;
      }
      snappedBeat = nudged;
    }

    if (snappedBeat > cursorBeat + 0.45) {
      const restSpan = snappedBeat - cursorBeat;
      const restFmt = durationBeatsToNotation(restSpan);
      tokens.push({
        id: `${prefix}-b${barIndex}-r-${i}`,
        time: barStart + cursorBeat * beatDuration,
        endTime: barStart + snappedBeat * beatDuration,
        beatStart: cursorBeat,
        beatSpan: restSpan,
        isRest: true,
        midi: null,
        digit: '0',
        accidental: '',
        octaveDots: 0,
        ...restFmt,
      });
    }

    // Trim previous token's beatSpan so tokens never overlap in the beat timeline
    const prevToken = tokens[tokens.length - 1];
    if (prevToken && prevToken.beatStart + prevToken.beatSpan > snappedBeat) {
      const trimmedSpan = Math.max(0.25, snappedBeat - prevToken.beatStart);
      const trimmedFmt = durationBeatsToNotation(trimmedSpan);
      prevToken.beatSpan = trimmedSpan;
      prevToken.endTime = barStart + (prevToken.beatStart + trimmedSpan) * beatDuration;
      prevToken.underlineCount = trimmedFmt.underlineCount;
      prevToken.dashCount = trimmedFmt.dashCount;
      prevToken.dotted = trimmedFmt.dotted;
    }

    const nextNoteBeat =
      i + 1 < voiceNotes.length
        ? Math.min(beatsPerBar, Math.round(((voiceNotes[i + 1].time - barStart) / beatDuration) * 4) / 4)
        : beatsPerBar;
    const noteDurBeats = Math.max(0.25, note.duration / beatDuration);
    const maxGap = Math.max(0.25, nextNoteBeat - snappedBeat);
    const beatSpan = Math.min(maxGap, Math.max(0.25, Math.round(Math.min(noteDurBeats, maxGap) * 4) / 4));

    const jp = midiToTaiwanJianpu(note.midi, tonicPc);
    const fmt = durationBeatsToNotation(beatSpan);
    const tokenStart = barStart + snappedBeat * beatDuration;
    const tokenEnd = Math.min(barEnd, tokenStart + beatSpan * beatDuration);

    tokens.push({
      id: `${prefix}-b${barIndex}-n-${note.id}-${i}`,
      time: note.time,
      endTime: tokenEnd,
      beatStart: snappedBeat,
      beatSpan,
      isRest: false,
      midi: note.midi,
      digit: jp.digit,
      accidental: jp.accidental,
      octaveDots: jp.octaveDots,
      ...fmt,
    });

    lastSnappedBeat = snappedBeat;
    cursorBeat = Math.max(cursorBeat, snappedBeat + beatSpan);
  }

  if (cursorBeat < beatsPerBar - 0.45) {
    const tailSpan = beatsPerBar - cursorBeat;
    const tailFmt = durationBeatsToNotation(tailSpan);
    tokens.push({
      id: `${prefix}-b${barIndex}-rest-tail`,
      time: barStart + cursorBeat * beatDuration,
      endTime: barEnd,
      beatStart: cursorBeat,
      beatSpan: tailSpan,
      isRest: true,
      midi: null,
      digit: '0',
      accidental: '',
      octaveDots: 0,
      ...tailFmt,
    });
  }

  // Attach chord symbols cleanly onto nearest token beatOffset (melody line only)
  if (chords && chords.length > 0) {
    for (const ch of chords) {
      if (ch.symbol === 'N.C.') continue;
      let closestToken = tokens[0];
      let bestDist = Infinity;
      for (const tk of tokens) {
        const d = Math.abs(tk.beatStart - ch.beatOffset);
        if (d < bestDist) {
          bestDist = d;
          closestToken = tk;
        }
      }
      if (closestToken && !closestToken.chordLabelAbove) {
        closestToken.chordLabelAbove = ch.symbol;
        closestToken.degreeLabelAbove = ch.degreeLabel;
      }
    }
  }

  return tokens;
}

export function findBarIndexAtTime(score: AnalyzedMeasureScore, songTime: number): number {
  const measures = score.measures;
  if (measures.length === 0) return 0;
  const t = Math.max(0, songTime);
  if (t < measures[0].endTime) return 0;
  const lastIdx = measures.length - 1;
  if (t >= measures[lastIdx].startTime) return lastIdx;

  let lo = 0;
  let hi = lastIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = measures[mid];
    if (t < m.startTime) {
      hi = mid - 1;
    } else if (t >= m.endTime) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, Math.min(lastIdx, lo));
}

function buildBarBoundaryTimes(
  parsedMidi: ParsedMidi,
  beatsPerBar: number,
  beatUnit: number,
  fallbackBarDuration: number
): number[] {
  const tempoMap = parsedMidi.tempoMap;
  const tpq = parsedMidi.ticksPerQuarter;

  if (!tempoMap || tempoMap.length <= 1 || !tpq || tpq <= 0) {
    const totalBars = Math.max(4, Math.ceil(parsedMidi.duration / fallbackBarDuration));
    const boundaries: number[] = [];
    for (let b = 0; b <= totalBars; b++) {
      boundaries.push(b * fallbackBarDuration);
    }
    return boundaries;
  }

  const ticksPerBeat = tpq * (4 / Math.max(1, beatUnit));
  const ticksPerBar = ticksPerBeat * beatsPerBar;

  const tickToSec = (tick: number): number => {
    let low = 0;
    let high = tempoMap.length - 1;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (tempoMap[mid].tick <= tick) {
        idx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const seg = tempoMap[idx];
    return seg.startSec + ((tick - seg.tick) / tpq) * (seg.usPerQuarter / 1_000_000);
  };

  const boundaries: number[] = [0];
  let barIdx = 0;
  const maxBarsGuard = 4000;
  while (barIdx < maxBarsGuard) {
    barIdx++;
    const nextSec = tickToSec(barIdx * ticksPerBar);
    boundaries.push(nextSec);
    if (barIdx >= 4 && nextSec >= parsedMidi.duration) {
      break;
    }
  }
  return boundaries;
}

export function getMidiBarBoundaries(parsedMidi: ParsedMidi): number[] {
  const bpm = Math.max(30, parsedMidi.bpm || 120);
  const beatsPerBar = Math.max(1, parsedMidi.timeSignature?.[0] || 4);
  const beatUnit = Math.max(1, parsedMidi.timeSignature?.[1] || 4);
  const fallbackBarDuration = Math.max(0.5, (60 / bpm) * (4 / beatUnit) * beatsPerBar);
  return buildBarBoundaryTimes(parsedMidi, beatsPerBar, beatUnit, fallbackBarDuration);
}

export function findBarIndexForTime(boundaries: number[], timeSec: number): number {
  if (boundaries.length <= 1) return 0;
  const maxBarIdx = Math.max(0, boundaries.length - 2);
  if (timeSec <= boundaries[0]) return 0;
  if (timeSec >= boundaries[maxBarIdx]) return maxBarIdx;
  let lo = 0;
  let hi = maxBarIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timeSec < boundaries[mid]) {
      hi = mid - 1;
    } else if (timeSec >= boundaries[mid + 1]) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, Math.min(maxBarIdx, lo));
}

export function analyzeMidiMeasureScore(
  parsedMidi: ParsedMidi,
  tonicPc: number,
  options?: {
    chordGranularity?: 'bar' | 'half-bar';
    taiwanVoice?: TeachingTaiwanVoice;
    semitoneShift?: number;
  }
): AnalyzedMeasureScore {
  const bpm = Math.max(30, Math.min(260, parsedMidi.bpm || 120));
  const beatsPerBar = Math.max(2, Math.min(8, parsedMidi.timeSignature?.[0] || 4));
  const beatUnit = parsedMidi.timeSignature?.[1] || 4;
  const beatDuration = (60 / bpm) * (4 / beatUnit);
  const barDuration = beatDuration * beatsPerBar;
  const semitoneShift = Math.round(options?.semitoneShift ?? 0);

  const boundaries = buildBarBoundaryTimes(parsedMidi, beatsPerBar, beatUnit, barDuration);
  const totalBars = Math.max(1, boundaries.length - 1);
  const granularity = options?.chordGranularity ?? 'bar';

  const measures: AnalyzedMeasure[] = [];
  const rawNotes = parsedMidi.notes;
  const notes: MidiNote[] =
    semitoneShift === 0
      ? rawNotes
      : rawNotes.map((n) => ({
          ...n,
          midi: Math.max(21, Math.min(108, n.midi + semitoneShift)),
        }));

  let maxNoteDur = 0;
  let hasRightHand = false;
  let hasLeftHand = false;
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].duration > maxNoteDur) maxNoteDur = notes[i].duration;
    if (notes[i].hand === 'right') hasRightHand = true;
    else hasLeftHand = true;
  }
  const hasLeftAndRightInPiece = hasRightHand && hasLeftHand;
  let scanCursor = 0;

  for (let b = 0; b < totalBars; b++) {
    const barStart = boundaries[b];
    const barEnd = boundaries[b + 1];
    const localBarDur = Math.max(0.2, barEnd - barStart);
    const localBeatDur = localBarDur / beatsPerBar;

    const earliestStart = barStart - maxNoteDur - 0.05;
    while (scanCursor < notes.length && notes[scanCursor].time < earliestStart) {
      scanCursor++;
    }

    const overlapping: MidiNote[] = [];
    const startingInBar: MidiNote[] = [];
    for (let i = scanCursor; i < notes.length; i++) {
      const n = notes[i];
      if (n.time >= barEnd) break;
      if (n.time + n.duration > barStart + 0.01 && n.time < barEnd - 0.01) {
        overlapping.push(n);
      }
      if (n.time >= barStart - 0.025 && n.time < barEnd - 0.025) {
        startingInBar.push(n);
      }
    }

    // Build chords (1 per bar or 2 per bar)
    const chords: AnalyzedChordSlot[] = [];
    if (granularity === 'half-bar' && beatsPerBar >= 4) {
      const halfBeat = beatsPerBar / 2;
      const midTime = barStart + halfBeat * localBeatDur;
      const first = analyzeWindowChord(overlapping, barStart, midTime, tonicPc);
      const second = analyzeWindowChord(overlapping, midTime, barEnd, tonicPc);
      chords.push({
        beatOffset: 0,
        time: barStart,
        endTime: midTime,
        ...first,
      });
      if (second.symbol !== 'N.C.' && second.symbol !== first.symbol) {
        chords.push({
          beatOffset: halfBeat,
          time: midTime,
          endTime: barEnd,
          ...second,
        });
      }
    } else {
      const c = analyzeWindowChord(overlapping, barStart, barEnd, tonicPc);
      chords.push({
        beatOffset: 0,
        time: barStart,
        endTime: barEnd,
        ...c,
      });
    }

    // Separate clean upper melody & lower bass/accompaniment voices
    const { melodyNotes, bassNotes } = splitBarVoices(startingInBar, hasLeftAndRightInPiece);

    const tokens = buildBarTokensFromVoice({
      voiceNotes: melodyNotes,
      barIndex: b,
      barStart,
      barEnd,
      beatDuration: localBeatDur,
      beatsPerBar,
      tonicPc,
      chords,
      preferHighest: true,
      prefix: 'rh',
    });

    const bassTokens = buildBarTokensFromVoice({
      voiceNotes: bassNotes,
      barIndex: b,
      barStart,
      barEnd,
      beatDuration: localBeatDur,
      beatsPerBar,
      tonicPc,
      preferHighest: false,
      prefix: 'lh',
    });

    measures.push({
      barIndex: b,
      barNumber: b + 1,
      startTime: barStart,
      endTime: barEnd,
      chords,
      tokens,
      bassTokens,
      notes: startingInBar,
    });
  }

  return {
    bpm,
    beatsPerBar,
    beatUnit,
    beatDuration,
    barDuration,
    tonicPc,
    measures,
  };
}
