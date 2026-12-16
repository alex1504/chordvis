import { InstrumentId, MidiNote, ParsedMidi } from '../types/visualizer';
import {
  DEFAULT_INSTRUMENT_ID,
  DecodedSampleEntry,
  SAMPLED_SPECS,
  SampleSpec,
  findNearestSample,
  getLoadedInstrumentSamples,
  normalizeInstrumentId,
  preloadInstrumentSamples,
} from './instruments';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const reverbImpulsePcmCache = new Map<string, [Float32Array, Float32Array]>();

function createReverbImpulse(ctx: BaseAudioContext, seconds = 1.8, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const key = `${rate}|${length}|${decay.toFixed(2)}`;
  let cached = reverbImpulsePcmCache.get(key);
  if (!cached) {
    const left = new Float32Array(length);
    const right = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      left[i] = (Math.random() * 2 - 1) * env;
      right[i] = (Math.random() * 2 - 1) * env;
    }
    if (reverbImpulsePcmCache.size >= 8) {
      const oldest = reverbImpulsePcmCache.keys().next().value;
      if (oldest !== undefined) reverbImpulsePcmCache.delete(oldest);
    }
    cached = [left, right];
    reverbImpulsePcmCache.set(key, cached);
  }
  const impulse = ctx.createBuffer(2, length, rate);
  impulse.getChannelData(0).set(cached[0]);
  impulse.getChannelData(1).set(cached[1]);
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

function getMidiPanValue(midi: number, width = 0.36): number {
  return Math.max(-width, Math.min(width, ((midi - 60) / 44) * width));
}

function connectWithPanAndWet(
  ctx: BaseAudioContext,
  node: AudioNode,
  midi: number,
  startTime: number,
  dryDestination: AudioNode,
  wetDestination: AudioNode | undefined,
  wetLevel: number,
  stereoWidth = 0.34
): void {
  let outNode: AudioNode = node;
  if (typeof ctx.createStereoPanner === 'function' && stereoWidth > 0) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(getMidiPanValue(midi, stereoWidth), startTime);
    node.connect(panner);
    outNode = panner;
  }
  outNode.connect(dryDestination);
  if (wetDestination && wetLevel > 0.001) {
    const send = ctx.createGain();
    send.gain.value = wetLevel;
    outNode.connect(send);
    send.connect(wetDestination);
  }
}

interface ActiveLiveVoice {
  isHeld: boolean;
  release: (fadeTime?: number) => void;
}

// ── Sampled HD Voice Trigger (Scheduled + Live) ───────────────────────────────

function startSampledVoice(
  ctx: BaseAudioContext,
  dryBus: AudioNode,
  wetBus: AudioNode | undefined,
  midi: number,
  velocity: number,
  startTime: number,
  entries: DecodedSampleEntry[],
  spec: SampleSpec,
  scheduledDurationSec?: number
): ActiveLiveVoice | null {
  const nearest = findNearestSample(entries, midi);
  if (!nearest) return null;

  const vel = Math.max(0.08, Math.min(1, velocity));
  const src = ctx.createBufferSource();
  src.buffer = nearest.buffer;
  const playbackRate = Math.pow(2, (midi - nearest.midi) / 12);
  src.playbackRate.setValueAtTime(playbackRate, startTime);

  const voiceGain = ctx.createGain();
  const amp = spec.gain * Math.pow(vel, 1.15);
  const attack = Math.max(0.0015, spec.attackSec);
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(amp, startTime + attack);

  // Optional tonal shaping (e.g., intimate felt upright lowpass + warm body shelf)
  let chainHead: AudioNode = src;
  if (spec.warmShelfDb) {
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'lowshelf';
    shelf.frequency.setValueAtTime(280, startTime);
    shelf.gain.setValueAtTime(spec.warmShelfDb, startTime);
    chainHead.connect(shelf);
    chainHead = shelf;
  }
  if (spec.lowpassHz) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    // Brighter on higher velocity strikes, softer on quiet notes
    const cutoff = Math.min(14000, spec.lowpassHz * (0.72 + vel * 0.55));
    lp.frequency.setValueAtTime(cutoff, startTime);
    lp.Q.value = 0.6;
    chainHead.connect(lp);
    chainHead = lp;
  }

  chainHead.connect(voiceGain);
  connectWithPanAndWet(
    ctx,
    voiceGain,
    midi,
    startTime,
    dryBus,
    wetBus,
    spec.reverbWet,
    spec.stereoWidth
  );

  src.start(startTime);

  const samplePlayableDur = nearest.buffer.duration / playbackRate;

  if (scheduledDurationSec !== undefined) {
    const holdDur = Math.max(0.06, scheduledDurationSec);
    const rel = Math.max(0.18, spec.releaseSec * (spec.folder === 'piano' ? Math.max(0.45, 1.1 - (midi - 21) / 110) : 1));
    const releaseStart = startTime + Math.min(holdDur, Math.max(0.05, samplePlayableDur - 0.08));
    const stopAt = Math.min(startTime + samplePlayableDur + 0.04, releaseStart + rel + 0.04);

    voiceGain.gain.setValueAtTime(amp, releaseStart);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + rel);
    try {
      src.stop(stopAt);
    } catch {
      // ignore
    }
    return null;
  }

  let stopped = false;
  const release = (fadeSec?: number) => {
    if (stopped) return;
    stopped = true;
    const t = Math.max(ctx.currentTime, startTime + 0.005);
    const rel =
      fadeSec ??
      Math.max(
        0.16,
        spec.releaseSec * (spec.folder === 'piano' ? Math.max(0.45, 1.0 - (midi - 21) / 120) : 0.85)
      );
    voiceGain.gain.cancelScheduledValues(t);
    voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + rel);
    try {
      src.stop(t + rel + 0.04);
    } catch {
      // ignore already ended
    }
  };

  return { isHeld: true, release };
}

// ── Synthesized Multi-Timbre Voice Trigger (All 13 Instruments / Fallbacks) ───

