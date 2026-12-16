import {
  MidiControlEvent,
  MidiNote,
  MidiTrackInfo,
  ParsedMidi,
  VisualizerConfig,
} from '../types/visualizer';
import { tl } from './i18n';

interface RawTempoEvent {
  tick: number;
  microsecondsPerQuarter: number;
}

interface RawNoteOn {
  tick: number;
  midi: number;
  velocity: number;
  track: number;
  channel: number;
}

interface RawNoteSpan {
  startTick: number;
  endTick: number;
  midi: number;
  velocity: number;
  track: number;
  channel: number;
}

interface RawControlSpan {
  tick: number;
  value: number;
}

export function parseMidiFile(bytes: Uint8Array, fallbackName = 'Untitled MIDI'): ParsedMidi {
  if (!bytes || bytes.length < 14) {
    throw new Error(tl('无效的 MIDI 文件：文件长度过短', 'Invalid MIDI file: file is too short'));
  }

  let offset = 0;

  const readUint32 = (): number => {
    if (offset + 4 > bytes.length) throw new Error(tl('MIDI 文件头读取越界', 'MIDI header read out of bounds'));
    const val =
      ((bytes[offset] << 24) >>> 0) +
      (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) +
      bytes[offset + 3];
    offset += 4;
    return val;
  };

  const readUint16 = (): number => {
    if (offset + 2 > bytes.length) throw new Error(tl('MIDI 数据读取越界', 'MIDI data read out of bounds'));
    const val = (bytes[offset] << 8) + bytes[offset + 1];
    offset += 2;
    return val;
  };

  const readStr = (len: number): string => {
    let s = '';
    for (let i = 0; i < len && offset + i < bytes.length; i++) {
      s += String.fromCharCode(bytes[offset + i]);
    }
    offset += len;
    return s;
  };

  const headerChunkId = readStr(4);
  if (headerChunkId !== 'MThd') {
    throw new Error(tl('无效的 MIDI 文件：缺少 MThd 文件头', 'Invalid MIDI file: missing MThd header'));
  }

  const headerLength = readUint32();
  const headerStart = offset;
  const format = readUint16();
  const trackCount = readUint16();
  const division = readUint16();
  offset = headerStart + headerLength;

  if (format > 2) {
    throw new Error(tl(`不支持的 MIDI 格式: ${format}`, `Unsupported MIDI format: ${format}`));
  }

  // Handle ticks per quarter note vs SMPTE timecode
  const isSmpte = (division & 0x8000) !== 0;
  let smpteTicksPerSec = 0;
  let ticksPerQuarter = 480;
  if (isSmpte) {
    // Upper byte is negative two's-complement FPS (-24, -25, -29 => 29.97 drop-frame, -30)
    const rawFps = ((division >> 8) & 0xff) - 256;
    const smpteFps = rawFps === -29 ? 29.97 : Math.max(1, -rawFps);
    const ticksPerFrame = Math.max(1, division & 0xff);
    smpteTicksPerSec = smpteFps * ticksPerFrame;
    // Equivalent ticks per quarter note at 120 BPM (0.5s per quarter) for metadata fallback
    ticksPerQuarter = Math.max(1, Math.round(smpteTicksPerSec * 0.5));
  } else {
    ticksPerQuarter = division & 0x7fff || 480;
  }

  const tempoEvents: RawTempoEvent[] = [{ tick: 0, microsecondsPerQuarter: 500000 }]; // 120 BPM default
  const rawSpans: RawNoteSpan[] = [];
  const rawSustain: RawControlSpan[] = [];
  const trackNameMap = new Map<number, string>();
  const trackProgramMap = new Map<number, number>();
  let timeSignature: [number, number] = [4, 4];
  let detectedName = fallbackName;

  for (let t = 0; t < trackCount; t++) {
    if (offset + 8 > bytes.length) break;
    const chunkId = readStr(4);
    const chunkLen = readUint32();
    const trackEnd = Math.min(offset + chunkLen, bytes.length);

    if (chunkId !== 'MTrk') {
      offset = trackEnd;
      continue;
    }

    let currentTick = 0;
    let runningStatus = 0;
    const activeNotes = new Map<string, RawNoteOn[]>();

    const readVarLen = (): number => {
      let result = 0;
      let count = 0;
      while (offset < trackEnd && count < 4) {
        const b = bytes[offset++];
        result = (result << 7) | (b & 0x7f);
        count++;
        if ((b & 0x80) === 0) break;
      }
      return result;
    };

    while (offset < trackEnd) {
      const delta = readVarLen();
      currentTick += delta;
      if (offset >= trackEnd) break;

      let statusByte = bytes[offset];
      if (statusByte < 0x80) {
        // Running status
        statusByte = runningStatus;
      } else {
        offset++;
        if (statusByte < 0xf0) {
          runningStatus = statusByte;
        }
      }

      if (statusByte === 0xff) {
        // Meta event
        if (offset >= trackEnd) break;
        const metaType = bytes[offset++];
        const metaLen = readVarLen();
        const metaStart = offset;

        if (metaType === 0x51 && metaLen >= 3 && metaStart + 3 <= trackEnd) {
          const us =
            (bytes[metaStart] << 16) |
            (bytes[metaStart + 1] << 8) |
            bytes[metaStart + 2];
          if (us > 0) {
            tempoEvents.push({ tick: currentTick, microsecondsPerQuarter: us });
          }
        } else if (metaType === 0x58 && metaLen >= 2 && metaStart + 2 <= trackEnd) {
          const num = bytes[metaStart];
          const den = Math.pow(2, bytes[metaStart + 1]);
          timeSignature = [num, den];
        } else if (metaType === 0x03 && metaLen > 0) {
          const rawTitle = new TextDecoder('utf-8', { fatal: false }).decode(
            bytes.slice(metaStart, Math.min(metaStart + metaLen, trackEnd))
          ).trim();
          if (rawTitle.length > 0 && rawTitle.length < 80) {
            if (!trackNameMap.has(t)) {
              trackNameMap.set(t, rawTitle);
            }
            if (detectedName === fallbackName) {
              detectedName = rawTitle;
            }
          }
        }

        offset = Math.min(metaStart + metaLen, trackEnd);
        if (metaType === 0x2f) {
          // End of track
          offset = trackEnd;
          break;
        }
      } else if (statusByte === 0xf0 || statusByte === 0xf7) {
        // SysEx event
        const syxLen = readVarLen();
        offset = Math.min(offset + syxLen, trackEnd);
      } else {
        const messageType = statusByte & 0xf0;
        const channel = statusByte & 0x0f;

        if (messageType === 0xc0 || messageType === 0xd0) {
          // Program change / Channel aftertouch (1 data byte)
          if (offset < trackEnd) {
            const val = bytes[offset++];
            if (messageType === 0xc0 && !trackProgramMap.has(t)) {
              trackProgramMap.set(t, val & 0x7f);
            }
          }
        } else {
          // 2 data bytes
          if (offset + 2 > trackEnd) {
            offset = trackEnd;
            break;
          }
          const data1 = bytes[offset++];
          const data2 = bytes[offset++];

          if (messageType === 0x90 && data2 > 0) {
            const key = `${channel}_${data1}`;
            const stack = activeNotes.get(key) ?? [];
            stack.push({
              tick: currentTick,
              midi: data1,
              velocity: data2 / 127,
              track: t,
              channel,
            });
            activeNotes.set(key, stack);
          } else if (messageType === 0x80 || (messageType === 0x90 && data2 === 0)) {
            const key = `${channel}_${data1}`;
            const stack = activeNotes.get(key);
            if (stack && stack.length > 0) {
              const noteOn = stack.shift()!;
              rawSpans.push({
                startTick: noteOn.tick,
                endTick: Math.max(noteOn.tick + 1, currentTick),
                midi: noteOn.midi,
                velocity: noteOn.velocity,
                track: noteOn.track,
                channel: noteOn.channel,
              });
            }
          } else if (messageType === 0xb0 && data1 === 64) {
            // Sustain pedal
            rawSustain.push({ tick: currentTick, value: data2 / 127 });
          }
        }
      }
    }

    // Close any unclosed notes at track end
    activeNotes.forEach((stack) => {
      stack.forEach((noteOn) => {
        rawSpans.push({
          startTick: noteOn.tick,
          endTick: Math.max(noteOn.tick + ticksPerQuarter / 2, currentTick),
          midi: noteOn.midi,
          velocity: noteOn.velocity,
          track: noteOn.track,
          channel: noteOn.channel,
        });
      });
    });

    offset = trackEnd;
  }

  // Sort tempo events and build tick-to-seconds converter
  tempoEvents.sort((a, b) => a.tick - b.tick);
  // Deduplicate identical ticks keeping latest
  const cleanTempos: { tick: number; usPerQuarter: number; startSec: number }[] = [];
  for (const ev of tempoEvents) {
    const prev = cleanTempos[cleanTempos.length - 1];
    if (prev && prev.tick === ev.tick) {
      prev.usPerQuarter = ev.microsecondsPerQuarter;
    } else if (prev) {
      const deltaTicks = ev.tick - prev.tick;
      const deltaSec = (deltaTicks / ticksPerQuarter) * (prev.usPerQuarter / 1_000_000);
      cleanTempos.push({
        tick: ev.tick,
        usPerQuarter: ev.microsecondsPerQuarter,
        startSec: prev.startSec + deltaSec,
      });
    } else {
      cleanTempos.push({
        tick: 0,
        usPerQuarter: ev.microsecondsPerQuarter,
        startSec: 0,
      });
    }
  }

  const tickToSeconds = (tick: number): number => {
    if (isSmpte && smpteTicksPerSec > 0) {
      return tick / smpteTicksPerSec;
    }
    let low = 0;
    let high = cleanTempos.length - 1;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (cleanTempos[mid].tick <= tick) {
        idx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const seg = cleanTempos[idx];
    return seg.startSec + ((tick - seg.tick) / ticksPerQuarter) * (seg.usPerQuarter / 1_000_000);
  };

  // Determine hand assignment heuristic
  const distinctTracks = new Set(rawSpans.map((s) => s.track));
  const multiTrack = distinctTracks.size >= 2;
  let trackMedianMap = new Map<number, number>();
  if (multiTrack) {
    distinctTracks.forEach((tr) => {
      const pitches = rawSpans.filter((s) => s.track === tr).map((s) => s.midi);
      const avg = pitches.reduce((a, b) => a + b, 0) / Math.max(1, pitches.length);
      trackMedianMap.set(tr, avg);
    });
  }

  const notes: MidiNote[] = rawSpans
    .filter((s) => s.channel !== 9) // Skip standard GM percussion channel 10 for melodic keyboard visuals unless needed
    .map((span, index) => {
      const time = tickToSeconds(span.startTick);
      const endTime = tickToSeconds(span.endTick);
      const duration = Math.max(0.05, endTime - time);

      let hand: 'left' | 'right' = span.midi >= 60 ? 'right' : 'left';
      if (multiTrack) {
        const trackAvg = trackMedianMap.get(span.track) ?? 60;
        if (distinctTracks.size === 2) {
          const sortedTracks = Array.from(trackMedianMap.entries()).sort((a, b) => a[1] - b[1]);
          hand = span.track === sortedTracks[0][0] ? 'left' : 'right';
        } else {
          hand = trackAvg < 58 ? 'left' : 'right';
        }
      }

      return {
        id: index,
        midi: Math.max(21, Math.min(108, span.midi)),
        time,
        duration,
        velocity: Math.max(0.1, Math.min(1, span.velocity)),
        track: span.track,
        channel: span.channel,
        hand,
      };
    })
    .sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Fallback if file only had channel 9 notes
  if (notes.length === 0 && rawSpans.length > 0) {
    rawSpans.forEach((span, index) => {
      const time = tickToSeconds(span.startTick);
      const endTime = tickToSeconds(span.endTick);
      notes.push({
        id: index,
        midi: Math.max(21, Math.min(108, span.midi)),
        time,
        duration: Math.max(0.05, endTime - time),
        velocity: Math.max(0.1, Math.min(1, span.velocity)),
        track: span.track,
        channel: span.channel,
        hand: span.midi >= 60 ? 'right' : 'left',
      });
    });
    notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  }

  if (notes.length === 0) {
    throw new Error(tl('该 MIDI 文件中未检测到音符事件', 'No note events found in this MIDI file'));
  }

  const sustainEvents: MidiControlEvent[] = rawSustain
    .map((ev) => ({
      time: tickToSeconds(ev.tick),
      type: 'sustain' as const,
      value: ev.value,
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

  const initialBpm = Math.round(60_000_000 / cleanTempos[0].usPerQuarter);

  // Build per-track metadata summary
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
    .map(([trackIdx, agg], orderIdx) => ({
      track: trackIdx,
      name: trackNameMap.get(trackIdx) || `Track ${orderIdx + 1}`,
      program: trackProgramMap.get(trackIdx),
      channel: agg.channel,
      noteCount: agg.count,
      avgPitch: Math.round(agg.pitchSum / Math.max(1, agg.count)),
      defaultHand: agg.leftCount > agg.rightCount ? 'left' : 'right',
    }));

  return {
    name: detectedName,
    duration: Math.max(1, maxEnd),
    bpm: initialBpm,
    timeSignature,
    notes,
    sustainEvents,
    tracks: Math.max(1, trackInfos.length),
    minNote,
    maxNote,
    ticksPerQuarter,
    tempoMap: cleanTempos.map((seg) => ({
      tick: seg.tick,
      startSec: seg.startSec,
      usPerQuarter: seg.usPerQuarter,
    })),
    trackInfos,
  };
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToNoteLabel(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  return `${NOTE_NAMES[clamped % 12]}${octave}`;
}

export function getGmProgramLabel(program?: number): string {
  if (program === undefined || program < 0 || program > 127) return '';
  if (program <= 7) return tl('钢琴', 'Piano');
  if (program <= 15) return tl('色彩打击乐', 'Chromatic Perc');
  if (program <= 23) return tl('风琴', 'Organ');
  if (program <= 31) return tl('吉他', 'Guitar');
  if (program <= 39) return tl('贝斯', 'Bass');
  if (program <= 47) return tl('弦乐', 'Strings');
  if (program <= 55) return tl('合奏', 'Ensemble');
  if (program <= 63) return tl('铜管', 'Brass');
  if (program <= 71) return tl('簧管', 'Reed');
  if (program <= 79) return tl('笛管', 'Pipe');
  if (program <= 87) return tl('合成主音', 'Synth Lead');
  if (program <= 95) return tl('合成铺底', 'Synth Pad');
  return tl('综合音色', 'GM Instrument');
}

export function getTrackInfosFromParsedMidi(parsedMidi: ParsedMidi): MidiTrackInfo[] {
  if (parsedMidi.trackInfos && parsedMidi.trackInfos.length > 0) {
    return parsedMidi.trackInfos;
  }
  const aggMap = new Map<
    number,
    { count: number; pitchSum: number; leftCount: number; rightCount: number; channel: number }
  >();
  for (const n of parsedMidi.notes) {
    let agg = aggMap.get(n.track);
    if (!agg) {
      agg = { count: 0, pitchSum: 0, leftCount: 0, rightCount: 0, channel: n.channel };
      aggMap.set(n.track, agg);
    }
    agg.count++;
    agg.pitchSum += n.midi;
    if (n.hand === 'left') agg.leftCount++;
    else agg.rightCount++;
  }
  return Array.from(aggMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([trackIdx, agg], orderIdx) => ({
      track: trackIdx,
      name: `Track ${orderIdx + 1}`,
      channel: agg.channel,
      noteCount: agg.count,
      avgPitch: Math.round(agg.pitchSum / Math.max(1, agg.count)),
      defaultHand: agg.leftCount > agg.rightCount ? 'left' : 'right',
    }));
}

export function resolveEffectiveParsedMidi(
  parsedMidi: ParsedMidi,
  config: Pick<VisualizerConfig, 'hiddenTracks' | 'trackHandOverrides' | 'handSplitMidi'>
): ParsedMidi {
  const hiddenSet =
    config.hiddenTracks && config.hiddenTracks.length > 0 ? new Set(config.hiddenTracks) : null;
  const overrides = config.trackHandOverrides;
  const hasOverrides = Boolean(overrides && Object.keys(overrides).length > 0);
  const splitMidi = typeof config.handSplitMidi === 'number' ? config.handSplitMidi : null;

  if (!hiddenSet && !hasOverrides && splitMidi === null) {
    return parsedMidi;
  }

  const nextNotes: MidiNote[] = [];
  let minNote = 108;
  let maxNote = 21;

  for (const n of parsedMidi.notes) {
    if (hiddenSet && hiddenSet.has(n.track)) continue;
    const forcedHand = overrides?.[n.track];
    const hand: 'left' | 'right' = forcedHand
      ? forcedHand
      : splitMidi !== null
      ? n.midi >= splitMidi
        ? 'right'
        : 'left'
      : n.hand;
    const mapped = hand === n.hand ? n : { ...n, hand };
    nextNotes.push(mapped);
    if (mapped.midi < minNote) minNote = mapped.midi;
    if (mapped.midi > maxNote) maxNote = mapped.midi;
  }

  if (nextNotes.length === 0) {
    minNote = parsedMidi.minNote;
    maxNote = parsedMidi.maxNote;
  }

  return {
    ...parsedMidi,
    notes: nextNotes,
    minNote,
    maxNote,
  };
}
