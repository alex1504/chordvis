import { LivePianoAudioEngine } from './audioEngine';
import { Locale, getCurrentLocale, tl } from './i18n';
import { midiToNoteName } from './midiInput';
import {
  DrillWeakStat,
  IntervalDirection,
  IntervalDrillConfig,
  IntervalSubMode,
  IntervalTier,
  SightAccidentalMode,
  SightClefMode,
  SightReadingDrillConfig,
} from '../types/visualizer';

export interface IntervalSpec {
  semitones: number;
  shortName: string;
  zhName: string;
  enName: string;
  tier: IntervalTier;
}

export const INTERVAL_SPECS: IntervalSpec[] = [
  { semitones: 1, shortName: 'm2', zhName: '小二度', enName: 'Minor 2nd', tier: 'diatonic' },
  { semitones: 2, shortName: 'M2', zhName: '大二度', enName: 'Major 2nd', tier: 'diatonic' },
  { semitones: 3, shortName: 'm3', zhName: '小三度', enName: 'Minor 3rd', tier: 'basic' },
  { semitones: 4, shortName: 'M3', zhName: '大三度', enName: 'Major 3rd', tier: 'basic' },
  { semitones: 5, shortName: 'P4', zhName: '纯四度', enName: 'Perfect 4th', tier: 'basic' },
  { semitones: 6, shortName: 'TT', zhName: '增四/减五度', enName: 'Tritone', tier: 'all' },
  { semitones: 7, shortName: 'P5', zhName: '纯五度', enName: 'Perfect 5th', tier: 'basic' },
  { semitones: 8, shortName: 'm6', zhName: '小六度', enName: 'Minor 6th', tier: 'diatonic' },
  { semitones: 9, shortName: 'M6', zhName: '大六度', enName: 'Major 6th', tier: 'diatonic' },
  { semitones: 10, shortName: 'm7', zhName: '小七度', enName: 'Minor 7th', tier: 'diatonic' },
  { semitones: 11, shortName: 'M7', zhName: '大七度', enName: 'Major 7th', tier: 'diatonic' },
  { semitones: 12, shortName: 'P8', zhName: '纯八度', enName: 'Octave', tier: 'basic' },
];

export function getIntervalName(spec: IntervalSpec, locale?: Locale): string {
  return (locale ?? getCurrentLocale()) === 'cn' ? spec.zhName : spec.enName;
}

export function getAllowedIntervalSpecs(tier: IntervalTier): IntervalSpec[] {
  if (tier === 'basic') {
    return INTERVAL_SPECS.filter((s) => s.tier === 'basic');
  }
  if (tier === 'diatonic') {
    return INTERVAL_SPECS.filter((s) => s.tier === 'basic' || s.tier === 'diatonic');
  }
  return INTERVAL_SPECS;
}

export function getIntervalSpec(semitones: number): IntervalSpec | null {
  return INTERVAL_SPECS.find((s) => s.semitones === semitones) ?? null;
}

export function describeIntervalSemitones(diff: number, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  const abs = Math.abs(Math.round(diff));
  if (abs === 0) return tl('同音 (纯一度)', 'Unison (P1)', loc);
  if (abs <= 12) {
    const spec = getIntervalSpec(abs);
    return spec ? getIntervalName(spec, loc) : tl(`${abs} 半音`, `${abs} semitones`, loc);
  }
  const octaves = Math.floor(abs / 12);
  const rem = abs % 12;
  if (rem === 0) {
    return octaves === 2
      ? tl('十五度 (两个八度)', '2 Octaves (15th)', loc)
      : tl(`${octaves} 个八度`, `${octaves} Octaves`, loc);
  }
  const spec = getIntervalSpec(rem);
  return loc === 'cn'
    ? `${octaves} 个八度 + ${spec ? spec.zhName : `${rem} 半音`}`
    : `${octaves} Oct + ${spec ? spec.enName : `${rem} st`}`;
}

