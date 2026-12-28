import { RecordedMidiEvent } from '../types/visualizer';

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

export function encodeRecordedNotesToMidiBytes(
  notes: RecordedMidiEvent[],
  bpm: number,
  trackName = 'Chordvis Live Performance',
  timeSignature: [number, number] = [4, 4],
  sustainEvents: Array<{ time: number; value: number }> = []
): Uint8Array {
  const ticksPerQuarter = 480;
  const safeBpm = Math.max(30, Math.min(300, Math.round(bpm)));
  const usPerQuarter = Math.round(60_000_000 / safeBpm);
  const secToTick = (sec: number) => Math.max(0, Math.round((sec * safeBpm * ticksPerQuarter) / 60));

  interface RawMidiEvent {
    tick: number;
    order: number;
    bytes: number[];
  }

  const events: RawMidiEvent[] = [];

  // Track Name meta event
  const nameBytes = Array.from(new TextEncoder().encode(trackName)).slice(0, 64);
  events.push({
    tick: 0,
    order: 0,
    bytes: [0xff, 0x03, nameBytes.length, ...nameBytes],
  });

  // Tempo meta event
  events.push({
    tick: 0,
    order: 1,
    bytes: [
      0xff,
      0x51,
      0x03,
      (usPerQuarter >> 16) & 0xff,
      (usPerQuarter >> 8) & 0xff,
      usPerQuarter & 0xff,
    ],
  });

  // Time Signature meta event
  const denPow = Math.max(0, Math.round(Math.log2(timeSignature[1] || 4)));
  events.push({
    tick: 0,
    order: 2,
    bytes: [0xff, 0x58, 0x04, timeSignature[0] || 4, denPow, 24, 8],
  });

  for (const s of sustainEvents) {
    const tick = secToTick(Math.max(0, s.time));
    const ccVal = Math.max(0, Math.min(127, Math.round(s.value * 127)));
    events.push({
      tick,
      order: 8,
      bytes: [0xb0, 0x40, ccVal],
    });
  }

  for (const n of notes) {
    const startTick = secToTick(n.time);
    const endTick = Math.max(startTick + 30, secToTick(n.time + Math.max(0.05, n.duration)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity * 127)));
    const midi = Math.max(21, Math.min(108, Math.round(n.midi)));

    events.push({
      tick: startTick,
      order: 10,
      bytes: [0x90, midi, vel],
    });
    events.push({
      tick: endTick,
      order: 5,
      bytes: [0x80, midi, 0],
    });
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const trackData: number[] = [];
  let prevTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    trackData.push(...writeVarLen(delta), ...ev.bytes);
  }
  // End of track
  trackData.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // length 6
    0x00, 0x00,             // format 0
    0x00, 0x01,             // 1 track
    (ticksPerQuarter >> 8) & 0xff,
    ticksPerQuarter & 0xff,
  ];

  const trkLen = trackData.length;
  const trackHeader = [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (trkLen >> 24) & 0xff,
    (trkLen >> 16) & 0xff,
    (trkLen >> 8) & 0xff,
    trkLen & 0xff,
  ];

  return new Uint8Array([...header, ...trackHeader, ...trackData]);
}

