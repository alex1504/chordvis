import { MidiNote, ParsedMidi } from '../types/visualizer';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createReverbImpulse(ctx: BaseAudioContext, seconds = 1.8, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
    }
  }
  return impulse;
}

const hammerNoiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getHammerNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = hammerNoiseCache.get(ctx);
  if (existing) return existing;
  const len = Math.max(64, Math.floor(ctx.sampleRate * 0.022));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const env = Math.pow(1 - i / len, 2.4);
    data[i] = (Math.random() * 2 - 1) * env;
  }
  hammerNoiseCache.set(ctx, buf);
  return buf;
}

function getMidiPanValue(midi: number): number {
  return Math.max(-0.36, Math.min(0.36, ((midi - 60) / 44) * 0.36));
}

function schedulePianoNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  note: MidiNote,
  startTime: number,
  speedMultiplier = 1,
  wetDestination?: AudioNode
): void {
  const freq = midiToFreq(note.midi);
  const vel = Math.max(0.08, Math.min(1, note.velocity));
  const dur = Math.max(0.08, note.duration / speedMultiplier);
  const releaseTime = Math.min(1.45, Math.max(0.32, 1.12 - (note.midi - 21) / 108));
  const stopTime = startTime + dur + releaseTime;

  const voiceGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const cutoffPeak = Math.min(13500, freq * (2.8 + vel * 7.2));
  filter.frequency.setValueAtTime(cutoffPeak, startTime);
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(220, freq * (1.35 + vel * 0.65)),
    startTime + Math.min(1.45, dur + 0.32)
  );
  filter.Q.value = 0.68;

  // Fundamental (triangle) + softly detuned unison (sine) + 2nd, 3rd & 4th harmonics
  const osc1 = ctx.createOscillator();
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, startTime);

  const osc1b = ctx.createOscillator();
  osc1b.type = 'sine';
  osc1b.frequency.setValueAtTime(freq * 1.00085, startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(freq * 2, startTime);

  const osc3 = ctx.createOscillator();
  osc3.type = 'sine';
  osc3.frequency.setValueAtTime(freq * 3, startTime);

  const osc4 = ctx.createOscillator();
  osc4.type = 'sine';
  osc4.frequency.setValueAtTime(freq * 4, startTime);

  const g1 = ctx.createGain();
  const g1b = ctx.createGain();
  const g2 = ctx.createGain();
  const g3 = ctx.createGain();
  const g4 = ctx.createGain();

  const registerBright = Math.max(0.35, Math.min(1.15, 1.15 - (note.midi - 28) / 72));
  const amp = 0.165 * Math.pow(vel, 1.22);
  g1.gain.value = 0.54;
  g1b.gain.value = 0.24;
  g2.gain.value = 0.24 * vel;
  g3.gain.value = 0.095 * vel * registerBright;
  g4.gain.value = 0.042 * vel * vel * registerBright;

  // Piano percussive attack + natural register decay + smooth release
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(amp, startTime + 0.0045);
  voiceGain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, amp * 0.4),
    startTime + Math.min(0.48, dur * 0.68 + 0.12)
  );
  voiceGain.gain.setValueAtTime(Math.max(0.0001, amp * 0.34), startTime + dur);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  // Subtle felt hammer strike transient
  const hammerSrc = ctx.createBufferSource();
  hammerSrc.buffer = getHammerNoiseBuffer(ctx);
  const hammerFilter = ctx.createBiquadFilter();
  hammerFilter.type = 'bandpass';
  hammerFilter.frequency.setValueAtTime(Math.min(4800, Math.max(700, freq * 3.1)), startTime);
  hammerFilter.Q.value = 1.2;
  const hammerGain = ctx.createGain();
  hammerGain.gain.setValueAtTime(0.045 * vel * vel, startTime);
  hammerGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.02);

  osc1.connect(g1);
  osc1b.connect(g1b);
  osc2.connect(g2);
  osc3.connect(g3);
  osc4.connect(g4);
  g1.connect(filter);
  g1b.connect(filter);
  g2.connect(filter);
  g3.connect(filter);
  g4.connect(filter);

  hammerSrc.connect(hammerFilter);
  hammerFilter.connect(hammerGain);
  hammerGain.connect(voiceGain);
  filter.connect(voiceGain);

  let outNode: AudioNode = voiceGain;
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(getMidiPanValue(note.midi), startTime);
    voiceGain.connect(panner);
    outNode = panner;
  }

  outNode.connect(destination);
  if (wetDestination) {
    outNode.connect(wetDestination);
  }

  osc1.start(startTime);
  osc1b.start(startTime);
  osc2.start(startTime);
  osc3.start(startTime);
  osc4.start(startTime);
  hammerSrc.start(startTime);
  osc1.stop(stopTime + 0.02);
  osc1b.stop(stopTime + 0.02);
  osc2.stop(stopTime + 0.02);
  osc3.stop(stopTime + 0.02);
  osc4.stop(stopTime + 0.02);
}

