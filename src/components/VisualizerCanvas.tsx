import React, { useEffect, useRef } from 'react';
import { subscribeLocaleChange, useI18n } from '../lib/i18n';
import { ParsedMidi, VisualizerConfig } from '../types/visualizer';
import { VisualizerEngine, subscribePackagingAssetLoaded } from '../lib/visualizerEngine';

interface VisualizerCanvasProps {
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  currentTime: number;
  /** Increment to force an explicit seek even if currentTime prop matches its prior value */
  seekVersion?: number;
  isPlaying: boolean;
  speed?: number;
  className?: string;
  loopPreview?: boolean;
  previewStartTime?: number;
  previewDuration?: number;
  maxDpr?: number;
  fpsLimit?: number;
  pauseWhenOffscreen?: boolean;
  /** Throttle React UI time callbacks (ms) to prevent 60fps parent re-renders. Defaults to 80ms (~12fps). */
  uiTimeThrottleMs?: number;
  /** Called every rendered playback frame (without React setState) for tight audio clock sync */
  onAudioSync?: (time: number) => void;
  /** Called throttled for UI clock / scrubber updates */
  onTimeUpdate?: (time: number) => void;
  onEnded?: () => void;
  /** Optional callback exposing underlying canvas element (e.g. for thumbnail capture) */
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  /** Optional webcam or local real-hand video element composited on the canvas */
  pipVideo?: HTMLVideoElement | null;
}

