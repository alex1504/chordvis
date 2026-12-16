import { ArrayBufferTarget, FileSystemWritableFileStreamTarget, Muxer } from 'mp4-muxer';
import {
  ExportAspectRatio,
  ExportClipRange,
  ExportFps,
  ExportProgress,
  ExportResolution,
  InstrumentId,
  ParsedMidi,
  ProjectAudioSource,
  VisualizerConfig,
} from '../types/visualizer';
import { renderMidiToAudioBuffer } from './audioEngine';
import {
  decodeCustomAudioTo48kStereoBuffer,
  encodeStereoWav,
} from './hardwareAudioRecorder';
import { tl } from './i18n';
import { getInstrumentName, normalizeInstrumentId } from './instruments';
import { VisualizerEngine, preloadPackagingAssets } from './visualizerEngine';

export interface ResolutionSpec {
  id: ExportResolution;
  label: string;
  width: number;
  height: number;
  bitrate: number;
}

export const RESOLUTION_SPECS: Record<ExportResolution, ResolutionSpec> = {
  '720p': { id: '720p', label: '720p HD (1280×720)', width: 1280, height: 720, bitrate: 8_000_000 },
  '1080p': { id: '1080p', label: '1080p FHD (1920×1080)', width: 1920, height: 1080, bitrate: 16_000_000 },
  '2k': { id: '2k', label: '2K QHD (2560×1440)', width: 2560, height: 1440, bitrate: 28_000_000 },
  '4k': { id: '4k', label: '4K UHD (3840×2160)', width: 3840, height: 2160, bitrate: 48_000_000 },
};

export function getExportDimensions(
  resolution: ExportResolution,
  aspectRatio: ExportAspectRatio = '16:9'
): { width: number; height: number } {
  const base = RESOLUTION_SPECS[resolution];
  if (aspectRatio === '9:16') {
    return { width: base.height, height: base.width };
  }
  if (aspectRatio === '1:1') {
    return { width: base.height, height: base.height };
  }
  return { width: base.width, height: base.height };
}

/**
 * Give 60fps exports extra bitrate headroom so dark stage gradients stay crisp
 * under H.264 8-bit 4:2:0 compression without macroblock banding.
 */
export function getEffectiveBitrate(
  resolution: ExportResolution,
  fps: ExportFps,
  aspectRatio: ExportAspectRatio = '16:9'
): number {
  const base = RESOLUTION_SPECS[resolution].bitrate;
  const ratioScale = aspectRatio === '1:1' ? 0.72 : 1;
  return Math.round(base * ratioScale * (fps >= 60 ? 1.35 : 1));
}

async function findSupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  hardwarePreference: HardwareAcceleration = 'no-preference'
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const maxDim = Math.max(width, height);
  const pixels = width * height;
  const codecs =
    maxDim >= 3840 || pixels >= 7_000_000
      ? ['avc1.640033', 'avc1.4d0033', 'avc1.420033', 'avc1.640034', 'avc1.640032']
      : maxDim >= 2560 || pixels >= 3_200_000
      ? ['avc1.640032', 'avc1.4d0032', 'avc1.640033', 'avc1.420032']
      : maxDim >= 1920 || pixels >= 1_800_000
      ? ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a', 'avc1.640028']
      : ['avc1.64001f', 'avc1.4d001f', 'avc1.42001f'];

  // Prefer offline 'quality' + 'variable' bitrate mode for clean dark gradients without H.264 banding;
  // fall back smoothly to 'realtime' if a browser/GPU doesn't support quality mode.
  const modeProfiles: Array<{
    latencyMode?: LatencyMode;
    bitrateMode?: VideoEncoderBitrateMode;
  }> = [
    { latencyMode: 'quality', bitrateMode: 'variable' },
    { latencyMode: 'quality' },
    { latencyMode: 'realtime', bitrateMode: 'variable' },
    { latencyMode: 'realtime' },
    {},
  ];

  for (const profile of modeProfiles) {
    for (const codec of codecs) {
      const cfg: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hardwarePreference,
        ...(profile.latencyMode ? { latencyMode: profile.latencyMode } : {}),
        ...(profile.bitrateMode ? { bitrateMode: profile.bitrateMode } : {}),
        avc: { format: 'avc' },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(cfg);
        if (support.supported) {
          return support.config ?? cfg;
        }
      } catch {
        // Try next profile
      }
    }
  }
  return null;
}

/**
 * Safe backpressure waiter for WebCodecs VideoEncoder / AudioEncoder.
 * Eliminates infinite hangs by checking AbortSignal, async encoder errors, closed state,
 * ondequeue wakeups, and stall timeouts.
 */
