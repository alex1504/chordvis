import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  Volume2,
  VolumeX,
  X,
  CheckCircle2,
  AlertCircle,
  Upload,
  Music2,
  Scissors,
  Monitor,
  Smartphone,
  Square,
  Camera,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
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
import { getInstrumentDescription, getInstrumentName, normalizeInstrumentId } from '../lib/instruments';
import {
  ExportCapabilityReport,
  ExportResult,
  RESOLUTION_SPECS,
  buildExportFilename,
  exportMidiToMp4,
  exportMidiToWav,
  getEffectiveBitrate,
  getExportDimensions,
  probeExportCapabilities,
} from '../lib/mp4Exporter';
import { VisualizerEngine, preloadPackagingAssets } from '../lib/visualizerEngine';
import { InstrumentSelector } from './InstrumentSelector';

export type ExportAudioChoice = 'synth' | 'custom' | 'none';

interface ExportModalProps {
  isOpen: boolean;
  projectName: string;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  initialAspectRatio?: ExportAspectRatio;
  clipRange?: ExportClipRange | null;
  customAudioBytes?: Uint8Array;
  customAudioName?: string;
  customAudioOffsetSec?: number;
  preferredAudioSource?: ProjectAudioSource;
  onInstrumentChange?: (id: InstrumentId) => void;
  onOffsetChange?: (offsetSec: number) => void;
  onAttachCustomAudio?: (payload: {
    bytes: Uint8Array;
    mimeType: string;
    name: string;
    offsetSec: number;
  } | null) => void;
  pipVideo?: HTMLVideoElement | null;
  onClose: () => void;
}