export function formatIntervalPromptText(
  rootMidi: number,
  spec: IntervalSpec,
  direction: IntervalDirection,
  subMode: IntervalSubMode,
  locale?: Locale
): string {
  const loc = locale ?? getCurrentLocale();
  const rootName = midiToNoteName(rootMidi);
  const dirLabelCn = direction === 'up' ? '向上' : direction === 'down' ? '向下' : '和声同时';
  const dirLabelEn = direction === 'up' ? 'ascending' : direction === 'down' ? 'descending' : 'harmonic';
  if (subMode === 'read-play') {
    return loc === 'cn'
      ? `基于 ${rootName} ${dirLabelCn}构成「${spec.zhName}」`
      : `Build a ${dirLabelEn} ${spec.enName} from ${rootName}`;
  }
  if (subMode === 'ear-choice') {
    return loc === 'cn'
      ? `聆听音程并选择正确的音程名称（根音参考 ${rootName}）`
      : `Listen and choose the correct interval (root reference: ${rootName})`;
  }
  return loc === 'cn'
    ? `请听音并在琴键上弹出目标音（根音 ${rootName}，${dirLabelCn}）`
    : `Listen and play the target note on the keyboard (root ${rootName}, ${dirLabelEn})`;
}

export interface KeySignatureSpec {
  tonicPc: number;
  label: string;
  preferFlat: boolean;
  sigType: 'none' | 'sharp' | 'flat';
  sigCount: number;
  // Diatonic letters 0..6 (C=0..B=6) altered by key signature: +1 sharp, -1 flat, 0 natural
  letterAlterations: number[];
  // Staff diatonicStep positions for rendering key signature accidentals on staff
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

const KEY_ACCIDENTAL_COUNTS: Record<number, { type: 'none' | 'sharp' | 'flat'; count: number }> = {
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
  const cfg = KEY_ACCIDENTAL_COUNTS[pc] ?? { type: 'none', count: 0 };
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

const SHARP_STEP_IN_OCTAVE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const FLAT_STEP_IN_OCTAVE = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

export function midiToKeySigStaffNote(midi: number, keyTonicPc = 0): KeySigStaffNote {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const spec = getKeySignatureSpec(keyTonicPc);
  const preferFlat = spec.preferFlat;

  // Check if pc matches any letter's altered pitch class in this key signature cleanly
  let chosenLetter = -1;
  let octaveAdjust = 0;
  for (let letter = 0; letter < 7; letter++) {
    const keyPc = (NATURAL_LETTER_PC[letter] + spec.letterAlterations[letter] + 12) % 12;
    if (keyPc === pc) {
      chosenLetter = letter;
      // Handle Cb enharmonic wrap (Cb5 has pc 11, letter 0, midi 71 -> octave 5)
      if (letter === 0 && spec.letterAlterations[letter] === -1 && pc === 11) {
        octaveAdjust = 1;
      } else if (letter === 6 && spec.letterAlterations[letter] === 1 && pc === 0) {
        octaveAdjust = -1;
      }
      break;
    }
  }

  let baseOctave = Math.floor(clamped / 12) - 1;

  if (chosenLetter >= 0) {
    const octave = baseOctave + octaveAdjust;
    const diatonicStep = (octave - 4) * 7 + chosenLetter;
    return {
      midi: clamped,
      diatonicStep,
      inlineAccidental: '',
      noteName: midiToNoteName(clamped),
    };
  }

  // Non-diatonic note in this key: choose natural letter spelling, and check whether natural sign is needed
  const stepOffset = preferFlat ? FLAT_STEP_IN_OCTAVE[pc] : SHARP_STEP_IN_OCTAVE[pc];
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
    noteName: midiToNoteName(clamped),
  };
}

export interface IntervalQuestion {
  id: string;
  rootMidi: number;
  targetMidi: number;
  semitones: number;
  spec: IntervalSpec;
  direction: IntervalDirection;
  promptText: string;
}

const WHITE_KEY_OFFSETS_C4 = [60, 62, 64, 65, 67, 69, 71];

function pickWeighted<T>(items: T[], getWeight: (item: T) => number): T {
  const weights = items.map((item) => Math.max(0.1, getWeight(item)));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function generateIntervalQuestion(
  config: IntervalDrillConfig,
  weakStats: DrillWeakStat[],
  prevKey?: string
): IntervalQuestion {
  const allowed = getAllowedIntervalSpecs(config.tier);
  const statMap = new Map(weakStats.map((s) => [s.key, s]));

  const spec = pickWeighted(allowed, (item) => {
    let w = 1;
    if (prevKey && prevKey === `interval:${item.semitones}` && allowed.length > 1) {
      w *= 0.35;
    }
    if (config.focusWeak) {
      const st = statMap.get(`interval:${item.semitones}`);
      if (st && st.attempts > 0) {
        const errRate = st.mistakes / st.attempts;
        const avgMs = st.totalReactionMs / st.attempts;
        w += errRate * 6 + Math.max(0, (avgMs - 1400) / 1000);
      } else {
        w += 0.6; // slightly encourage unpracticed intervals too
      }
    }
    return w;
  });

  let rootMidi = 60;
  if (config.rootMode === 'random-white') {
    rootMidi = WHITE_KEY_OFFSETS_C4[Math.floor(Math.random() * WHITE_KEY_OFFSETS_C4.length)];
  } else if (config.rootMode === 'random-chromatic') {
    rootMidi = 57 + Math.floor(Math.random() * 15); // A3..B4
  }

  let targetMidi =
    config.direction === 'down' ? rootMidi - spec.semitones : rootMidi + spec.semitones;

  // Keep comfortably in central keyboard range (48..84)
  if (targetMidi > 84) {
    rootMidi -= 12;
    targetMidi -= 12;
  } else if (targetMidi < 48) {
    rootMidi += 12;
    targetMidi += 12;
  }

  const promptText = formatIntervalPromptText(rootMidi, spec, config.direction, config.subMode);

  return {
    id: `iv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    rootMidi,
    targetMidi,
    semitones: spec.semitones,
    spec,
    direction: config.direction,
    promptText,
  };
}

export function playIntervalAudioPrompt(
  audioEngine: LivePianoAudioEngine | null,
  rootMidi: number,
  targetMidi: number,
  direction: IntervalDirection,
  slow = false
): () => void {
  if (!audioEngine) return () => {};
  const timers: number[] = [];

  if (direction === 'harmonic') {
    audioEngine.noteOn(rootMidi, 0.8);
    audioEngine.noteOn(targetMidi, 0.8);
    timers.push(
      window.setTimeout(() => {
        audioEngine.noteOff(rootMidi);
        audioEngine.noteOff(targetMidi);
      }, slow ? 1100 : 750)
    );
  } else {
    const gap = slow ? 750 : 480;
    const hold = slow ? 650 : 420;
    audioEngine.noteOn(rootMidi, 0.82);
    timers.push(window.setTimeout(() => audioEngine.noteOff(rootMidi), hold));
    timers.push(
      window.setTimeout(() => {
        audioEngine.noteOn(targetMidi, 0.82);
      }, gap)
    );
    timers.push(
      window.setTimeout(() => {
        audioEngine.noteOff(targetMidi);
      }, gap + hold + 120)
    );
  }

  return () => {
    timers.forEach((id) => window.clearTimeout(id));
    audioEngine.noteOff(rootMidi);
    audioEngine.noteOff(targetMidi);
  };
}

export interface SightNoteToken {
  midi: number;
  hand: 'left' | 'right';
}

export interface SightFlashQuestion {
  id: string;
  clef: SightClefMode;
  keyTonicPc: number;
  midis: number[];
  tokens: SightNoteToken[];
  labelText: string;
}

function getPoolForClefAndKey(
  clef: 'treble' | 'bass',
  keyTonicPc: number,
  accidentals: SightAccidentalMode
): number[] {
  const minMidi = clef === 'treble' ? 60 : 40; // C4..A5 for treble, E2..C4 for bass
  const maxMidi = clef === 'treble' ? 81 : 60;
  const spec = getKeySignatureSpec(keyTonicPc);
  const scaleSet = new Set(spec.scalePcs);

  const pool: number[] = [];
  for (let m = minMidi; m <= maxMidi; m++) {
    const pc = ((m % 12) + 12) % 12;
    if (accidentals === 'chromatic' || scaleSet.has(pc)) {
      pool.push(m);
    }
  }
  return pool;
}

export function generateSightFlashQuestion(
  config: SightReadingDrillConfig,
  weakStats: DrillWeakStat[],
  prevMidis?: number[]
): SightFlashQuestion {
  const statMap = new Map(weakStats.map((s) => [s.key, s]));

  const weightNote = (midi: number): number => {
    let w = 1;
    if (prevMidis && prevMidis.includes(midi)) w *= 0.25;
    if (config.focusWeak) {
      const st = statMap.get(`note:${midi}`);
      if (st && st.attempts > 0) {
        const errRate = st.mistakes / st.attempts;
        const avgMs = st.totalReactionMs / st.attempts;
        w += errRate * 7 + Math.max(0, (avgMs - 1100) / 800);
      } else {
        w += 0.4;
      }
    }
    return w;
  };

  let activeClef: 'treble' | 'bass' =
    config.clef === 'bass'
      ? 'bass'
      : config.clef === 'treble'
      ? 'treble'
      : Math.random() < 0.52
      ? 'treble'
      : 'bass';

  const pool = getPoolForClefAndKey(activeClef, config.keyTonicPc, config.accidentals);
  const spec = getKeySignatureSpec(config.keyTonicPc);
  const scaleSet = new Set(spec.scalePcs);

  // For chords/dyads pick from diatonic scale tones so chords look musical & playable
  const diatonicPool = pool.filter((m) => scaleSet.has(((m % 12) + 12) % 12));
  const rootPool = config.texture === 'single' ? pool : diatonicPool.slice(0, Math.max(3, diatonicPool.length - 4));
  const rootMidi = pickWeighted(rootPool, weightNote);

  let midis: number[] = [rootMidi];

  if (config.texture === 'dyad') {
    const idx = diatonicPool.indexOf(rootMidi);
    const stepJump = [2, 3, 4][Math.floor(Math.random() * 3)]; // 3rd, 4th, or 5th in scale
    const upper = idx >= 0 && idx + stepJump < diatonicPool.length ? diatonicPool[idx + stepJump] : rootMidi + 4;
    midis = [rootMidi, upper].sort((a, b) => a - b);
  } else if (config.texture === 'triad') {
    const idx = diatonicPool.indexOf(rootMidi);
    if (idx >= 0 && idx + 4 < diatonicPool.length) {
      midis = [diatonicPool[idx], diatonicPool[idx + 2], diatonicPool[idx + 4]];
    } else if (idx >= 4) {
      midis = [diatonicPool[idx - 4], diatonicPool[idx - 2], diatonicPool[idx]];
    } else {
      midis = [rootMidi, rootMidi + 4, rootMidi + 7];
    }
  }

  const tokens: SightNoteToken[] = midis.map((m) => ({
    midi: m,
    hand: activeClef === 'bass' || (config.clef === 'grand' && m < 60) ? 'left' : 'right',
  }));

  return {
    id: `sf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    clef: config.clef,
    keyTonicPc: config.keyTonicPc,
    midis,
    tokens,
    labelText: midis.map((m) => midiToNoteName(m)).join(' + '),
  };
}

export interface SightPhraseStep {
  stepIndex: number;
  barIndex: number; // 0..bars-1
  beatOffset: number; // 0..3.5 within bar
  durationBeats: number; // 0.5, 1, 2
  midis: number[];
  tokens: SightNoteToken[];
}

export interface SightPhrase {
  id: string;
  bars: 2 | 4;
  beatsPerBar: number;
  keyTonicPc: number;
  clef: SightClefMode;
  steps: SightPhraseStep[];
  totalBeats: number;
}

const RHYTHM_TEMPLATES: number[][] = [
  [1, 1, 1, 1],
  [2, 1, 1],
  [1, 1, 2],
  [1, 0.5, 0.5, 1, 1],
  [1, 1, 0.5, 0.5, 1],
  [2, 2],
];

export function generateSightPhrase(
  config: SightReadingDrillConfig,
  weakStats: DrillWeakStat[]
): SightPhrase {
  const bars = config.phraseBars;
  const beatsPerBar = 4;
  const spec = getKeySignatureSpec(config.keyTonicPc);
  const scaleSet = new Set(spec.scalePcs);
  const statMap = new Map(weakStats.map((s) => [s.key, s]));

  const primaryClef: 'treble' | 'bass' = config.clef === 'bass' ? 'bass' : 'treble';
  const melodyPool = getPoolForClefAndKey(primaryClef, config.keyTonicPc, 'diatonic');
  const bassPool = getPoolForClefAndKey('bass', config.keyTonicPc, 'diatonic');

  // Start near middle of the active pool
  let curPoolIdx = Math.floor(melodyPool.length * 0.35);
  const steps: SightPhraseStep[] = [];

  for (let bar = 0; bar < bars; bar++) {
    const isLastBar = bar === bars - 1;
    const pattern = isLastBar
      ? [1, 1, 2]
      : RHYTHM_TEMPLATES[Math.floor(Math.random() * (RHYTHM_TEMPLATES.length - 1))];

    let beatOffset = 0;
    for (let i = 0; i < pattern.length; i++) {
      const dur = pattern[i];
      const isFinalCadence = isLastBar && i === pattern.length - 1;

      if (isFinalCadence) {
        // Resolve nicely to tonic in range
        let bestTonicIdx = curPoolIdx;
        let bestDist = 999;
        for (let k = 0; k < melodyPool.length; k++) {
          if (((melodyPool[k] % 12) + 12) % 12 === spec.tonicPc) {
            const dist = Math.abs(k - curPoolIdx);
            if (dist < bestDist) {
              bestDist = dist;
              bestTonicIdx = k;
            }
          }
        }
        curPoolIdx = bestTonicIdx;
      } else if (!(bar === 0 && i === 0)) {
        // Musical contour: stepwise (-2..+2) with occasional 3rd/4th leap, weighted toward weak notes
        const candidateIndices: number[] = [];
        for (let delta = -3; delta <= 3; delta++) {
          if (delta === 0 && Math.random() < 0.7) continue;
          const nextIdx = curPoolIdx + delta;
          if (nextIdx >= 0 && nextIdx < melodyPool.length) {
            candidateIndices.push(nextIdx);
          }
        }
        if (candidateIndices.length > 0) {
          curPoolIdx = pickWeighted(candidateIndices, (idx) => {
            const m = melodyPool[idx];
            const dist = Math.abs(idx - curPoolIdx);
            let w = dist <= 1 ? 2.4 : dist === 2 ? 1.5 : 0.75;
            if (config.focusWeak) {
              const st = statMap.get(`note:${m}`);
              if (st && st.attempts > 0) {
                w += (st.mistakes / st.attempts) * 5;
              }
            }
            return w;
          });
        }
      }

      const mainMidi = melodyPool[curPoolIdx];
      const tokens: SightNoteToken[] = [
        {
          midi: mainMidi,
          hand: primaryClef === 'bass' ? 'left' : 'right',
        },
      ];

      // Optional chromatic passing accidental in phrase when chromatic mode is selected (not on beat 0 or cadence)
      if (
        config.accidentals === 'chromatic' &&
        !isFinalCadence &&
        beatOffset > 0 &&
        Math.random() < 0.18
      ) {
        const shifted = Math.min(82, mainMidi + (Math.random() < 0.5 ? 1 : -1));
        if (!scaleSet.has(((shifted % 12) + 12) % 12)) {
          tokens[0] = { midi: shifted, hand: tokens[0].hand };
        }
      }

      // If Grand staff + dyad/triad OR beat 0 downbeat accompaniment in grand mode
      if (config.clef === 'grand' && beatOffset === 0 && config.texture !== 'single') {
        const bassTonicCandidates = bassPool.filter(
          (bm) => bm <= 55 && (((bm % 12) + 12) % 12 === spec.tonicPc || ((bm % 12) + 12) % 12 === (spec.tonicPc + 7) % 12)
        );
        const bassMidi =
          bassTonicCandidates[Math.floor(Math.random() * Math.max(1, bassTonicCandidates.length))] ??
          bassPool[Math.min(2, bassPool.length - 1)];
        if (bassMidi && bassMidi < tokens[0].midi - 5) {
          tokens.unshift({ midi: bassMidi, hand: 'left' });
        }
      } else if (config.texture === 'dyad' && curPoolIdx >= 2 && beatOffset === 0) {
        tokens.unshift({
          midi: melodyPool[curPoolIdx - 2],
          hand: tokens[0].hand,
        });
      } else if (config.texture === 'triad' && curPoolIdx >= 4 && beatOffset === 0) {
        tokens.unshift(
          { midi: melodyPool[curPoolIdx - 4], hand: tokens[0].hand },
          { midi: melodyPool[curPoolIdx - 2], hand: tokens[0].hand }
        );
      }

      const midis = Array.from(new Set(tokens.map((t) => t.midi))).sort((a, b) => a - b);
      const uniqueTokens = midis.map((m) => ({
        midi: m,
        hand: (config.clef === 'bass' || (config.clef === 'grand' && m < 60) ? 'left' : 'right') as
          | 'left'
          | 'right',
      }));

      steps.push({
        stepIndex: steps.length,
        barIndex: bar,
        beatOffset,
        durationBeats: dur,
        midis,
        tokens: uniqueTokens,
      });

      beatOffset += dur;
    }
  }

  return {
    id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    bars,
    beatsPerBar,
    keyTonicPc: config.keyTonicPc,
    clef: config.clef,
    steps,
    totalBeats: bars * beatsPerBar,
  };
}