async function waitForEncoderQueue(
  encoder: VideoEncoder | AudioEncoder,
  maxQueueSize: number,
  signal: AbortSignal,
  getError: () => Error | null,
  stallTimeoutMs = 15_000
): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueueSize) return;

  let lastQueueSize = encoder.encodeQueueSize;
  let lastProgressMs = performance.now();

  while (encoder.encodeQueueSize > maxQueueSize) {
    if (signal.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
    const err = getError();
    if (err) throw err;
    if (encoder.state !== 'configured') {
      throw new Error(
        tl(
          '浏览器视频/音频编码器意外关闭，请降低分辨率或帧率后重试',
          'Browser media encoder closed unexpectedly. Please try a lower resolution or frame rate.'
        )
      );
    }

    const curQueue = encoder.encodeQueueSize;
    if (curQueue < lastQueueSize) {
      lastQueueSize = curQueue;
      lastProgressMs = performance.now();
    } else if (performance.now() - lastProgressMs > stallTimeoutMs) {
      throw new Error(
        tl(
          '硬件视频编码队列响应超时（可能因显存或 GPU 驱动阻塞），建议改用 30fps 或重启浏览器标签页重试',
          'Hardware video encoder queue timed out (possible GPU driver stall). Try 30fps or reopen this tab.'
        )
      );
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        encoder.removeEventListener?.('dequeue', done);
        window.clearTimeout(timer);
        resolve();
      };
      encoder.addEventListener?.('dequeue', done, { once: true });
      const timer = window.setTimeout(done, 16);
    });
  }
}

async function flushEncoderSafely(
  encoder: VideoEncoder | AudioEncoder,
  signal: AbortSignal,
  getError: () => Error | null,
  timeoutMs = 25_000
): Promise<void> {
  if (encoder.state !== 'configured') return;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      window.clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => finish(new DOMException('Export aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = window.setTimeout(() => {
      const err = getError();
      finish(
        err ??
          new Error(
            tl(
              '视频封装冲刷缓冲区超时，建议降低分辨率或缩短曲目后重试',
              'Timed out flushing video encoder buffer. Try a lower resolution or shorter track.'
            )
          )
      );
    }, timeoutMs);

    encoder
      .flush()
      .then(() => {
        const err = getError();
        finish(err ?? undefined);
      })
      .catch((err) => finish(err));
  });
}

async function isAacSupported(sampleRate: number): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return false;
  }
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate,
      bitrate: 192_000,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

async function seekVideoFrame(
  video: HTMLVideoElement,
  targetSec: number,
  toleranceSec = 0.008
): Promise<void> {
  if (!Number.isFinite(video.duration) || video.duration <= 0) return;
  const clamped = Math.max(0, Math.min(Math.max(0, video.duration - 0.015), targetSec));
  if (Math.abs(video.currentTime - clamped) <= toleranceSec && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      video.removeEventListener('error', finish);
      window.clearTimeout(timer);
      resolve();
    };
    video.addEventListener('seeked', finish, { once: true });
    video.addEventListener('error', finish, { once: true });
    const timer = window.setTimeout(finish, 260);
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
  });
}

export interface ExportCapabilityReport {
  webCodecsVideoSupported: boolean;
  aacAudioSupported: boolean;
  willUseFallback: boolean;
  fallbackMime: string | null;
  warningText: string | null;
}

export async function probeExportCapabilities(
  resolution: ExportResolution,
  fps: ExportFps,
  aspectRatio: ExportAspectRatio = '16:9'
): Promise<ExportCapabilityReport> {
  const dims = getExportDimensions(resolution, aspectRatio);
  const effectiveBitrate = getEffectiveBitrate(resolution, fps, aspectRatio);
  const videoCfg = await findSupportedAvcConfig(dims.width, dims.height, fps, effectiveBitrate);
  const aacAudioSupported = await isAacSupported(48000);

  if (videoCfg) {
    return {
      webCodecsVideoSupported: true,
      aacAudioSupported,
      willUseFallback: false,
      fallbackMime: null,
      warningText: !aacAudioSupported
        ? tl(
            '当前浏览器不支持 WebCodecs AAC 音频编码，导出 MP4 将仅包含画面轨。',
            'WebCodecs AAC audio encoding is not supported in this browser; the exported MP4 will contain video only.'
          )
        : null,
    };
  }

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const fallbackMime =
    mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? null;

  return {
    webCodecsVideoSupported: false,
    aacAudioSupported: false,
    willUseFallback: true,
    fallbackMime,
    warningText: fallbackMime
      ? tl(
          `当前浏览器不支持 ${resolution.toUpperCase()} H.264 硬件加速编码，将降级为实时录制（${fallbackMime.includes('mp4') ? 'MP4' : 'WebM'}），耗时约等于曲目时长，且画质受实时性能影响。`,
          `This browser does not support ${resolution.toUpperCase()} H.264 hardware encoding. Falling back to real-time recording (${fallbackMime.includes('mp4') ? 'MP4' : 'WebM'}), which takes roughly the full track duration and depends on real-time performance.`
        )
      : tl(
          '当前浏览器既不支持 WebCodecs H.264，也未检测到可用的 MediaRecorder 视频编码器，建议使用最新版 Chrome / Edge。',
          'Neither WebCodecs H.264 nor a compatible MediaRecorder video encoder is available in this browser. Please use the latest Chrome or Edge.'
        ),
  };
}

