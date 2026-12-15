import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bookmark,
  Music2,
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
import { analyzeMidiMeasureScore } from '../lib/scoreNotation';
import {
  ParsedMidi,
  ProjectAudioSource,
  ProjectBookmark,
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
  bookmarks?: ProjectBookmark[];
  onAddBookmark?: () => void;
  onRenameBookmark?: (id: string, label: string) => void;
  onDeleteBookmark?: (id: string) => void;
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
      bookmarks = [],
      onAddBookmark,
      onRenameBookmark,
      onDeleteBookmark,
    },
    ref
  ) {
    const { L } = useI18n();
    const maxTimeline = Math.max(1, parsedMidi.duration + 1.5);
    const [showChordTrack, setShowChordTrack] = useState(false);
    const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
    const [editingBookmarkText, setEditingBookmarkText] = useState('');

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

    // Lightweight bar-level chord progression tags when chord strip is toggled on
    const chordStripTags = useMemo(() => {
      if (!showChordTrack) return [];
      const analyzed = analyzeMidiMeasureScore(
        parsedMidi,
        config.fingeringDisplayKey ?? 0,
        { chordGranularity: 'bar', semitoneShift: visualShift }
      );
      const tags: Array<{ time: number; pct: number; symbol: string }> = [];
      let lastPct = -10;
      let lastSymbol = '';
      for (const m of analyzed.measures) {
        const slot = m.chords[0];
        if (!slot || !slot.symbol || slot.symbol === '—') continue;
        const pct = Math.min(97, Math.max(0.5, (slot.time / maxTimeline) * 100));
        if (slot.symbol === lastSymbol && pct - lastPct < 8) continue;
        if (pct - lastPct < 4.2) continue;
        tags.push({ time: slot.time, pct, symbol: slot.symbol });
        lastPct = pct;
        lastSymbol = slot.symbol;
      }
      return tags;
    }, [showChordTrack, parsedMidi, config.fingeringDisplayKey, visualShift, maxTimeline]);

    const sortedBookmarks = useMemo(
      () => [...bookmarks].sort((a, b) => a.timeSec - b.timeSec),
      [bookmarks]
    );

    return (
      <div className="px-4 sm:px-5 py-2.5 bg-[#0C0E14] border-t border-white/[0.08] flex flex-col gap-2 shrink-0">
        {/* Optional Chord Progression Strip + Section Bookmarks Chip Row */}
        {(showChordTrack || sortedBookmarks.length > 0) && (
          <div className="space-y-1.5">
            {showChordTrack && (
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-mono text-[#F2B705] w-11 text-right shrink-0">
                  {L('和弦轨', 'Chords')}
                </span>
                <div className="relative flex-1 h-5 rounded bg-[#08090D] border border-white/[0.06] overflow-hidden">
                  {chordStripTags.length === 0 ? (
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] text-zinc-500">
                      {L('当前 MIDI 暂无足够和声形成和弦轨', 'No clear chord progression detected')}
                    </span>
                  ) : (
                    chordStripTags.map((tag, idx) => (
                      <button
                        key={`${tag.time}-${idx}`}
                        type="button"
                        onClick={() => onScrub(tag.time)}
                        style={{ left: `${tag.pct}%` }}
                        className="absolute top-0.5 bottom-0.5 px-1 rounded text-[10px] font-mono font-semibold text-[#F2B705]/90 hover:text-[#08090D] hover:bg-[#F2B705] transition-colors whitespace-nowrap"
                        title={`${tag.symbol} @ ${formatTime(tag.time)}`}
                      >
                        {tag.symbol}
                      </button>
                    ))
                  )}
                </div>
                <span className="w-11 shrink-0" aria-hidden="true" />
              </div>
            )}

            {sortedBookmarks.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-mono text-sky-400 shrink-0 mr-1">
                  {L('段落书签:', 'Bookmarks:')}
                </span>
                {sortedBookmarks.map((bm) => {
                  const isEditing = editingBookmarkId === bm.id;
                  return (
                    <div
                      key={bm.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/12 border border-sky-400/30 text-[11px] text-sky-200"
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingBookmarkText}
                          autoFocus
                          onChange={(e) => setEditingBookmarkText(e.target.value)}
                          onBlur={() => {
                            if (editingBookmarkText.trim()) {
                              onRenameBookmark?.(bm.id, editingBookmarkText.trim());
                            }
                            setEditingBookmarkId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (editingBookmarkText.trim()) {
                                onRenameBookmark?.(bm.id, editingBookmarkText.trim());
                              }
                              setEditingBookmarkId(null);
                            } else if (e.key === 'Escape') {
                              setEditingBookmarkId(null);
                            }
                          }}
                          className="w-20 bg-[#08090D] text-white text-[11px] px-1 rounded border border-sky-400/60 focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => onScrub(bm.timeSec)}
                          onDoubleClick={() => {
                            setEditingBookmarkId(bm.id);
                            setEditingBookmarkText(bm.label);
                          }}
                          className="hover:text-white transition-colors flex items-center gap-1"
                          title={L(
                            `单击跳转到 ${formatTime(bm.timeSec)} · 双击重命名`,
                            `Click to jump to ${formatTime(bm.timeSec)} · Double-click to rename`
                          )}
                        >
                          <span className="font-medium">{bm.label}</span>
                          <span className="font-mono text-[10px] text-sky-300/80">
                            {formatTime(bm.timeSec)}
                          </span>
                        </button>
                      )}
                      {onDeleteBookmark && (
                        <button
                          type="button"
                          onClick={() => onDeleteBookmark(bm.id)}
                          className="text-sky-300/60 hover:text-rose-300 transition-colors"
                          aria-label={L('删除书签', 'Delete bookmark')}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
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

            {/* Section Bookmark Pins */}
            {sortedBookmarks.map((bm) => {
              const pct = Math.min(100, Math.max(0, (bm.timeSec / maxTimeline) * 100));
              return (
                <div
                  key={bm.id}
                  style={{ left: `${pct}%` }}
                  className="absolute top-0.5 bottom-0.5 w-0.5 bg-sky-400/90 pointer-events-none"
                >
                  <span className="absolute -top-0.5 -left-1 w-2.5 h-2.5 rotate-45 bg-sky-400 border border-[#08090D] block" />
                </div>
              );
            })}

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

      {/* A-B Clip Range & Loop Controls (accessible on all viewports) */}
      <div
        className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08] shrink-0"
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

      {/* Chord Strip Toggle & Bookmark Pin Button */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setShowChordTrack((v) => !v)}
          aria-pressed={showChordTrack}
          className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
            showChordTrack
              ? 'border-[#F2B705]/60 bg-[#F2B705]/15 text-[#F2B705]'
              : 'border-white/[0.08] bg-[#08090D] text-zinc-400 hover:text-white'
          }`}
          title={L('显示/隐藏时间轴上方和弦进行条（点击和弦可跳转）', 'Toggle chord progression strip above timeline')}
        >
          <Music2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{L('和弦轨', 'Chords')}</span>
        </button>
        {onAddBookmark && (
          <button
            type="button"
            onClick={onAddBookmark}
            className="px-2 py-1.5 rounded-lg border border-white/[0.08] bg-[#08090D] text-zinc-400 hover:text-sky-300 hover:border-sky-400/40 text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap"
            title={L('在当前位置添加段落书签 (快捷键 B)，将自动同步至练习模式', 'Add section bookmark at playhead (B) — syncs to Practice')}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{L('+书签', '+Pin')}</span>
          </button>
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

        <div className="flex items-center gap-1.5">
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
            className="studio-slider w-12 sm:w-16"
            aria-label={L('音量', 'Volume')}
          />
        </div>

        {hasCustomAudio && (
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#08090D] border border-white/[0.08]"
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
    </div>
  );
  })
);