function formatClockSec(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  projectName,
  parsedMidi,
  config,
  initialAspectRatio = '16:9',
  clipRange = null,
  customAudioBytes,
  customAudioName,
  customAudioOffsetSec = 0,
  preferredAudioSource,
  onInstrumentChange,
  onOffsetChange,
  onAttachCustomAudio,
  pipVideo = null,
  onClose,
}) => {
  const { locale, L } = useI18n();
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<ExportFps>(60);
  const [aspectRatio, setAspectRatio] = useState<ExportAspectRatio>(initialAspectRatio);
  const [rangeMode, setRangeMode] = useState<'full' | 'clip'>('full');
  const [clipStartSec, setClipStartSec] = useState<number>(0);
  const [clipEndSec, setClipEndSec] = useState<number>(Math.max(1, parsedMidi.duration));
  const [audioChoice, setAudioChoice] = useState<ExportAudioChoice>('synth');
  const [selectedInstrument, setSelectedInstrument] = useState<InstrumentId>(() =>
    normalizeInstrumentId(config.instrumentId)
  );
  const [localAudioBytes, setLocalAudioBytes] = useState<Uint8Array | undefined>(customAudioBytes);
  const [localAudioName, setLocalAudioName] = useState<string | undefined>(customAudioName);
  const [offsetMs, setOffsetMs] = useState<number>(Math.round(customAudioOffsetSec * 1000));
  const [capability, setCapability] = useState<ExportCapabilityReport | null>(null);

  const supportsDiskStream =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
  const [streamToDisk, setStreamToDisk] = useState<boolean>(false);

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    url: string | null;
    filename: string;
    sizeMB: string | null;
    usedFallback: boolean;
    savedDirectlyToDisk?: boolean;
  } | null>(null);

  const [dualRatioQueue, setDualRatioQueue] = useState<boolean>(false);
  const [queueResults, setQueueResults] = useState<
    Array<{ url: string; filename: string; sizeMB: string; ratio: ExportAspectRatio }>
  >([]);
  const [isExportingWav, setIsExportingWav] = useState<boolean>(false);
  const [wavDoneName, setWavDoneName] = useState<string | null>(null);

  const [previewTimeSec, setPreviewTimeSec] = useState<number>(() =>
    Math.min(Math.max(0.8, parsedMidi.duration * 0.22), Math.max(0.8, parsedMidi.duration - 0.5))
  );
  const [isExportingCover, setIsExportingCover] = useState(false);
  const [coverExportDone, setCoverExportDone] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewEngineRef = useRef<VisualizerEngine | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const url = result?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [result?.url]);

  useEffect(() => {
    return () => {
      queueResults.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [queueResults]);

  useEffect(() => {
    if (!isOpen) return;
    setAspectRatio(initialAspectRatio);
    setSelectedInstrument(normalizeInstrumentId(config.instrumentId));
    setLocalAudioBytes(customAudioBytes);
    setLocalAudioName(customAudioName);
    setOffsetMs(Math.round((customAudioOffsetSec ?? 0) * 1000));
    if (customAudioBytes && preferredAudioSource !== 'synth') {
      setAudioChoice('custom');
    } else {
      setAudioChoice(preferredAudioSource ?? 'synth');
    }
    if (clipRange && clipRange.endSec > clipRange.startSec + 0.25) {
      setRangeMode('clip');
      setClipStartSec(Number(clipRange.startSec.toFixed(1)));
      setClipEndSec(Number(clipRange.endSec.toFixed(1)));
      setPreviewTimeSec(
        Number((clipRange.startSec + Math.min(2.4, (clipRange.endSec - clipRange.startSec) * 0.35)).toFixed(2))
      );
    } else {
      setRangeMode('full');
      setClipStartSec(0);
      setClipEndSec(Number(parsedMidi.duration.toFixed(1)));
      setPreviewTimeSec(
        Number(
          Math.min(Math.max(0.8, parsedMidi.duration * 0.22), Math.max(0.8, parsedMidi.duration - 0.5)).toFixed(2)
        )
      );
    }
    setCoverExportDone(false);
  }, [
    isOpen,
    initialAspectRatio,
    clipRange,
    parsedMidi.duration,
    customAudioBytes,
    customAudioName,
    customAudioOffsetSec,
    preferredAudioSource,
  ]);

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      if (!isExporting) {
        setProgress(null);
      }
    }
  }, [isOpen, isExporting]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void probeExportCapabilities(resolution, fps, aspectRatio).then((report) => {
      if (active) setCapability(report);
    });
    return () => {
      active = false;
    };
  }, [isOpen, resolution, fps, aspectRatio, locale]);

  // Auto-enable low-RAM disk streaming for 4K exports when browser supports File System Access API
  useEffect(() => {
    if (!isOpen || !supportsDiskStream) return;
    if (resolution === '4k') {
      setStreamToDisk(true);
    }
  }, [isOpen, resolution, supportsDiskStream]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExporting, onClose]);

  // Render an accurate WYSIWYG framing preview at the user's chosen previewTimeSec
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const drawPreview = () => {
      if (cancelled) return;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      if (!previewEngineRef.current) {
        previewEngineRef.current = new VisualizerEngine();
      }
      const w = aspectRatio === '9:16' ? 270 : aspectRatio === '1:1' ? 320 : 480;
      const h = aspectRatio === '9:16' ? 480 : aspectRatio === '1:1' ? 320 : 270;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      const clampedTime = Math.max(0, Math.min(parsedMidi.duration, previewTimeSec));
      // Warm up 10 frames leading into clampedTime so sparks & glow trails appear naturally
      const warmupSteps = 10;
      const stepDt = 1 / 30;
      const startT = Math.max(0, clampedTime - warmupSteps * stepDt);
      for (let i = 0; i <= warmupSteps; i++) {
        const t = startT + ((clampedTime - startT) * i) / warmupSteps;
        previewEngineRef.current.renderFrame(
          ctx,
          w,
          h,
          parsedMidi,
          config,
          t,
          stepDt,
          i === 0,
          undefined,
          pipVideo
        );
      }
    };

    drawPreview();
    if (
      config.creatorPackaging?.backgroundMode === 'image' &&
      config.creatorPackaging.backgroundImageDataUrl
    ) {
      void preloadPackagingAssets(config).then(drawPreview);
    }
    return () => {
      cancelled = true;
    };
  }, [isOpen, aspectRatio, parsedMidi, config, previewTimeSec, pipVideo]);

  const handleJumpToClimaxFrame = () => {
    const dur = Math.max(1, parsedMidi.duration);
    const windowSec = 1.2;
    const bucketCount = Math.max(1, Math.min(200, Math.ceil(dur / 0.5)));
    const step = dur / bucketCount;
    let bestT = dur * 0.35;
    let bestScore = -1;
    for (let i = 0; i < bucketCount; i++) {
      const t = i * step + step * 0.5;
      let score = 0;
      for (const n of parsedMidi.notes) {
        if (n.time >= t - windowSec * 0.5 && n.time <= t + windowSec * 0.5) {
          score += 1 + n.velocity;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestT = t;
      }
    }
    setPreviewTimeSec(Number(Math.min(dur, Math.max(0.2, bestT)).toFixed(2)));
  };

  const handleExportCoverPng = async () => {
    if (isExportingCover || isExporting) return;
    setIsExportingCover(true);
    setCoverExportDone(false);
    try {
      await preloadPackagingAssets(config);
      const dims = getExportDimensions(resolution, aspectRatio);
      const offscreen = document.createElement('canvas');
      offscreen.width = dims.width;
      offscreen.height = dims.height;
      const ctx = offscreen.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      const engine = new VisualizerEngine();
      const clampedTime = Math.max(0, Math.min(parsedMidi.duration, previewTimeSec));
      const warmupSteps = 18;
      const stepDt = 1 / 60;
      const startT = Math.max(0, clampedTime - warmupSteps * stepDt);
      for (let i = 0; i <= warmupSteps; i++) {
        const t = startT + ((clampedTime - startT) * i) / warmupSteps;
        engine.renderFrame(
          ctx,
          dims.width,
          dims.height,
          parsedMidi,
          config,
          t,
          stepDt,
          i === 0,
          undefined,
          pipVideo
        );
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('PNG encoding failed');
      const url = URL.createObjectURL(blob);
      const base = (projectName || parsedMidi.name || 'chordvis')
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim();
      const ratioTag = aspectRatio.replace(':', 'x');
      const link = document.createElement('a');
      link.href = url;
      link.download = `${base}_cover_${resolution}_${ratioTag}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setCoverExportDone(true);
      window.setTimeout(() => setCoverExportDone(false), 3200);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? L(`封面图导出失败：${err.message}`, `Cover export failed: ${err.message}`)
          : L('封面图导出失败', 'Cover export failed')
      );
    } finally {
      setIsExportingCover(false);
    }
  };

  if (!isOpen) return null;

  const activeClipValid =
    rangeMode === 'clip' &&
    Number.isFinite(clipStartSec) &&
    Number.isFinite(clipEndSec) &&
    clipEndSec > clipStartSec + 0.25;
  const activeClipSpan = activeClipValid
    ? Math.min(parsedMidi.duration, clipEndSec) - Math.max(0, clipStartSec)
    : parsedMidi.duration;
  const totalDur = activeClipSpan + (activeClipValid ? 1.8 : 3.1);
  const estFrames = Math.ceil(totalDur * fps);
  const effectiveBitrate = getEffectiveBitrate(resolution, fps, aspectRatio);
  const estSizeMB = ((effectiveBitrate / 8) * totalDur) / (1024 * 1024);
  const isCleanTeaching = config.layoutMode === 'teaching';

  const handleUploadCustomAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      setLocalAudioBytes(bytes);
      setLocalAudioName(file.name);
      setAudioChoice('custom');
      setErrorMsg(null);
      onAttachCustomAudio?.({
        bytes,
        mimeType: file.type || 'audio/wav',
        name: file.name,
        offsetSec: offsetMs / 1000,
      });
    } catch {
      setErrorMsg(
        L(
          '读取音频文件失败，请确认文件格式有效（支持 WAV / MP3 / M4A / FLAC）',
          'Failed to read audio file. Please verify the format (WAV / MP3 / M4A / FLAC).'
        )
      );
    }
  };

  const missingCustomFile = audioChoice === 'custom' && (!localAudioBytes || localAudioBytes.byteLength === 0);

  const handleExportWavOnly = async () => {
    if (isExporting || isExportingWav || missingCustomFile) return;
    setErrorMsg(null);
    setWavDoneName(null);
    setIsExportingWav(true);
    try {
      const wavOut = await exportMidiToWav({
        projectName,
        parsedMidi,
        clipRange: activeClipValid
          ? {
              startSec: Math.max(0, Math.min(parsedMidi.duration, clipStartSec)),
              endSec: Math.max(0.3, Math.min(parsedMidi.duration, clipEndSec)),
            }
          : null,
        audioSourceMode: audioChoice === 'custom' ? 'custom' : 'synth',
        instrumentId: selectedInstrument,
        customAudioBytes: audioChoice === 'custom' ? localAudioBytes : undefined,
        customAudioOffsetSec: audioChoice === 'custom' ? offsetMs / 1000 : 0,
      });
      const url = URL.createObjectURL(wavOut.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = wavOut.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setWavDoneName(`${wavOut.filename} (${wavOut.sizeMB} MB)`);
      window.setTimeout(() => setWavDoneName(null), 5000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? L(`音频导出失败：${err.message}`, `WAV export failed: ${err.message}`)
          : L('音频导出失败', 'WAV export failed')
      );
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleStartExport = async () => {
    if (isExporting || missingCustomFile) return;
    setErrorMsg(null);
    setResult(null);
    setQueueResults([]);

    const ratiosToRender: ExportAspectRatio[] = dualRatioQueue
      ? ['16:9', '9:16']
      : [aspectRatio];

    let writableStream: FileSystemWritableFileStream | null = null;
    const suggestedFilename = buildExportFilename(
      projectName,
      parsedMidi.name,
      resolution,
      fps,
      ratiosToRender[0],
      activeClipValid
    );
    let chosenFilename = suggestedFilename;

    if (!dualRatioQueue && streamToDisk && supportsDiskStream && !capability?.willUseFallback) {
      try {
        const picker = (
          window as unknown as {
            showSaveFilePicker: (opts: {
              suggestedName: string;
              types: Array<{ description: string; accept: Record<string, string[]> }>;
            }) => Promise<FileSystemFileHandle>;
          }
        ).showSaveFilePicker;
        const handle = await picker({
          suggestedName: suggestedFilename,
          types: [
            {
              description: 'MP4 Video',
              accept: { 'video/mp4': ['.mp4'] },
            },
          ],
        });
        chosenFilename = handle.name || suggestedFilename;
        writableStream = await handle.createWritable();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        writableStream = null;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsExporting(true);

    try {
      const completedQueue: Array<{
        url: string;
        filename: string;
        sizeMB: string;
        ratio: ExportAspectRatio;
      }> = [];

      for (let i = 0; i < ratiosToRender.length; i++) {
        const targetRatio = ratiosToRender[i];
        const targetFilename =
          ratiosToRender.length === 1
            ? chosenFilename
            : buildExportFilename(
                projectName,
                parsedMidi.name,
                resolution,
                fps,
                targetRatio,
                activeClipValid
              );
        const queuePrefix =
          ratiosToRender.length > 1
            ? L(`队列 ${i + 1}/${ratiosToRender.length} (${targetRatio}) · `, `Queue ${i + 1}/${ratiosToRender.length} (${targetRatio}) · `)
            : '';

        const exportOut: ExportResult = await exportMidiToMp4({
          projectName,
          parsedMidi,
          config,
          resolution,
          fps,
          aspectRatio: targetRatio,
          clipRange: activeClipValid
            ? {
                startSec: Math.max(0, Math.min(parsedMidi.duration, clipStartSec)),
                endSec: Math.max(0.3, Math.min(parsedMidi.duration, clipEndSec)),
              }
            : null,
          includeAudio: audioChoice !== 'none',
          audioSourceMode: audioChoice === 'custom' ? 'custom' : 'synth',
          instrumentId: selectedInstrument,
          customAudioBytes: audioChoice === 'custom' ? localAudioBytes : undefined,
          customAudioOffsetSec: audioChoice === 'custom' ? offsetMs / 1000 : 0,
          pipVideo,
          writableStream: ratiosToRender.length === 1 ? writableStream : null,
          suggestedFilename: targetFilename,
          signal: controller.signal,
          onProgress: (p) =>
            setProgress({
              ...p,
              progress:
                ratiosToRender.length > 1
                  ? (i + p.progress) / ratiosToRender.length
                  : p.progress,
              statusText: `${queuePrefix}${p.statusText}`,
            }),
        });

        if (exportOut.savedDirectlyToDisk) {
          setResult({
            url: null,
            filename: exportOut.filename,
            sizeMB: null,
            usedFallback: exportOut.usedFallback,
            savedDirectlyToDisk: true,
          });
        } else if (exportOut.blob) {
          const url = URL.createObjectURL(exportOut.blob);
          const sizeMB = (exportOut.blob.size / (1024 * 1024)).toFixed(1);
          completedQueue.push({
            url,
            filename: exportOut.filename,
            sizeMB,
            ratio: targetRatio,
          });
          setResult({
            url,
            filename: exportOut.filename,
            sizeMB,
            usedFallback: exportOut.usedFallback,
            savedDirectlyToDisk: false,
          });

          const link = document.createElement('a');
          link.href = url;
          link.download = exportOut.filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
      }

      if (completedQueue.length > 1) {
        setQueueResults(completedQueue);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg(L('已取消视频导出渲染', 'Video export cancelled'));
      } else {
        setErrorMsg(
          err instanceof Error
            ? L(`导出失败：${err.message}`, `Export failed: ${err.message}`)
            : L(
                '浏览器视频编码器不可用，请尝试较低分辨率或更换 Chrome / Edge 桌面浏览器',
                'Browser video encoder unavailable. Try a lower resolution or desktop Chrome / Edge.'
              )
        );
      }
    } finally {
      setIsExporting(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleCancel = () => {
    if (isExporting) {
      abortRef.current?.abort();
    } else {
      onClose();
    }
  };

  const formatEta = (sec: number) => {
    if (sec <= 0) return L('即将完成', 'Almost done');
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? L(`约 ${m} 分 ${s} 秒`, `~${m}m ${s}s`) : L(`约 ${s} 秒`, `~${s}s`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-[#F2B705]" />
            <div>
              <h2 id="export-modal-title" className="text-base font-semibold text-white">
                {L('导出可视化 MP4 视频', 'Export Visualizer MP4 Video')}
              </h2>
              <p className="text-xs text-zinc-400">
                {L('纯浏览器离线逐帧渲染，无任何水印', 'Offline frame-by-frame browser rendering, watermark-free')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label={L('关闭导出弹窗', 'Close export modal')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto studio-scroll">
          {/* Pre-flight Browser Codec Warning */}
          {capability?.warningText && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{capability.warningText}</span>
            </div>
          )}

          {/* Aspect Ratio Selection */}
          <div>
            <span className="block text-sm font-medium text-zinc-200 mb-2.5">
              {L('画幅比例', 'Aspect Ratio')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: '16:9', title: '16:9', desc: L('横屏 B站/YouTube', 'Landscape'), icon: Monitor },
                  { id: '9:16', title: '9:16', desc: L('竖屏 抖音/Reels', 'Vertical Short'), icon: Smartphone },
                  { id: '1:1', title: '1:1', desc: L('方形 小红书/IG', 'Square'), icon: Square },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = aspectRatio === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setAspectRatio(item.id)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                        : 'bg-[#090A0F] border-white/[0.08] text-zinc-300 hover:border-white/20'
                    } disabled:opacity-50`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold font-mono">
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#F2B705]' : 'text-zinc-400'}`} />
                      {item.title}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 truncate">{item.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Live WYSIWYG Framing Preview */}
            <div className="mt-3 rounded-xl bg-[#07080C] border border-white/[0.08] p-2.5 flex flex-col items-center gap-2">
              <div className="w-full flex items-center justify-between text-[11px] text-zinc-400">
                <span>
                  {L('成片画幅构图预览', 'Export Framing Preview')} ·{' '}
                  <span className="font-mono text-[#F2B705]">{aspectRatio}</span>
                  {pipVideo && config.handPip?.enabled && (
                    <span className="ml-2 text-[10px] text-emerald-300">
                      · {L('含实拍手部画中画', 'Includes Hand PiP')}
                    </span>
                  )}
                </span>
                {(config.aspectRatio ?? 'auto') === 'auto' && (
                  <span className="text-[10px] text-amber-300/90">
                    {L('工作室当前为自适应画幅，导出将按此比例排版', 'Studio is in Auto mode; export uses this ratio')}
                  </span>
                )}
              </div>
              <div className="w-full flex items-center justify-center bg-[#040508] rounded-lg py-2 px-3 overflow-hidden">
                <canvas
                  ref={previewCanvasRef}
                  className="max-h-[168px] max-w-full rounded border border-white/[0.12] shadow-lg object-contain"
                  style={{
                    aspectRatio: aspectRatio === '9:16' ? '9 / 16' : aspectRatio === '1:1' ? '1 / 1' : '16 / 9',
                  }}
                />
              </div>

              {/* Frame Scrubber + Climax Jump + HD Cover PNG Export */}
              <div className="w-full space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-zinc-400 w-10 shrink-0 tabular-nums">
                    {formatClockSec(previewTimeSec)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.5, parsedMidi.duration)}
                    step={0.05}
                    disabled={isExporting}
                    value={Math.min(parsedMidi.duration, previewTimeSec)}
                    onChange={(e) => setPreviewTimeSec(parseFloat(e.target.value))}
                    className="studio-slider flex-1"
                    aria-label={L('拖动挑选预览与封面帧', 'Scrub framing & cover frame time')}
                  />
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={handleJumpToClimaxFrame}
                    className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[10px] text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                    title={L('自动定位全曲音符最密集的高潮帧', 'Auto-jump to densest climax frame')}
                  >
                    <Sparkles className="w-3 h-3 text-[#F2B705]" />
                    {L('高潮帧', 'Peak')}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-zinc-500">
                    {L(
                      '拖动滑块挑选理想画面，可一键导出当前分辨率高清封面图',
                      'Scrub to pick the ideal moment and save a full-res PNG cover'
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={isExporting || isExportingCover}
                    onClick={handleExportCoverPng}
                    className="px-2.5 py-1 rounded-lg bg-[#F2B705]/12 hover:bg-[#F2B705]/22 border border-[#F2B705]/40 text-[11px] font-semibold text-[#F2B705] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {coverExportDone
                      ? L('已保存封面 PNG', 'Cover Saved!')
                      : isExportingCover
                      ? L('渲染封面中...', 'Rendering...')
                      : L(`导出 ${resolution.toUpperCase()} 封面图`, `Save ${resolution.toUpperCase()} Cover PNG`)}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Resolution Selection */}
          <div>
            <span className="block text-sm font-medium text-zinc-200 mb-2.5">
              {L('视频分辨率', 'Resolution')}
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {(Object.keys(RESOLUTION_SPECS) as ExportResolution[]).map((resKey) => {
                const dims = getExportDimensions(resKey, aspectRatio);
                const active = resolution === resKey;
                return (
                  <button
                    key={resKey}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setResolution(resKey)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                        : 'bg-[#090A0F] border-white/[0.08] text-zinc-300 hover:border-white/20'
                    } disabled:opacity-50`}
                  >
                    <div className="text-sm font-semibold font-mono">{resKey.toUpperCase()}</div>
                    <div className="text-xs text-zinc-400 font-mono mt-0.5">
                      {dims.width} × {dims.height}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* FPS Selection */}
          <div>
            <span className="block text-sm font-medium text-zinc-200 mb-2.5">
              {L('目标帧率', 'Frame Rate')}
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {([30, 60] as ExportFps[]).map((rate) => {
                const active = fps === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setFps(rate)}
                    className={`px-4 py-2.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                        : 'bg-[#090A0F] border-white/[0.08] text-zinc-300 hover:border-white/20'
                    } disabled:opacity-50`}
                  >
                    <div className="text-sm font-semibold font-mono">{rate} fps</div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      {rate === 60
                        ? isCleanTeaching
                          ? L('流畅 60fps 落键与教学指示', 'Smooth 60fps keys & teaching overlays')
                          : L('丝滑高速动态粒子', 'Silky high-speed particle motion')
                        : L('均衡渲染速度与体积', 'Balanced render speed & file size')}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export Range (Full Song vs A-B Clip) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-zinc-200">
                {L('导出区间', 'Export Range')}
              </span>
              <div className="inline-flex rounded-lg bg-[#090A0F] border border-white/[0.08] p-0.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setRangeMode('full')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    rangeMode === 'full'
                      ? 'bg-[#F2B705] text-[#08090D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {L('全曲', 'Full Song')}
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => {
                    setRangeMode('clip');
                    if (clipEndSec <= clipStartSec + 0.25) {
                      setClipStartSec(0);
                      setClipEndSec(Number(Math.min(parsedMidi.duration, 30).toFixed(1)));
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 transition-colors ${
                    rangeMode === 'clip'
                      ? 'bg-[#F2B705] text-[#08090D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Scissors className="w-3 h-3" />
                  {L('高潮片段 A–B', 'A–B Clip')}
                </button>
              </div>
            </div>

            {rangeMode === 'clip' && (
              <div className="p-3 rounded-xl bg-[#090A0F] border border-white/[0.08] grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] text-zinc-400 flex items-center justify-between mb-1">
                    <span>{L('起点 A (秒)', 'Start A (sec)')}</span>
                    <span className="font-mono text-zinc-500">{formatClockSec(clipStartSec)}</span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, Number((parsedMidi.duration - 0.5).toFixed(1)))}
                    step={0.5}
                    disabled={isExporting}
                    value={clipStartSec}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(parsedMidi.duration - 0.3, Number(e.target.value) || 0));
                      setClipStartSec(val);
                      if (clipEndSec <= val + 0.3) {
                        setClipEndSec(Math.min(parsedMidi.duration, Number((val + 5).toFixed(1))));
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#11131B] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-[#F2B705]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-zinc-400 flex items-center justify-between mb-1">
                    <span>{L('终点 B (秒)', 'End B (sec)')}</span>
                    <span className="font-mono text-zinc-500">{formatClockSec(clipEndSec)}</span>
                  </span>
                  <input
                    type="number"
                    min={Number((clipStartSec + 0.3).toFixed(1))}
                    max={Number(parsedMidi.duration.toFixed(1))}
                    step={0.5}
                    disabled={isExporting}
                    value={clipEndSec}
                    onChange={(e) => {
                      const val = Math.max(
                        clipStartSec + 0.3,
                        Math.min(parsedMidi.duration, Number(e.target.value) || parsedMidi.duration)
                      );
                      setClipEndSec(val);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#11131B] border border-white/[0.1] text-xs font-mono text-white focus:outline-none focus:border-[#F2B705]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Audio Source Mode */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-zinc-200">
                {L('音频轨来源', 'Audio Track Source')}
              </span>
              <span className="text-[11px] text-zinc-500">
                {L('封装为 48kHz 立体声', 'Muxed as 48kHz Stereo')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'synth', label: L('内置乐器音色', 'Built-in Voice'), icon: Volume2 },
                  { id: 'custom', label: L('原声 / 自定义', 'Acoustic / Custom'), icon: Music2 },
                  { id: 'none', label: L('静音导出', 'Mute Video'), icon: VolumeX },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = audioChoice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setAudioChoice(opt.id)}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                        : 'bg-[#090A0F] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                    } disabled:opacity-50`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#F2B705]' : ''}`} />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {audioChoice === 'synth' && (
              <div className="p-3 rounded-xl bg-[#090A0F] border border-white/[0.08] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 truncate">
                    {L('导出音色：', 'Export Voice: ')}
                    <span className="text-[#F2B705]">
                      {getInstrumentName(selectedInstrument, locale)}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                    {getInstrumentDescription(selectedInstrument, locale)}
                  </div>
                </div>
                <InstrumentSelector
                  value={selectedInstrument}
                  direction="up"
                  disabled={isExporting}
                  onChange={(nextId) => {
                    setSelectedInstrument(nextId);
                    onInstrumentChange?.(nextId);
                  }}
                />
              </div>
            )}

            {audioChoice === 'custom' && (
              <div className="p-3.5 rounded-xl bg-[#090A0F] border border-white/[0.08] space-y-3">
                <input
                  ref={audioFileInputRef}
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.aac"
                  onChange={handleUploadCustomAudio}
                  className="hidden"
                />
                {localAudioBytes && localAudioBytes.byteLength > 0 ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-emerald-400 truncate">
                        {localAudioName || L('已关联真实原声录音.wav', 'Linked_Audio.wav')}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                        {(localAudioBytes.byteLength / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {L('将替代合成音色封装进 MP4', 'Replaces synth audio in MP4')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => audioFileInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-lg border border-white/[0.1] hover:border-white/25 text-xs text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Upload className="w-3 h-3" />
                      {L('替换音频', 'Replace')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => audioFileInputRef.current?.click()}
                    className="w-full py-3 px-3 rounded-lg border border-dashed border-white/20 hover:border-[#F2B705] text-xs text-zinc-300 hover:text-white flex items-center justify-center gap-2 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-[#F2B705]" />
                    {L(
                      '导入本地真实音频 (.wav / .mp3 / .m4a / .flac)',
                      'Import local audio (.wav / .mp3 / .m4a / .flac)'
                    )}
                  </button>
                )}

                {localAudioBytes && localAudioBytes.byteLength > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <span className="text-zinc-400">
                        {L('音画对齐微调（相对于画面落键）', 'A/V Sync Offset (relative to key strikes)')}
                      </span>
                      <span className="font-mono text-[#F2B705] tabular-nums">
                        {offsetMs > 0 ? `+${offsetMs} ms` : `${offsetMs} ms`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-500}
                      max={500}
                      step={5}
                      disabled={isExporting}
                      value={offsetMs}
                      onChange={(e) => {
                        const nextMs = Number(e.target.value);
                        setOffsetMs(nextMs);
                        onOffsetChange?.(nextMs / 1000);
                      }}
                      className="studio-slider w-full"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dual-Ratio Sequential Queue Toggle (16:9 + 9:16) */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0D14] border border-white/[0.08] cursor-pointer hover:border-[#F2B705]/40 transition-colors">
            <input
              type="checkbox"
              checked={dualRatioQueue}
              disabled={isExporting}
              onChange={(e) => setDualRatioQueue(e.target.checked)}
              className="mt-0.5 accent-[#F2B705]"
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-200">
                {L('双画幅连出队列（自动连续导出 16:9 横屏 + 9:16 竖屏）', 'Dual-Ratio Queue (Sequentially export 16:9 + 9:16)')}
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                {L(
                  '一次点击即可自动完成横屏与竖屏两个成片并分别下载，无需守在电脑前重复配置。',
                  'Renders and downloads both landscape 16:9 and vertical 9:16 MP4 files in a single pass.'
                )}
              </div>
            </div>
          </label>

          {/* Low-RAM Direct Disk Streaming Option (2K/4K friendly) */}
          {supportsDiskStream && !capability?.willUseFallback && !dualRatioQueue && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0D14] border border-white/[0.08] cursor-pointer hover:border-white/15 transition-colors">
              <input
                type="checkbox"
                checked={streamToDisk}
                disabled={isExporting}
                onChange={(e) => setStreamToDisk(e.target.checked)}
                className="mt-0.5 accent-[#F2B705]"
              />
              <div className="min-w-0">
                <div className="text-xs font-medium text-zinc-200">
                  {L('流式直写本地文件（低内存，推荐 2K/4K 长视频）', 'Stream directly to disk (low RAM, ideal for 2K/4K)')}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                  {L(
                    '边渲染边分块写入本地磁盘，避免超长 4K 视频占用数百 MB 浏览器内存。',
                    'Writes encoded chunks directly to disk to avoid high browser RAM usage on long 4K renders.'
                  )}
                </div>
              </div>
            </label>
          )}

          {/* Summary Row */}
          <div className="flex items-center justify-between text-xs text-zinc-400 font-mono px-1 tabular-nums">
            <span>{L(`总时长 ${totalDur.toFixed(1)}s`, `Duration ${totalDur.toFixed(1)}s`)}</span>
            <span aria-hidden="true">·</span>
            <span>{L(`共 ${estFrames} 帧`, `${estFrames} frames`)}</span>
            <span aria-hidden="true">·</span>
            <span>{L(`预估体积 ~${estSizeMB.toFixed(1)} MB`, `Est. ~${estSizeMB.toFixed(1)} MB`)}</span>
          </div>

          {/* Progress Area */}
          {progress && (
            <div className="p-4 rounded-xl bg-[#090A0F] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-200 font-medium">{progress.statusText}</span>
                <span className="font-mono text-[#F2B705] tabular-nums">
                  {Math.round(progress.progress * 100)}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#F2B705] transition-all duration-150"
                  style={{ width: `${Math.round(progress.progress * 100)}%` }}
                />
              </div>
              {isExporting && progress.phase === 'video' && (
                <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono tabular-nums">
                  <span>
                    {L(
                      `帧进度 ${progress.currentFrame} / ${progress.totalFrames}`,
                      `Frame ${progress.currentFrame} / ${progress.totalFrames}`
                    )}
                  </span>
                  <span>{L(`剩余时间 ${formatEta(progress.etaSeconds)}`, `ETA ${formatEta(progress.etaSeconds)}`)}</span>
                </div>
              )}
            </div>
          )}

          {/* Error Notice */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Result Ready Notice */}
          {result && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{result.filename}</div>
                    <div className="text-xs text-emerald-300/80 font-mono mt-0.5">
                      {result.savedDirectlyToDisk
                        ? L('已流式直写到本地磁盘文件', 'Saved directly to local disk file')
                        : L(
                            `文件大小 ${result.sizeMB} MB · 已开始下载`,
                            `File size ${result.sizeMB} MB · Download started`
                          )}
                    </div>
                  </div>
                </div>
                {result.url && (
                  <a
                    href={result.url}
                    download={result.filename}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-semibold hover:bg-emerald-400 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {L('重新下载', 'Download Again')}
                  </a>
                )}
              </div>
              {result.usedFallback && (
                <p className="text-[11px] text-amber-200/90 leading-relaxed">
                  {L(
                    '提示：本次导出使用了浏览器兼容实时录制通道，若需离线高码率 H.264 MP4 封装，建议使用最新版桌面 Chrome 或 Edge。',
                    'Note: This export used real-time fallback capture. For offline high-bitrate H.264 MP4 muxing, use the latest desktop Chrome or Edge.'
                  )}
                </p>
              )}
              {result.url && (
                <video
                  src={result.url}
                  controls
                  playsInline
                  className="w-full max-h-48 rounded-lg bg-black border border-white/[0.08] mt-1"
                />
              )}
            </div>
          )}

          {wavDoneName && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {L(`无损 WAV 音频已导出：${wavDoneName}`, `Lossless WAV exported: ${wavDoneName}`)}
              </span>
            </div>
          )}

          {queueResults.length > 1 && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="text-xs font-semibold text-emerald-300">
                {L('双画幅队列已全部完成', 'Dual-Ratio Queue Complete')}
              </div>
              <div className="space-y-1.5">
                {queueResults.map((item) => (
                  <div
                    key={item.filename}
                    className="flex items-center justify-between gap-2 text-xs bg-[#08090D]/80 px-2.5 py-1.5 rounded-lg border border-white/[0.06]"
                  >
                    <span className="text-zinc-200 truncate font-mono">
                      [{item.ratio}] {item.filename} ({item.sizeMB} MB)
                    </span>
                    <a
                      href={item.url}
                      download={item.filename}
                      className="text-emerald-400 hover:text-emerald-300 font-semibold whitespace-nowrap shrink-0"
                    >
                      {L('重新下载', 'Download')}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              disabled={isExporting || isExportingWav || missingCustomFile}
              onClick={handleExportWavOnly}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-white/[0.12] bg-[#0B0D14] text-zinc-200 hover:border-[#F2B705]/60 hover:text-[#F2B705] disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title={L('直接离线渲染 48kHz 16-bit 立体声无损 WAV 音频，适合纯伴奏或二次剪辑', 'Render 48kHz 16-bit stereo lossless WAV audio offline')}
            >
              <Music2 className="w-3.5 h-3.5 text-[#F2B705]" />
              {isExportingWav
                ? L('合成 WAV 中...', 'Rendering WAV...')
                : L('仅导出无损音频 (.wav)', 'Export Lossless WAV')}
            </button>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={handleCancel}
                className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
              >
                {isExporting ? L('中止渲染', 'Abort Render') : L('关闭', 'Close')}
              </button>
              <button
                type="button"
                disabled={isExporting || isExportingWav || missingCustomFile}
                onClick={handleStartExport}
                className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Film className="w-4 h-4" />
                {isExporting
                  ? L('正在渲染...', 'Rendering...')
                  : missingCustomFile
                  ? L('请先导入自定义音频', 'Import Custom Audio First')
                  : dualRatioQueue
                  ? L('双画幅队列渲染 (2 条)', 'Render Dual-Ratio Queue (2)')
                  : L('开始渲染视频', 'Start Video Render')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExportModal;