export interface ExportResult {
  blob: Blob | null;
  filename: string;
  mimeType: string;
  usedFallback: boolean;
  savedDirectlyToDisk?: boolean;
}

export function buildExportFilename(
  projectName: string,
  parsedMidiName: string,
  resolution: ExportResolution,
  fps: ExportFps,
  aspectRatio: ExportAspectRatio = '16:9',
  hasClip = false
): string {
  const safeBaseName = (projectName || parsedMidiName || 'midi-visual')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const ratioSuffix = aspectRatio === '16:9' ? '' : `_${aspectRatio.replace(':', 'x')}`;
  const clipSuffix = hasClip ? '_clip' : '';
  return `${safeBaseName}_${resolution}${ratioSuffix}${clipSuffix}_${fps}fps.mp4`;
}

export async function exportMidiToMp4(options: {
  projectName: string;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  resolution: ExportResolution;
  fps: ExportFps;
  aspectRatio?: ExportAspectRatio;
  clipRange?: ExportClipRange | null;
  includeAudio: boolean;
  audioSourceMode?: ProjectAudioSource;
  instrumentId?: InstrumentId;
  customAudioBytes?: Uint8Array;
  customAudioOffsetSec?: number;
  pipVideo?: HTMLVideoElement | null;
  writableStream?: FileSystemWritableFileStream | null;
  suggestedFilename?: string;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    projectName,
    parsedMidi,
    config,
    resolution,
    fps,
    aspectRatio = '16:9',
    clipRange = null,
    includeAudio,
    audioSourceMode = 'synth',
    instrumentId: explicitInstrumentId,
    customAudioBytes,
    customAudioOffsetSec = 0,
    pipVideo = null,
    writableStream = null,
    suggestedFilename,
    signal,
    onProgress,
  } = options;
  const activeInstrumentId = normalizeInstrumentId(explicitInstrumentId ?? config.instrumentId);

  const dims = getExportDimensions(resolution, aspectRatio);
  const spec: ResolutionSpec = {
    ...RESOLUTION_SPECS[resolution],
    width: dims.width,
    height: dims.height,
  };
  const effectiveBitrate = getEffectiveBitrate(resolution, fps, aspectRatio);

  const hasClip =
    Boolean(clipRange) &&
    Number.isFinite(clipRange!.startSec) &&
    Number.isFinite(clipRange!.endSec) &&
    clipRange!.endSec > clipRange!.startSec + 0.25;
  const clipStartSec = hasClip ? Math.max(0, Math.min(parsedMidi.duration, clipRange!.startSec)) : 0;
  const clipEndSec = hasClip
    ? Math.max(clipStartSec + 0.25, Math.min(parsedMidi.duration, clipRange!.endSec))
    : parsedMidi.duration;
  const clipSpanSec = Math.max(0.25, clipEndSec - clipStartSec);

  const leadInSeconds = hasClip ? 0.6 : 1.1;
  const tailOutSeconds = hasClip ? 1.2 : 2.0;
  const totalDuration = leadInSeconds + clipSpanSec + tailOutSeconds;
  const totalFrames = Math.ceil(totalDuration * fps);
  const safeBaseName = (projectName || parsedMidi.name || 'midi-visual')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const ratioSuffix = aspectRatio === '16:9' ? '' : `_${aspectRatio.replace(':', 'x')}`;
  const clipSuffix = hasClip ? '_clip' : '';
  const defaultFilename = buildExportFilename(
    projectName,
    parsedMidi.name,
    resolution,
    fps,
    aspectRatio,
    hasClip
  );

  onProgress({
    phase: 'preparing',
    progress: 0.02,
    currentFrame: 0,
    totalFrames,
    etaSeconds: 0,
    statusText: tl('正在检测硬件视频编码器与分辨率配置...', 'Checking hardware video encoder and resolution settings...'),
  });

  const videoCfg = await findSupportedAvcConfig(spec.width, spec.height, fps, effectiveBitrate);

  if (videoCfg) {
    // Primary deterministic WebCodecs + mp4-muxer pipeline
    const sampleRate = 48000;
    const canEncodeAudio = includeAudio && (await isAacSupported(sampleRate));

    let audioBuffer: AudioBuffer | null = null;
    if (canEncodeAudio) {
      if (audioSourceMode === 'custom' && customAudioBytes && customAudioBytes.byteLength > 0) {
        onProgress({
          phase: 'audio',
          progress: 0.05,
          currentFrame: 0,
          totalFrames,
          etaSeconds: 0,
          statusText: tl('正在解码并对齐硬件原声 / 自定义音轨...', 'Decoding and aligning hardware / custom audio track...'),
        });
        audioBuffer = await decodeCustomAudioTo48kStereoBuffer(
          customAudioBytes,
          leadInSeconds,
          totalDuration,
          customAudioOffsetSec - clipStartSec
        );
      } else {
        const instLabelCn = getInstrumentName(activeInstrumentId, 'cn');
        const instLabelEn = getInstrumentName(activeInstrumentId, 'en');
        onProgress({
          phase: 'audio',
          progress: 0.04,
          currentFrame: 0,
          totalFrames,
          etaSeconds: 0,
          statusText: tl(
            `正在离线渲染「${instLabelCn}」音轨 (${parsedMidi.notes.length} 音符)...`,
            `Rendering "${instLabelEn}" audio track (${parsedMidi.notes.length} notes)...`
          ),
        });
        audioBuffer = await renderMidiToAudioBuffer(
          parsedMidi,
          leadInSeconds,
          tailOutSeconds,
          sampleRate,
          {
            signal,
            clipStartSec,
            clipEndSec,
            instrumentId: activeInstrumentId,
            onProgress: (frac) => {
              onProgress({
                phase: 'audio',
                progress: 0.04 + frac * 0.09,
                currentFrame: 0,
                totalFrames,
                etaSeconds: 0,
                statusText: tl(
                  `正在离线渲染「${instLabelCn}」音轨 (${Math.round(frac * 100)}%)...`,
                  `Rendering "${instLabelEn}" audio track (${Math.round(frac * 100)}%)...`
                ),
              });
            },
          }
        );
      }
      if (signal.aborted) throw new DOMException('Export aborted', 'AbortError');
    }

    // When streaming directly to disk, disable in-memory fastStart so RAM stays flat (~32MB) even for 4K60 exports
    const estVideoBytes = (effectiveBitrate / 8) * totalDuration;
    const isDiskStreaming = Boolean(writableStream);
    const useFastStart = !isDiskStreaming && estVideoBytes < 180 * 1024 * 1024;

    const arrayTarget = isDiskStreaming ? null : new ArrayBufferTarget();
    const muxerTarget = isDiskStreaming
      ? new FileSystemWritableFileStreamTarget(writableStream!, { chunkSize: 8 * 1024 * 1024 })
      : arrayTarget!;

    const muxer = new Muxer<ArrayBufferTarget | FileSystemWritableFileStreamTarget>({
      target: muxerTarget,
      video: {
        codec: 'avc',
        width: spec.width,
        height: spec.height,
        frameRate: fps,
      },
      audio: canEncodeAudio
        ? {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate,
          }
        : undefined,
      fastStart: useFastStart ? 'in-memory' : false,
    });

    let encoderError: Error | null = null;

    // Step 1: Encode & flush AAC audio completely first so PCM buffer can be freed before 1080p/4K frames
    if (canEncodeAudio && audioBuffer) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate,
        bitrate: 192_000,
      });

      const left = audioBuffer.getChannelData(0);
      const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
      const totalAudioSamples = audioBuffer.length;
      const chunkFrames = 1024;
      let chunkIdx = 0;
      let lastAudioProgressMs = performance.now();

      try {
        for (let offset = 0; offset < totalAudioSamples; offset += chunkFrames) {
          if (signal.aborted) {
            throw new DOMException('Export aborted', 'AbortError');
          }
          if (encoderError) throw encoderError;

          const frames = Math.min(chunkFrames, totalAudioSamples - offset);
          const planar = new Float32Array(frames * 2);
          planar.set(left.subarray(offset, offset + frames), 0);
          planar.set(right.subarray(offset, offset + frames), frames);

          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate,
            numberOfFrames: frames,
            numberOfChannels: 2,
            timestamp: Math.round((offset / sampleRate) * 1_000_000),
            data: planar,
          });
          audioEncoder.encode(audioData);
          audioData.close();

          if (audioEncoder.encodeQueueSize > 32) {
            await waitForEncoderQueue(audioEncoder, 16, signal, () => encoderError, 15_000);
          }

          chunkIdx++;
          if ((chunkIdx & 63) === 0) {
            const nowMs = performance.now();
            if (nowMs - lastAudioProgressMs >= 80) {
              const frac = offset / Math.max(1, totalAudioSamples);
              onProgress({
                phase: 'audio',
                progress: 0.13 + frac * 0.05,
                currentFrame: 0,
                totalFrames,
                etaSeconds: 0,
                statusText: tl(
                  `正在编码 AAC 音频轨 (${Math.round(frac * 100)}%)...`,
                  `Encoding AAC audio track (${Math.round(frac * 100)}%)...`
                ),
              });
              lastAudioProgressMs = nowMs;
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        }

        await flushEncoderSafely(audioEncoder, signal, () => encoderError, 20_000);
      } finally {
        if (audioEncoder.state !== 'closed') {
          audioEncoder.close();
        }
      }

      // Free large decoded/synthesized PCM AudioBuffer memory before starting heavy video frames
      audioBuffer = null;
    }

    // Step 2: Configure VideoEncoder and render frames with safe backpressure
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    try {
      videoEncoder.configure(videoCfg);
    } catch {
      // Fallback to realtime latencyMode if hardware encoder rejects quality mode at configure time
      videoEncoder.configure({
        ...videoCfg,
        latencyMode: 'realtime',
      });
    }

    // Offscreen Canvas 2D rendering frame by frame
    const canvas = document.createElement('canvas');
    canvas.width = spec.width;
    canvas.height = spec.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
      throw new Error(tl('无法创建 2D 渲染画布上下文', 'Failed to create 2D rendering canvas context'));
    }

    await preloadPackagingAssets(config);
    const engine = new VisualizerEngine();
    engine.reset(clipStartSec - leadInSeconds);

    const frameDurationSec = 1 / fps;
    const frameDurationUs = Math.round(1_000_000 / fps);
    const startPerf = performance.now();
    let lastUiUpdateMs = 0;

    const shouldSyncPipVideo = Boolean(
      pipVideo &&
        config.handPip?.enabled &&
        config.handPip.source === 'video' &&
        Number.isFinite(pipVideo.duration) &&
        pipVideo.duration > 0
    );
    const pipOffsetSec = config.handPip?.videoOffsetSec ?? 0;
    const savedPipTimeSec = shouldSyncPipVideo && pipVideo ? pipVideo.currentTime : null;
    if (shouldSyncPipVideo && pipVideo) {
      pipVideo.pause();
    }

    try {
      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        if (signal.aborted) {
          throw new DOMException('Export aborted', 'AbortError');
        }
        if (encoderError) {
          throw encoderError;
        }

        const songTime = clipStartSec - leadInSeconds + frameIdx * frameDurationSec;
        if (shouldSyncPipVideo && pipVideo) {
          await seekVideoFrame(pipVideo, songTime + pipOffsetSec, Math.max(0.008, 0.45 / fps));
        }
        engine.renderFrame(
          ctx,
          spec.width,
          spec.height,
          parsedMidi,
          config,
          songTime,
          frameDurationSec,
          false,
          undefined,
          pipVideo
        );

        const timestamp = frameIdx * frameDurationUs;
        const videoFrame = new VideoFrame(canvas, {
          timestamp,
          duration: frameDurationUs,
        });

        const keyFrame = frameIdx % (fps * 2) === 0;
        videoEncoder.encode(videoFrame, { keyFrame });
        videoFrame.close();

        // Safe backpressure with abort/error/stall protection (headroom for quality-mode lookahead)
        if (videoEncoder.encodeQueueSize > 24) {
          await waitForEncoderQueue(videoEncoder, 12, signal, () => encoderError, 15_000);
        }

        const nowMs = performance.now();
        if (nowMs - lastUiUpdateMs >= 90 || frameIdx === 0 || frameIdx === totalFrames - 1) {
          const elapsedSec = (nowMs - startPerf) / 1000;
          const framesDone = frameIdx + 1;
          const rate = framesDone / Math.max(0.05, elapsedSec);
          const etaSeconds = Math.max(0, Math.round((totalFrames - framesDone) / rate));
          onProgress({
            phase: 'video',
            progress: 0.18 + (framesDone / totalFrames) * 0.77,
            currentFrame: framesDone,
            totalFrames,
            etaSeconds,
            statusText: tl(
              `正在逐帧渲染 ${resolution.toUpperCase()} · ${fps}fps (${framesDone}/${totalFrames})`,
              `Rendering ${resolution.toUpperCase()} · ${fps}fps frame by frame (${framesDone}/${totalFrames})`
            ),
          });
          lastUiUpdateMs = nowMs;
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      onProgress({
        phase: 'muxing',
        progress: 0.96,
        currentFrame: totalFrames,
        totalFrames,
        etaSeconds: 0,
        statusText: tl('正在封装 MP4 视频容器...', 'Muxing MP4 video container...'),
      });

      await flushEncoderSafely(videoEncoder, signal, () => encoderError, 30_000);
    } catch (err) {
      if (writableStream) {
        await writableStream.abort().catch(() => writableStream.close().catch(() => {}));
      }
      throw err;
    } finally {
      if (videoEncoder.state !== 'closed') {
        videoEncoder.close();
      }
      if (shouldSyncPipVideo && pipVideo && savedPipTimeSec !== null) {
        try {
          pipVideo.currentTime = savedPipTimeSec;
        } catch {
          // ignore
        }
      }
    }

    if (encoderError) {
      if (writableStream) {
        await writableStream.abort().catch(() => writableStream.close().catch(() => {}));
      }
      throw encoderError;
    }

    muxer.finalize();

    if (isDiskStreaming && writableStream) {
      await writableStream.close();
      onProgress({
        phase: 'done',
        progress: 1,
        currentFrame: totalFrames,
        totalFrames,
        etaSeconds: 0,
        statusText: tl('MP4 已流式写入本地文件', 'MP4 streamed directly to disk'),
      });
      return {
        blob: null,
        filename: suggestedFilename || defaultFilename,
        mimeType: 'video/mp4',
        usedFallback: false,
        savedDirectlyToDisk: true,
      };
    }

    const blob = new Blob([arrayTarget!.buffer], { type: 'video/mp4' });

    onProgress({
      phase: 'done',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      etaSeconds: 0,
      statusText: tl('MP4 视频渲染完成', 'MP4 video export complete'),
    });

    return {
      blob,
      filename: suggestedFilename || defaultFilename,
      mimeType: 'video/mp4',
      usedFallback: false,
    };
  }

  // Fallback path via MediaRecorder when WebCodecs H.264 is unavailable
  const fallbackRes = await exportViaMediaRecorderFallback({
    safeBaseName,
    ratioSuffix,
    clipSuffix,
    parsedMidi,
    config,
    spec,
    aspectRatio,
    fps,
    includeAudio,
    audioSourceMode,
    instrumentId: activeInstrumentId,
    customAudioBytes,
    customAudioOffsetSec,
    pipVideo,
    clipStartSec,
    clipEndSec,
    leadInSeconds,
    tailOutSeconds,
    totalDuration,
    totalFrames,
    signal,
    onProgress,
  });

  if (writableStream && fallbackRes.blob) {
    try {
      await writableStream.write(fallbackRes.blob);
      await writableStream.close();
      return {
        ...fallbackRes,
        filename: suggestedFilename || fallbackRes.filename,
        savedDirectlyToDisk: true,
      };
    } catch {
      await writableStream.abort().catch(() => {});
    }
  }
  return fallbackRes;
}