export function downloadMidiBytes(bytes: Uint8Array, fileName: string): void {
  const safeName = (fileName.trim() || 'chordvis-live').replace(/[\\/:*?"<>|]/g, '_');
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.mid') ? safeName : `${safeName}.mid`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Encodes a ParsedMidi object (e.g. converted from MusicXML, MXL, MuseScore, Guitar Pro, or ABC)
 * into a standards-compliant SMF Type 1 (.mid) binary preserving multi-track layout, tempo map,
 * time signature, GM program numbers, note velocities, and sustain pedal events.
 */
export function encodeParsedMidiToMidiBytes(parsed: import('../types/visualizer').ParsedMidi): Uint8Array {
  const ticksPerQuarter = Math.max(96, Math.min(960, Math.round(parsed.ticksPerQuarter || 480)));
  const rawTempoMap =
    parsed.tempoMap && parsed.tempoMap.length > 0
      ? [...parsed.tempoMap].sort((a, b) => a.startSec - b.startSec)
      : [
          {
            tick: 0,
            startSec: 0,
            usPerQuarter: Math.round(60_000_000 / Math.max(20, Math.min(360, parsed.bpm || 120))),
          },
        ];

  // Rebuild strictly monotonic tempo segments in ticksPerQuarter units
  const tempoSegs: Array<{ tick: number; startSec: number; usPerQuarter: number }> = [];
  for (let i = 0; i < rawTempoMap.length; i++) {
    const seg = rawTempoMap[i];
    const us = Math.max(150_000, Math.min(3_000_000, Math.round(seg.usPerQuarter || 500_000)));
    const startSec = Math.max(0, seg.startSec);
    if (tempoSegs.length === 0) {
      tempoSegs.push({ tick: 0, startSec: 0, usPerQuarter: us });
    } else {
      const prev = tempoSegs[tempoSegs.length - 1];
      if (Math.abs(startSec - prev.startSec) < 1e-4) {
        prev.usPerQuarter = us;
      } else {
        const deltaTicks = Math.round(((startSec - prev.startSec) * 1_000_000 * ticksPerQuarter) / prev.usPerQuarter);
        tempoSegs.push({
          tick: prev.tick + Math.max(1, deltaTicks),
          startSec,
          usPerQuarter: us,
        });
      }
    }
  }

  const secToTick = (sec: number): number => {
    const t = Math.max(0, sec);
    let idx = 0;
    for (let i = tempoSegs.length - 1; i >= 0; i--) {
      if (tempoSegs[i].startSec <= t + 1e-6) {
        idx = i;
        break;
      }
    }
    const seg = tempoSegs[idx];
    const dt = Math.max(0, t - seg.startSec);
    return seg.tick + Math.round((dt * 1_000_000 * ticksPerQuarter) / seg.usPerQuarter);
  };

  const buildTrackChunk = (
    events: Array<{ tick: number; order: number; bytes: number[] }>
  ): number[] => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const data: number[] = [];
    let prevTick = 0;
    for (const ev of events) {
      const tick = Math.max(prevTick, ev.tick);
      data.push(...writeVarLen(tick - prevTick), ...ev.bytes);
      prevTick = tick;
    }
    data.push(0x00, 0xff, 0x2f, 0x00);
    const len = data.length;
    return [
      0x4d, 0x54, 0x72, 0x6b,
      (len >> 24) & 0xff,
      (len >> 16) & 0xff,
      (len >> 8) & 0xff,
      len & 0xff,
      ...data,
    ];
  };

  // Track 0: Conductor track (title, time signature, tempo map, sustain pedal)
  const metaEvents: Array<{ tick: number; order: number; bytes: number[] }> = [];
  const titleBytes = Array.from(new TextEncoder().encode((parsed.name || 'Chordvis Score').slice(0, 64)));
  metaEvents.push({
    tick: 0,
    order: 0,
    bytes: [0xff, 0x03, titleBytes.length, ...titleBytes],
  });
  const tsNum = Math.max(1, Math.min(32, Math.round(parsed.timeSignature?.[0] || 4)));
  const tsDen = Math.max(1, parsed.timeSignature?.[1] || 4);
  const denPow = Math.max(0, Math.min(6, Math.round(Math.log2(tsDen))));
  metaEvents.push({
    tick: 0,
    order: 1,
    bytes: [0xff, 0x58, 0x04, tsNum, denPow, 24, 8],
  });
  for (const seg of tempoSegs) {
    metaEvents.push({
      tick: seg.tick,
      order: 2,
      bytes: [
        0xff,
        0x51,
        0x03,
        (seg.usPerQuarter >> 16) & 0xff,
        (seg.usPerQuarter >> 8) & 0xff,
        seg.usPerQuarter & 0xff,
      ],
    });
  }
  for (const s of parsed.sustainEvents || []) {
    const tick = secToTick(s.time);
    const val = Math.max(0, Math.min(127, Math.round(s.value * 127)));
    metaEvents.push({
      tick,
      order: 4,
      bytes: [0xb0, 0x40, val],
    });
  }

  // Group notes by track index
  const notesByTrack = new Map<number, typeof parsed.notes>();
  for (const n of parsed.notes) {
    const list = notesByTrack.get(n.track) ?? [];
    list.push(n);
    notesByTrack.set(n.track, list);
  }
  const trackInfoMap = new Map((parsed.trackInfos || []).map((ti) => [ti.track, ti]));
  const sortedTrackIds = Array.from(notesByTrack.keys()).sort((a, b) => a - b);

  const trackChunks: number[][] = [buildTrackChunk(metaEvents)];

  for (let i = 0; i < sortedTrackIds.length; i++) {
    const trId = sortedTrackIds[i];
    const trNotes = notesByTrack.get(trId) ?? [];
    if (trNotes.length === 0) continue;
    const info = trackInfoMap.get(trId);
    const rawCh = info?.channel ?? trNotes[0].channel ?? (i % 15);
    const ch = rawCh === 9 ? 9 : rawCh & 0x0f;
    const evs: Array<{ tick: number; order: number; bytes: number[] }> = [];

    const trName = info?.name || `Track ${i + 1}`;
    const trNameBytes = Array.from(new TextEncoder().encode(trName.slice(0, 64)));
    evs.push({
      tick: 0,
      order: 0,
      bytes: [0xff, 0x03, trNameBytes.length, ...trNameBytes],
    });
    if (typeof info?.program === 'number' && info.program >= 0 && info.program <= 127) {
      evs.push({
        tick: 0,
        order: 1,
        bytes: [0xc0 | ch, info.program & 0x7f],
      });
    }

    for (const n of trNotes) {
      const startTick = secToTick(n.time);
      const endTick = Math.max(startTick + 12, secToTick(n.time + Math.max(0.04, n.duration)));
      const midi = Math.max(0, Math.min(127, Math.round(n.midi)));
      const vel = Math.max(1, Math.min(127, Math.round(n.velocity * 127)));
      evs.push({ tick: startTick, order: 10, bytes: [0x90 | ch, midi, vel] });
      evs.push({ tick: endTick, order: 5, bytes: [0x80 | ch, midi, 0] });
    }

    trackChunks.push(buildTrackChunk(evs));
  }

  const totalTracks = trackChunks.length;
  const header = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01, // SMF Type 1 (multi-track)
    (totalTracks >> 8) & 0xff,
    totalTracks & 0xff,
    (ticksPerQuarter >> 8) & 0xff,
    ticksPerQuarter & 0xff,
  ];

  const totalLen = header.length + trackChunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  out.set(header, pos);
  pos += header.length;
  for (const chunk of trackChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}