export class MidiAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private notes: MidiNote[] = [];
  private handFilter: 'both' | 'left' | 'right' = 'both';
  private isPlaying = false;
  private songTime = 0;
  private speed = 1;
  private volume = 0.85;
  private muted = false;
  private nextNoteIndex = 0;
  private lastTickPerf = 0;
  private timerId: number | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.82;

      this.wetBus = this.ctx.createGain();
      this.wetBus.gain.value = 0.26;

      const convolver = this.ctx.createConvolver();
      convolver.buffer = createReverbImpulse(this.ctx, 1.9, 2.8);

      this.dryBus.connect(compressor);
      this.wetBus.connect(convolver);
      convolver.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setNotes(notes: MidiNote[]): void {
    this.notes = notes;
    this.seek(this.songTime);
  }

  public setHandFilter(filter: 'both' | 'left' | 'right'): void {
    this.handFilter = filter;
  }

  public setSpeed(speed: number): void {
    this.speed = Math.max(0.25, Math.min(2.5, speed));
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = vol;
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : vol, this.ctx.currentTime, 0.02);
    }
  }

  public seek(timeSec: number): void {
    this.songTime = timeSec;
    // Binary search first note with time >= timeSec - 0.02
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.notes[mid].time < timeSec - 0.01) lo = mid + 1;
      else hi = mid;
    }
    this.nextNoteIndex = lo;
    this.lastTickPerf = performance.now();
  }

  public start(fromTimeSec: number): void {
    this.ensureContext();
    this.seek(fromTimeSec);
    this.isPlaying = true;
    this.lastTickPerf = performance.now();

    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
    }
    this.scheduleAhead();
    this.timerId = window.setInterval(() => this.scheduleAhead(), 25);
  }

  public syncSongTime(currentSongTime: number): void {
    // Keep audio clock softly aligned with RAF visual clock
    if (!this.isPlaying) return;
    this.songTime = currentSongTime;
    this.lastTickPerf = performance.now();
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private scheduleAhead(): void {
    if (!this.isPlaying || !this.ctx || !this.dryBus || !this.wetBus) return;
    const nowPerf = performance.now();
    const elapsed = ((nowPerf - this.lastTickPerf) / 1000) * this.speed;
    const approxSongTime = this.songTime + elapsed;
    const lookaheadSong = 0.14 * this.speed;
    const audioNow = this.ctx.currentTime;

    while (this.nextNoteIndex < this.notes.length) {
      const note = this.notes[this.nextNoteIndex];
      if (note.time > approxSongTime + lookaheadSong) break;

      const deltaSong = note.time - approxSongTime;
      const scheduleAt = Math.max(audioNow, audioNow + deltaSong / this.speed);

      if (deltaSong >= -0.05 && (this.handFilter === 'both' || note.hand === this.handFilter)) {
        schedulePianoNote(this.ctx, this.dryBus, note, scheduleAt, this.speed, this.wetBus);
      }
      this.nextNoteIndex++;
    }
  }
}

interface ActiveLiveVoice {
  isHeld: boolean;
  release: (fadeTime?: number) => void;
}