async function exportViaMediaRecorderFallback(params: {
  safeBaseName: string;
  ratioSuffix: string;
  clipSuffix: string;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  spec: ResolutionSpec;
  aspectRatio: ExportAspectRatio;
  fps: ExportFps;
  includeAudio: boolean;
  audioSourceMode: ProjectAudioSource;
  instrumentId: InstrumentId;
  customAudioBytes?: Uint8Array;
  customAudioOffsetSec: number;
  pipVideo?: HTMLVideoElement | null;
  clipStartSec: number;
  clipEndSec: number;
  leadInSeconds: number;
  tailOutSeconds: number;
  totalDuration: number;
  totalFrames: number;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<ExportResult> {
  const {
    safeBaseName,
    ratioSuffix,
    clipSuffix,
    parsedMidi,
    config,
    spec,
    aspectRatio,
    fps,
    includeAudio,
    audioSourceMode,
    instrumentId,
    customAudioBytes,
    customAudioOffsetSec,
    pipVideo = null,
    clipStartSec,
    clipEndSec,
    leadInSeconds,
    tailOutSeconds,
    totalDuration,
    totalFrames,
    signal,
    onProgress,
  } = params;

  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error(tl('无法创建渲染画布', 'Failed to create rendering canvas'));

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const selectedMime =
    mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ??
    'video/webm';

  const stream = canvas.captureStream(fps);

  // Attempt to pre-render & stream audio into MediaRecorder so fallback preserves audio
  let audioCtx: AudioContext | null = null;
  let audioSourceNode: AudioBufferSourceNode | null = null;
  if (includeAudio && typeof AudioContext !== 'undefined') {
    try {
      onProgress({
        phase: 'audio',
        progress: 0.05,
        currentFrame: 0,
        totalFrames,
        etaSeconds: Math.round(totalDuration),
        statusText: tl('兼容模式：正在准备音轨流以同步录制...', 'Compatibility mode: preparing audio stream for synchronized capture...'),
      });
      const sampleRate = 48000;
      const audioBuffer =
        audioSourceMode === 'custom' && customAudioBytes && customAudioBytes.byteLength > 0
          ? await decodeCustomAudioTo48kStereoBuffer(
              customAudioBytes,
              leadInSeconds,
              totalDuration,
              customAudioOffsetSec - clipStartSec
            )
          : await renderMidiToAudioBuffer(parsedMidi, leadInSeconds, tailOutSeconds, sampleRate, {
              clipStartSec,
              clipEndSec,
              instrumentId,
            });

      audioCtx = new AudioContext({ sampleRate });
      const dest = audioCtx.createMediaStreamDestination();
      const src = audioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);
      dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      audioSourceNode = src;
    } catch {
      // Fallback cleanly without audio if WebAudio MediaStream mixing is restricted
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: selectedMime,
    videoBitsPerSecond: getEffectiveBitrate(spec.id, fps, aspectRatio),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start(250);
  if (audioCtx && audioSourceNode) {
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }
    audioSourceNode.start();
  }

  await preloadPackagingAssets(config);
  const engine = new VisualizerEngine();
  engine.reset(clipStartSec - leadInSeconds);

  const shouldSyncPipVideo = Boolean(
    pipVideo &&
      config.handPip?.enabled &&
      config.handPip.source === 'video' &&
      Number.isFinite(pipVideo.duration) &&
      pipVideo.duration > 0
  );
  const pipOffsetSec = config.handPip?.videoOffsetSec ?? 0;
  const savedPipTimeSec = shouldSyncPipVideo && pipVideo ? pipVideo.currentTime : null;
  let pipStartedPlaying = false;
  if (shouldSyncPipVideo && pipVideo) {
    pipVideo.pause();
    pipVideo.playbackRate = 1;
    const initialPipTarget = clipStartSec - leadInSeconds + pipOffsetSec;
    await seekVideoFrame(pipVideo, Math.max(0, initialPipTarget), 0.02);
    if (initialPipTarget >= 0) {
      pipVideo.play().catch(() => {});
      pipStartedPlaying = true;
    }
  }

  const startMs = performance.now();
  const totalMs = totalDuration * 1000;
  let lastSec = clipStartSec - leadInSeconds;

  try {
    while (true) {
      if (signal.aborted) {
        recorder.stop();
        throw new DOMException('Export aborted', 'AbortError');
      }
      const elapsedSec = (performance.now() - startMs) / 1000;
      const songTime = clipStartSec - leadInSeconds + elapsedSec;
      const dt = Math.max(0.001, songTime - lastSec);
      lastSec = songTime;

      if (shouldSyncPipVideo && pipVideo) {
        const pipTarget = songTime + pipOffsetSec;
        if (!pipStartedPlaying && pipTarget >= 0 && pipTarget < pipVideo.duration) {
          try {
            pipVideo.currentTime = pipTarget;
          } catch {
            // ignore
          }
          pipVideo.play().catch(() => {});
          pipStartedPlaying = true;
        } else if (pipStartedPlaying && pipTarget >= 0 && pipTarget < pipVideo.duration) {
          if (Math.abs(pipVideo.currentTime - pipTarget) > 0.22) {
            try {
              pipVideo.currentTime = pipTarget;
            } catch {
              // ignore
            }
          }
        }
      }

      engine.renderFrame(
        ctx,
        spec.width,
        spec.height,
        parsedMidi,
        config,
        songTime,
        dt,
        false,
        undefined,
        pipVideo
      );

      const frameEst = Math.min(totalFrames, Math.round(elapsedSec * fps));
      onProgress({
        phase: 'video',
        progress: Math.min(0.95, elapsedSec / totalDuration),
        currentFrame: frameEst,
        totalFrames,
        etaSeconds: Math.max(0, Math.round(totalDuration - elapsedSec)),
        statusText: tl(
          `正在实时录制视频流 (${Math.round((elapsedSec / totalDuration) * 100)}%)`,
          `Recording video stream in real time (${Math.round((elapsedSec / totalDuration) * 100)}%)`
        ),
      });

      if (elapsedSec * 1000 >= totalMs) break;
      await new Promise((r) => setTimeout(r, Math.floor(1000 / fps)));
    }
  } finally {
    if (shouldSyncPipVideo && pipVideo) {
      pipVideo.pause();
      if (savedPipTimeSec !== null) {
        try {
          pipVideo.currentTime = savedPipTimeSec;
        } catch {
          // ignore
        }
      }
    }
    try {
      audioSourceNode?.stop();
    } catch {
      // ignore if already stopped
    }
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }

  recorder.stop();
  await stopped;

  const isMp4 = selectedMime.includes('mp4');
  const blob = new Blob(chunks, { type: selectedMime });
  return {
    blob,
    filename: `${safeBaseName}_${spec.id}${ratioSuffix}${clipSuffix}_${fps}fps.${isMp4 ? 'mp4' : 'webm'}`,
    mimeType: selectedMime,
    usedFallback: true,
  };
}

export interface WavExportOptions {
  projectName: string;
  parsedMidi: ParsedMidi;
  clipRange?: ExportClipRange | null;
  audioSourceMode?: ProjectAudioSource;
  instrumentId?: InstrumentId;
  customAudioBytes?: Uint8Array;
  customAudioOffsetSec?: number;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export async function exportMidiToWav(
  options: WavExportOptions
): Promise<{ blob: Blob; filename: string; sizeMB: string }> {
  const {
    projectName,
    parsedMidi,
    clipRange,
    audioSourceMode = 'synth',
    instrumentId = 'piano',
    customAudioBytes,
    customAudioOffsetSec = 0,
    signal,
    onProgress,
  } = options;

  const hasClip =
    Boolean(clipRange) &&
    Number.isFinite(clipRange!.startSec) &&
    Number.isFinite(clipRange!.endSec) &&
    clipRange!.endSec > clipRange!.startSec + 0.25;
  const clipStartSec = hasClip ? Math.max(0, clipRange!.startSec) : 0;
  const clipEndSec = hasClip
    ? Math.min(parsedMidi.duration, clipRange!.endSec)
    : parsedMidi.duration;
  const span = Math.max(0.5, clipEndSec - clipStartSec);
  const leadIn = 0.15;
  const tailOut = 1.4;
  const totalDur = span + leadIn + tailOut;

  let audioBuffer: AudioBuffer;
  if (audioSourceMode === 'custom' && customAudioBytes && customAudioBytes.byteLength > 0) {
    onProgress?.(0.25);
    audioBuffer = await decodeCustomAudioTo48kStereoBuffer(
      customAudioBytes,
      leadIn,
      totalDur,
      customAudioOffsetSec - clipStartSec
    );
    onProgress?.(0.85);
  } else {
    audioBuffer = await renderMidiToAudioBuffer(parsedMidi, leadIn, tailOut, 48000, {
      signal,
      onProgress: (f) => onProgress?.(f * 0.9),
      clipStartSec: hasClip ? clipStartSec : undefined,
      clipEndSec: hasClip ? clipEndSec : undefined,
      instrumentId: normalizeInstrumentId(instrumentId),
    });
  }

  if (signal?.aborted) {
    throw new DOMException('Export aborted', 'AbortError');
  }

  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
  const wavBytes = encodeStereoWav(left, right, audioBuffer.sampleRate);
  onProgress?.(1);

  const safeBase = (projectName || parsedMidi.name || 'chordvis')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const clipSuffix = hasClip ? '_clip' : '';
  const instSuffix = audioSourceMode === 'custom' ? '_audio' : `_${normalizeInstrumentId(instrumentId)}`;
  const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
  return {
    blob,
    filename: `${safeBase}${instSuffix}${clipSuffix}_48k.wav`,
    sizeMB: (blob.size / (1024 * 1024)).toFixed(1),
  };
}

