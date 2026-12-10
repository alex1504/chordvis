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