export class LivePianoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private pianoMuteGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private volume = 0.85;
  private muted = false;
  private pianoMuted = false;
  private sustainActive = false;
  private activeVoices: Map<number, ActiveLiveVoice> = new Map();

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.002;
      compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.pianoMuteGain = this.ctx.createGain();
      this.pianoMuteGain.gain.value = this.pianoMuted ? 0 : 1;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.84;

      this.wetBus = this.ctx.createGain();
      this.wetBus.gain.value = 0.24;

      const convolver = this.ctx.createConvolver();
      convolver.buffer = createReverbImpulse(this.ctx, 1.7, 2.8);

      this.dryBus.connect(compressor);
      this.wetBus.connect(convolver);
      convolver.connect(compressor);
      compressor.connect(this.pianoMuteGain);
      this.pianoMuteGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = vol;
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : vol, this.ctx.currentTime, 0.015);
    }
  }

  public setPianoMuted(pianoMuted: boolean): void {
    this.pianoMuted = pianoMuted;
    if (this.pianoMuteGain && this.ctx) {
      this.pianoMuteGain.gain.setTargetAtTime(pianoMuted ? 0 : 1, this.ctx.currentTime, 0.015);
    }
  }

  /**
   * Sample-accurate Web Audio lookahead scheduling for Loop Station & rhythm playback.
   */
  public scheduleNoteAt(
    midi: number,
    velocity = 0.8,
    delaySec = 0,
    durationSec = 0.35
  ): void {
    const ctx = this.ensureContext();
    if (!this.dryBus || !this.wetBus) return;
    const startTime = ctx.currentTime + Math.max(0, delaySec);
    schedulePianoNote(
      ctx,
      this.dryBus,
      {
        id: 0,
        midi,
        time: 0,
        duration: Math.max(0.08, durationSec),
        velocity: Math.max(0.08, Math.min(1, velocity)),
        track: 0,
        channel: 0,
        hand: midi < 60 ? 'left' : 'right',
      },
      startTime,
      1,
      this.wetBus
    );
  }

  public noteOn(midi: number, velocity = 0.8): void {
    const ctx = this.ensureContext();
    if (!this.dryBus || !this.wetBus) return;

    const existing = this.activeVoices.get(midi);
    if (existing) {
      existing.release(0.03);
      this.activeVoices.delete(midi);
    }

    const now = ctx.currentTime;
    const freq = midiToFreq(midi);
    const vel = Math.max(0.08, Math.min(1, velocity));

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoffPeak = Math.min(13500, freq * (2.8 + vel * 7.2));
    filter.frequency.setValueAtTime(cutoffPeak, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(240, freq * (1.4 + vel * 0.55)), now + 1.25);
    filter.Q.value = 0.68;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc1b = ctx.createOscillator();
    osc1b.type = 'sine';
    osc1b.frequency.setValueAtTime(freq * 1.00085, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);

    const osc4 = ctx.createOscillator();
    osc4.type = 'sine';
    osc4.frequency.setValueAtTime(freq * 4, now);

    const g1 = ctx.createGain();
    const g1b = ctx.createGain();
    const g2 = ctx.createGain();
    const g3 = ctx.createGain();
    const g4 = ctx.createGain();
    const registerBright = Math.max(0.35, Math.min(1.15, 1.15 - (midi - 28) / 72));
    g1.gain.value = 0.54;
    g1b.gain.value = 0.24;
    g2.gain.value = 0.24 * vel;
    g3.gain.value = 0.095 * vel * registerBright;
    g4.gain.value = 0.042 * vel * vel * registerBright;

    const amp = 0.195 * Math.pow(vel, 1.18);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(amp, now + 0.0045);
    // Natural acoustic piano decay while key is held
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.002, amp * 0.16), now + 3.0);

    // Subtle felt hammer transient
    const hammerSrc = ctx.createBufferSource();
    hammerSrc.buffer = getHammerNoiseBuffer(ctx);
    const hammerFilter = ctx.createBiquadFilter();
    hammerFilter.type = 'bandpass';
    hammerFilter.frequency.setValueAtTime(Math.min(4800, Math.max(700, freq * 3.1)), now);
    hammerFilter.Q.value = 1.2;
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.05 * vel * vel, now);
    hammerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.34;

    osc1.connect(g1);
    osc1b.connect(g1b);
    osc2.connect(g2);
    osc3.connect(g3);
    osc4.connect(g4);
    g1.connect(filter);
    g1b.connect(filter);
    g2.connect(filter);
    g3.connect(filter);
    g4.connect(filter);
    hammerSrc.connect(hammerFilter);
    hammerFilter.connect(hammerGain);
    hammerGain.connect(voiceGain);
    filter.connect(voiceGain);

    let outNode: AudioNode = voiceGain;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(getMidiPanValue(midi), now);
      voiceGain.connect(panner);
      outNode = panner;
    }

    outNode.connect(this.dryBus);
    outNode.connect(wetSend);
    wetSend.connect(this.wetBus);

    osc1.start(now);
    osc1b.start(now);
    osc2.start(now);
    osc3.start(now);
    osc4.start(now);
    hammerSrc.start(now);

    let stopped = false;
    const release = (fadeSec?: number) => {
      if (stopped || !this.ctx) return;
      stopped = true;
      const t = this.ctx.currentTime;
      const rel = fadeSec ?? Math.min(0.65, Math.max(0.22, 0.75 - (midi - 21) / 140));
      voiceGain.gain.cancelScheduledValues(t);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + rel);
      const stopAt = t + rel + 0.03;
      osc1.stop(stopAt);
      osc1b.stop(stopAt);
      osc2.stop(stopAt);
      osc3.stop(stopAt);
      osc4.stop(stopAt);
    };

    this.activeVoices.set(midi, { isHeld: true, release });
  }

  public noteOff(midi: number): void {
    const voice = this.activeVoices.get(midi);
    if (!voice) return;
    voice.isHeld = false;
    if (!this.sustainActive) {
      voice.release();
      this.activeVoices.delete(midi);
    }
  }

  public setSustain(pressed: boolean): void {
    this.sustainActive = pressed;
    if (!pressed) {
      this.activeVoices.forEach((voice, midi) => {
        if (!voice.isHeld) {
          voice.release();
          this.activeVoices.delete(midi);
        }
      });
    }
  }

  public playMetronomeClick(isDownbeat: boolean): void {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, now);
    gain.gain.setValueAtTime(isDownbeat ? 0.24 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public panic(): void {
    this.sustainActive = false;
    this.activeVoices.forEach((v) => v.release(0.04));
    this.activeVoices.clear();
  }

  public dispose(): void {
    this.panic();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

// Precomputed 4096-entry lookup tables for ultra-fast, zero-AudioNode offline piano synthesis
const WAVETABLE_SIZE = 4096;
const WAVETABLE_MASK = WAVETABLE_SIZE - 1;
const SINE_TABLE = new Float32Array(WAVETABLE_SIZE);
const TRI_TABLE = new Float32Array(WAVETABLE_SIZE);
for (let i = 0; i < WAVETABLE_SIZE; i++) {
  const phase = i / WAVETABLE_SIZE;
  SINE_TABLE[i] = Math.sin(phase * Math.PI * 2);
  TRI_TABLE[i] = phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4;
}

function createAudioBufferFromChannels(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): AudioBuffer {
  const frameCount = left.length;
  let buffer: AudioBuffer;
  if (typeof AudioBuffer !== 'undefined') {
    try {
      buffer = new AudioBuffer({
        length: frameCount,
        numberOfChannels: 2,
        sampleRate,
      });
    } catch {
      const ctx = new OfflineAudioContext(2, 1, sampleRate);
      buffer = ctx.createBuffer(2, frameCount, sampleRate);
    }
  } else {
    const ctx = new OfflineAudioContext(2, 1, sampleRate);
    buffer = ctx.createBuffer(2, frameCount, sampleRate);
  }
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}

/**
 * Resolve effective release time of a note taking MIDI CC64 sustain pedal intervals into account.
 */
function resolveSustainedDuration(
  noteStart: number,
  noteDur: number,
  sustainEvents: ParsedMidi['sustainEvents']
): number {
  const rawEnd = noteStart + noteDur;
  if (!sustainEvents || sustainEvents.length === 0) return noteDur;

  // Binary search last sustain event at or before rawEnd
  let lo = 0;
  let hi = sustainEvents.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sustainEvents[mid].time <= rawEnd) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx < 0 || sustainEvents[idx].value < 0.5) return noteDur;

  // Pedal is held at rawEnd -> extend until next sustain release event
  for (let i = idx + 1; i < sustainEvents.length; i++) {
    if (sustainEvents[i].value < 0.5) {
      return Math.min(7.5, Math.max(noteDur, sustainEvents[i].time - noteStart));
    }
  }
  return Math.min(7.5, noteDur + 2.0);
}