function createRealTimeSynthVoice(
  ctx: BaseAudioContext,
  dryBus: AudioNode,
  wetBus: AudioNode | undefined,
  instrumentId: InstrumentId,
  midi: number,
  velocity: number,
  startTime: number,
  scheduledDurationSec?: number
): ActiveLiveVoice | null {
  const freq = midiToFreq(midi);
  const vel = Math.max(0.08, Math.min(1, velocity));
  const stoppables: AudioScheduledSourceNode[] = [];
  const voiceGain = ctx.createGain();
  const isScheduled = scheduledDurationSec !== undefined;
  const holdDur = Math.max(0.08, scheduledDurationSec ?? 2.8);

  let defaultRelease = 0.55;
  let wetLevel = 0.24;
  let stereoWidth = 0.34;

  const scheduleStop = (relSec: number) => {
    const releaseStart = startTime + holdDur;
    const stopAt = releaseStart + relSec + 0.04;
    voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value || 0.08), releaseStart);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + relSec);
    for (const s of stoppables) {
      try {
        s.stop(stopAt);
      } catch {
        // ignore
      }
    }
  };

  // Helper to wire FM synth voices (Digital, Rhodes, Marimba, Bells)
  const buildFmVoice = (opts: {
    harmonicity: number;
    modIndex: number;
    modType: OscillatorType;
    modDecay: number;
    modSustainRatio: number;
    amp: number;
    attack: number;
    decay: number;
    sustainRatio: number;
    release: number;
    wet: number;
    chorusCents?: number;
    lowpassHz?: number;
    percussive?: boolean;
  }) => {
    defaultRelease = opts.release;
    wetLevel = opts.wet;

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, startTime);

    const mod = ctx.createOscillator();
    mod.type = opts.modType;
    mod.frequency.setValueAtTime(freq * opts.harmonicity, startTime);

    const modGain = ctx.createGain();
    const peakModHz = freq * opts.harmonicity * opts.modIndex * (0.35 + vel * 0.65);
    modGain.gain.setValueAtTime(Math.max(0.01, peakModHz), startTime);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(0.01, peakModHz * Math.max(0.002, opts.modSustainRatio)),
      startTime + opts.modDecay
    );

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const sumNode = ctx.createGain();
    sumNode.gain.value = 1;
    carrier.connect(sumNode);
    stoppables.push(carrier, mod);

    if (opts.chorusCents && opts.chorusCents > 0) {
      const chorusOsc = ctx.createOscillator();
      chorusOsc.type = 'sine';
      chorusOsc.frequency.setValueAtTime(freq, startTime);
      chorusOsc.detune.setValueAtTime(opts.chorusCents, startTime);
      const chorusGain = ctx.createGain();
      chorusGain.gain.value = 0.42;
      chorusOsc.connect(chorusGain);
      chorusGain.connect(sumNode);
      stoppables.push(chorusOsc);
    }

    if (opts.lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(14000, opts.lowpassHz * (0.65 + vel * 0.55)), startTime);
      lp.Q.value = 0.7;
      sumNode.connect(lp);
      lp.connect(voiceGain);
    } else {
      sumNode.connect(voiceGain);
    }

    const peak = opts.amp * Math.pow(vel, 1.15);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + opts.attack);

    if (opts.percussive) {
      const totalDecay = opts.decay;
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, startTime + opts.attack + totalDecay);
      if (isScheduled) {
        const stopAt = startTime + Math.max(holdDur + opts.release, opts.attack + totalDecay) + 0.05;
        for (const s of stoppables) {
          s.start(startTime);
          s.stop(stopAt);
        }
        connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
        return true; // already started & scheduled
      }
    } else {
      const sustainLevel = Math.max(0.0005, peak * opts.sustainRatio);
      voiceGain.gain.exponentialRampToValueAtTime(sustainLevel, startTime + opts.attack + opts.decay);
    }

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);

    if (isScheduled) {
      const releaseStart = startTime + holdDur;
      const levelAtRel = Math.max(0.0004, peak * Math.max(0.08, opts.sustainRatio));
      voiceGain.gain.setValueAtTime(levelAtRel, releaseStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, releaseStart + opts.release);
      for (const s of stoppables) {
        s.stop(releaseStart + opts.release + 0.04);
      }
      return true;
    }
    return false;
  };

  if (instrumentId === 'digital') {
    const handled = buildFmVoice({
      harmonicity: 1.0,
      modIndex: 2.5,
      modType: 'sine',
      modDecay: 0.34,
      modSustainRatio: 0.04,
      amp: 0.24,
      attack: 0.003,
      decay: 0.9,
      sustainRatio: 0.24,
      release: 0.78,
      wet: 0.2,
      chorusCents: 4.5,
      lowpassHz: 7500,
    });
    if (handled) return null;
  } else if (instrumentId === 'rhodes') {
    const handled = buildFmVoice({
      harmonicity: 3.0,
      modIndex: 2.1,
      modType: 'sine',
      modDecay: 0.28,
      modSustainRatio: 0.03,
      amp: 0.26,
      attack: 0.0025,
      decay: 1.1,
      sustainRatio: 0.18,
      release: 0.9,
      wet: 0.26,
      chorusCents: 7,
      lowpassHz: 3800,
    });
    if (handled) return null;
  } else if (instrumentId === 'marimba') {
    const handled = buildFmVoice({
      harmonicity: 4.0,
      modIndex: 2.8,
      modType: 'triangle',
      modDecay: 0.075,
      modSustainRatio: 0.005,
      amp: 0.34,
      attack: 0.0015,
      decay: 0.28,
      sustainRatio: 0.002,
      release: 0.22,
      wet: 0.22,
      percussive: true,
    });
    if (handled) return null;
  } else if (instrumentId === 'bells') {
    const handled = buildFmVoice({
      harmonicity: 3.01,
      modIndex: 2.6,
      modType: 'sine',
      modDecay: 0.65,
      modSustainRatio: 0.08,
      amp: 0.22,
      attack: 0.002,
      decay: 2.4,
      sustainRatio: 0.002,
      release: 1.8,
      wet: 0.44,
      percussive: true,
    });
    if (handled) return null;
  } else if (instrumentId === 'strings' || instrumentId === 'violin') {
    defaultRelease = 1.15;
    wetLevel = 0.36;
    stereoWidth = 0.42;
    const detunes = [-16, -5, 6, 17];
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(5200, 1400 + vel * 1800), startTime);
    lp.Q.value = 0.7;

    for (const cents of detunes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, startTime);
      osc.detune.setValueAtTime(cents, startTime);
      const g = ctx.createGain();
      g.gain.value = 0.25;
      osc.connect(g);
      g.connect(lp);
      stoppables.push(osc);
    }
    lp.connect(voiceGain);
    const peak = 0.16 * Math.pow(vel, 1.1);
    const attack = Math.min(0.28, holdDur * 0.45);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + attack);
    voiceGain.gain.setValueAtTime(peak * 0.88, startTime + attack + 0.12);

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);
    if (isScheduled) {
      const relStart = startTime + holdDur;
      voiceGain.gain.setValueAtTime(peak * 0.85, relStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, relStart + defaultRelease);
      for (const s of stoppables) s.stop(relStart + defaultRelease + 0.04);
      return null;
    }
  } else if (instrumentId === 'pad') {
    defaultRelease = 1.5;
    wetLevel = 0.45;
    stereoWidth = 0.48;
    const detunes = [-13, 0, 13];
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(3200, 950 + vel * 1100), startTime);
    lp.Q.value = 0.55;

    detunes.forEach((cents, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, startTime);
      osc.detune.setValueAtTime(cents, startTime);
      const g = ctx.createGain();
      g.gain.value = idx === 1 ? 0.42 : 0.26;
      osc.connect(g);
      g.connect(lp);
      stoppables.push(osc);
    });
    lp.connect(voiceGain);

    const peak = 0.17 * Math.pow(vel, 1.05);
    const attack = Math.min(0.45, holdDur * 0.55);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + attack);

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);
    if (isScheduled) {
      const relStart = startTime + holdDur;
      voiceGain.gain.setValueAtTime(peak * 0.9, relStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, relStart + defaultRelease);
      for (const s of stoppables) s.stop(relStart + defaultRelease + 0.04);
      return null;
    }
  } else if (instrumentId === 'pluck' || instrumentId === 'guitar') {
    defaultRelease = 0.45;
    wetLevel = 0.22;
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, startTime);
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const g1 = ctx.createGain();
    g1.gain.value = 0.72;
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(11000, freq * (5 + vel * 6)), startTime);
    lp.frequency.exponentialRampToValueAtTime(Math.max(360, freq * 1.4), startTime + 0.22);
    lp.Q.value = 1.1;

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(lp);
    g2.connect(lp);
    lp.connect(voiceGain);
    stoppables.push(osc1, osc2);

    const peak = 0.22 * Math.pow(vel, 1.15);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.0025);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0004, peak * 0.06), startTime + 0.55);

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);
    if (isScheduled) {
      const stopAt = startTime + Math.max(holdDur, 0.45) + defaultRelease + 0.04;
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopAt - 0.03);
      for (const s of stoppables) s.stop(stopAt);
      return null;
    }
  } else if (instrumentId === 'bass') {
    defaultRelease = 0.26;
    wetLevel = 0.06;
    stereoWidth = 0.08;
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, startTime);
    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(freq, startTime);

    const g1 = ctx.createGain();
    g1.gain.value = 0.65;
    const gSub = ctx.createGain();
    gSub.gain.value = 0.45;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(1800, 480 + vel * 820), startTime);
    lp.Q.value = 0.9;

    osc1.connect(g1);
    oscSub.connect(gSub);
    g1.connect(lp);
    gSub.connect(lp);
    lp.connect(voiceGain);
    stoppables.push(osc1, oscSub);

    const peak = 0.22 * Math.pow(vel, 1.1);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.006);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.002, peak * 0.72), startTime + 0.3);

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);
    if (isScheduled) {
      const relStart = startTime + holdDur;
      voiceGain.gain.setValueAtTime(peak * 0.7, relStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, relStart + defaultRelease);
      for (const s of stoppables) s.stop(relStart + defaultRelease + 0.04);
      return null;
    }
  } else if (instrumentId === 'flute') {
    // Breathy soft triangle fallback while flute samples load
    defaultRelease = 0.45;
    wetLevel = 0.28;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(4800, freq * 3.2), startTime);
    osc.connect(lp);
    lp.connect(voiceGain);
    stoppables.push(osc);

    const peak = 0.21 * Math.pow(vel, 1.1);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.045);

    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    osc.start(startTime);
    if (isScheduled) {
      const relStart = startTime + holdDur;
      voiceGain.gain.setValueAtTime(peak * 0.9, relStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, relStart + defaultRelease);
      osc.stop(relStart + defaultRelease + 0.04);
      return null;
    }
  } else {
    // Multi-harmonic acoustic piano synth fallback (piano / upright while samples load)
    const isUpright = instrumentId === 'upright';
    defaultRelease = Math.min(isUpright ? 0.65 : 1.15, Math.max(0.24, (isUpright ? 0.78 : 1.05) - (midi - 21) / 118));
    wetLevel = isUpright ? 0.15 : 0.28;
    stereoWidth = isUpright ? 0.2 : 0.36;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoffPeak = Math.min(isUpright ? 5200 : 13500, freq * (2.6 + vel * (isUpright ? 4.4 : 7.0)));
    filter.frequency.setValueAtTime(cutoffPeak, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(220, freq * (1.35 + vel * 0.58)),
      startTime + Math.min(1.35, holdDur + 0.32)
    );
    filter.Q.value = 0.68;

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
    const registerBright = Math.max(0.35, Math.min(1.15, 1.15 - (midi - 28) / 72));
    g1.gain.value = 0.54;
    g1b.gain.value = 0.24;
    g2.gain.value = 0.24 * vel;
    g3.gain.value = 0.095 * vel * registerBright;
    g4.gain.value = 0.042 * vel * vel * registerBright;

    const amp = 0.18 * Math.pow(vel, 1.2);
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(amp, startTime + 0.0045);
    voiceGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0004, amp * (isScheduled ? 0.38 : 0.16)),
      startTime + (isScheduled ? Math.min(0.48, holdDur * 0.68 + 0.12) : 3.0)
    );

    const hammerSrc = ctx.createBufferSource();
    hammerSrc.buffer = getHammerNoiseBuffer(ctx);
    const hammerFilter = ctx.createBiquadFilter();
    hammerFilter.type = 'bandpass';
    hammerFilter.frequency.setValueAtTime(Math.min(4800, Math.max(700, freq * 3.1)), startTime);
    hammerFilter.Q.value = 1.2;
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.048 * vel * vel, startTime);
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

    stoppables.push(osc1, osc1b, osc2, osc3, osc4);
    connectWithPanAndWet(ctx, voiceGain, midi, startTime, dryBus, wetBus, wetLevel, stereoWidth);
    for (const s of stoppables) s.start(startTime);
    hammerSrc.start(startTime);

    if (isScheduled) {
      scheduleStop(defaultRelease);
      return null;
    }
  }

  let stopped = false;
  const release = (fadeSec?: number) => {
    if (stopped) return;
    stopped = true;
    const t = Math.max(ctx.currentTime, startTime + 0.005);
    const rel = fadeSec ?? defaultRelease;
    voiceGain.gain.cancelScheduledValues(t);
    voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + rel);
    const stopAt = t + rel + 0.04;
    for (const s of stoppables) {
      try {
        s.stop(stopAt);
      } catch {
        // ignore
      }
    }
  };

  return { isHeld: true, release };
}

