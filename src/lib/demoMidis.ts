import { DemoMidiTrack, ParsedMidi } from '../types/visualizer';
import { parseMidiFile } from './midiParser';

interface NoteBlueprint {
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity: number; // 1..127
}

function encodeVarLen(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function buildMidiBytes(
  title: string,
  bpm: number,
  timeSig: [number, number],
  leftHand: NoteBlueprint[],
  rightHand: NoteBlueprint[]
): Uint8Array {
  const tpq = 480;
  const usPerQuarter = Math.round(60_000_000 / bpm);

  const buildTrack = (
    notes: NoteBlueprint[],
    channel: number,
    includeTempo: boolean
  ): number[] => {
    const events: { tick: number; data: number[] }[] = [];

    if (includeTempo) {
      const titleBytes = Array.from(new TextEncoder().encode(title));
      events.push({
        tick: 0,
        data: [0xff, 0x03, titleBytes.length, ...titleBytes],
      });
      events.push({
        tick: 0,
        data: [
          0xff,
          0x51,
          0x03,
          (usPerQuarter >> 16) & 0xff,
          (usPerQuarter >> 8) & 0xff,
          usPerQuarter & 0xff,
        ],
      });
      const denPow = Math.round(Math.log2(timeSig[1]));
      events.push({
        tick: 0,
        data: [0xff, 0x58, 0x04, timeSig[0], denPow, 24, 8],
      });
    }

    for (const n of notes) {
      const startTick = Math.round(n.startBeat * tpq);
      const endTick = Math.round((n.startBeat + n.durationBeats) * tpq);
      const vel = Math.max(15, Math.min(127, Math.round(n.velocity)));
      events.push({ tick: startTick, data: [0x90 | channel, n.midi, vel] });
      events.push({ tick: Math.max(startTick + 10, endTick), data: [0x80 | channel, n.midi, 0] });
    }

    events.sort((a, b) => a.tick - b.tick);

    const bytes: number[] = [];
    let lastTick = 0;
    for (const ev of events) {
      const delta = Math.max(0, ev.tick - lastTick);
      lastTick = ev.tick;
      bytes.push(...encodeVarLen(delta), ...ev.data);
    }
    // End of track
    bytes.push(0x00, 0xff, 0x2f, 0x00);

    const len = bytes.length;
    return [
      0x4d, 0x54, 0x72, 0x6b, // MTrk
      (len >> 24) & 0xff,
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
      ...bytes,
    ];
  };

  const track0 = buildTrack(leftHand, 0, true);
  const track1 = buildTrack(rightHand, 1, false);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // length 6
    0x00, 0x01, // format 1
    0x00, 0x02, // 2 tracks
    (tpq >> 8) & 0xff,
    tpq & 0xff,
  ];

  return new Uint8Array([...header, ...track0, ...track1]);
}

// 1. Moonlight Reverie (Atmospheric C#m Arpeggio + Lyrical Melody)
function generateMoonlightReverie(): Uint8Array {
  const lh: NoteBlueprint[] = [];
  const rh: NoteBlueprint[] = [];

  const bassProgression = [
    { bass: [37, 49], triad: [56, 61, 64] }, // C#m
    { bass: [37, 49], triad: [56, 61, 64] }, // C#m
    { bass: [35, 47], triad: [56, 61, 64] }, // C#m/B
    { bass: [35, 47], triad: [56, 61, 64] },
    { bass: [33, 45], triad: [57, 61, 64] }, // A
    { bass: [30, 42], triad: [57, 62, 66] }, // D/F#
    { bass: [32, 44], triad: [56, 60, 63] }, // G#
    { bass: [37, 49], triad: [56, 61, 64] }, // C#m
  ];

  bassProgression.forEach((bar, barIdx) => {
    const baseBeat = barIdx * 4;
    lh.push({ midi: bar.bass[0], startBeat: baseBeat, durationBeats: 3.8, velocity: 68 });
    lh.push({ midi: bar.bass[1], startBeat: baseBeat, durationBeats: 3.8, velocity: 62 });

    // 12 triplet eighth-style broken chords per bar
    for (let i = 0; i < 12; i++) {
      const pitch = bar.triad[i % 3];
      rh.push({
        midi: pitch,
        startBeat: baseBeat + i * (1 / 3),
        durationBeats: 0.48,
        velocity: 52 + ((i % 3 === 0) ? 10 : 0),
      });
    }
  });

  // Singing upper melody starting bar 2
  const melody: [number, number, number, number][] = [
    [68, 8.0, 2.5, 84],
    [68, 10.67, 0.33, 76],
    [68, 11.0, 1.0, 82],
    [68, 12.0, 2.5, 86],
    [69, 14.67, 1.33, 88],
    [68, 16.0, 2.0, 85],
    [66, 18.0, 2.0, 80],
    [64, 20.0, 2.0, 78],
    [66, 22.0, 2.0, 82],
    [68, 24.0, 1.5, 86],
    [63, 25.5, 1.5, 78],
    [61, 28.0, 3.8, 84],
    [73, 28.0, 3.8, 76],
  ];

  melody.forEach(([midi, startBeat, durationBeats, velocity]) => {
    rh.push({ midi, startBeat, durationBeats, velocity });
  });

  return buildMidiBytes('月光变奏 · Moonlight Reverie', 66, [4, 4], lh, rh);
}

