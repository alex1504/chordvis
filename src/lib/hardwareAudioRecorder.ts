import { getCurrentLocale, tl } from './i18n';

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
  groupId: string;
  isLikelyPiano: boolean;
}

export interface RecordedHardwareAudio {
  wavBytes: Uint8Array;
  durationSec: number;
  sampleRate: number;
}

const LIKELY_PIANO_PATTERN =
  /yamaha|p-225|p225|roland|kawai|casio|korg|nord|kurzweil|clavinova|privia|digital piano|stage piano|steinberg|focusrite|scarlett|usb audio|audio codec/i;

const AUDIO_CAPTURE_WORKLET_CODE = `
class StereoCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batchSize = 2048;
    this.bufL = new Float32Array(this.batchSize);
    this.bufR = new Float32Array(this.batchSize);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const chL = input[0];
    const chR = input.length > 1 ? input[1] : chL;
    if (!chL || chL.length === 0) return true;

    const len = chL.length;
    for (let i = 0; i < len; i++) {
      this.bufL[this.offset] = chL[i];
      this.bufR[this.offset] = chR[i];
      this.offset++;
      if (this.offset >= this.batchSize) {
        const outL = this.bufL;
        const outR = this.bufR;
        this.port.postMessage({ l: outL, r: outR }, [outL.buffer, outR.buffer]);
        this.bufL = new Float32Array(this.batchSize);
        this.bufR = new Float32Array(this.batchSize);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('chordvis-stereo-capture', StereoCaptureProcessor);
`;

export async function listAudioInputDevices(): Promise<AudioInputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, index) => {
      const label =
        d.label ||
        tl(
          `音频输入设备 ${index + 1}（授权后显示设备名）`,
          `Audio Input ${index + 1} (authorize to view name)`
        );
      return {
        deviceId: d.deviceId,
        label,
        groupId: d.groupId,
        isLikelyPiano: LIKELY_PIANO_PATTERN.test(label),
      };
    });

  const sortLocale = getCurrentLocale() === 'cn' ? 'zh-CN' : 'en-US';
  inputs.sort((a, b) => {
    if (a.isLikelyPiano !== b.isLikelyPiano) return a.isLikelyPiano ? -1 : 1;
    if (a.deviceId === 'default') return -1;
    if (b.deviceId === 'default') return 1;
    return a.label.localeCompare(b.label, sortLocale);
  });
  return inputs;
}

function mergeFloat32Chunks(chunks: Float32Array[], totalLength: number): Float32Array {
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function softLimitSample(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const abs = Math.abs(x);
  if (abs <= 0.96) return x;
  // Smooth soft-knee limiter above -0.35dBFS to prevent harsh hard-clip crackles
  const excess = (abs - 0.96) / 0.04;
  const compressed = 0.96 + 0.039 * Math.tanh(excess);
  return x < 0 ? -compressed : compressed;
}

export function encodeStereoWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): Uint8Array {
  const numFrames = Math.min(left.length, right.length);
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = softLimitSample(left[i]);
    const r = softLimitSample(right[i]);
    view.setInt16(pos, Math.round(l < 0 ? l * 32768 : l * 32767), true);
    pos += 2;
    view.setInt16(pos, Math.round(r < 0 ? r * 32768 : r * 32767), true);
    pos += 2;
  }

  return new Uint8Array(buffer);
}

export class HardwareAudioCaptureSession {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private fallbackProcessorNode: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;

  private isRecording = false;
  private leftChunks: Float32Array[] = [];
  private rightChunks: Float32Array[] = [];
  private recordedSamples = 0;
  private levelCallback: ((level: number, peak: number) => void) | null = null;
  private lastLevelEmit = 0;

  public isConnected(): boolean {
    return this.stream !== null && this.ctx !== null;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 44100;
  }

