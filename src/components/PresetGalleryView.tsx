import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileUp,
  Pause,
  Play,
  Search,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MidiAudioEngine } from '../lib/audioEngine';
import { DEMO_MIDI_TRACKS, getParsedDemoMidi } from '../lib/demoMidis';
import { isSupportedMusicFileName } from '../lib/scoreFileParser';
import { useI18n } from '../lib/i18n';
import { getFavoritePresetIds, toggleFavoritePresetId } from '../lib/storage';
import {
  getCategoryName,
  getDemoTrackDisplay,
  getFamilyDisplayDesc,
  getFamilyDisplayName,
  getLayoutName,
  getPresetDisplayDesc,
  getPresetDisplayName,
  getPresetStyleLabelLocalized,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import {
  PRESET_CATEGORY_NAMES,
  PRESET_CATEGORY_ORDER,
  PRESET_FAMILIES,
  VISUALIZER_PRESETS,
  exportPresetToFile,
  getPresetById,
  parseImportedPresetJson,
} from '../lib/presets';
import {
  AppView,
  SavedProject,
  VisualizerLayoutMode,
  VisualizerPreset,
} from '../types/visualizer';
import { TopNavHeader } from './TopNavHeader';
import { PresetCardPreview } from './PresetCardPreview';
import { VisualizerCanvas } from './VisualizerCanvas';

interface PresetGalleryViewProps {
  projectCount: number;
  customPresets: VisualizerPreset[];
  activeProject?: SavedProject | null;
  onNavigate: (view: AppView, options?: { scrollToProjects?: boolean }) => void;
  onReturnToProject?: (project: SavedProject) => void;
  onOpenUploadModal: () => void;
  onSelectPresetToCreate: (presetId: string, demoId: string) => void;
  onQuickDropMidi?: (file: File, presetId: string) => Promise<void>;
  onImportPreset: (preset: VisualizerPreset) => Promise<void>;
  onDeleteCustomPreset: (presetId: string) => Promise<void>;
}

type LayoutFilter = 'all' | VisualizerLayoutMode;
type SceneFilter = 'all' | 'favorites' | 'latest' | 'teaching' | 'bottom-kb' | 'cosmic';
type SortMode = 'recommended' | 'newest' | 'category' | 'variants' | 'name';

const LATEST_COUNT = PRESET_FAMILIES.filter((f) => f.releaseOrder >= 3).length;
const BOTTOM_KB_COUNT = PRESET_FAMILIES.filter((f) => f.hasBottomKeyboard).length;
const COSMIC_NO_KB_COUNT = PRESET_FAMILIES.filter((f) => !f.hasBottomKeyboard).length;

const formatClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export const PresetGalleryView: React.FC<PresetGalleryViewProps> = ({
  projectCount,
  customPresets,
  activeProject,
  onNavigate,
  onReturnToProject,
  onOpenUploadModal,
  onSelectPresetToCreate,
  onQuickDropMidi,
  onImportPreset,
  onDeleteCustomPreset,
}) => {
  const { locale, L } = useI18n();
  const [activeDemoId, setActiveDemoId] = useState<string>(DEMO_MIDI_TRACKS[0].id);
  const [auditionPresetId, setAuditionPresetId] = useState<string>(
    PRESET_FAMILIES.find((f) => f.layoutMode === 'ribbon')?.defaultPresetId ??
      PRESET_FAMILIES[0]?.defaultPresetId ??
      VISUALIZER_PRESETS[0].id
  );
  const [selectedVariantByFamily, setSelectedVariantByFamily] = useState<Record<string, string>>(
    () => {
      const initial: Record<string, string> = {};
      for (const fam of PRESET_FAMILIES) {
        initial[fam.id] = fam.defaultPresetId;
      }
      return initial;
    }
  );
  const [layoutFilter, setLayoutFilter] = useState<LayoutFilter>('all');
  const [sceneFilter, setSceneFilter] = useState<SceneFilter>('all');
  const [sortBy, setSortBy] = useState<SortMode>('recommended');
  const [searchQuery, setSearchQuery] = useState('');
  const [favoritePresetIds, setFavoritePresetIds] = useState<string[]>(() =>
    getFavoritePresetIds()
  );
  const favoriteSet = useMemo(() => new Set(favoritePresetIds), [favoritePresetIds]);
  const favoriteFamilyCount = useMemo(
    () => PRESET_FAMILIES.filter((f) => f.variants.some((v) => favoriteSet.has(v.id))).length,
    [favoriteSet]
  );
  const handleToggleFavorite = (presetId: string) => {
    setFavoritePresetIds(toggleFavoritePresetId(presetId));
  };

  const [isTheaterOpen, setIsTheaterOpen] = useState(false);
  const [stagePlaying, setStagePlaying] = useState(false);
  const [stageTime, setStageTime] = useState(2.2);
  const [stageSpeed, setStageSpeed] = useState<0.75 | 1 | 1.25>(1);
  const [stageMuted, setStageMuted] = useState(false);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [confirmDeletePresetId, setConfirmDeletePresetId] = useState<string | null>(null);
  const [presetImportFeedback, setPresetImportFeedback] = useState<string | null>(null);
  const [isDraggingMidi, setIsDraggingMidi] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const dragDepthRef = useRef(0);

  const audioRef = useRef<MidiAudioEngine | null>(null);
  const presetInputRef = useRef<HTMLInputElement | null>(null);

  const activeDemo = DEMO_MIDI_TRACKS.find((d) => d.id === activeDemoId) ?? DEMO_MIDI_TRACKS[0];
  const activeDemoDisplay = getDemoTrackDisplay(activeDemo, locale);
  const activeParsedMidi = useMemo(() => getParsedDemoMidi(activeDemo.id), [activeDemo.id]);
  const auditionPreset = getPresetById(auditionPresetId, customPresets);
  const auditionPresetName = getPresetDisplayName(auditionPreset, locale);

  const layoutFilterOptions: {
    id: LayoutFilter;
    label: string;
    releaseOrder?: number;
  }[] = useMemo(
    () => [
      { id: 'all', label: L('全部效果原型', 'All Engines') },
      ...PRESET_FAMILIES.map((f) => ({
        id: f.layoutMode as LayoutFilter,
        label: getLayoutName(f.layoutMode, locale),
        releaseOrder: f.releaseOrder,
      })),
    ],
    [locale, L]
  );

  useEffect(() => {
    const audio = new MidiAudioEngine();
    audioRef.current = audio;
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.setNotes(activeParsedMidi.notes, activeParsedMidi.sustainEvents);
      audioRef.current.setVolume(0.8, stageMuted);
      audioRef.current.setSpeed(stageSpeed);
      if (stagePlaying) {
        audioRef.current.start(stageTime);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDemoId]);

  useEffect(() => {
    audioRef.current?.setVolume(0.8, stageMuted);
  }, [stageMuted]);

  useEffect(() => {
    audioRef.current?.setSpeed(stageSpeed);
  }, [stageSpeed]);

  const stopAudioIfPlaying = () => {
    if (stagePlaying) {
      setStagePlaying(false);
      audioRef.current?.stop();
    }
  };

  const toggleStagePlay = () => {
    if (stagePlaying) {
      setStagePlaying(false);
      audioRef.current?.stop();
    } else {
      const startAt = stageTime >= activeParsedMidi.duration ? 0 : stageTime;
      setStageTime(startAt);
      setStagePlaying(true);
      audioRef.current?.setSpeed(stageSpeed);
      audioRef.current?.start(startAt);
    }
  };

  const handleSeekStage = (nextTime: number) => {
    setStageTime(nextTime);
    if (stagePlaying) {
      audioRef.current?.start(nextTime);
    } else {
      audioRef.current?.seek(nextTime);
    }
  };

  const handleAuditionPreset = (presetId: string) => {
    setAuditionPresetId(presetId);
    setIsTheaterOpen(true);
    if (!stagePlaying) {
      setStagePlaying(true);
      audioRef.current?.setNotes(activeParsedMidi.notes, activeParsedMidi.sustainEvents);
      audioRef.current?.setSpeed(stageSpeed);
      audioRef.current?.start(stageTime);
    }
    window.requestAnimationFrame(() => {
      document
        .getElementById('preset-audition-stage')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const handleSelectFamilyVariant = (familyId: string, presetId: string) => {
    setSelectedVariantByFamily((prev) => ({
      ...prev,
      [familyId]: presetId,
    }));
  };

  const handleCreateClick = (presetId: string) => {
    stopAudioIfPlaying();
    onSelectPresetToCreate(presetId, activeDemoId);
  };

  const handleImportPresetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.(chordvis|lumiere)-preset\.json$|\.json$/i, '');
      const imported = parseImportedPresetJson(text, baseName);
      await onImportPreset(imported);
      setAuditionPresetId(imported.id);
      setPresetImportFeedback(L(`已导入预设「${imported.name}」`, `Imported preset "${imported.name}"`));
      window.setTimeout(() => setPresetImportFeedback(null), 3200);
    } catch (err) {
      setPresetImportFeedback(err instanceof Error ? err.message : L('导入预设失败', 'Failed to import preset'));
      window.setTimeout(() => setPresetImportFeedback(null), 3500);
    }
  };

  const filteredFamilies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = PRESET_FAMILIES.filter((family) => {
      if (layoutFilter !== 'all' && family.layoutMode !== layoutFilter) {
        return false;
      }
      if (sceneFilter === 'favorites' && !family.variants.some((v) => favoriteSet.has(v.id))) {
        return false;
      }
      if (sceneFilter === 'latest' && family.releaseOrder < 3) return false;
      if (sceneFilter === 'teaching' && family.category !== 'teaching') return false;
      if (sceneFilter === 'bottom-kb' && !family.hasBottomKeyboard) return false;
      if (sceneFilter === 'cosmic' && family.hasBottomKeyboard) return false;
      if (!q) return true;
      if (
        family.name.toLowerCase().includes(q) ||
        getFamilyDisplayName(family, 'en').toLowerCase().includes(q) ||
        family.subtitle.toLowerCase().includes(q) ||
        family.description.toLowerCase().includes(q) ||
        getFamilyDisplayDesc(family, 'en').toLowerCase().includes(q) ||
        PRESET_CATEGORY_NAMES[family.category].toLowerCase().includes(q) ||
        getCategoryName(family.category, 'en').toLowerCase().includes(q)
      ) {
        return true;
      }
      return family.variants.some(
        (v) =>
          v.name.toLowerCase().includes(q) ||
          getPresetDisplayName(v, 'en').toLowerCase().includes(q) ||
          (v.variantName ?? '').toLowerCase().includes(q) ||
          getPresetVariantDisplayName(v, 'en').toLowerCase().includes(q) ||
          v.styleLabel.toLowerCase().includes(q) ||
          getPresetStyleLabelLocalized(v, 'en').toLowerCase().includes(q) ||
          v.description.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'recommended') return list;

    return [...list].sort((a, b) => {
      if (sortBy === 'newest') {
        return b.releaseOrder - a.releaseOrder;
      }
      if (sortBy === 'category') {
        const ca = PRESET_CATEGORY_ORDER.indexOf(a.category);
        const cb = PRESET_CATEGORY_ORDER.indexOf(b.category);
        return ca - cb;
      }
      if (sortBy === 'variants') {
        return b.variants.length - a.variants.length;
      }
      return getFamilyDisplayName(a, locale).localeCompare(
        getFamilyDisplayName(b, locale),
        locale === 'cn' ? 'zh-Hans-CN' : 'en-US'
      );
    });
  }, [layoutFilter, sceneFilter, sortBy, searchQuery, locale, favoriteSet]);

  const handlePageDragEnter = (e: React.DragEvent) => {
    if (!onQuickDropMidi || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingMidi(true);
  };

  const handlePageDragOver = (e: React.DragEvent) => {
    if (!onQuickDropMidi || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handlePageDragLeave = (e: React.DragEvent) => {
    if (!onQuickDropMidi) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingMidi(false);
    }
  };

  const handlePageDrop = async (e: React.DragEvent) => {
    if (!onQuickDropMidi) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingMidi(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!isSupportedMusicFileName(file.name)) {
      setDropError(
        L(
          '支持拖入 .mid/.midi/.kar/.rmi、MusicXML (.musicxml/.xml/.mxl)、MuseScore (.mscz/.mscx)、Guitar Pro (.gp) 或 ABC (.abc)',
          'Supported files: MIDI (.mid/.midi/.kar/.rmi), MusicXML (.musicxml/.xml/.mxl), MuseScore (.mscz/.mscx), Guitar Pro (.gp), or ABC (.abc)'
        )
      );
      window.setTimeout(() => setDropError(null), 3800);
      return;
    }
    stopAudioIfPlaying();
    try {
      await onQuickDropMidi(file, auditionPresetId);
    } catch (err) {
      setDropError(err instanceof Error ? err.message : L('乐谱解析失败', 'Failed to parse score file'));
      window.setTimeout(() => setDropError(null), 3800);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#08090D] text-zinc-100 relative"
      onDragEnter={handlePageDragEnter}
      onDragOver={handlePageDragOver}
      onDragLeave={handlePageDragLeave}
      onDrop={(e) => void handlePageDrop(e)}
    >
      {isDraggingMidi && (
        <div className="fixed inset-0 z-50 bg-[#08090D]/85 backdrop-blur-sm border-2 border-dashed border-[#F2B705] flex flex-col items-center justify-center gap-3 pointer-events-none px-4 text-center">
          <Upload className="w-10 h-10 text-[#F2B705]" />
          <div className="text-lg font-display font-semibold text-white">
            {L(
              '松开鼠标，立即使用当前预设打开乐谱',
              'Drop MIDI / MusicXML / MuseScore / GP / ABC file to open in Studio'
            )}
          </div>
          <div className="text-xs text-zinc-400">
            {L(
              `当前预设：${auditionPresetName} · 支持 .mid / .musicxml / .mxl / .mscz / .gp / .abc`,
              `Selected preset: ${auditionPresetName} · Supports .mid / .musicxml / .mxl / .mscz / .gp / .abc`
            )}
          </div>
        </div>
      )}

      {dropError && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-rose-950/95 border border-rose-500/40 text-xs text-rose-200 shadow-2xl">
          {dropError}
        </div>
      )}

      <TopNavHeader
        currentView="preset-gallery"
        projectCount={projectCount}
        activeProject={activeProject}
        onNavigate={(view, options) => {
          stopAudioIfPlaying();
          onNavigate(view, options);
        }}
        onOpenUploadModal={() => {
          stopAudioIfPlaying();
          onOpenUploadModal();
        }}
        onReturnToProject={
          onReturnToProject
            ? (proj) => {
                stopAudioIfPlaying();
                onReturnToProject(proj);
              }
            : undefined
        }
      />

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Compact Preset Command Bar + Collapsible Live Audition Theater */}
        <section id="preset-audition-stage" className="space-y-4">
          <div className="rounded-2xl bg-[#0C0E15] border border-white/[0.08] p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#F2B705] tabular-nums">
                <span>
                  {L(
                    `${PRESET_FAMILIES.length} 大视效引擎 · ${VISUALIZER_PRESETS.length} 款主题变体 · ${customPresets.length} 自定义`,
                    `${PRESET_FAMILIES.length} Visual Engines · ${VISUALIZER_PRESETS.length} Variants · ${customPresets.length} Custom`
                  )}
                </span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {L('视效预设画廊', 'Visual Preset Gallery')}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                {L(
                  '悬停任意引擎卡片即时预览动态，支持将 .mid 文件直接拖入页面创建；点击「试听」可展开顶部大屏试听剧场。',
                  'Hover any engine card for instant motion preview, drop any .mid file onto the page, or click Preview to open the stage theater.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Compact Demo Track Selector */}
              <select
                value={activeDemoId}
                onChange={(e) => {
                  setActiveDemoId(e.target.value);
                  setStageTime(0.8);
                }}
                aria-label={L('切换试听示范曲', 'Select preview demo track')}
                className="px-3 py-2 rounded-lg bg-[#08090D] border border-white/[0.1] text-xs text-zinc-200 focus:border-[#F2B705]/70 focus:outline-none cursor-pointer"
              >
                {DEMO_MIDI_TRACKS.map((track) => {
                  const disp = getDemoTrackDisplay(track, locale);
                  return (
                    <option key={track.id} value={track.id} className="bg-[#0E1017]">
                      {L('试听曲：', 'Demo: ')}
                      {disp.shortTitle} ({track.bpm} BPM)
                    </option>
                  );
                })}
              </select>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !isTheaterOpen;
                  setIsTheaterOpen(nextOpen);
                  if (!nextOpen) {
                    stopAudioIfPlaying();
                  }
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  isTheaterOpen
                    ? 'bg-[#F2B705]/15 border-[#F2B705]/50 text-[#F2B705]'
                    : 'bg-[#08090D] border-white/[0.1] text-zinc-200 hover:border-white/25 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>
                  {isTheaterOpen ? L('收起试听剧场', 'Hide Theater') : L('展开试听剧场', 'Open Preview Theater')}
                </span>
                {isTheaterOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleCreateClick(auditionPresetId)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>{L('用当前预设创建', 'Create with Preset')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Collapsible Live Audition Theater */}
          {isTheaterOpen && (
            <div className="rounded-2xl overflow-hidden border border-white/10 bg-[#05060A] flex flex-col">
              <div className="relative h-[300px] sm:h-[360px] lg:h-[400px]">
                <VisualizerCanvas
                  parsedMidi={activeParsedMidi}
                  config={auditionPreset.config}
                  currentTime={stageTime}
                  isPlaying={stagePlaying}
                  speed={stageSpeed}
                  loopPreview
                  previewStartTime={0}
                  uiTimeThrottleMs={80}
                  onAudioSync={(t) => audioRef.current?.syncSongTime(t)}
                  onTimeUpdate={(t) => setStageTime(t)}
                />
                {!stagePlaying && (
                  <button
                    type="button"
                    onClick={toggleStagePlay}
                    className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/15 transition-colors group"
                    aria-label={L('试听当前选中的预设效果', 'Preview selected preset')}
                  >
                    <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-[#F2B705] text-[#08090D] font-semibold text-sm shadow-xl group-hover:scale-105 transition-transform">
                      <Play className="w-4 h-4 fill-current" />
                      {L(`点击试听 · ${auditionPresetName}`, `Play Preview · ${auditionPresetName}`)}
                    </div>
                  </button>
                )}
              </div>

              {/* Control Strip with Scrubber, Speed & Export */}
              <div className="px-4 py-3 bg-[#0E1017] border-t border-white/[0.08] space-y-2">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-mono text-zinc-400 w-10 tabular-nums shrink-0">
                    {formatClock(stageTime)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, activeParsedMidi.duration)}
                    step={0.05}
                    value={Math.min(stageTime, activeParsedMidi.duration)}
                    onChange={(e) => handleSeekStage(Number(e.target.value))}
                    aria-label={L('主舞台试听进度', 'Audition stage scrubber')}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[11px] font-mono text-zinc-500 w-10 text-right tabular-nums shrink-0">
                    {formatClock(activeParsedMidi.duration)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={toggleStagePlay}
                      className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center transition-colors shrink-0"
                      aria-label={stagePlaying ? L('暂停试听', 'Pause preview') : L('播放试听', 'Play preview')}
                    >
                      {stagePlaying ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">
                        {auditionPresetName} · {activeDemoDisplay.shortTitle}
                      </div>
                      <div className="text-[11px] text-zinc-400 font-mono truncate">
                        {getPresetStyleLabelLocalized(auditionPreset, locale)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#08090D] p-0.5 text-[11px] font-mono">
                      {([0.75, 1, 1.25] as const).map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setStageSpeed(spd)}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            stageSpeed === spd
                              ? 'bg-white/[0.14] text-[#F2B705] font-semibold'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setStageMuted(!stageMuted)}
                      className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                      aria-label={stageMuted ? L('取消静音', 'Unmute') : L('静音', 'Mute')}
                    >
                      {stageMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportPresetToFile(auditionPresetName, auditionPreset.config, {
                          subtitle: auditionPreset.subtitle,
                          description: getPresetDisplayDesc(auditionPreset, undefined, locale),
                          styleLabel: getPresetStyleLabelLocalized(auditionPreset, locale),
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors flex items-center gap-1 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{L('导出变体', 'Export')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Level-1 Effect Families Grid with Inline Level-2 Variant Selectors */}
        <section className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-white">
                {L(
                  `一级视效原型 (${filteredFamilies.length} / ${PRESET_FAMILIES.length})`,
                  `Visual Engines (${filteredFamilies.length} / ${PRESET_FAMILIES.length})`
                )}
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                {L(
                  '鼠标悬停卡片即可预览动态；点击卡片底部二级主题变体，可实时切换配色与粒子材质',
                  'Hover any card to preview motion; click theme variants below each card to switch palettes and particle styles.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex flex-wrap items-center rounded-lg border border-white/[0.08] bg-[#0E1017] p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: L(`全部 ${PRESET_FAMILIES.length} 类`, `All ${PRESET_FAMILIES.length}`) },
                    { id: 'favorites', label: L(`★ 收藏 (${favoriteFamilyCount})`, `★ Favorites (${favoriteFamilyCount})`) },
                    { id: 'latest', label: L(`最新上线 (${LATEST_COUNT})`, `New (${LATEST_COUNT})`) },
                    { id: 'teaching', label: L('教学专用', 'Teaching') },
                    { id: 'bottom-kb', label: L(`带底部钢琴 (${BOTTOM_KB_COUNT})`, `With Piano (${BOTTOM_KB_COUNT})`) },
                    { id: 'cosmic', label: L(`全景无琴键 (${COSMIC_NO_KB_COUNT})`, `No Keys (${COSMIC_NO_KB_COUNT})`) },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSceneFilter(t.id)}
                    className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      sceneFilter === t.id
                        ? 'bg-[#F2B705] text-[#08090D]'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0E1017] px-2.5 py-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortMode)}
                  aria-label={L('预设排序方式', 'Sort presets')}
                  className="bg-transparent text-xs text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value="recommended" className="bg-[#0E1017]">
                    {L('排序：推荐精选', 'Sort: Featured')}
                  </option>
                  <option value="newest" className="bg-[#0E1017]">
                    {L('排序：最新上线', 'Sort: Newest')}
                  </option>
                  <option value="category" className="bg-[#0E1017]">
                    {L('排序：按场景归类', 'Sort: By Scene')}
                  </option>
                  <option value="variants" className="bg-[#0E1017]">
                    {L('排序：变体最多', 'Sort: Most Variants')}
                  </option>
                  <option value="name" className="bg-[#0E1017]">
                    {L('排序：名称 A-Z', 'Sort: Name A–Z')}
                  </option>
                </select>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={L('搜索原型、变体或场景...', 'Search engines, themes...')}
                  aria-label={L('搜索预设', 'Search presets')}
                  className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0E1017] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F2B705]/70 w-48"
                />
              </div>
            </div>
          </div>

          {/* Layout Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] pb-3">
            {layoutFilterOptions.map((opt) => {
              const active = layoutFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayoutFilter(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white/[0.1] text-white border border-white/20'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  {opt.label}
                  {opt.id !== 'all' && (opt.releaseOrder ?? 1) >= 3 && (
                    <span className="ml-1 text-[10px] font-mono text-[#F2B705]">NEW</span>
                  )}
                </button>
              );
            })}
          </div>

          {filteredFamilies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#0C0E14] py-12 text-center space-y-2">
              <div className="text-sm text-zinc-300">
                {L('未找到匹配的效果原型或变体', 'No matching visual engines or variants found')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setLayoutFilter('all');
                  setSceneFilter('all');
                  setSortBy('recommended');
                  setSearchQuery('');
                }}
                className="text-xs text-[#F2B705] hover:underline"
              >
                {L('重置筛选与排序条件', 'Reset filters & sorting')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredFamilies.map((family, index) => {
                const selectedVariantId =
                  selectedVariantByFamily[family.id] ?? family.defaultPresetId;
                const activeVariant =
                  family.variants.find((v) => v.id === selectedVariantId) ?? family.variants[0];
                const activeVariantName = getPresetDisplayName(activeVariant, locale);
                const familyName = getFamilyDisplayName(family, locale);
                const catName = getCategoryName(family.category, locale);
                const isAuditioning = activeVariant.id === auditionPresetId;
                const isCardHovered = hoveredCardId === family.id;
                const isLatest = family.releaseOrder >= 3;
                const isTeaching = family.category === 'teaching';
                const badgeText = isLatest
                  ? L(`全新上线 · ${catName}`, `NEW · ${catName}`)
                  : isTeaching
                  ? L('教学专用', 'Teaching')
                  : `${catName} · ${
                      family.hasBottomKeyboard
                        ? L('带琴键', 'Piano')
                        : L('全景', 'Full Stage')
                    }`;

                return (
                  <article
                    key={family.id}
                    onMouseEnter={() => setHoveredCardId(family.id)}
                    onMouseLeave={() =>
                      setHoveredCardId((prev) => (prev === family.id ? null : prev))
                    }
                    className={`group rounded-2xl overflow-hidden border transition-colors bg-[#0E1017] flex flex-col ${
                      isAuditioning
                        ? 'border-[#F2B705]/60'
                        : 'border-white/[0.08] hover:border-white/25'
                    }`}
                  >
                    {/* Live Hover-Animated Mini-Stage */}
                    <div
                      onClick={() => handleCreateClick(activeVariant.id)}
                      className="relative aspect-[16/10] bg-[#05060A] cursor-pointer overflow-hidden"
                    >
                      <PresetCardPreview
                        cacheKey={`${family.id}:${activeVariant.id}`}
                        parsedMidi={activeParsedMidi}
                        config={activeVariant.config}
                        currentTime={2.2 + index * 0.95}
                        isPlaying={isCardHovered}
                        loopPreview
                        previewStartTime={1.0}
                        previewDuration={Math.min(12, activeParsedMidi.duration)}
                        maxDpr={1}
                        fpsLimit={20}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-4">
                        <span className="text-xs font-medium text-white">
                          {L(`使用「${activeVariantName}」创建作品`, `Create project with "${activeVariantName}"`)}
                        </span>
                        <ArrowRight className="w-4 h-4 text-[#F2B705]" />
                      </div>
                    </div>

                    {/* Single-Elevation Card Body */}
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-lg font-semibold text-white truncate">
                            {familyName}
                          </h3>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[11px] font-mono ${
                                isLatest
                                  ? 'text-[#F2B705]'
                                  : isTeaching
                                  ? 'text-sky-400'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {badgeText}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleFavorite(activeVariant.id)}
                              className={`p-1 rounded-md transition-colors ${
                                favoriteSet.has(activeVariant.id)
                                  ? 'text-[#F2B705] bg-[#F2B705]/15'
                                  : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]'
                              }`}
                              title={
                                favoriteSet.has(activeVariant.id)
                                  ? L('取消收藏此预设变体', 'Remove from favorites')
                                  : L('收藏此预设变体（可在工作室顶部快速选用）', 'Favorite this preset variant')
                              }
                              aria-label={L('收藏预设', 'Favorite preset')}
                              aria-pressed={favoriteSet.has(activeVariant.id)}
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  favoriteSet.has(activeVariant.id) ? 'fill-[#F2B705]' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        <div className="text-xs text-[#F2B705]/90 mt-1 truncate">
                          {getPresetStyleLabelLocalized(activeVariant, locale)}
                        </div>

                        <p className="text-xs text-zinc-400 leading-relaxed mt-2">
                          {getPresetDisplayDesc(activeVariant, family, locale)}
                        </p>

                        {/* Inline Level-2 Variant Selector Strip */}
                        <div className="mt-3.5 pt-3 border-t border-white/[0.06]">
                          <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-2">
                            <span>
                              {L(`二级主题变体 (${family.variants.length})`, `Theme Variants (${family.variants.length})`)}
                            </span>
                            <span className="font-mono text-zinc-300 truncate max-w-[140px]">
                              {getPresetVariantDisplayName(activeVariant, locale)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {family.variants.map((variant) => {
                              const selected = variant.id === activeVariant.id;
                              return (
                                <button
                                  key={variant.id}
                                  type="button"
                                  onClick={() => handleSelectFamilyVariant(family.id, variant.id)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                                    selected
                                      ? 'bg-white/[0.12] text-white'
                                      : 'bg-white/[0.03] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]'
                                  }`}
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: variant.config.primaryColor }}
                                  />
                                  <span>{getPresetVariantDisplayName(variant, locale)}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => handleCreateClick(activeVariant.id)}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-white/[0.07] hover:bg-[#F2B705] text-white hover:text-[#08090D] transition-colors whitespace-nowrap"
                        >
                          {L('使用当前变体创建', 'Use Variant')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAuditionPreset(activeVariant.id)}
                          className="py-2 px-3 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          title={L('在顶部主舞台试听效果', 'Audition on top stage')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {L('试听', 'Preview')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportPresetToFile(activeVariantName, activeVariant.config, {
                              subtitle: activeVariant.subtitle,
                              description: getPresetDisplayDesc(activeVariant, family, locale),
                              styleLabel: getPresetStyleLabelLocalized(activeVariant, locale),
                            })
                          }
                          className="p-2 rounded-lg text-zinc-400 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors shrink-0"
                          title={L('导出预设 JSON 文件', 'Export preset JSON')}
                          aria-label={L(`导出预设 ${activeVariantName}`, `Export preset ${activeVariantName}`)}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Custom Saved & Imported Presets (Single Canonical Location) */}
        <section id="custom-presets" className="space-y-5 pb-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-3.5">
            <div>
              <h3 className="font-display text-xl font-semibold text-white">
                {L('我的自定义预设', 'My Custom Presets')}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {L(
                  `在工作室调参后保存的本地预设，或从外部 JSON 文件导入的预设（共 ${customPresets.length} 个）`,
                  `Local presets saved from Studio or imported from JSON files (${customPresets.length} total).`
                )}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {presetImportFeedback && (
                <span className="text-xs text-[#F2B705]">{presetImportFeedback}</span>
              )}
              <input
                ref={presetInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportPresetFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => presetInputRef.current?.click()}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:text-white border border-white/[0.12] hover:bg-white/[0.05] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5 text-[#F2B705]" />
                {L('导入预设 (.json)', 'Import Preset (.json)')}
              </button>
            </div>
          </div>

          {customPresets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#0C0E14] px-6 py-7 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-zinc-400">
                {L(
                  '暂无自定义预设。你可以在工作室微调参数后点击「保存预设」，或点击右侧「导入预设 (.json)」加载他人分享的预设文件。',
                  'No custom presets yet. Tweak parameters in Studio and click "Save Preset", or import a shared .json preset file.'
                )}
              </div>
              <button
                type="button"
                onClick={() => presetInputRef.current?.click()}
                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white/[0.07] hover:bg-white/[0.12] text-white transition-colors whitespace-nowrap shrink-0"
              >
                {L('导入预设文件', 'Import Preset File')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {customPresets.map((preset, index) => {
                const isAuditioning = preset.id === auditionPresetId;
                const isCardHovered = hoveredCardId === preset.id;
                const confirming = confirmDeletePresetId === preset.id;
                return (
                  <article
                    key={preset.id}
                    onMouseEnter={() => setHoveredCardId(preset.id)}
                    onMouseLeave={() =>
                      setHoveredCardId((prev) => (prev === preset.id ? null : prev))
                    }
                    className={`group rounded-2xl overflow-hidden border transition-colors bg-[#0E1017] flex flex-col ${
                      isAuditioning
                        ? 'border-[#F2B705]/60'
                        : 'border-white/[0.08] hover:border-white/25'
                    }`}
                  >
                    <div
                      onClick={() => handleCreateClick(preset.id)}
                      className="relative aspect-[16/10] bg-[#05060A] cursor-pointer overflow-hidden"
                    >
                      <PresetCardPreview
                        cacheKey={`custom:${preset.id}:${preset.updatedAt ?? 0}`}
                        parsedMidi={activeParsedMidi}
                        config={preset.config}
                        currentTime={2.0 + index * 1.1}
                        isPlaying={isCardHovered}
                        loopPreview
                        previewStartTime={1.0}
                        previewDuration={Math.min(12, activeParsedMidi.duration)}
                        maxDpr={1}
                        fpsLimit={20}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-4">
                        <span className="text-xs font-medium text-white">
                          {L('点击基于此预设创建作品', 'Create project with this preset')}
                        </span>
                        <ArrowRight className="w-4 h-4 text-[#F2B705]" />
                      </div>
                    </div>

                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-lg font-semibold text-white truncate">
                            {preset.name}
                          </h4>
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: preset.config.primaryColor }}
                          />
                        </div>
                        <div className="text-xs text-[#F2B705]/90 mt-1">
                          {getPresetStyleLabelLocalized(preset, locale)}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed mt-2">
                          {preset.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => handleCreateClick(preset.id)}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-white/[0.07] hover:bg-[#F2B705] text-white hover:text-[#08090D] transition-colors whitespace-nowrap"
                        >
                          {L('使用创建', 'Use Preset')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAuditionPreset(preset.id)}
                          className="p-2 rounded-lg text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors shrink-0"
                          title={L('在主舞台试听', 'Preview on stage')}
                          aria-label={L(`试听预设 ${preset.name}`, `Preview preset ${preset.name}`)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportPresetToFile(preset.name, preset.config, {
                              subtitle: preset.subtitle,
                              description: preset.description,
                              styleLabel: getPresetStyleLabelLocalized(preset, locale),
                            })
                          }
                          className="p-2 rounded-lg text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors shrink-0"
                          title={L('导出预设 JSON 文件', 'Export preset JSON')}
                          aria-label={L(`导出预设 ${preset.name}`, `Export preset ${preset.name}`)}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {confirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteCustomPreset(preset.id);
                                setConfirmDeletePresetId(null);
                              }}
                              className="py-1.5 px-2 rounded-lg text-[11px] font-medium bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                            >
                              {L('确认', 'Confirm')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePresetId(null)}
                              className="py-1.5 px-1.5 text-[11px] text-zinc-400 hover:text-white"
                            >
                              {L('取消', 'Cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePresetId(preset.id)}
                            className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 border border-white/[0.08] hover:bg-white/[0.05] transition-colors shrink-0"
                            title={L('删除自定义预设', 'Delete custom preset')}
                            aria-label={L(`删除预设 ${preset.name}`, `Delete preset ${preset.name}`)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default PresetGalleryView;