// 2. Celestial Waltz (3/4 Expressive Waltz)
function generateCelestialWaltz(): Uint8Array {
  const lh: NoteBlueprint[] = [];
  const rh: NoteBlueprint[] = [];

  const chords = [
    { root: 48, upper: [60, 64, 67] }, // C
    { root: 43, upper: [59, 62, 67] }, // G/B
    { root: 45, upper: [57, 60, 64] }, // Am
    { root: 40, upper: [55, 59, 64] }, // Em
    { root: 41, upper: [57, 60, 65] }, // F
    { root: 48, upper: [55, 60, 64] }, // C/E
    { root: 38, upper: [57, 62, 66] }, // D7
    { root: 43, upper: [59, 62, 67] }, // G
    { root: 48, upper: [60, 64, 67] }, // C
    { root: 45, upper: [57, 60, 64] }, // Am
    { root: 41, upper: [57, 60, 65] }, // F
    { root: 43, upper: [59, 62, 67] }, // G
    { root: 48, upper: [60, 64, 67] }, // C
  ];

  chords.forEach((c, idx) => {
    const b = idx * 3;
    lh.push({ midi: c.root, startBeat: b, durationBeats: 2.6, velocity: 82 });
    lh.push({ midi: c.upper[0], startBeat: b + 1, durationBeats: 0.7, velocity: 64 });
    lh.push({ midi: c.upper[1], startBeat: b + 1, durationBeats: 0.7, velocity: 62 });
    lh.push({ midi: c.upper[0], startBeat: b + 2, durationBeats: 0.7, velocity: 58 });
    lh.push({ midi: c.upper[2], startBeat: b + 2, durationBeats: 0.7, velocity: 60 });
  });

  const waltzMelody: [number, number, number, number][] = [
    [76, 0, 1.5, 92], [79, 1.5, 0.5, 86], [76, 2, 1.0, 84],
    [74, 3, 2.0, 88], [71, 5, 1.0, 80],
    [72, 6, 1.5, 90], [76, 7.5, 0.5, 84], [72, 8, 1.0, 82],
    [71, 9, 2.0, 85], [67, 11, 1.0, 78],
    [69, 12, 1.0, 88], [72, 13, 1.0, 90], [77, 14, 1.0, 94],
    [76, 15, 2.0, 92], [72, 17, 1.0, 84],
    [74, 18, 1.0, 90], [78, 19, 1.0, 94], [81, 20, 1.0, 96],
    [79, 21, 2.5, 98],
    // Sparkling cascade variation
    [84, 24, 0.5, 96], [83, 24.5, 0.5, 90], [81, 25, 0.5, 88], [79, 25.5, 0.5, 86], [76, 26, 1.0, 88],
    [77, 27, 0.5, 92], [76, 27.5, 0.5, 86], [74, 28, 0.5, 84], [72, 28.5, 0.5, 82], [69, 29, 1.0, 84],
    [72, 30, 1.0, 90], [76, 31, 1.0, 94], [81, 32, 1.0, 98],
    [79, 33, 1.5, 96], [74, 34.5, 0.5, 86], [71, 35, 1.0, 84],
    [72, 36, 2.8, 95], [84, 36, 2.8, 90],
  ];

  waltzMelody.forEach(([midi, startBeat, durationBeats, velocity]) => {
    rh.push({ midi, startBeat, durationBeats, velocity });
  });

  return buildMidiBytes('星穹华尔兹 · Celestial Waltz', 116, [3, 4], lh, rh);
}