/**
 * Zero-AudioNode, time-sliced stereo piano PCM synthesizer for offline MP4 export.
 * Features detuned unison strings, felt hammer transient, dynamic brightness decay,
 * sustain pedal support, clip window slicing, and concert-hall stereo ambience.
 */
export async function renderMidiToAudioBuffer(
  parsedMidi: ParsedMidi,
  leadInSeconds: number,
  tailOutSeconds: number,
  sampleRate = 48000,
  options?: {
    signal?: AbortSignal;
    onProgress?: (fraction: number) => void;
    clipStartSec?: number;
    clipEndSec?: number;
  }
): Promise<AudioBuffer> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;

  const clipStart = Math.max(0, options?.clipStartSec ?? 0);
  const clipEnd = Math.min(
    parsedMidi.duration,
    options?.clipEndSec !== undefined && options.clipEndSec > clipStart
      ? options.clipEndSec
      : parsedMidi.duration
  );
  const clipSpan = Math.max(0.1, clipEnd - clipStart);
  const totalDuration = leadInSeconds + clipSpan + tailOutSeconds;
  const frameCount = Math.max(1, Math.ceil(totalDuration * sampleRate));
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);

  const notes = parsedMidi.notes;
  const sustainEvents = parsedMidi.sustainEvents ?? [];
  const totalNotes = notes.length;
  const invRate = 1 / sampleRate;
  const phaseScale = WAVETABLE_SIZE * invRate;

  let lastYieldMs = performance.now();
  let noiseSeed = 133791;

  for (let nIdx = 0; nIdx < totalNotes; nIdx++) {
    if ((nIdx & 31) === 0) {
      if (signal?.aborted) {
        throw new DOMException('Export aborted', 'AbortError');
      }
      const nowMs = performance.now();
      if (nowMs - lastYieldMs >= 16) {
        onProgress?.((nIdx / Math.max(1, totalNotes)) * 0.78);
        await new Promise((r) => setTimeout(r, 0));
        lastYieldMs = performance.now();
      }
    }

    const note = notes[nIdx];
    if (note.time > clipEnd + 0.02) break;
    if (note.time < clipStart - 0.04) continue;

    const startSec = leadInSeconds + (note.time - clipStart);
    if (startSec < 0 || startSec >= totalDuration - 0.04) continue;

    const startSample = Math.floor(startSec * sampleRate);
    const vel = Math.max(0.08, Math.min(1, note.velocity));
    const sustainedDur = resolveSustainedDuration(note.time, note.duration, sustainEvents);
    const durSec = Math.max(0.08, Math.min(7.5, sustainedDur));
    const releaseSec = Math.min(1.2, Math.max(0.26, 0.98 - (note.midi - 21) / 112));

    const holdSamples = Math.floor(durSec * sampleRate);
    const releaseSamples = Math.floor(releaseSec * sampleRate);
    const totalNoteSamples = Math.min(frameCount - startSample, holdSamples + releaseSamples);
    if (totalNoteSamples <= 0) continue;

    const freq = midiToFreq(note.midi);
    const inc1 = freq * phaseScale;
    const inc1b = inc1 * 1.00085;
    const inc2 = inc1 * 2;
    const inc3 = inc1 * 3;
    const inc4 = inc1 * 4;

    // Gentle acoustic grand piano stereo image: bass slightly left, treble slightly right
    const panNorm = getMidiPanValue(note.midi);
    const gainL = Math.cos(((panNorm + 1) * Math.PI) / 4);
    const gainR = Math.sin(((panNorm + 1) * Math.PI) / 4);

    const registerBright = Math.max(0.35, Math.min(1.15, 1.15 - (note.midi - 28) / 72));
    const amp = 0.165 * Math.pow(vel, 1.22);
    const h2Amp = 0.24 * vel;
    const h3Amp = 0.095 * vel * registerBright;
    const h4Amp = 0.042 * vel * vel * registerBright;

    const attackSamples = Math.max(1, Math.floor(0.0048 * sampleRate));
    const hammerSamples = Math.floor(0.015 * sampleRate);
    const hammerAmp = 0.07 * vel * vel;
    // Natural register-dependent decay rate (high notes decay faster like real piano strings)
    const decayPerSample = Math.exp(-invRate * (1.15 + Math.max(0, (note.midi - 36) / 48) * 1.48));
    const releasePerSample = Math.exp(-5.4 / Math.max(1, releaseSamples));

    // Dynamic 1-pole lowpass smoothing: starts bright on hammer hit, settles warm
    const cutoffBrightHz = Math.min(12500, Math.max(460, freq * (2.8 + vel * 5.2)));
    const cutoffWarmHz = Math.min(6000, Math.max(300, freq * 1.55));
    const lpAlphaStart = Math.min(0.94, (2 * Math.PI * cutoffBrightHz) / (2 * Math.PI * cutoffBrightHz + sampleRate));
    const lpAlphaEnd = Math.min(0.82, (2 * Math.PI * cutoffWarmHz) / (2 * Math.PI * cutoffWarmHz + sampleRate));
    const lpDecaySamples = Math.max(1, Math.floor(0.55 * sampleRate));

    let ph1 = 0;
    let ph1b = 0;
    let ph2 = 0;
    let ph3 = 0;
    let ph4 = 0;
    let env = 0;
    let lpState = 0;
    let hammerLp = 0;
    const attackStep = amp / attackSamples;

    for (let i = 0; i < totalNoteSamples; i++) {
      if (i < attackSamples) {
        env += attackStep;
      } else if (i < holdSamples) {
        env *= decayPerSample;
      } else {
        env *= releasePerSample;
        if (env < 0.00014) break;
      }

      const raw =
        0.54 * TRI_TABLE[ph1 & WAVETABLE_MASK] +
        0.24 * SINE_TABLE[ph1b & WAVETABLE_MASK] +
        h2Amp * SINE_TABLE[ph2 & WAVETABLE_MASK] +
        h3Amp * SINE_TABLE[ph3 & WAVETABLE_MASK] +
        h4Amp * SINE_TABLE[ph4 & WAVETABLE_MASK];

      const brightT = i < lpDecaySamples ? 1 - i / lpDecaySamples : 0;
      const lpAlpha = lpAlphaEnd + (lpAlphaStart - lpAlphaEnd) * brightT;
      lpState += lpAlpha * (raw - lpState);
      let sample = lpState * env;

      if (i < hammerSamples) {
        // Fast deterministic LCG noise for soft felt hammer transient
        noiseSeed = (noiseSeed * 1664525 + 1013904223) | 0;
        const rnd = (noiseSeed >>> 16) / 32768 - 1;
        hammerLp += 0.28 * (rnd - hammerLp);
        const hEnv = 1 - i / hammerSamples;
        sample += hammerLp * hammerAmp * hEnv * hEnv;
      }

      const idx = startSample + i;
      left[idx] += sample * gainL;
      right[idx] += sample * gainR;

      ph1 += inc1;
      ph1b += inc1b;
      ph2 += inc2;
      ph3 += inc3;
      ph4 += inc4;
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Export aborted', 'AbortError');
  }
  onProgress?.(0.8);
  await new Promise((r) => setTimeout(r, 0));

  // Lightweight stereo concert-hall ambience (4 parallel comb delays) + smooth soft limiter
  const d1 = Math.floor(0.0297 * sampleRate);
  const d2 = Math.floor(0.0371 * sampleRate);
  const d3 = Math.floor(0.0411 * sampleRate);
  const d4 = Math.floor(0.0437 * sampleRate);
  const c1 = new Float32Array(d1);
  const c2 = new Float32Array(d2);
  const c3 = new Float32Array(d3);
  const c4 = new Float32Array(d4);
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let p4 = 0;
  let lpWetL = 0;
  let lpWetR = 0;

  const postChunkSize = 96_000; // 2 seconds per chunk
  for (let start = 0; start < frameCount; start += postChunkSize) {
    if (signal?.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
    const end = Math.min(frameCount, start + postChunkSize);
    for (let i = start; i < end; i++) {
      const dryL = left[i];
      const dryR = right[i];
      const monoIn = (dryL + dryR) * 0.5;

      const y1 = c1[p1];
      const y2 = c2[p2];
      const y3 = c3[p3];
      const y4 = c4[p4];

      c1[p1] = monoIn + y1 * 0.72;
      c2[p2] = monoIn + y2 * 0.7;
      c3[p3] = monoIn + y3 * 0.68;
      c4[p4] = monoIn + y4 * 0.66;

      if (++p1 >= d1) p1 = 0;
      if (++p2 >= d2) p2 = 0;
      if (++p3 >= d3) p3 = 0;
      if (++p4 >= d4) p4 = 0;

      // Damped stereo reverb taps
      lpWetL += 0.35 * ((y1 + y3) * 0.5 - lpWetL);
      lpWetR += 0.35 * ((y2 + y4) * 0.5 - lpWetR);

      const mixL = dryL * 0.88 + lpWetL * 0.22;
      const mixR = dryR * 0.88 + lpWetR * 0.22;

      // Gentle soft-clipping limiter (preserves clarity in dense fortissimo chords)
      left[i] = Math.abs(mixL) > 0.72 ? Math.tanh(mixL * 1.15) * 0.92 : mixL;
      right[i] = Math.abs(mixR) > 0.72 ? Math.tanh(mixR * 1.15) * 0.92 : mixR;
    }

    onProgress?.(0.8 + (end / frameCount) * 0.2);
    await new Promise((r) => setTimeout(r, 0));
  }

  return createAudioBufferFromChannels(left, right, sampleRate);
}

export class CustomAudioTrackPlayer {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;

  private isPlaying = false;
  private songTime = 0;
  private startAudioCtxTime = 0;
  private startSongTime = 0;
  private speed = 1;
  private volume = 0.85;
  private muted = false;
  private offsetSec = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.gainNode.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async loadBytes(bytes: Uint8Array | null | undefined): Promise<number | null> {
    this.stop();
    if (!bytes || bytes.byteLength === 0) {
      this.buffer = null;
      return null;
    }
    const ctx = this.ensureContext();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.buffer = await ctx.decodeAudioData(copy.buffer);
    return this.buffer.duration;
  }

  public hasBuffer(): boolean {
    return this.buffer !== null;
  }

  public getDuration(): number {
    return this.buffer?.duration ?? 0;
  }

  public setSpeed(speed: number): void {
    const nextSpeed = Math.max(0.25, Math.min(2.5, speed));
    if (Math.abs(nextSpeed - this.speed) < 0.001) return;
    this.speed = nextSpeed;
    if (this.source && this.ctx) {
      this.source.playbackRate.setValueAtTime(nextSpeed, this.ctx.currentTime);
    }
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = vol;
    this.muted = muted;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(muted ? 0 : vol, this.ctx.currentTime, 0.02);
    }
  }

  public setOffsetSec(offsetSec: number): void {
    const wasPlaying = this.isPlaying;
    const currentT = this.songTime;
    this.offsetSec = offsetSec;
    if (wasPlaying) {
      this.start(currentT);
    }
  }

  public start(fromSongTimeSec: number): void {
    this.stopSourceOnly();
    this.songTime = fromSongTimeSec;
    this.isPlaying = true;
    if (!this.buffer) return;

    const ctx = this.ensureContext();
    if (!this.gainNode) return;

    const audioPos = fromSongTimeSec - this.offsetSec;
    if (audioPos >= this.buffer.duration) {
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.speed;
    src.connect(this.gainNode);

    const now = ctx.currentTime;
    if (audioPos >= 0) {
      src.start(now, audioPos);
    } else {
      const delayReal = (-audioPos) / this.speed;
      src.start(now + delayReal, 0);
    }
    this.source = src;
    this.startAudioCtxTime = now;
    this.startSongTime = fromSongTimeSec;
  }

  public syncSongTime(currentSongTime: number): void {
    this.songTime = currentSongTime;
    if (!this.isPlaying || !this.ctx || !this.buffer) return;
    const expectedSongTime =
      this.startSongTime + (this.ctx.currentTime - this.startAudioCtxTime) * this.speed;
    if (Math.abs(expectedSongTime - currentSongTime) > 0.18) {
      this.start(currentSongTime);
    }
  }

  public seek(timeSec: number): void {
    this.songTime = timeSec;
    if (this.isPlaying) {
      this.start(timeSec);
    }
  }

  private stopSourceOnly(): void {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        // Ignore already stopped
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  public stop(): void {
    this.isPlaying = false;
    this.stopSourceOnly();
  }

  public dispose(): void {
    this.stop();
    this.buffer = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.gainNode = null;
    }
  }
}