function scheduleInstrumentNote(
  ctx: BaseAudioContext,
  dryBus: AudioNode,
  wetBus: AudioNode | undefined,
  instrumentId: InstrumentId,
  note: MidiNote,
  startTime: number,
  speedMultiplier = 1
): void {
  const dur = Math.max(0.08, note.duration / speedMultiplier);
  const spec = SAMPLED_SPECS[instrumentId];
  if (spec) {
    const entries = getLoadedInstrumentSamples(instrumentId);
    if (entries && entries.length > 0) {
      startSampledVoice(ctx, dryBus, wetBus, note.midi, note.velocity, startTime, entries, spec, dur);
      return;
    }
  }
  createRealTimeSynthVoice(ctx, dryBus, wetBus, instrumentId, note.midi, note.velocity, startTime, dur);
}

// ── MidiAudioEngine (Song / Studio / Practice Playback) ───────────────────────

export class MidiAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private notes: MidiNote[] = [];
  private handFilter: 'both' | 'left' | 'right' = 'both';
  private instrumentId: InstrumentId = DEFAULT_INSTRUMENT_ID;
  private isPlaying = false;
  private songTime = 0;
  private speed = 1;
  private volume = 0.85;
  private muted = false;
  private nextNoteIndex = 0;
  private lastTickPerf = 0;
  private timerId: number | null = null;
  private scheduledVoiceEnds: number[] = [];
  private static readonly MAX_POLYPHONY = 56;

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
      compressor.attack.value = 0.003;
      compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.86;

      this.wetBus = this.ctx.createGain();
      this.wetBus.gain.value = 0.82;

      const convolver = this.ctx.createConvolver();
      convolver.buffer = createReverbImpulse(this.ctx, 1.9, 2.7);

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

  public getInstrument(): InstrumentId {
    return this.instrumentId;
  }

  public setInstrument(id: InstrumentId): void {
    const next = normalizeInstrumentId(id);
    this.instrumentId = next;
    if (SAMPLED_SPECS[next]) {
      void preloadInstrumentSamples(next, this.ctx ?? undefined);
    }
  }

  private sustainEvents: ParsedMidi['sustainEvents'] = [];

  public setNotes(notes: MidiNote[], sustainEvents: ParsedMidi['sustainEvents'] = []): void {
    this.notes = notes;
    this.sustainEvents = sustainEvents ?? [];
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
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.notes[mid].time < timeSec - 0.01) lo = mid + 1;
      else hi = mid;
    }
    this.nextNoteIndex = lo;
    this.scheduledVoiceEnds.length = 0;
    this.lastTickPerf = performance.now();
  }

  public start(fromTimeSec: number): void {
    const ctx = this.ensureContext();
    if (SAMPLED_SPECS[this.instrumentId]) {
      void preloadInstrumentSamples(this.instrumentId, ctx);
    }
    this.seek(fromTimeSec);
    this.isPlaying = true;
    this.lastTickPerf = performance.now();

    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
    }
    this.scheduleAhead();
    this.timerId = window.setInterval(() => this.scheduleAhead(), 25);
  }

  public playPreviewNote(midi = 60, velocity = 0.78): void {
    const ctx = this.ensureContext();
    if (!this.dryBus || !this.wetBus) return;
    const play = () => {
      if (!this.ctx || !this.dryBus || !this.wetBus) return;
      scheduleInstrumentNote(
        this.ctx,
        this.dryBus,
        this.wetBus,
        this.instrumentId,
        {
          id: 0,
          midi,
          time: 0,
          duration: 0.65,
          velocity,
          track: 0,
          channel: 0,
          hand: 'right',
        },
        this.ctx.currentTime + 0.01,
        1
      );
    };
    if (SAMPLED_SPECS[this.instrumentId] && !getLoadedInstrumentSamples(this.instrumentId)) {
      void preloadInstrumentSamples(this.instrumentId, ctx).then(play);
    } else {
      play();
    }
  }

  public syncSongTime(currentSongTime: number): void {
    if (!this.isPlaying) return;
    this.songTime = currentSongTime;
    this.lastTickPerf = performance.now();
  }

  public stop(): void {
    this.isPlaying = false;
    this.scheduledVoiceEnds.length = 0;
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

    // Prune completed voices so we can enforce a smooth real-time polyphony ceiling
    const ends = this.scheduledVoiceEnds;
    let writeIdx = 0;
    for (let i = 0; i < ends.length; i++) {
      if (ends[i] > audioNow) {
        ends[writeIdx++] = ends[i];
      }
    }
    ends.length = writeIdx;

    while (this.nextNoteIndex < this.notes.length) {
      const note = this.notes[this.nextNoteIndex];
      if (note.time > approxSongTime + lookaheadSong) break;

      const deltaSong = note.time - approxSongTime;
      const scheduleAt = Math.max(audioNow, audioNow + deltaSong / this.speed);

      if (deltaSong >= -0.05 && (this.handFilter === 'both' || note.hand === this.handFilter)) {
        const overCap = ends.length >= MidiAudioEngine.MAX_POLYPHONY;
        // When polyphony ceiling is saturated, drop very soft background grace notes and tighten tail length
        if (overCap && note.velocity < 0.32) {
          this.nextNoteIndex++;
          continue;
        }
        const rawSustainedDur =
          this.sustainEvents.length > 0
            ? resolveSustainedDuration(note.time, note.duration, this.sustainEvents)
            : note.duration;
        const maxDur = overCap ? 0.55 : 4.5;
        const sustainedDur = Math.min(rawSustainedDur, maxDur);
        const effectiveNote =
          sustainedDur !== note.duration ? { ...note, duration: sustainedDur } : note;
        scheduleInstrumentNote(
          this.ctx,
          this.dryBus,
          this.wetBus,
          this.instrumentId,
          effectiveNote,
          scheduleAt,
          this.speed
        );
        ends.push(scheduleAt + sustainedDur / this.speed + 0.45);
      }
      this.nextNoteIndex++;
    }
  }
}

