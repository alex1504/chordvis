import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { KEY_SIGNATURE_OPTIONS, getVisualSemitoneShift } from '../lib/presets';
import {
  ParsedMidi,
  ProjectAudioSource,
  VisualizerConfig,
} from '../types/visualizer';

export interface StudioTimelineBarHandle {
  /** Imperatively sync playhead, progress overlay, range input & clock text without React re-render */
  setTime: (timeSec: number) => void;
}

interface StudioTimelineBarProps {
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  currentTime: number;
  isPlaying: boolean;
  speed: number;
  volume: number;
  muted: boolean;
  hasCustomAudio: boolean;
  audioSourceMode: ProjectAudioSource;
  clipStartSec: number | null;
  clipEndSec: number | null;
  loopClip: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onScrub: (timeSec: number) => void;
  onChangeSpeed: (speed: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMuted: () => void;
  onSwitchAudioSource: (source: ProjectAudioSource) => void;
  onSetClipStart: () => void;
  onSetClipEnd: () => void;
  onToggleLoopClip: () => void;
  onClearClip: () => void;
}

const MINIMAP_BUCKETS = 96;

function formatTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const StudioTimelineBar = memo(
  forwardRef<StudioTimelineBarHandle, StudioTimelineBarProps>(function StudioTimelineBar(
    {
      parsedMidi,
      config,
      currentTime,
      isPlaying,
      speed,
      volume,
      muted,
      hasCustomAudio,
      audioSourceMode,
      clipStartSec,
      clipEndSec,
      loopClip,
      onTogglePlay,
      onRestart,
      onScrub,
      onChangeSpeed,
      onChangeVolume,
      onToggleMuted,
      onSwitchAudioSource,
      onSetClipStart,
      onSetClipEnd,
      onToggleLoopClip,
      onClearClip,
    },
    ref
  ) {
    const { L } = useI18n();
    const maxTimeline = Math.max(1, parsedMidi.duration + 1.5);

    const timeLabelRef = useRef<HTMLSpanElement | null>(null);
    const playedFillRef = useRef<HTMLDivElement | null>(null);
    const playheadRef = useRef<HTMLDivElement | null>(null);
    const rangeInputRef = useRef<HTMLInputElement | null>(null);
    const lastFormattedRef = useRef<string>('');

    const applyTimeToDom = useCallback(
      (sec: number) => {
        const clamped = Math.max(0, Math.min(maxTimeline, sec));
        const pct = Math.min(100, Math.max(0, (clamped / maxTimeline) * 100));
        const pctStr = `${pct.toFixed(3)}%`;
        if (playheadRef.current) {
          playheadRef.current.style.left = pctStr;
        }
        if (playedFillRef.current) {
          playedFillRef.current.style.width = pctStr;
        }
        if (rangeInputRef.current) {
          rangeInputRef.current.value = String(clamped);
        }
        if (timeLabelRef.current) {
          const formatted = formatTime(clamped);
          if (formatted !== lastFormattedRef.current) {
            lastFormattedRef.current = formatted;
            timeLabelRef.current.textContent = formatted;
          }
        }
      },
      [maxTimeline]
    );

    useImperativeHandle(
      ref,
      () => ({
        setTime: applyTimeToDom,
      }),
      [applyTimeToDom]
    );

    useEffect(() => {
      applyTimeToDom(currentTime);
    }, [currentTime, applyTimeToDom]);

    // Precompute lightweight note-density minimap once per MIDI file
    const densityBars = useMemo(() => {
      const counts = new Float32Array(MINIMAP_BUCKETS);
      const dur = Math.max(0.5, maxTimeline);
      for (const n of parsedMidi.notes) {
        const idx = Math.min(MINIMAP_BUCKETS - 1, Math.max(0, Math.floor((n.time / dur) * MINIMAP_BUCKETS)));
        counts[idx] += 0.6 + n.velocity * 0.6;
      }
      let maxVal = 1;
      for (let i = 0; i < MINIMAP_BUCKETS; i++) {
        if (counts[i] > maxVal) maxVal = counts[i];
      }
      return Array.from(counts, (c) => Math.max(0.08, c / maxVal));
    }, [parsedMidi, maxTimeline]);

    const hasValidClip =
      clipStartSec !== null && clipEndSec !== null && clipEndSec > clipStartSec + 0.25;
    const clipLeftPct =
      clipStartSec !== null ? Math.min(100, Math.max(0, (clipStartSec / maxTimeline) * 100)) : 0;
    const clipRightPct =
      clipEndSec !== null ? Math.min(100, Math.max(0, (clipEndSec / maxTimeline) * 100)) : 100;
    const initialPlayheadPct = Math.min(100, Math.max(0, (currentTime / maxTimeline) * 100));

    const minimapSvg = useMemo(
      () => (
        <svg
          viewBox={`0 0 ${MINIMAP_BUCKETS} 24`}
          preserveAspectRatio="none"
          className="w-full h-6 rounded-md bg-[#08090D] border border-white/[0.07] overflow-hidden pointer-events-none"
          aria-hidden="true"
        >
          {densityBars.map((norm, i) => {
            const barH = Math.max(2, norm * 20);
            const pct = (i / MINIMAP_BUCKETS) * 100;
            const inClip = hasValidClip && pct >= clipLeftPct && pct <= clipRightPct;
            return (
              <rect
                key={i}
                x={i + 0.15}
                y={24 - barH}
                width={0.7}
                height={barH}
                rx={0.2}
                fill={inClip ? '#F2B705' : 'rgba(161, 161, 170, 0.28)'}
              />
            );
          })}
        </svg>
      ),
      [densityBars, hasValidClip, clipLeftPct, clipRightPct]
    );

    const visualShift = getVisualSemitoneShift(config);

    return (
      <div className="px-4 sm:px-5 py-2.5 bg-[#0C0E14] border-t border-white/[0.08] flex flex-wrap items-center gap-3 shrink-0">
        {/* Play / Restart */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            className="w-9 h-9 rounded-lg bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] flex items-center justify-center transition-colors"
            aria-label={isPlaying ? L('暂停 (空格)', 'Pause (Space)') : L('播放 (空格)', 'Play (Space)')}
            title={isPlaying ? L('暂停 (Space)', 'Pause (Space)') : L('播放 (Space)', 'Play (Space)')}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 ml-0.5 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-9 h-9 rounded-lg border border-white/[0.08] text-zinc-300 hover:text-white hover:bg-white/[0.06] flex items-center justify-center transition-colors"
            aria-label={L('回到开头 (0)', 'Restart from beginning (0)')}
            title={L('回到开头 (0 / Home)', 'Restart from beginning (0 / Home)')}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Minimap Timeline Scrubber with A-B Range */}
        <div className="flex-1 min-w-[200px] flex items-center gap-2.5">
          <span
            ref={timeLabelRef}
            className="text-xs font-mono text-zinc-300 w-11 text-right shrink-0 tabular-nums"
          >
            {formatTime(currentTime)}
          </span>

          <div className="relative flex-1 h-9 flex items-center group">
            {/* Static memoized note-density minimap background */}
            {minimapSvg}

            {/* Imperatively-updated played progress tint overlay */}
            <div
              ref={playedFillRef}
              style={{ width: `${initialPlayheadPct}%` }}
              className="absolute top-1.5 bottom-1.5 left-0 rounded-l bg-[#F2B705]/24 pointer-events-none"
            />

            {/* A-B Clip Window Highlight */}
            {hasValidClip && (
              <div
                style={{
                  left: `${clipLeftPct}%`,
                  width: `${Math.max(0.5, clipRightPct - clipLeftPct)}%`,
                }}
                className="absolute top-1.5 bottom-1.5 rounded bg-[#F2B705]/18 border-x-2 border-[#F2B705] pointer-events-none"
              />
            )}

            {/* Single A or B Marker */}
            {clipStartSec !== null && !hasValidClip && (
              <div
                style={{ left: `${clipLeftPct}%` }}
                className="absolute top-1 bottom-1 w-0.5 bg-[#F2B705] pointer-events-none"
              />
            )}

            {/* Imperatively-updated Playhead Needle */}
            <div
              ref={playheadRef}
              style={{ left: `${initialPlayheadPct}%` }}
              className="absolute top-1 bottom-1 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)] pointer-events-none"
            />

            {/* Interactive Invisible Range Input */}
            <input
              ref={rangeInputRef}
              type="range"
              min={0}
              max={maxTimeline}
              step={0.02}
              defaultValue={Math.min(maxTimeline, currentTime)}
              onChange={(e) => onScrub(parseFloat(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              aria-label={L('播放进度条', 'Playback timeline')}
            />
          </div>

          <span className="text-xs font-mono text-zinc-500 w-11 shrink-0 tabular-nums">
            {formatTime(parsedMidi.duration)}
          </span>
        </div>

      {/* A-B Clip Range & Loop Controls */}
      <div
        className="hidden md:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08] shrink-0"
        role="group"
        aria-label={L('A-B 片段循环与截取控制', 'A-B Clip loop and export range')}
      >
        <button
          type="button"
          onClick={onSetClipStart}
          className={`px-2 py-1 text-[11px] font-mono rounded transition-colors ${
            clipStartSec !== null
              ? 'bg-[#F2B705]/18 text-[#F2B705]'
              : 'text-zinc-400 hover:text-white'
          }`}
          title={L('将当前播放位置设为片段起点 A (快捷键 [)', 'Set current position as clip start A ([)')}
        >
          A{clipStartSec !== null ? ` ${formatTime(clipStartSec)}` : ''}
        </button>
        <button
          type="button"
          onClick={onSetClipEnd}
          className={`px-2 py-1 text-[11px] font-mono rounded transition-colors ${
            clipEndSec !== null
              ? 'bg-[#F2B705]/18 text-[#F2B705]'
              : 'text-zinc-400 hover:text-white'
          }`}
          title={L('将当前播放位置设为片段终点 B (快捷键 ])', 'Set current position as clip end B (])')}
        >
          B{clipEndSec !== null ? ` ${formatTime(clipEndSec)}` : ''}
        </button>
        {hasValidClip && (
          <>
            <button
              type="button"
              onClick={onToggleLoopClip}
              aria-pressed={loopClip}
              className={`p-1 rounded transition-colors ${
                loopClip
                  ? 'bg-[#F2B705] text-[#08090D]'
                  : 'text-zinc-400 hover:text-white'
              }`}
              title={L('循环试听 A–B 片段（导出 MP4 时也会自动预选该片段）', 'Loop A–B clip (also auto-selected in Export MP4)')}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearClip}
              className="p-1 rounded text-zinc-500 hover:text-rose-300 transition-colors"
              title={L('清除 A–B 片段标记', 'Clear A–B clip markers')}
              aria-label={L('清除 A-B 片段', 'Clear A-B clip')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>

      {/* Speed & Volume */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.07]">
          {[0.75, 1, 1.25].map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => onChangeSpeed(spd)}
              className={`px-2 py-1 text-[11px] font-mono rounded transition-colors ${
                speed === spd
                  ? 'bg-[#1D212E] text-[#F2B705]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>

        <div className="hidden sm:flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMuted}
            className="text-zinc-400 hover:text-white transition-colors"
            aria-label={muted ? L('取消静音 (M)', 'Unmute (M)') : L('静音 (M)', 'Mute (M)')}
            title={muted ? L('取消静音 (M)', 'Unmute (M)') : L('静音 (M)', 'Mute (M)')}
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
            className="studio-slider w-16"
            aria-label={L('音量', 'Volume')}
          />
        </div>

        {hasCustomAudio && (
          <div
            className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08]"
            title={L(
              '切换试听电钢原声/自定义音轨或网页合成音色',
              'Switch between real/custom audio track and built-in piano synth'
            )}
          >
            <button
              type="button"
              onClick={() => onSwitchAudioSource('custom')}
              className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                audioSourceMode === 'custom'
                  ? 'bg-[#F2B705]/20 text-[#F2B705] font-medium'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {L('原声轨', 'Real Audio')}
            </button>
            <button
              type="button"
              onClick={() => onSwitchAudioSource('synth')}
              className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                audioSourceMode === 'synth'
                  ? 'bg-white/15 text-white font-medium'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {L('合成音色', 'Synth')}
            </button>
          </div>
        )}

        {visualShift !== 0 && (
          <span
            className="hidden 2xl:inline text-[11px] font-mono text-[#F2B705] whitespace-nowrap"
            title={L(
              '仅视觉高亮做指法反向偏移，播放与导出声音保持 MIDI 原调',
              'Visual-only fingering offset; playback and exported audio remain in the original MIDI key'
            )}
          >
            {KEY_SIGNATURE_OPTIONS[config.midiOriginalKey ?? 0]?.shortLabel}→
            {KEY_SIGNATURE_OPTIONS[config.fingeringDisplayKey ?? 0]?.shortLabel} (
            {visualShift > 0 ? `+${visualShift}` : visualShift})
          </span>
        )}
      </div>
    </div>
  );
  })
);