// 3. Etude in Ember (Virtuosic 16th-note cascades & dramatic bass octaves)
function generateEtudeInEmber(): Uint8Array {
  const lh: NoteBlueprint[] = [];
  const rh: NoteBlueprint[] = [];

  const roots = [38, 38, 34, 34, 36, 36, 33, 33, 38, 38, 41, 41, 43, 45, 38, 38]; // Dm - Bb - C - A - Dm - F - Gm - A - Dm
  const scales = [
    [62, 65, 69, 74, 77, 74, 69, 65],
    [62, 65, 69, 74, 77, 81, 77, 74],
    [58, 62, 65, 70, 74, 70, 65, 62],
    [58, 62, 65, 70, 74, 77, 74, 70],
    [60, 64, 67, 72, 76, 72, 67, 64],
    [60, 64, 67, 72, 76, 79, 76, 72],
    [57, 61, 64, 69, 73, 69, 64, 61],
    [57, 61, 64, 69, 73, 76, 73, 69],
    [62, 65, 69, 74, 77, 81, 86, 81],
    [65, 69, 74, 77, 81, 86, 81, 77],
    [65, 69, 72, 77, 81, 77, 72, 69],
    [69, 72, 77, 81, 84, 81, 77, 72],
    [67, 70, 74, 79, 82, 79, 74, 70],
    [69, 73, 76, 81, 85, 88, 85, 81],
    [74, 77, 81, 86, 89, 86, 81, 77],
    [62, 69, 74, 86, 89, 93, 98, 98],
  ];

  roots.forEach((root, barIdx) => {
    const b = barIdx * 2; // 2/4 energetic pulse
    lh.push({ midi: root, startBeat: b, durationBeats: 0.9, velocity: 108 });
    lh.push({ midi: root + 12, startBeat: b, durationBeats: 0.9, velocity: 102 });
    lh.push({ midi: root + 7, startBeat: b + 1, durationBeats: 0.45, velocity: 86 });
    lh.push({ midi: root + 12, startBeat: b + 1.5, durationBeats: 0.45, velocity: 90 });

    const pat = scales[barIdx];
    pat.forEach((pitch, step) => {
      const isFinalHit = barIdx === roots.length - 1 && step >= 6;
      rh.push({
        midi: pitch,
        startBeat: b + step * 0.25,
        durationBeats: isFinalHit ? 1.5 : 0.22,
        velocity: 78 + (step % 4 === 0 ? 28 : 8) + (barIdx > 8 ? 10 : 0),
      });
    });
  });

  return buildMidiBytes('绯红练习曲 · Etude in Ember', 132, [2, 4], lh, rh);
}

// 4. Dawn Prelude (Warm rolling arpeggios)
function generateDawnPrelude(): Uint8Array {
  const lh: NoteBlueprint[] = [];
  const rh: NoteBlueprint[] = [];

  const prog = [
    [48, 55, 60, 64, 67], // C
    [48, 57, 62, 65, 69], // Dm/C
    [47, 55, 62, 65, 67], // G7/B
    [48, 55, 60, 64, 67], // C
    [45, 57, 64, 69, 72], // Am
    [41, 57, 62, 65, 69], // Dm7/F
    [43, 55, 62, 67, 71], // G
    [48, 55, 60, 64, 72], // C
  ];

  prog.forEach((voices, idx) => {
    const b = idx * 4;
    // Rolling 16-step pattern per bar
    for (let rep = 0; rep < 2; rep++) {
      const rb = b + rep * 2;
      lh.push({ midi: voices[0], startBeat: rb, durationBeats: 1.9, velocity: 78 });
      lh.push({ midi: voices[1], startBeat: rb + 0.25, durationBeats: 1.65, velocity: 70 });

      const pattern = [voices[2], voices[3], voices[4], voices[2], voices[3], voices[4], voices[3], voices[4]];
      pattern.forEach((p, s) => {
        rh.push({
          midi: p,
          startBeat: rb + 0.5 + s * 0.1875,
          durationBeats: 0.35,
          velocity: 68 + (s === 2 || s === 5 ? 16 : 0),
        });
      });
    }
  });

  // Final radiant chord
  [48, 55, 60, 64, 67, 72, 76].forEach((m, i) => {
    const target = i < 2 ? lh : rh;
    target.push({ midi: m, startBeat: 32, durationBeats: 3.5, velocity: 90 });
  });

  return buildMidiBytes('晨曦前奏曲 · Dawn Prelude', 92, [4, 4], lh, rh);
}

export const DEMO_MIDI_TRACKS: DemoMidiTrack[] = [
  {
    id: 'moonlight-reverie',
    title: '月光变奏 · Moonlight Reverie',
    composer: '内置演示曲目',
    durationLabel: '00:29',
    bpm: 66,
    mood: '深邃抒情 · 三连音分解和弦',
    getBytes: generateMoonlightReverie,
  },
  {
    id: 'etude-in-ember',
    title: '绯红练习曲 · Etude in Ember',
    composer: '内置演示曲目',
    durationLabel: '00:15',
    bpm: 132,
    mood: '高燃炫技 · 密集粒子爆发',
    getBytes: generateEtudeInEmber,
  },
  {
    id: 'celestial-waltz',
    title: '星穹华尔兹 · Celestial Waltz',
    composer: '内置演示曲目',
    durationLabel: '00:20',
    bpm: 116,
    mood: '三拍子律动 · 华丽跃动音阶',
    getBytes: generateCelestialWaltz,
  },
  {
    id: 'dawn-prelude',
    title: '晨曦前奏曲 · Dawn Prelude',
    composer: '内置演示曲目',
    durationLabel: '00:23',
    bpm: 92,
    mood: '清澈复调 · 流动琶音织体',
    getBytes: generateDawnPrelude,
  },
];

const parsedDemoCache = new Map<string, ParsedMidi>();

/** Lazily parses and caches a built-in demo track on first request to keep initial page load fast. */
export function getParsedDemoMidi(trackId: string): ParsedMidi {
  const track = DEMO_MIDI_TRACKS.find((d) => d.id === trackId) ?? DEMO_MIDI_TRACKS[0];
  let cached = parsedDemoCache.get(track.id);
  if (!cached) {
    cached = parseMidiFile(track.getBytes(), track.title);
    parsedDemoCache.set(track.id, cached);
  }
  return cached;
}