// ── LivePianoAudioEngine (USB MIDI, QWERTY, Loop Station & Drills) ────────────

export class LivePianoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private pianoDryMuteGain: GainNode | null = null;
  private pianoWetMuteGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private playbackDryBus: GainNode | null = null;
  private playbackWetBus: GainNode | null = null;
  private instrumentId: InstrumentId = DEFAULT_INSTRUMENT_ID;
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

      // Live keystroke mute gates (used when hardware direct-monitoring is enabled so live keys don't double-sound,
      // while Loop Station & preview playback remain audible through playbackDryBus / playbackWetBus)
      this.pianoDryMuteGain = this.ctx.createGain();
      this.pianoDryMuteGain.gain.value = this.pianoMuted ? 0 : 1;

      this.pianoWetMuteGain = this.ctx.createGain();
      this.pianoWetMuteGain.gain.value = this.pianoMuted ? 0 : 1;

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 0.88;

      this.wetBus = this.ctx.createGain();
      this.wetBus.gain.value = 0.82;

      this.playbackDryBus = this.ctx.createGain();
      this.playbackDryBus.gain.value = 0.88;

      this.playbackWetBus = this.ctx.createGain();
      this.playbackWetBus.gain.value = 0.82;

      const convolver = this.ctx.createConvolver();
      convolver.buffer = createReverbImpulse(this.ctx, 1.75, 2.75);

      // Live keystroke path (gated by pianoMuted)
      this.dryBus.connect(this.pianoDryMuteGain);
      this.pianoDryMuteGain.connect(compressor);
      this.wetBus.connect(this.pianoWetMuteGain);
      this.pianoWetMuteGain.connect(convolver);

      // Loop Station & preview path (bypasses pianoMuted, still respects masterGain / muted)
      this.playbackDryBus.connect(compressor);
      this.playbackWetBus.connect(convolver);

      convolver.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getInstrument(): InstrumentId {
    return this.instrumentId;
  }

  public setInstrument(id: InstrumentId): void {
    const next = normalizeInstrumentId(id);
    this.instrumentId = next;
    if (SAMPLED_SPECS[next]) {
      void preloadInstrumentSamples(next, this.ctx ?? undefined);
    }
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
    if (this.ctx) {
      const target = pianoMuted ? 0 : 1;
      if (this.pianoDryMuteGain) {
        this.pianoDryMuteGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
      }
      if (this.pianoWetMuteGain) {
        this.pianoWetMuteGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
      }
    }
  }

  public playPreviewNote(midi = 60, velocity = 0.78): void {
    const ctx = this.ensureContext();
    if (!this.playbackDryBus || !this.playbackWetBus) return;
    const play = () => {
      if (!this.ctx || !this.playbackDryBus || !this.playbackWetBus) return;
      scheduleInstrumentNote(
        this.ctx,
        this.playbackDryBus,
        this.playbackWetBus,
        this.instrumentId,
        {
          id: 0,
          midi,
          time: 0,
          duration: 0.65,
          velocity,
          track: 0,
          channel: 0,
          hand: 'right',
        },
        this.ctx.currentTime + 0.01,
        1
      );
    };
    if (SAMPLED_SPECS[this.instrumentId] && !getLoadedInstrumentSamples(this.instrumentId)) {
      void preloadInstrumentSamples(this.instrumentId, ctx).then(play);
    } else {
      play();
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
    if (!this.playbackDryBus || !this.playbackWetBus) return;
    if (SAMPLED_SPECS[this.instrumentId] && !getLoadedInstrumentSamples(this.instrumentId)) {
      void preloadInstrumentSamples(this.instrumentId, ctx);
    }
    const startTime = ctx.currentTime + Math.max(0, delaySec);
    scheduleInstrumentNote(
      ctx,
      this.playbackDryBus,
      this.playbackWetBus,
      this.instrumentId,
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
      1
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
    const spec = SAMPLED_SPECS[this.instrumentId];
    let voice: ActiveLiveVoice | null = null;

    if (spec) {
      const entries = getLoadedInstrumentSamples(this.instrumentId);
      if (entries && entries.length > 0) {
        voice = startSampledVoice(ctx, this.dryBus, this.wetBus, midi, velocity, now, entries, spec);
      } else {
        void preloadInstrumentSamples(this.instrumentId, ctx);
      }
    }

    if (!voice) {
      voice = createRealTimeSynthVoice(
        ctx,
        this.dryBus,
        this.wetBus,
        this.instrumentId,
        midi,
        velocity,
        now
      );
    }

    if (voice) {
      this.activeVoices.set(midi, voice);
    }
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

// ── Offline Stereo PCM Synthesizer & Sample Mixer (4K MP4 Export) ─────────────

const WAVETABLE_SIZE = 4096;
const WAVETABLE_MASK = WAVETABLE_SIZE - 1;
const SINE_TABLE = new Float32Array(WAVETABLE_SIZE);
const TRI_TABLE = new Float32Array(WAVETABLE_SIZE);
const SAW_TABLE = new Float32Array(WAVETABLE_SIZE);
for (let i = 0; i < WAVETABLE_SIZE; i++) {
  const phase = i / WAVETABLE_SIZE;
  SINE_TABLE[i] = Math.sin(phase * Math.PI * 2);
  TRI_TABLE[i] = phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4;
  SAW_TABLE[i] = 2 * phase - 1;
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

function resolveSustainedDuration(
  noteStart: number,
  noteDur: number,
  sustainEvents: ParsedMidi['sustainEvents']
): number {
  const rawEnd = noteStart + noteDur;
  if (!sustainEvents || sustainEvents.length === 0) return noteDur;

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

  for (let i = idx + 1; i < sustainEvents.length; i++) {
    if (sustainEvents[i].value < 0.5) {
      return Math.min(7.5, Math.max(noteDur, sustainEvents[i].time - noteStart));
    }
  }
  return Math.min(7.5, noteDur + 2.0);
}

/**
 * Zero-AudioNode, time-sliced stereo PCM renderer for offline 4K MP4 export.
 * Supports all 13 instruments:
 * - HD Sampled instruments (piano, upright, guitar, violin, flute) via pitch-resampled AudioBuffer mixing
 * - Synthesized instruments (digital, rhodes, marimba, bells, strings, pad, pluck, bass) via pure PCM wavetable/FM DSP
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
    instrumentId?: InstrumentId;
  }
): Promise<AudioBuffer> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;
  const instrumentId = normalizeInstrumentId(options?.instrumentId);

  // Preload HD samples once if the selected instrument is sampled
  const sampleSpec = SAMPLED_SPECS[instrumentId];
  let sampleEntries: DecodedSampleEntry[] | null = null;
  if (sampleSpec) {
    sampleEntries = await preloadInstrumentSamples(instrumentId);
    if (signal?.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
  }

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

    // ── Path A: HD Sampled Instrument Resampling ─────────────────────────────
    if (sampleSpec && sampleEntries && sampleEntries.length > 0) {
      const nearest = findNearestSample(sampleEntries, note.midi);
      if (nearest) {
        const buf = nearest.buffer;
        const srcL = buf.getChannelData(0);
        const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
        const srcLen = srcL.length;
        const rateRatio = (buf.sampleRate / sampleRate) * Math.pow(2, (note.midi - nearest.midi) / 12);
        const maxPlayableOutSamples = Math.floor((srcLen - 2) / rateRatio);
        if (maxPlayableOutSamples <= 0) continue;

        const relScale =
          sampleSpec.folder === 'piano' ? Math.max(0.45, 1.1 - (note.midi - 21) / 110) : 1;
        const releaseSec = Math.max(0.18, sampleSpec.releaseSec * relScale);
        const holdSamples = Math.floor(durSec * sampleRate);
        const releaseSamples = Math.floor(releaseSec * sampleRate);
        const totalNoteSamples = Math.min(
          frameCount - startSample,
          maxPlayableOutSamples,
          holdSamples + releaseSamples
        );
        if (totalNoteSamples <= 0) continue;

        const panNorm = getMidiPanValue(note.midi, sampleSpec.stereoWidth);
        const gainL = Math.cos(((panNorm + 1) * Math.PI) / 4);
        const gainR = Math.sin(((panNorm + 1) * Math.PI) / 4);
        const amp = sampleSpec.gain * 0.56 * Math.pow(vel, 1.15);
        const attackSamples = Math.max(1, Math.floor(sampleSpec.attackSec * sampleRate));
        const releaseDecay = Math.exp(-5.4 / Math.max(1, releaseSamples));

        // Optional 1-pole felt lowpass + warm low-shelf body for Upright Piano
        const useLp = Boolean(sampleSpec.lowpassHz);
        const lpCutoff = sampleSpec.lowpassHz ? sampleSpec.lowpassHz * (0.72 + vel * 0.55) : 18000;
        const lpAlpha = Math.min(0.96, (2 * Math.PI * lpCutoff) / (2 * Math.PI * lpCutoff + sampleRate));
        const warmBoost = sampleSpec.warmShelfDb ? 0.24 : 0;
        const warmAlpha = (2 * Math.PI * 280) / (2 * Math.PI * 280 + sampleRate);

        let srcPos = 0;
        let relEnv = 1;
        let lpL = 0;
        let lpR = 0;
        let lowL = 0;
        let lowR = 0;

        for (let i = 0; i < totalNoteSamples; i++) {
          const i0 = srcPos | 0;
          const frac = srcPos - i0;
          let sL = srcL[i0] + (srcL[i0 + 1] - srcL[i0]) * frac;
          let sR = srcR[i0] + (srcR[i0 + 1] - srcR[i0]) * frac;

          if (useLp) {
            lpL += lpAlpha * (sL - lpL);
            lpR += lpAlpha * (sR - lpR);
            sL = lpL;
            sR = lpR;
          }
          if (warmBoost > 0) {
            lowL += warmAlpha * (sL - lowL);
            lowR += warmAlpha * (sR - lowR);
            sL += lowL * warmBoost;
            sR += lowR * warmBoost;
          }

          let env = amp;
          if (i < attackSamples) {
            env *= i / attackSamples;
          } else if (i >= holdSamples) {
            relEnv *= releaseDecay;
            if (relEnv < 0.0004) break;
            env *= relEnv;
          }

          const idx = startSample + i;
          left[idx] += sL * env * gainL;
          right[idx] += sR * env * gainR;
          srcPos += rateRatio;
        }
        continue;
      }
    }

    // ── Path B: Pure-PCM Multi-Timbre Synthesizer ────────────────────────────
    const freq = midiToFreq(note.midi);
    const panNorm = getMidiPanValue(note.midi, instrumentId === 'bass' ? 0.08 : 0.36);
    const gainL = Math.cos(((panNorm + 1) * Math.PI) / 4);
    const gainR = Math.sin(((panNorm + 1) * Math.PI) / 4);

    if (
      instrumentId === 'digital' ||
      instrumentId === 'rhodes' ||
      instrumentId === 'marimba' ||
      instrumentId === 'bells'
    ) {
      const isDigital = instrumentId === 'digital';
      const isRhodes = instrumentId === 'rhodes';
      const isMarimba = instrumentId === 'marimba';
      const isBells = instrumentId === 'bells';

      const harmonicity = isDigital ? 1.0 : isRhodes ? 3.0 : isMarimba ? 4.0 : 3.01;
      const modIndex = isDigital ? 2.5 : isRhodes ? 2.1 : isMarimba ? 2.8 : 2.6;
      const modDecaySec = isDigital ? 0.34 : isRhodes ? 0.28 : isMarimba ? 0.075 : 0.65;
      const amp = (isMarimba ? 0.24 : isBells ? 0.17 : 0.2) * Math.pow(vel, 1.15);
      const releaseSec = isDigital ? 0.78 : isRhodes ? 0.9 : isMarimba ? 0.22 : 1.8;
      const percussive = isMarimba || isBells;
      const effectiveDurSec = isMarimba ? 0.32 : isBells ? Math.max(durSec, 2.2) : durSec;

      const holdSamples = Math.floor(effectiveDurSec * sampleRate);
      const releaseSamples = Math.floor(releaseSec * sampleRate);
      const totalNoteSamples = Math.min(frameCount - startSample, holdSamples + releaseSamples);
      if (totalNoteSamples <= 0) continue;

      const attackSamples = Math.max(1, Math.floor((isMarimba ? 0.0015 : 0.003) * sampleRate));
      const decayPerSample = Math.exp(
        -invRate * (isMarimba ? 11.5 : isBells ? 1.55 : isDigital ? 1.9 : 1.55)
      );
      const releasePerSample = Math.exp(-5.4 / Math.max(1, releaseSamples));
      const modDecayPerSample = Math.exp(-invRate * (4.0 / modDecaySec));

      const incC = freq * phaseScale;
      const incChorus = incC * (isRhodes ? 1.004 : isDigital ? 1.0026 : 1.0);
      const incM = freq * harmonicity * phaseScale;
      const modPeakRad = (modIndex * (0.35 + vel * 0.65) * WAVETABLE_SIZE) / (Math.PI * 2);
      const useChorus = isDigital || isRhodes;
      const modTable = isMarimba ? TRI_TABLE : SINE_TABLE;

      let phC = 0;
      let phCh = 0;
      let phM = 0;
      let env = 0;
      let modEnv = modPeakRad;
      const attackStep = amp / attackSamples;

      for (let i = 0; i < totalNoteSamples; i++) {
        if (i < attackSamples) {
          env += attackStep;
        } else if (percussive || i < holdSamples) {
          env *= decayPerSample;
          if (percussive && env < 0.00012) break;
        } else {
          env *= releasePerSample;
          if (env < 0.00012) break;
        }

        const modVal = modTable[phM & WAVETABLE_MASK] * modEnv;
        let sample = SINE_TABLE[(phC + modVal) & WAVETABLE_MASK];
        if (useChorus) {
          sample = sample * 0.74 + SINE_TABLE[phCh & WAVETABLE_MASK] * 0.26;
        }
        sample *= env;

        const idx = startSample + i;
        left[idx] += sample * gainL;
        right[idx] += sample * gainR;

        phC += incC;
        phCh += incChorus;
        phM += incM;
        modEnv *= modDecayPerSample;
      }
      continue;
    }

    if (instrumentId === 'strings' || instrumentId === 'pad' || instrumentId === 'violin') {
      const isPad = instrumentId === 'pad';
      const releaseSec = isPad ? 1.5 : 1.15;
      const holdSamples = Math.floor(durSec * sampleRate);
      const releaseSamples = Math.floor(releaseSec * sampleRate);
      const totalNoteSamples = Math.min(frameCount - startSample, holdSamples + releaseSamples);
      if (totalNoteSamples <= 0) continue;

      const attackSec = Math.min(isPad ? 0.45 : 0.26, durSec * 0.5);
      const attackSamples = Math.max(1, Math.floor(attackSec * sampleRate));
      const releasePerSample = Math.exp(-5.4 / Math.max(1, releaseSamples));
      const amp = (isPad ? 0.14 : 0.13) * Math.pow(vel, 1.1);
      const cutoff = Math.min(4800, (isPad ? 1050 : 1600) + vel * (isPad ? 1100 : 1700));
      const lpAlpha = Math.min(0.88, (2 * Math.PI * cutoff) / (2 * Math.PI * cutoff + sampleRate));

      const inc1 = freq * 0.992 * phaseScale;
      const inc2 = freq * 0.998 * phaseScale;
      const inc3 = freq * 1.003 * phaseScale;
      const inc4 = freq * 1.009 * phaseScale;
      let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
      let env = 0;
      let lp = 0;
      const attackStep = amp / attackSamples;

      for (let i = 0; i < totalNoteSamples; i++) {
        if (i < attackSamples) env += attackStep;
        else if (i >= holdSamples) {
          env *= releasePerSample;
          if (env < 0.00012) break;
        }

        const raw = isPad
          ? (SAW_TABLE[p1 & WAVETABLE_MASK] * 0.34 +
              TRI_TABLE[p2 & WAVETABLE_MASK] * 0.42 +
              SAW_TABLE[p4 & WAVETABLE_MASK] * 0.34)
          : (SAW_TABLE[p1 & WAVETABLE_MASK] +
              SAW_TABLE[p2 & WAVETABLE_MASK] +
              SAW_TABLE[p3 & WAVETABLE_MASK] +
              SAW_TABLE[p4 & WAVETABLE_MASK]) *
            0.25;

        lp += lpAlpha * (raw - lp);
        const sample = lp * env;
        const idx = startSample + i;
        left[idx] += sample * gainL;
        right[idx] += sample * gainR;

        p1 += inc1;
        p2 += inc2;
        p3 += inc3;
        p4 += inc4;
      }
      continue;
    }

    if (instrumentId === 'pluck' || instrumentId === 'guitar' || instrumentId === 'bass' || instrumentId === 'flute') {
      const isBass = instrumentId === 'bass';
      const isFlute = instrumentId === 'flute';
      const releaseSec = isBass ? 0.26 : 0.45;
      const holdSamples = Math.floor(durSec * sampleRate);
      const releaseSamples = Math.floor(releaseSec * sampleRate);
      const totalNoteSamples = Math.min(frameCount - startSample, holdSamples + releaseSamples);
      if (totalNoteSamples <= 0) continue;

      const attackSamples = Math.max(1, Math.floor((isFlute ? 0.04 : isBass ? 0.006 : 0.0025) * sampleRate));
      const decayPerSample = Math.exp(-invRate * (isBass ? 0.5 : isFlute ? 0.15 : 4.2));
      const releasePerSample = Math.exp(-5.4 / Math.max(1, releaseSamples));
      const amp = (isBass ? 0.21 : 0.19) * Math.pow(vel, 1.15);

      const cutoffStart = isBass ? 520 + vel * 780 : isFlute ? freq * 3.0 : Math.min(10000, freq * (4.5 + vel * 5.5));
      const cutoffEnd = isBass ? cutoffStart : isFlute ? cutoffStart : Math.max(360, freq * 1.4);
      const lpStart = Math.min(0.92, (2 * Math.PI * cutoffStart) / (2 * Math.PI * cutoffStart + sampleRate));
      const lpEnd = Math.min(0.84, (2 * Math.PI * cutoffEnd) / (2 * Math.PI * cutoffEnd + sampleRate));
      const lpDecaySamples = Math.max(1, Math.floor(0.24 * sampleRate));

      const inc1 = freq * phaseScale;
      const inc2 = inc1 * 2;
      let ph1 = 0, ph2 = 0, env = 0, lp = 0;
      const attackStep = amp / attackSamples;

      for (let i = 0; i < totalNoteSamples; i++) {
        if (i < attackSamples) env += attackStep;
        else if (i < holdSamples) env *= decayPerSample;
        else {
          env *= releasePerSample;
          if (env < 0.00012) break;
        }

        const raw = isBass
          ? TRI_TABLE[ph1 & WAVETABLE_MASK] * 0.62 + SINE_TABLE[ph1 & WAVETABLE_MASK] * 0.45
          : isFlute
          ? TRI_TABLE[ph1 & WAVETABLE_MASK]
          : SAW_TABLE[ph1 & WAVETABLE_MASK] * 0.72 + TRI_TABLE[ph2 & WAVETABLE_MASK] * 0.22;

        const t = i < lpDecaySamples ? 1 - i / lpDecaySamples : 0;
        const alpha = lpEnd + (lpStart - lpEnd) * t;
        lp += alpha * (raw - lp);
        const sample = lp * env;

        const idx = startSample + i;
        left[idx] += sample * gainL;
        right[idx] += sample * gainR;
        ph1 += inc1;
        ph2 += inc2;
      }
      continue;
    }

    // Default acoustic piano synth fallback
    const releaseSec = Math.min(1.2, Math.max(0.26, 0.98 - (note.midi - 21) / 112));
    const holdSamples = Math.floor(durSec * sampleRate);
    const releaseSamples = Math.floor(releaseSec * sampleRate);
    const totalNoteSamples = Math.min(frameCount - startSample, holdSamples + releaseSamples);
    if (totalNoteSamples <= 0) continue;

    const inc1 = freq * phaseScale;
    const inc1b = inc1 * 1.00085;
    const inc2 = inc1 * 2;
    const inc3 = inc1 * 3;
    const inc4 = inc1 * 4;

    const registerBright = Math.max(0.35, Math.min(1.15, 1.15 - (note.midi - 28) / 72));
    const amp = 0.165 * Math.pow(vel, 1.22);
    const h2Amp = 0.24 * vel;
    const h3Amp = 0.095 * vel * registerBright;
    const h4Amp = 0.042 * vel * vel * registerBright;

    const attackSamples = Math.max(1, Math.floor(0.0048 * sampleRate));
    const hammerSamples = Math.floor(0.015 * sampleRate);
    const hammerAmp = 0.07 * vel * vel;
    const decayPerSample = Math.exp(-invRate * (1.15 + Math.max(0, (note.midi - 36) / 48) * 1.48));
    const releasePerSample = Math.exp(-5.4 / Math.max(1, releaseSamples));

    const cutoffBrightHz = Math.min(12500, Math.max(460, freq * (2.8 + vel * 5.2)));
    const cutoffWarmHz = Math.min(6000, Math.max(300, freq * 1.55));
    const lpAlphaStart = Math.min(0.94, (2 * Math.PI * cutoffBrightHz) / (2 * Math.PI * cutoffBrightHz + sampleRate));
    const lpAlphaEnd = Math.min(0.82, (2 * Math.PI * cutoffWarmHz) / (2 * Math.PI * cutoffWarmHz + sampleRate));
    const lpDecaySamples = Math.max(1, Math.floor(0.55 * sampleRate));

    let ph1 = 0, ph1b = 0, ph2 = 0, ph3 = 0, ph4 = 0;
    let env = 0, lpState = 0, hammerLp = 0;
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

  // Stereo concert-hall ambience scaled per instrument character + smooth soft limiter
  const wetMix =
    instrumentId === 'bass'
      ? 0.06
      : instrumentId === 'upright'
      ? 0.14
      : instrumentId === 'bells' || instrumentId === 'pad'
      ? 0.36
      : instrumentId === 'strings' || instrumentId === 'violin'
      ? 0.3
      : 0.22;

  const d1 = Math.floor(0.0297 * sampleRate);
  const d2 = Math.floor(0.0371 * sampleRate);
  const d3 = Math.floor(0.0411 * sampleRate);
  const d4 = Math.floor(0.0437 * sampleRate);
  const c1 = new Float32Array(d1);
  const c2 = new Float32Array(d2);
  const c3 = new Float32Array(d3);
  const c4 = new Float32Array(d4);
  let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
  let lpWetL = 0, lpWetR = 0;

  const postChunkSize = 96_000;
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

      lpWetL += 0.35 * ((y1 + y3) * 0.5 - lpWetL);
      lpWetR += 0.35 * ((y2 + y4) * 0.5 - lpWetR);

      const mixL = dryL * 0.88 + lpWetL * wetMix;
      const mixR = dryR * 0.88 + lpWetR * wetMix;

      left[i] = Math.abs(mixL) > 0.72 ? Math.tanh(mixL * 1.15) * 0.92 : mixL;
      right[i] = Math.abs(mixR) > 0.72 ? Math.tanh(mixR * 1.15) * 0.92 : mixR;
    }

    onProgress?.(0.8 + (end / frameCount) * 0.2);
    await new Promise((r) => setTimeout(r, 0));
  }

  return createAudioBufferFromChannels(left, right, sampleRate);
}

// ── CustomAudioTrackPlayer (User-Attached Acoustic/Original Audio Track) ──────

function detectAudioMimeType(bytes: Uint8Array): string {
  if (bytes.length >= 12) {
    // RIFF....WAVE
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x41 &&
      bytes[10] === 0x56 &&
      bytes[11] === 0x45
    ) {
      return 'audio/wav';
    }
    // ftyp (M4A / MP4)
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      return 'audio/mp4';
    }
  }
  if (bytes.length >= 4) {
    // OggS
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      return 'audio/ogg';
    }
    // fLaC
    if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
      return 'audio/flac';
    }
    // EBML / WebM
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      return 'audio/webm';
    }
    // ID3 or MPEG sync word
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    ) {
      return 'audio/mpeg';
    }
  }
  return 'audio/mpeg';
}

function applyPreservesPitch(el: HTMLAudioElement): void {
  const extended = el as HTMLAudioElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  extended.preservesPitch = true;
  extended.mozPreservesPitch = true;
  extended.webkitPreservesPitch = true;
}

export class CustomAudioTrackPlayer {
  // Primary pitch-preserving HTMLAudioElement backend
  private audioEl: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private audioDuration = 0;
  private delayTimer: number | null = null;

  // WebAudio fallback (if browser cannot load blob in <audio>)
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;

  private isPlaying = false;
  private songTime = 0;
  private startClockSec = 0;
  private startSongTime = 0;
  private speed = 1;
  private volume = 0.85;
  private muted = false;
  private offsetSec = 0;
  private loadSeq = 0;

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

  private clearAudioElement(): void {
    if (this.delayTimer !== null) {
      window.clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {
        // Ignore cleanup errors
      }
      this.audioEl = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.audioDuration = 0;
  }

  public async loadBytes(bytes: Uint8Array | null | undefined): Promise<number | null> {
    const mySeq = ++this.loadSeq;
    this.stop();
    this.clearAudioElement();
    this.buffer = null;

    if (!bytes || bytes.byteLength === 0) {
      return null;
    }

    // Prefer HTMLAudioElement with preservesPitch=true so 0.5x-2.0x speed changes keep natural pitch
    const mime = detectAudioMimeType(bytes);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blobUrl = URL.createObjectURL(new Blob([copy], { type: mime }));

    const loadedViaHtmlAudio = await new Promise<number | null>((resolve) => {
      const el = new Audio();
      el.preload = 'auto';
      el.volume = Math.max(0, Math.min(1, this.volume));
      el.muted = this.muted;
      el.playbackRate = this.speed;
      applyPreservesPitch(el);

      let settled = false;
      const finish = (dur: number | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        el.onloadedmetadata = null;
        el.onerror = null;
        if (dur !== null && Number.isFinite(dur) && dur > 0 && mySeq === this.loadSeq) {
          this.audioEl = el;
          this.objectUrl = blobUrl;
          this.audioDuration = dur;
          resolve(dur);
        } else {
          try {
            el.pause();
            el.removeAttribute('src');
          } catch {
            // ignore
          }
          URL.revokeObjectURL(blobUrl);
          resolve(null);
        }
      };

      const timeoutId = window.setTimeout(() => finish(null), 5000);
      el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : null);
      el.onerror = () => finish(null);
      el.src = blobUrl;
      el.load();
    });

    if (mySeq !== this.loadSeq) return null;
    if (loadedViaHtmlAudio !== null) {
      return loadedViaHtmlAudio;
    }

    // Fallback: decode into WebAudio AudioBuffer
    const ctx = this.ensureContext();
    const fallbackCopy = new Uint8Array(bytes.byteLength);
    fallbackCopy.set(bytes);
    const decoded = await ctx.decodeAudioData(fallbackCopy.buffer);
    if (mySeq !== this.loadSeq) return null;
    this.buffer = decoded;
    this.audioDuration = decoded.duration;
    return decoded.duration;
  }

  public hasBuffer(): boolean {
    return this.audioEl !== null || this.buffer !== null;
  }

  public getDuration(): number {
    if (this.audioEl) return this.audioDuration;
    return this.buffer?.duration ?? 0;
  }

  public setSpeed(speed: number): void {
    const nextSpeed = Math.max(0.25, Math.min(2.5, speed));
    if (Math.abs(nextSpeed - this.speed) < 0.001) return;

    const oldSpeed = this.speed;
    if (this.isPlaying) {
      if (this.audioEl) {
        const nowSec = performance.now() / 1000;
        const currentSong = this.startSongTime + (nowSec - this.startClockSec) * oldSpeed;
        this.startSongTime = currentSong;
        this.startClockSec = nowSec;
        this.speed = nextSpeed;
        this.audioEl.playbackRate = nextSpeed;
        applyPreservesPitch(this.audioEl);
        // If waiting on a pre-roll offset delay, reschedule timer at the new speed
        if (this.delayTimer !== null) {
          this.start(currentSong);
        }
        return;
      }
      if (this.ctx) {
        const now = this.ctx.currentTime;
        const currentSong = this.startSongTime + (now - this.startClockSec) * oldSpeed;
        this.startSongTime = currentSong;
        this.startClockSec = now;
        this.speed = nextSpeed;
        if (this.source) {
          this.source.playbackRate.setValueAtTime(nextSpeed, now);
        }
        return;
      }
    }

    this.speed = nextSpeed;
    if (this.audioEl) {
      this.audioEl.playbackRate = nextSpeed;
      applyPreservesPitch(this.audioEl);
    }
    if (this.source && this.ctx) {
      this.source.playbackRate.setValueAtTime(nextSpeed, this.ctx.currentTime);
    }
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = vol;
    this.muted = muted;
    if (this.audioEl) {
      this.audioEl.volume = Math.max(0, Math.min(1, vol));
      this.audioEl.muted = muted;
    }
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

    const audioPos = fromSongTimeSec - this.offsetSec;

    if (this.audioEl) {
      const dur = this.audioDuration || this.audioEl.duration || 0;
      const nowSec = performance.now() / 1000;
      this.startClockSec = nowSec;
      this.startSongTime = fromSongTimeSec;

      if (dur > 0 && audioPos >= dur) {
        return;
      }

      this.audioEl.volume = Math.max(0, Math.min(1, this.volume));
      this.audioEl.muted = this.muted;
      this.audioEl.playbackRate = this.speed;
      applyPreservesPitch(this.audioEl);

      if (audioPos >= 0) {
        try {
          this.audioEl.currentTime = audioPos;
        } catch {
          // Ignore seek-before-ready errors
        }
        void this.audioEl.play().catch(() => {});
      } else {
        const delayMs = Math.max(0, (-audioPos / this.speed) * 1000);
        const el = this.audioEl;
        this.delayTimer = window.setTimeout(() => {
          this.delayTimer = null;
          if (!this.isPlaying || this.audioEl !== el) return;
          try {
            el.currentTime = 0;
          } catch {
            // ignore
          }
          el.playbackRate = this.speed;
          applyPreservesPitch(el);
          void el.play().catch(() => {});
        }, delayMs);
      }
      return;
    }

    if (!this.buffer) return;

    const ctx = this.ensureContext();
    if (!this.gainNode) return;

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
      const delayReal = -audioPos / this.speed;
      src.start(now + delayReal, 0);
    }
    this.source = src;
    this.startClockSec = now;
    this.startSongTime = fromSongTimeSec;
  }

  public syncSongTime(currentSongTime: number): void {
    this.songTime = currentSongTime;
    if (!this.isPlaying) return;

    if (this.audioEl) {
      const audioPos = currentSongTime - this.offsetSec;
      const dur = this.audioDuration || this.audioEl.duration || 0;
      if (dur > 0 && audioPos >= dur) {
        if (!this.audioEl.paused) {
          this.audioEl.pause();
        }
        return;
      }
      if (this.delayTimer !== null) {
        const nowSec = performance.now() / 1000;
        const expectedSong = this.startSongTime + (nowSec - this.startClockSec) * this.speed;
        if (Math.abs(expectedSong - currentSongTime) > 0.22) {
          this.start(currentSongTime);
        }
        return;
      }
      if (audioPos >= 0 && !this.audioEl.paused) {
        const actualSongTime = this.audioEl.currentTime + this.offsetSec;
        if (Math.abs(actualSongTime - currentSongTime) > 0.22) {
          this.start(currentSongTime);
        }
      } else if (audioPos >= 0 && this.audioEl.paused && (dur === 0 || audioPos < dur - 0.1)) {
        this.start(currentSongTime);
      }
      return;
    }

    if (!this.ctx || !this.buffer) return;
    const expectedSongTime =
      this.startSongTime + (this.ctx.currentTime - this.startClockSec) * this.speed;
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
    if (this.delayTimer !== null) {
      window.clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
    }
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
    this.loadSeq++;
    this.stop();
    this.clearAudioElement();
    this.buffer = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.gainNode = null;
    }
  }
}