  private handleCapturedStereoFrame(chL: Float32Array, chR: Float32Array, copyBuffers: boolean): void {
    if (this.isRecording) {
      this.leftChunks.push(copyBuffers ? new Float32Array(chL) : chL);
      this.rightChunks.push(copyBuffers ? new Float32Array(chR) : chR);
      this.recordedSamples += chL.length;
    }

    const now = performance.now();
    if (this.levelCallback && now - this.lastLevelEmit >= 45) {
      this.lastLevelEmit = now;
      let sumSq = 0;
      let peak = 0;
      const step = 4;
      for (let i = 0; i < chL.length; i += step) {
        const aL = Math.abs(chL[i]);
        const aR = Math.abs(chR[i]);
        if (aL > peak) peak = aL;
        if (aR > peak) peak = aR;
        const s = (chL[i] + chR[i]) * 0.5;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, Math.floor(chL.length / step)));
      const meter = Math.min(1, Math.max(rms * 3.6, peak * 0.85));
      this.levelCallback(meter, peak);
    }
  }

  public async connect(
    deviceId?: string,
    onLevel?: (rms01: number, peak?: number) => void
  ): Promise<{ sampleRate: number; activeLabel: string; usedWorklet: boolean }> {
    this.disconnect();
    this.levelCallback = onLevel ?? null;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        tl(
          '当前浏览器不支持 USB 音频采集（请使用 HTTPS 或桌面版 Chrome / Safari）',
          'USB audio capture is not supported in this browser (use HTTPS or desktop Chrome / Safari).'
        )
      );
    }

    // Do NOT force sampleRate=48000; match hardware's native clock (e.g. 44.1kHz on digital pianos)
    const rawConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio:
          deviceId && deviceId !== 'default'
            ? { ...rawConstraints, deviceId: { exact: deviceId } }
            : rawConstraints,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: rawConstraints,
      });
    }

    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    const trackSettings = track?.getSettings?.();
    const nativeRate = trackSettings?.sampleRate;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    let ctx: AudioContext;
    if (nativeRate && Number.isFinite(nativeRate)) {
      try {
        ctx = new AudioCtx({ sampleRate: nativeRate, latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      }
    } else {
      ctx = new AudioCtx({ latencyHint: 'playback' });
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.ctx = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    let usedWorklet = false;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        const blob = new Blob([AUDIO_CAPTURE_WORKLET_CODE], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        this.workletBlobUrl = blobUrl;
        await ctx.audioWorklet.addModule(blobUrl);

        const worklet = new AudioWorkletNode(ctx, 'chordvis-stereo-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          channelCountMode: 'explicit',
        });
        worklet.port.onmessage = (event: MessageEvent<{ l: Float32Array; r: Float32Array }>) => {
          const data = event.data;
          if (data?.l && data?.r) {
            this.handleCapturedStereoFrame(data.l, data.r, false);
          }
        };

        source.connect(worklet);
        worklet.connect(muteGain);
        muteGain.connect(ctx.destination);
        this.workletNode = worklet;
        usedWorklet = true;
      } catch {
        // Fall through to larger ScriptProcessorNode buffer below
      }
    }

    if (!usedWorklet) {
      const processor = ctx.createScriptProcessor(4096, 2, 2);
      processor.onaudioprocess = (event) => {
        const inBuf = event.inputBuffer;
        const chL = inBuf.getChannelData(0);
        const chR = inBuf.numberOfChannels > 1 ? inBuf.getChannelData(1) : chL;
        this.handleCapturedStereoFrame(chL, chR, true);
      };
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);
      this.fallbackProcessorNode = processor;
    }

    this.sourceNode = source;
    this.muteGain = muteGain;

    return {
      sampleRate: ctx.sampleRate,
      activeLabel: track?.label || tl('USB 音频输入已就绪', 'USB Audio Input Ready'),
      usedWorklet,
    };
  }

  public startRecording(): void {
    this.leftChunks = [];
    this.rightChunks = [];
    this.recordedSamples = 0;
    this.isRecording = true;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public stopRecording(): RecordedHardwareAudio | null {
    const wasRecording = this.isRecording;
    this.isRecording = false;
    if (!wasRecording || this.recordedSamples === 0) {
      return null;
    }
    const sampleRate = this.getSampleRate();
    const left = mergeFloat32Chunks(this.leftChunks, this.recordedSamples);
    const right = mergeFloat32Chunks(this.rightChunks, this.recordedSamples);
    this.leftChunks = [];
    this.rightChunks = [];
    this.recordedSamples = 0;

    const wavBytes = encodeStereoWav(left, right, sampleRate);
    return {
      wavBytes,
      durationSec: left.length / sampleRate,
      sampleRate,
    };
  }

  public cancelRecording(): void {
    this.isRecording = false;
    this.leftChunks = [];
    this.rightChunks = [];
    this.recordedSamples = 0;
  }

  public disconnect(): void {
    this.cancelRecording();
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.fallbackProcessorNode) {
      this.fallbackProcessorNode.onaudioprocess = null;
      this.fallbackProcessorNode.disconnect();
      this.fallbackProcessorNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.muteGain) {
      this.muteGain.disconnect();
      this.muteGain = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.levelCallback?.(0, 0);
  }
}

export async function decodeCustomAudioTo48kStereoBuffer(
  audioBytes: Uint8Array,
  leadInSeconds: number,
  totalDurationSeconds: number,
  offsetSec = 0
): Promise<AudioBuffer> {
  const sampleRate = 48000;
  const copy = new Uint8Array(audioBytes.byteLength);
  copy.set(audioBytes);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx({ sampleRate });
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(copy.buffer);
  } finally {
    void decodeCtx.close();
  }

  const totalFrames = Math.max(1, Math.ceil(totalDurationSeconds * sampleRate));
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;

  const gain = offline.createGain();
  const startAt = leadInSeconds + offsetSec;
  const fadeSec = 0.008;

  if (startAt >= 0) {
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(1, startAt + fadeSec);
    src.connect(gain);
    gain.connect(offline.destination);
    src.start(startAt, 0);
  } else {
    const trimFromStart = -startAt;
    if (trimFromStart < decoded.duration) {
      gain.gain.setValueAtTime(0, 0);
      gain.gain.linearRampToValueAtTime(1, fadeSec);
      src.connect(gain);
      gain.connect(offline.destination);
      src.start(0, trimFromStart);
    }
  }

  return await offline.startRendering();
}

export function downloadAudioBytes(bytes: Uint8Array, filename: string, mimeType = 'audio/wav'): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