export const VisualizerCanvas: React.FC<VisualizerCanvasProps> = ({
  parsedMidi,
  config,
  currentTime,
  seekVersion = 0,
  isPlaying,
  speed = 1,
  className = '',
  loopPreview = false,
  previewStartTime = 0,
  previewDuration,
  maxDpr = 2,
  fpsLimit = 60,
  pauseWhenOffscreen = false,
  uiTimeThrottleMs = 80,
  onAudioSync,
  onTimeUpdate,
  onEnded,
  onCanvasReady,
  pipVideo = null,
}) => {
  const { L } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const wakeLoopRef = useRef<(() => void) | null>(null);

  // Keep latest props in refs so the animation loop never restarts unnecessarily
  const propsRef = useRef({
    parsedMidi,
    config,
    isPlaying,
    speed,
    loopPreview,
    previewStartTime,
    previewDuration,
    fpsLimit,
    uiTimeThrottleMs,
    onAudioSync,
    onTimeUpdate,
    onEnded,
    pipVideo,
  });
  propsRef.current = {
    parsedMidi,
    config,
    isPlaying,
    speed,
    loopPreview,
    previewStartTime,
    previewDuration,
    fpsLimit,
    uiTimeThrottleMs,
    onAudioSync,
    onTimeUpdate,
    onEnded,
    pipVideo,
  };

  const simTimeRef = useRef<number>(currentTime);
  const externalSeekFlagRef = useRef<boolean>(false);
  const needsRenderRef = useRef<boolean>(true);
  const lastUiNotifyPerfRef = useRef<number>(0);

  useEffect(() => {
    onCanvasReady?.(canvasRef.current);
    return () => onCanvasReady?.(null);
  }, [onCanvasReady]);

  const prevSeekVersionRef = useRef<number>(seekVersion);

  // Sync external currentTime changes (scrubbing, looping, restarting, or pausing)
  useEffect(() => {
    const forcedSeek = seekVersion !== prevSeekVersionRef.current;
    prevSeekVersionRef.current = seekVersion;
    if (forcedSeek || Math.abs(currentTime - simTimeRef.current) > 0.14 || !isPlaying) {
      simTimeRef.current = currentTime;
      externalSeekFlagRef.current = true;
      needsRenderRef.current = true;
      wakeLoopRef.current?.();
    }
  }, [currentTime, isPlaying, seekVersion]);

  // Trigger single static redraw or resume active loop when config/MIDI/playback/PiP changes
  useEffect(() => {
    needsRenderRef.current = true;
    wakeLoopRef.current?.();
  }, [parsedMidi, config, speed, isPlaying, loopPreview, previewStartTime, previewDuration, pipVideo]);

  // Trigger a redraw when an attached PiP video finishes an async seek or loads its first frame while paused
  useEffect(() => {
    if (!pipVideo) return;
    const handleVideoFrameReady = () => {
      needsRenderRef.current = true;
      wakeLoopRef.current?.();
    };
    pipVideo.addEventListener('seeked', handleVideoFrameReady);
    pipVideo.addEventListener('loadeddata', handleVideoFrameReady);
    return () => {
      pipVideo.removeEventListener('seeked', handleVideoFrameReady);
      pipVideo.removeEventListener('loadeddata', handleVideoFrameReady);
    };
  }, [pipVideo]);

  useEffect(() => {
    if (!engineRef.current) {
      engineRef.current = new VisualizerEngine();
    }
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let resizeRafId = 0;
    let isVisible = true;
    let hasRenderedOnce = false;
    let lastPerf = performance.now();
    let lastDrawPerf = 0;
    let disposed = false;

    const shouldKeepRunning = (): boolean => {
      if (disposed) return false;
      if (pauseWhenOffscreen && hasRenderedOnce && !isVisible) return false;
      const livePipActive = Boolean(
        propsRef.current.pipVideo &&
          propsRef.current.config.handPip?.enabled &&
          propsRef.current.config.handPip?.source === 'webcam'
      );
      return propsRef.current.isPlaying || livePipActive || !hasRenderedOnce || needsRenderRef.current;
    };

    const scheduleNextFrame = () => {
      if (rafId !== 0 || disposed) return;
      if (!shouldKeepRunning()) return;
      lastPerf = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const syncCanvasSize = () => {
      resizeRafId = 0;
      if (!canvas || disposed) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const targetW = Math.max(160, Math.floor(rect.width * dpr));
      const targetH = Math.max(90, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        needsRenderRef.current = true;
        scheduleNextFrame();
      }
    };

    function tick(now: number) {
      rafId = 0;
      if (disposed || !canvas) return;

      if (pauseWhenOffscreen && hasRenderedOnce && !isVisible) {
        lastPerf = now;
        return;
      }

      const {
        parsedMidi: midi,
        config: cfg,
        isPlaying: playing,
        speed: spd,
        loopPreview: loop,
        previewStartTime: pStart,
        previewDuration: pDur,
        fpsLimit: fpsCap,
        uiTimeThrottleMs: uiThrottle,
        onAudioSync: syncAudio,
        onTimeUpdate: notifyTime,
        onEnded: notifyEnd,
        pipVideo: activePipVideo,
      } = propsRef.current;

      const livePipActive = Boolean(
        activePipVideo && cfg.handPip?.enabled && cfg.handPip?.source === 'webcam'
      );

      if (!playing && !livePipActive && hasRenderedOnce && !needsRenderRef.current) {
        lastPerf = now;
        return;
      }

      const minFrameMs = fpsCap < 60 ? 1000 / fpsCap : 0;
      if (playing && minFrameMs > 0 && now - lastDrawPerf < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;
      lastDrawPerf = now;

      let endedNow = false;
      if (playing) {
        simTimeRef.current += rawDt * spd;
        const maxDur = pDur ? pStart + pDur : midi.duration + 1.5;
        if (simTimeRef.current >= maxDur) {
          if (loop) {
            simTimeRef.current = pStart;
            engine.reset(pStart);
            syncAudio?.(pStart);
            notifyTime?.(pStart);
            lastUiNotifyPerfRef.current = now;
          } else {
            simTimeRef.current = maxDur;
            endedNow = true;
            syncAudio?.(maxDur);
            notifyTime?.(maxDur);
            lastUiNotifyPerfRef.current = now;
            notifyEnd?.();
          }
        } else {
          syncAudio?.(simTimeRef.current);
          if (uiThrottle <= 0 || now - lastUiNotifyPerfRef.current >= uiThrottle) {
            lastUiNotifyPerfRef.current = now;
            notifyTime?.(simTimeRef.current);
          }
        }
      }

      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx && canvas.width > 0 && canvas.height > 0) {
        const isSeek = externalSeekFlagRef.current;
        externalSeekFlagRef.current = false;
        needsRenderRef.current = false;
        engine.renderFrame(
          ctx,
          canvas.width,
          canvas.height,
          midi,
          cfg,
          simTimeRef.current,
          playing ? rawDt * spd : 0.016,
          isSeek,
          undefined,
          activePipVideo
        );
        hasRenderedOnce = true;
      }

      // Truly stop rAF when paused/idle — zero CPU & battery drain on static gallery cards!
      if (!endedNow && shouldKeepRunning()) {
        rafId = requestAnimationFrame(tick);
      }
    }

    wakeLoopRef.current = scheduleNextFrame;
    syncCanvasSize();
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(syncCanvasSize);
    });
    resizeObserver.observe(canvas);

    let intersectionObserver: IntersectionObserver | null = null;
    if (pauseWhenOffscreen && typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (entry) {
            const becameVisible = !isVisible && entry.isIntersecting;
            isVisible = entry.isIntersecting;
            if (becameVisible) {
              needsRenderRef.current = true;
              scheduleNextFrame();
            }
          }
        },
        { rootMargin: '120px' }
      );
      intersectionObserver.observe(canvas);
    }

    scheduleNextFrame();

    const unsubscribeLocale = subscribeLocaleChange(() => {
      needsRenderRef.current = true;
      scheduleNextFrame();
    });
    const unsubscribePackaging = subscribePackagingAssetLoaded(() => {
      needsRenderRef.current = true;
      scheduleNextFrame();
    });

    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      unsubscribeLocale();
      unsubscribePackaging();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
    };
  }, [maxDpr, pauseWhenOffscreen]);

  return (
    <canvas
      ref={canvasRef}
      className={`block w-full h-full ${className}`}
      aria-label={L('MIDI 粒子可视化画布', 'MIDI Visualizer Canvas')}
    />
  );
};
