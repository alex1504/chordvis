import React, { useEffect, useState } from 'react';
import { subscribeLocaleChange, useI18n } from '../lib/i18n';
import { VisualizerEngine } from '../lib/visualizerEngine';
import { ParsedMidi, VisualizerConfig } from '../types/visualizer';
import { VisualizerCanvas } from './VisualizerCanvas';

interface PresetCardPreviewProps {
  /** Stable cache identifier (e.g. preset.id + updatedAt or variant id) */
  cacheKey: string;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  currentTime: number;
  isPlaying: boolean;
  loopPreview?: boolean;
  previewStartTime?: number;
  previewDuration?: number;
  maxDpr?: number;
  fpsLimit?: number;
  className?: string;
}

const SNAPSHOT_W = 480;
const SNAPSHOT_H = 300;
const MAX_CACHE_ENTRIES = 120;

const snapshotCache = new Map<string, string>();
let sharedCanvas: HTMLCanvasElement | null = null;
let sharedEngine: VisualizerEngine | null = null;

interface SnapshotJob {
  key: string;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  timeSec: number;
  listeners: Set<(url: string) => void>;
}

const pendingJobMap = new Map<string, SnapshotJob>();
const pendingQueue: SnapshotJob[] = [];
let queueRafId = 0;

function ensureSharedRenderer(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  engine: VisualizerEngine;
} | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = SNAPSHOT_W;
    sharedCanvas.height = SNAPSHOT_H;
  }
  if (!sharedEngine) {
    sharedEngine = new VisualizerEngine();
  }
  const ctx = sharedCanvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  return { canvas: sharedCanvas, ctx, engine: sharedEngine };
}

function flushSnapshotQueue(): void {
  queueRafId = 0;
  const renderer = ensureSharedRenderer();
  if (!renderer) {
    pendingQueue.length = 0;
    pendingJobMap.clear();
    return;
  }

  // Render up to 2 snapshots per animation frame so gallery scroll & paint stay silky at 60fps
  const budget = 2;
  let processed = 0;
  while (pendingQueue.length > 0 && processed < budget) {
    const job = pendingQueue.shift()!;
    pendingJobMap.delete(job.key);

    if (job.listeners.size === 0) continue;

    let dataUrl = snapshotCache.get(job.key);
    if (!dataUrl) {
      renderer.engine.reset();
      renderer.engine.renderFrame(
        renderer.ctx,
        SNAPSHOT_W,
        SNAPSHOT_H,
        job.parsedMidi,
        job.config,
        job.timeSec,
        0.016,
        true
      );
      try {
        dataUrl = renderer.canvas.toDataURL('image/webp', 0.84);
        if (!dataUrl || !dataUrl.startsWith('data:image/')) {
          dataUrl = renderer.canvas.toDataURL('image/jpeg', 0.82);
        }
      } catch {
        dataUrl = '';
      }
      if (dataUrl) {
        if (snapshotCache.size >= MAX_CACHE_ENTRIES) {
          const oldest = snapshotCache.keys().next().value;
          if (oldest !== undefined) snapshotCache.delete(oldest);
        }
        snapshotCache.set(job.key, dataUrl);
      }
    }

    if (dataUrl) {
      job.listeners.forEach((cb) => cb(dataUrl!));
    }
    processed++;
  }

  if (pendingQueue.length > 0) {
    queueRafId = requestAnimationFrame(flushSnapshotQueue);
  }
}

function requestSnapshot(
  key: string,
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  timeSec: number,
  onReady: (url: string) => void
): () => void {
  const existing = snapshotCache.get(key);
  if (existing) {
    onReady(existing);
    return () => {};
  }

  let job = pendingJobMap.get(key);
  if (!job) {
    job = {
      key,
      parsedMidi,
      config,
      timeSec,
      listeners: new Set(),
    };
    pendingJobMap.set(key, job);
    pendingQueue.push(job);
    if (!queueRafId) {
      queueRafId = requestAnimationFrame(flushSnapshotQueue);
    }
  }
  job.listeners.add(onReady);

  return () => {
    job?.listeners.delete(onReady);
  };
}

/**
 * Lightweight preset gallery card preview:
 * - Idle state renders a cached static snapshot from a single shared offscreen Canvas + VisualizerEngine
 *   (eliminates 24+ simultaneous Canvas backing stores, ResizeObservers, and Engine instances).
 * - Hover (`isPlaying`) seamlessly mounts a live `<VisualizerCanvas>` over the snapshot.
 */
export const PresetCardPreview: React.FC<PresetCardPreviewProps> = ({
  cacheKey,
  parsedMidi,
  config,
  currentTime,
  isPlaying,
  loopPreview = true,
  previewStartTime = 1.0,
  previewDuration,
  maxDpr = 1,
  fpsLimit = 20,
  className = '',
}) => {
  const { locale } = useI18n();
  const [localeTick, setLocaleTick] = useState(0);

  useEffect(() => {
    return subscribeLocaleChange(() => setLocaleTick((t) => t + 1));
  }, []);

  const midiKey = `${parsedMidi.name}:${parsedMidi.notes.length}:${Math.round(parsedMidi.duration * 10)}`;
  const fullKey = `${cacheKey}|${midiKey}|${currentTime.toFixed(2)}|${locale}|${localeTick}`;

  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(
    () => snapshotCache.get(fullKey) ?? null
  );

  useEffect(() => {
    const cached = snapshotCache.get(fullKey);
    if (cached) {
      setSnapshotUrl(cached);
      return;
    }
    let active = true;
    const cancel = requestSnapshot(fullKey, parsedMidi, config, currentTime, (url) => {
      if (active) setSnapshotUrl(url);
    });
    return () => {
      active = false;
      cancel();
    };
  }, [fullKey, parsedMidi, config, currentTime]);

  return (
    <div className={`relative w-full h-full bg-[#05060A] ${className}`}>
      {snapshotUrl && (
        <img
          src={snapshotUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
        />
      )}
      {isPlaying && (
        <div className="absolute inset-0">
          <VisualizerCanvas
            parsedMidi={parsedMidi}
            config={config}
            currentTime={currentTime}
            isPlaying
            loopPreview={loopPreview}
            previewStartTime={previewStartTime}
            previewDuration={previewDuration}
            maxDpr={maxDpr}
            fpsLimit={fpsLimit}
            pauseWhenOffscreen
          />
        </div>
      )}
    </div>
  );
};
