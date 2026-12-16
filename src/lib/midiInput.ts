import { MidiInputDeviceInfo } from '../types/visualizer';
import { tl } from './i18n';

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToNoteName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const pc = clamped % 12;
  const octave = Math.floor(clamped / 12) - 1;
  return `${NOTE_NAMES_SHARP[pc]}${octave}`;
}

export function midiToPitchClassName(midi: number): string {
  return NOTE_NAMES_SHARP[((midi % 12) + 12) % 12];
}

// Detect chord name from a set of active MIDI pitches
export function detectChordName(midis: number[]): string | null {
  if (midis.length < 2) return null;
  const sorted = Array.from(new Set(midis)).sort((a, b) => a - b);
  const bassPc = sorted[0] % 12;
  const pcs = Array.from(new Set(sorted.map((m) => m % 12)));
  if (pcs.length === 1) return `${NOTE_NAMES_SHARP[pcs[0]]} ${tl('(八度)', '(Oct)')}`;
  if (pcs.length === 2) {
    const interval = (pcs[1] - pcs[0] + 12) % 12;
    if (interval === 7) return `${NOTE_NAMES_SHARP[pcs[0]]}5`;
    return null;
  }

  const patterns: { intervals: number[]; suffix: string }[] = [
    { intervals: [0, 4, 7], suffix: '' },
    { intervals: [0, 3, 7], suffix: 'm' },
    { intervals: [0, 4, 7, 11], suffix: 'maj7' },
    { intervals: [0, 4, 7, 10], suffix: '7' },
    { intervals: [0, 3, 7, 10], suffix: 'm7' },
    { intervals: [0, 3, 6], suffix: 'dim' },
    { intervals: [0, 3, 6, 10], suffix: 'm7b5' },
    { intervals: [0, 4, 8], suffix: 'aug' },
    { intervals: [0, 5, 7], suffix: 'sus4' },
    { intervals: [0, 2, 7], suffix: 'sus2' },
    { intervals: [0, 4, 7, 9], suffix: '6' },
    { intervals: [0, 3, 7, 9], suffix: 'm6' },
    { intervals: [0, 2, 4, 7], suffix: 'add9' },
  ];

  // Prefer bass pitch class as root first
  const candidateRoots = [bassPc, ...pcs.filter((p) => p !== bassPc)];
  for (const root of candidateRoots) {
    const rel = new Set(pcs.map((p) => (p - root + 12) % 12));
    for (const pat of patterns) {
      if (pat.intervals.length === rel.size && pat.intervals.every((iv) => rel.has(iv))) {
        const chordRoot = NOTE_NAMES_SHARP[root];
        const slash = root !== bassPc ? `/${NOTE_NAMES_SHARP[bassPc]}` : '';
        return `${chordRoot}${pat.suffix}${slash}`;
      }
    }
  }
  return null;
}

// FL-Studio style dual-manual QWERTY -> semitone offset from base C3 (MIDI 48)
export const QWERTY_KEY_OFFSETS: Record<string, number> = {
  // Lower manual (C3 .. E4)
  z: 0,
  s: 1,
  x: 2,
  d: 3,
  c: 4,
  v: 5,
  g: 6,
  b: 7,
  h: 8,
  n: 9,
  j: 10,
  m: 11,
  ',': 12,
  l: 13,
  '.': 14,
  ';': 15,
  '/': 16,
  // Upper manual (C4 .. G5)
  q: 12,
  '2': 13,
  w: 14,
  '3': 15,
  e: 16,
  r: 17,
  '5': 18,
  t: 19,
  '6': 20,
  y: 21,
  '7': 22,
  u: 23,
  i: 24,
  '9': 25,
  o: 26,
  '0': 27,
  p: 28,
  '[': 29,
  '=': 30,
  ']': 31,
};

export interface MidiMessageCallbacks {
  onNoteOn: (midi: number, velocity: number, source: 'midi' | 'qwerty' | 'pointer') => void;
  onNoteOff: (midi: number, source: 'midi' | 'qwerty' | 'pointer') => void;
  onSustainChange?: (pressed: boolean) => void;
  onDevicesChange?: (devices: MidiInputDeviceInfo[]) => void;
  onSelectedDeviceChange?: (deviceId: string | 'all') => void;
  onStatusChange?: (status: 'unsupported' | 'denied' | 'ready' | 'idle', message?: string) => void;
}

export class WebMidiController {
  private access: MIDIAccess | null = null;
  private selectedDeviceId: string | 'all' = 'all';
  private callbacks: MidiMessageCallbacks;
  private activeInputs: MIDIInput[] = [];

  constructor(callbacks: MidiMessageCallbacks) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  public async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      this.callbacks.onStatusChange?.(
        'unsupported',
        tl(
          '当前浏览器不支持 WebMIDI，可直接使用电脑键盘或点击琴键弹奏',
          'WebMIDI is not supported in this browser. You can play using your computer keyboard or on-screen keys.'
        )
      );
      this.callbacks.onDevicesChange?.([]);
      return false;
    }

    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      this.access = access;
      access.onstatechange = () => {
        this.bindInputs();
      };
      this.bindInputs();
      this.callbacks.onStatusChange?.('ready');
      return true;
    } catch {
      this.callbacks.onStatusChange?.(
        'denied',
        tl(
          '未授予 MIDI 设备访问权限，仍可使用电脑键盘与屏幕琴键',
          'MIDI access permission was denied. You can still play using your computer keyboard or on-screen keys.'
        )
      );
      return false;
    }
  }

  public setSelectedDevice(deviceId: string | 'all'): void {
    this.selectedDeviceId = deviceId;
    this.bindInputs();
  }

  public refresh(): void {
    if (this.access) {
      this.bindInputs();
    } else {
      void this.connect();
    }
  }

  private bindInputs(): void {
    if (!this.access) return;
    for (const input of this.activeInputs) {
      input.onmidimessage = null;
    }
    this.activeInputs = [];

    const connectedInputs: MIDIInput[] = [];
    this.access.inputs.forEach((input) => {
      if (input.state === 'connected') {
        connectedInputs.push(input);
      }
    });

    if (
      this.selectedDeviceId !== 'all' &&
      !connectedInputs.some((inp) => inp.id === this.selectedDeviceId)
    ) {
      this.selectedDeviceId = 'all';
      this.callbacks.onSelectedDeviceChange?.('all');
    }

    const devices: MidiInputDeviceInfo[] = connectedInputs.map((input) => ({
      id: input.id,
      name: input.name || tl('MIDI 键盘设备', 'MIDI Keyboard'),
      manufacturer: input.manufacturer || '',
      state: input.state,
    }));

    for (const input of connectedInputs) {
      if (this.selectedDeviceId === 'all' || this.selectedDeviceId === input.id) {
        input.onmidimessage = (ev: MIDIMessageEvent) => this.handleMidiMessage(ev);
        this.activeInputs.push(input);
      }
    }

    this.callbacks.onDevicesChange?.(devices);
  }

  private handleMidiMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const data1 = data[1];
    const data2 = data.length > 2 ? data[2] : 0;

    if (status === 0x90 && data2 > 0) {
      this.callbacks.onNoteOn(data1, Math.max(0.08, data2 / 127), 'midi');
    } else if (status === 0x80 || (status === 0x90 && data2 === 0)) {
      this.callbacks.onNoteOff(data1, 'midi');
    } else if (status === 0xb0 && data1 === 64) {
      this.callbacks.onSustainChange?.(data2 >= 64);
    }
  }

  public dispose(): void {
    for (const input of this.activeInputs) {
      input.onmidimessage = null;
    }
    this.activeInputs = [];
    if (this.access) {
      this.access.onstatechange = null;
      this.access = null;
    }
  }
}
