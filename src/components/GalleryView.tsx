import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  Download,
  Eye,
  FolderOpen,
  LayoutGrid,
  List,
  Music2,
  Pause,
  Pin,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MidiAudioEngine } from '../lib/audioEngine';
import { DEMO_MIDI_TRACKS, getParsedDemoMidi } from '../lib/demoMidis';
import { isSupportedMusicFileName } from '../lib/scoreFileParser';
import { useI18n } from '../lib/i18n';
import { buildAppHref, SEO_ROUTE_COPY, UNMIXER_URL } from '../lib/seoData';
import {
  getDemoTrackDisplay,
  getFamilyDisplayName,
  getLayoutName,
  getPresetDisplayDesc,
  getPresetDisplayName,
  getPresetStyleLabelLocalized,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import {
  HOMEPAGE_FEATURED_PRESET_IDS,
  PRESET_FAMILIES,
  VISUALIZER_PRESETS,
  exportPresetToFile,
  getPresetById,
} from '../lib/presets';
import { AppView, SavedProject } from '../types/visualizer';
import { GITHUB_REPO_URL, GitHubIcon } from './GitHubIcon';
import {
  filterAndSortProjects,
  hasProjectCustomAudio,
  hasProjectTeachingWidgets,
  ProjectFilterKey,
  ProjectLibraryModal,
  ProjectViewMode,
} from './ProjectLibraryModal';
import { TopNavHeader } from './TopNavHeader';
import { PresetCardPreview } from './PresetCardPreview';
import { VisualizerCanvas } from './VisualizerCanvas';

const HOMEPAGE_PROJECT_LIMIT = 6;
const PROJECT_VIEW_MODE_STORAGE_KEY = 'chordvis_projects_view_mode_v1';

interface GalleryViewProps {
  projects: SavedProject[];
  activeProject?: SavedProject | null;
  onNavigate: (view: AppView, options?: { scrollToProjects?: boolean }) => void;
  onOpenUploadModal: () => void;
  onReturnToProject?: (project: SavedProject) => void;
  onSelectPresetToCreate: (presetId: string, demoId: string) => void;
  onQuickStartDemo?: (presetId: string, demoId: string) => Promise<void>;
  onOpenProject: (project: SavedProject) => void;
  onOpenProjectInPractice: (project: SavedProject) => void;
  onTogglePinProject: (projectId: string) => Promise<void>;
  onDuplicateProject?: (project: SavedProject) => Promise<void>;
  onQuickDropMidi?: (file: File, presetId: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onBatchDeleteProjects: (projectIds: string[]) => Promise<void>;
  onLibraryRestored?: () => Promise<void>;
}

const formatClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export const GalleryView: React.FC<GalleryViewProps> = ({
  projects,
  activeProject,
  onNavigate,
  onOpenUploadModal,
  onReturnToProject,
  onSelectPresetToCreate,
  onQuickStartDemo,
  onOpenProject,
  onOpenProjectInPractice,
  onTogglePinProject,
  onDuplicateProject,
  onQuickDropMidi,
  onDeleteProject,
  onBatchDeleteProjects,
  onLibraryRestored,
}) => {
  const { locale, L } = useI18n();
  const [activeDemoId, setActiveDemoId] = useState<string>(DEMO_MIDI_TRACKS[0].id);
  const [auditionPresetId, setAuditionPresetId] = useState<string>(VISUALIZER_PRESETS[0].id);
  const [featuredVariantByFamily, setFeaturedVariantByFamily] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const presetId of HOMEPAGE_FEATURED_PRESET_IDS) {
      const preset = getPresetById(presetId);
      if (preset.familyId) {
        initial[preset.familyId] = preset.id;
      }
    }
    return initial;
  });

  // Hero stage interactive playback
  const [heroPlaying, setHeroPlaying] = useState(false);
  const [heroTime, setHeroTime] = useState(2.2);
  const [heroSpeed, setHeroSpeed] = useState<0.75 | 1 | 1.25>(1);
  const [heroMuted, setHeroMuted] = useState(false);
  const [hoveredFamilyId, setHoveredFamilyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Local projects organization state (keeps homepage tidy as library grows)
  const [projectQuery, setProjectQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<ProjectFilterKey>('all');
  const [projectViewMode, setProjectViewMode] = useState<ProjectViewMode>(() => {
    try {
      const saved = localStorage.getItem(PROJECT_VIEW_MODE_STORAGE_KEY);
      if (saved === 'list' || saved === 'grid') return saved;
    } catch {
      // ignore
    }
    return 'grid';
  });
  const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
  const [isDraggingMidi, setIsDraggingMidi] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const dragDepthRef = useRef(0);

  const handleSetProjectViewMode = (mode: ProjectViewMode) => {
    setProjectViewMode(mode);
    try {
      localStorage.setItem(PROJECT_VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const filteredProjects = useMemo(
    () =>
      filterAndSortProjects(projects, {
        query: projectQuery,
        filter: projectFilter,
        sort: 'recent',
        locale,
      }),
    [projects, projectQuery, projectFilter, locale]
  );

  const isFilteringProjects = projectQuery.trim().length > 0 || projectFilter !== 'all';
  const displayedProjects = useMemo(
    () =>
      isFilteringProjects
        ? filteredProjects.slice(0, HOMEPAGE_PROJECT_LIMIT * 2)
        : filteredProjects.slice(0, HOMEPAGE_PROJECT_LIMIT),
    [filteredProjects, isFilteringProjects]
  );
  const hiddenProjectCount = Math.max(0, filteredProjects.length - displayedProjects.length);

  const audioRef = useRef<MidiAudioEngine | null>(null);

  const activeDemo = DEMO_MIDI_TRACKS.find((d) => d.id === activeDemoId) ?? DEMO_MIDI_TRACKS[0];
  const activeDemoDisplay = getDemoTrackDisplay(activeDemo, locale);
  const activeParsedMidi = useMemo(() => getParsedDemoMidi(activeDemo.id), [activeDemo.id]);
  const auditionPreset = getPresetById(auditionPresetId);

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
      audioRef.current.setVolume(0.8, heroMuted);
      audioRef.current.setSpeed(heroSpeed);
      if (heroPlaying) {
        audioRef.current.start(heroTime);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDemoId]);

  useEffect(() => {
    audioRef.current?.setVolume(0.8, heroMuted);
  }, [heroMuted]);

  useEffect(() => {
    audioRef.current?.setSpeed(heroSpeed);
  }, [heroSpeed]);

  const stopHeroAudio = () => {
    if (heroPlaying) {
      setHeroPlaying(false);
      audioRef.current?.stop();
    }
  };

  const toggleHeroPlay = () => {
    if (heroPlaying) {
      setHeroPlaying(false);
      audioRef.current?.stop();
    } else {
      const startAt = heroTime >= activeParsedMidi.duration ? 0 : heroTime;
      setHeroTime(startAt);
      setHeroPlaying(true);
      audioRef.current?.setSpeed(heroSpeed);
      audioRef.current?.start(startAt);
    }
  };

  const handleSeekHero = (nextTime: number) => {
    setHeroTime(nextTime);
    if (heroPlaying) {
      audioRef.current?.start(nextTime);
    } else {
      audioRef.current?.seek(nextTime);
    }
  };

  const handleAuditionPreset = (presetId: string) => {
    setAuditionPresetId(presetId);
    if (!heroPlaying) {
      setHeroPlaying(true);
      audioRef.current?.setNotes(activeParsedMidi.notes, activeParsedMidi.sustainEvents);
      audioRef.current?.setSpeed(heroSpeed);
      audioRef.current?.start(heroTime);
    }
    document.getElementById('audition-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSwitchDemo = (demoId: string) => {
    setActiveDemoId(demoId);
    setHeroTime(0.8);
  };

  const handleCreateClick = (presetId: string) => {
    stopHeroAudio();
    onSelectPresetToCreate(presetId, activeDemoId);
  };

  const handleQuickStartClick = (presetId: string) => {
    stopHeroAudio();
    if (onQuickStartDemo) {
      void onQuickStartDemo(presetId, activeDemoId);
    } else {
      onSelectPresetToCreate(presetId, activeDemoId);
    }
  };

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  };

  const renderMyProjectsSection = () => {
    const showOrganizerBar = projects.length >= 4;
    const pinnedCount = projects.filter((p) => p.pinned).length;
    const teachingCount = projects.filter((p) => hasProjectTeachingWidgets(p)).length;
    const audioCount = projects.filter((p) => hasProjectCustomAudio(p)).length;

    return (
      <section id="my-projects" className="space-y-5 scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">
              {projects.length > HOMEPAGE_PROJECT_LIMIT && !isFilteringProjects
                ? L('最近本地作品', 'Recent Local Projects')
                : L('我的本地作品', 'My Local Projects')}
            </h2>
            <p className="text-sm text-zinc-400 mt-1">
              {L(
                '所有作品名称、MIDI 数据、绑定音频与调参配置均离线存储于浏览器 IndexedDB 中',
                'Project names, MIDI data, linked audio, and visual settings are stored offline in your browser IndexedDB.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-mono text-zinc-400 tabular-nums">
              {projects.length > HOMEPAGE_PROJECT_LIMIT && !isFilteringProjects
                ? L(
                    `首页展示 ${displayedProjects.length} / 共 ${projects.length} 个`,
                    `Showing ${displayedProjects.length} of ${projects.length}`
                  )
                : L(`共 ${projects.length} 个工程`, `${projects.length} projects`)}
            </span>

            {projects.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  stopHeroAudio();
                  setIsLibraryModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-200 border border-white/[0.1] hover:border-white/25 hover:bg-white/[0.05] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
                <span>
                  {L(`管理全部作品 (${projects.length})`, `Manage All (${projects.length})`)}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                stopHeroAudio();
                onOpenUploadModal();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F2B705]/12 text-[#F2B705] hover:bg-[#F2B705] hover:text-[#08090D] transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {L('导入 MIDI 新建', 'Import MIDI')}
            </button>
          </div>
        </div>

        {/* Progressive toolbar: appears automatically once user has 4+ projects */}
        {showOrganizerBar && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={projectQuery}
                  onChange={(e) => setProjectQuery(e.target.value)}
                  placeholder={L(`搜索全部 ${projects.length} 个作品...`, `Search all ${projects.length} projects...`)}
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#0E1017] border border-white/[0.08] focus:border-[#F2B705]/60 focus:outline-none text-xs text-white placeholder:text-zinc-500 transition-colors"
                />
                {projectQuery && (
                  <button
                    type="button"
                    onClick={() => setProjectQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                    aria-label={L('清空搜索', 'Clear search')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E1017] border border-white/[0.07] overflow-x-auto">
                {(
                  [
                    { key: 'all', label: L('全部', 'All'), count: projects.length },
                    { key: 'pinned', label: L('已置顶', 'Pinned'), count: pinnedCount },
                    { key: 'teaching', label: L('乐谱组件', 'Score'), count: teachingCount },
                    { key: 'audio', label: L('绑定原声', 'Audio'), count: audioCount },
                  ] as const
                ).map((tab) => {
                  const active = projectFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setProjectFilter(tab.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                        active
                          ? 'bg-white/[0.12] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grid / Compact List switch */}
            <div className="flex items-center p-0.5 rounded-lg bg-[#0E1017] border border-white/[0.08] shrink-0">
              <button
                type="button"
                onClick={() => handleSetProjectViewMode('grid')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  projectViewMode === 'grid'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={L('卡片视图', 'Card grid view')}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{L('卡片', 'Cards')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetProjectViewMode('list')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  projectViewMode === 'list'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={L('紧凑列表视图', 'Compact list view')}
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{L('紧凑列表', 'Compact')}</span>
              </button>
            </div>
          </div>
        )}

        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#0C0E14] p-10 text-center space-y-3">
            <FolderOpen className="w-8 h-8 text-zinc-500 mx-auto" />
            <div className="text-sm font-medium text-zinc-200">
              {L('暂无本地保存的作品', 'No local projects yet')}
            </div>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              {L(
                '点击下方任意预设卡片或顶部「导入 MIDI」，即可上传本地钢琴 MIDI 或选用示范曲目并保存至本地工作台。',
                'Pick any visual preset below or click "Import MIDI" above to upload your MIDI file or start with a built-in demo.'
              )}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  stopHeroAudio();
                  onOpenUploadModal();
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                {L('导入本地 MIDI 文件', 'Import Local MIDI File')}
              </button>
              <button
                type="button"
                onClick={() => handleCreateClick(VISUALIZER_PRESETS[0].id)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-300 border border-white/10 hover:text-white hover:bg-white/[0.05] transition-colors inline-flex items-center gap-1.5"
              >
                {L('用内置示范曲快速体验', 'Quick Start with Demo Track')}
              </button>
            </div>
          </div>
        ) : displayedProjects.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#0C0E14] py-10 px-6 text-center space-y-2.5">
            <div className="text-sm font-medium text-zinc-300">
              {L('当前筛选下没有匹配的本地作品', 'No projects match the current filter')}
            </div>
            <button
              type="button"
              onClick={() => {
                setProjectQuery('');
                setProjectFilter('all');
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#F2B705] bg-[#F2B705]/10 hover:bg-[#F2B705]/20 transition-colors"
            >
              {L('清空筛选并显示最近作品', 'Reset Filters')}
            </button>
          </div>
        ) : projectViewMode === 'list' ? (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0E1017] overflow-hidden">
            {displayedProjects.map((proj) => {
              const preset = getPresetById(proj.presetId);
              const confirming = confirmDeleteId === proj.id;
              const layoutLabel =
                getLayoutName(proj.config.layoutMode, locale) || getPresetDisplayName(preset, locale);
              const hasCustomAudio = hasProjectCustomAudio(proj);
              const hasTeachingWidgets = hasProjectTeachingWidgets(proj);

              return (
                <div
                  key={proj.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {proj.thumbnailDataUrl ? (
                      <img
                        src={proj.thumbnailDataUrl}
                        alt=""
                        className="w-12 h-8 rounded object-cover border border-white/10 shrink-0 bg-[#05060A]"
                      />
                    ) : (
                      <span
                        className="w-2 h-8 rounded-full shrink-0"
                        style={{
                          background: `linear-gradient(180deg, ${proj.config.primaryColor}, ${proj.config.secondaryColor})`,
                        }}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-sm font-semibold text-white truncate">{proj.name}</h3>
                        {proj.pinned && (
                          <Pin className="w-3 h-3 text-[#F2B705] shrink-0 fill-[#F2B705]/30" />
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                        <span className="text-[#F2B705]/90 font-medium">{layoutLabel}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="truncate max-w-[165px]">{proj.midiFileName}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="font-mono tabular-nums text-zinc-500">
                          {formatClock(proj.parsedMidi.duration)}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="font-mono tabular-nums text-zinc-500">
                          {proj.parsedMidi.bpm} BPM
                        </span>
                        {hasTeachingWidgets && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">·</span>
                            <span className="text-sky-400">{L('含乐谱组件', 'Score Overlays')}</span>
                          </>
                        )}
                        {hasCustomAudio && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">·</span>
                            <span className="text-emerald-400">{L('已绑定原声', 'Linked Audio')}</span>
                          </>
                        )}
                        <span aria-hidden="true" className="hidden lg:inline text-zinc-600">·</span>
                        <span className="hidden lg:inline font-mono tabular-nums text-zinc-500">
                          {formatDate(proj.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => {
                        stopHeroAudio();
                        onOpenProject(proj);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors whitespace-nowrap"
                    >
                      {L('打开工作室', 'Open Studio')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopHeroAudio();
                        onOpenProjectInPractice(proj);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors whitespace-nowrap"
                    >
                      {L('去练琴', 'Practice')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePinProject(proj.id)}
                      className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                        proj.pinned
                          ? 'text-[#F2B705] bg-[#F2B705]/12 hover:bg-[#F2B705]/20'
                          : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                      }`}
                      title={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶常用作品', 'Pin project')}
                      aria-label={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin')}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    {onDuplicateProject && (
                      <button
                        type="button"
                        onClick={() => void onDuplicateProject(proj)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors shrink-0"
                        title={L('复制工程副本', 'Duplicate project')}
                        aria-label={L(`复制作品 ${proj.name}`, `Duplicate project ${proj.name}`)}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {confirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteProject(proj.id);
                            setConfirmDeleteId(null);
                          }}
                          className="py-1.5 px-2.5 rounded-lg text-xs font-medium bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
                        >
                          {L('确认', 'Confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="py-1.5 px-2 rounded-lg text-xs text-zinc-400 hover:text-white whitespace-nowrap"
                        >
                          {L('取消', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(proj.id)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/[0.05] transition-colors shrink-0"
                        aria-label={L(`删除作品 ${proj.name}`, `Delete project ${proj.name}`)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {displayedProjects.map((proj) => {
              const preset = getPresetById(proj.presetId);
              const confirming = confirmDeleteId === proj.id;
              const layoutLabel =
                getLayoutName(proj.config.layoutMode, locale) || getPresetDisplayName(preset, locale);
              const hasCustomAudio = hasProjectCustomAudio(proj);
              const hasTeachingWidgets = hasProjectTeachingWidgets(proj);

              return (
                <article
                  key={proj.id}
                  className="rounded-2xl bg-[#0E1017] border border-white/[0.08] hover:border-white/20 transition-colors overflow-hidden flex flex-col justify-between"
                >
                  {/* Visual cover thumbnail or palette stripe */}
                  {proj.thumbnailDataUrl ? (
                    <div
                      onClick={() => {
                        stopHeroAudio();
                        onOpenProject(proj);
                      }}
                      className="relative aspect-[16/9] w-full bg-[#05060A] border-b border-white/[0.06] overflow-hidden cursor-pointer group"
                    >
                      <img
                        src={proj.thumbnailDataUrl}
                        alt={proj.name}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                      <div
                        className="absolute top-0 inset-x-0 h-1"
                        style={{
                          background: `linear-gradient(90deg, ${proj.config.primaryColor}, ${proj.config.secondaryColor})`,
                        }}
                      />
                    </div>
                  ) : (
                    <div
                      className="h-1.5 w-full"
                      style={{
                        background: `linear-gradient(90deg, ${proj.config.primaryColor}, ${proj.config.secondaryColor})`,
                      }}
                    />
                  )}

                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3 className="text-base font-semibold text-white truncate">
                            {proj.name}
                          </h3>
                          {proj.pinned && (
                            <Pin className="w-3.5 h-3.5 text-[#F2B705] shrink-0 fill-[#F2B705]/30" />
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400 shrink-0 tabular-nums">
                          {formatClock(proj.parsedMidi.duration)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-300">
                        <span className="text-[#F2B705]/90 font-medium">{layoutLabel}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="truncate max-w-[165px] text-zinc-400">{proj.midiFileName}</span>
                        {hasTeachingWidgets && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">·</span>
                            <span className="text-sky-400">{L('含乐谱组件', 'Score Overlays')}</span>
                          </>
                        )}
                        {hasCustomAudio && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">·</span>
                            <span className="text-emerald-400">{L('已绑定原声', 'Linked Audio')}</span>
                          </>
                        )}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-zinc-500 tabular-nums">
                        <span>{L(`${proj.parsedMidi.notes.length} 音符`, `${proj.parsedMidi.notes.length} notes`)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.parsedMidi.bpm} BPM</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDate(proj.updatedAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          stopHeroAudio();
                          onOpenProject(proj);
                        }}
                        className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors whitespace-nowrap"
                      >
                        {L('打开工作室', 'Open Studio')}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          stopHeroAudio();
                          onOpenProjectInPractice(proj);
                        }}
                        className="py-2 px-2.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0"
                      >
                        {L('去练琴', 'Practice')}
                      </button>

                      <button
                        type="button"
                        onClick={() => onTogglePinProject(proj.id)}
                        className={`p-2 rounded-lg transition-colors shrink-0 ${
                          proj.pinned
                            ? 'text-[#F2B705] bg-[#F2B705]/12 hover:bg-[#F2B705]/20'
                            : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                        }`}
                        title={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶常用作品', 'Pin project')}
                        aria-label={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin')}
                      >
                        <Pin className="w-4 h-4" />
                      </button>

                      {onDuplicateProject && (
                        <button
                          type="button"
                          onClick={() => void onDuplicateProject(proj)}
                          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors shrink-0"
                          title={L('复制工程副本', 'Duplicate project')}
                          aria-label={L(`复制作品 ${proj.name}`, `Duplicate project ${proj.name}`)}
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      )}

                      {confirming ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteProject(proj.id);
                              setConfirmDeleteId(null);
                            }}
                            className="py-2 px-2.5 rounded-lg text-xs font-medium bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
                          >
                            {L('确认', 'Confirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="py-2 px-2 rounded-lg text-xs text-zinc-400 hover:text-white whitespace-nowrap"
                          >
                            {L('取消', 'Cancel')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/[0.05] transition-colors shrink-0"
                          aria-label={L(`删除作品 ${proj.name}`, `Delete project ${proj.name}`)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Overflow bar: keeps homepage concise while giving 1-click access to full library */}
        {hiddenProjectCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0C0E14] border border-white/[0.07]">
            <span className="text-xs text-zinc-400 tabular-nums">
              {L(
                `首页已自动折叠其余 ${hiddenProjectCount} 个较早作品，保持页面清爽`,
                `${hiddenProjectCount} older project(s) folded to keep the homepage uncluttered.`
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                stopHeroAudio();
                setIsLibraryModalOpen(true);
              }}
              className="text-xs font-semibold text-[#F2B705] hover:text-[#F5C531] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <span>{L(`打开完整作品库 (${projects.length})`, `Open Full Library (${projects.length})`)}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>
    );
  };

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
    stopHeroAudio();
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
              '松开鼠标，立即载入乐谱进入工作室',
              'Drop MIDI / MusicXML / MuseScore / GP / ABC file to open in Studio'
            )}
          </div>
          <div className="text-xs text-zinc-400">
            {L(
              `将自动套用当前试听风格「${getPresetDisplayName(auditionPreset, locale)}」 · 支持 .mid / .musicxml / .mxl / .mscz / .gp / .abc`,
              `Will apply active preview preset "${getPresetDisplayName(auditionPreset, locale)}" · Supports .mid / .musicxml / .mxl / .mscz / .gp / .abc`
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
        currentView="gallery"
        projectCount={projects.length}
        activeProject={activeProject}
        onNavigate={(view, options) => {
          stopHeroAudio();
          onNavigate(view, options);
        }}
        onOpenUploadModal={() => {
          stopHeroAudio();
          onOpenUploadModal();
        }}
        onReturnToProject={
          onReturnToProject
            ? (proj) => {
                stopHeroAudio();
                onReturnToProject(proj);
              }
            : undefined
        }
      />

      <main id="top" className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-16 sm:space-y-20">
        {/* Hero Split Showcase */}
        <section id="audition-stage" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-between py-2 space-y-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-[#F2B705] tracking-wide">
                {L(
                  '纯前端粒子可视化与钢琴互动教学平台 · 无需登录',
                  'Browser-Native MIDI Visualizer & Interactive Piano Studio · No Login'
                )}
              </div>
              <h1
                className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.16]"
                style={{ textWrap: 'balance' }}
              >
                {L(
                  '让每一颗音符，在暗夜琴键上迸发流光粒子',
                  'Turn Every Piano Note into Luminous Particles on Stage'
                )}
              </h1>
              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-prose">
                {L(
                  `试听 ${PRESET_FAMILIES.length} 大风格原型或直接导入本地 .mid 文件；支持「实时和弦 · 五线谱 · 简谱（带和弦）」互动教学组件、USB 电钢直连弹奏与 4K 60fps MP4 视频导出。`,
                  `Audition ${PRESET_FAMILIES.length} visual engines or import your own .mid files—featuring live chord, grand staff & Jianpu teaching overlays, USB digital piano live play, and 4K 60fps MP4 export.`
                )}
              </p>
            </div>

            {/* Built-in Demo MIDI Selector for Instant Gallery Preview */}
            <div className="space-y-3">
              <div className="text-xs font-medium text-zinc-400">
                {L(
                  '选择内置示范曲目（同步驱动试听舞台与预设缩略图）：',
                  'Choose a built-in demo track (drives both the audition stage & preset previews):'
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DEMO_MIDI_TRACKS.map((track) => {
                  const active = track.id === activeDemoId;
                  const disp = getDemoTrackDisplay(track, locale);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => handleSwitchDemo(track.id)}
                      className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-white/[0.07] border-[#F2B705]/70 text-white'
                          : 'bg-[#0E1017] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Music2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-[#F2B705]' : 'text-zinc-500'
                          }`}
                        />
                        <span className="text-xs font-semibold truncate">
                          {disp.shortTitle}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 mt-1 tabular-nums">
                        {track.bpm} BPM · {track.durationLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  stopHeroAudio();
                  onOpenUploadModal();
                }}
                className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" />
                {L('导入本地 MIDI 创作', 'Import Local MIDI')}
              </button>
              <button
                type="button"
                onClick={() => handleQuickStartClick(auditionPresetId)}
                className="px-4 py-2.5 rounded-lg text-sm font-medium text-zinc-200 hover:text-white border border-white/15 hover:bg-white/[0.06] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span>{L('一键试玩进入工作室', 'Instant Studio with Demo')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopHeroAudio();
                  onNavigate('preset-gallery');
                }}
                className="px-3.5 py-2.5 rounded-lg text-sm font-medium text-zinc-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {L(`浏览全部 ${VISUALIZER_PRESETS.length} 款预设 →`, `Browse All ${VISUALIZER_PRESETS.length} Presets →`)}
              </button>
            </div>
          </div>

          {/* Right Live Interactive Audition Canvas */}
          <div className="lg:col-span-7 flex flex-col rounded-2xl overflow-hidden border border-white/10 bg-[#05060A] min-h-[360px] lg:min-h-[460px]">
            <div className="relative flex-1 min-h-[300px]">
              <VisualizerCanvas
                parsedMidi={activeParsedMidi}
                config={auditionPreset.config}
                currentTime={heroTime}
                isPlaying={heroPlaying}
                speed={heroSpeed}
                loopPreview
                previewStartTime={0}
                uiTimeThrottleMs={80}
                onAudioSync={(t) => audioRef.current?.syncSongTime(t)}
                onTimeUpdate={(t) => setHeroTime(t)}
              />
              {!heroPlaying && (
                <button
                  type="button"
                  onClick={toggleHeroPlay}
                  className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/15 transition-colors group"
                  aria-label={L('播放试听内置演示 MIDI', 'Play built-in demo MIDI')}
                >
                  <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-[#F2B705] text-[#08090D] font-semibold text-sm shadow-xl group-hover:scale-105 transition-transform">
                    <Play className="w-4 h-4 fill-current" />
                    {L(`点击试听演奏 · ${activeDemoDisplay.shortTitle}`, `Play Preview · ${activeDemoDisplay.shortTitle}`)}
                  </div>
                </button>
              )}
            </div>

            {/* Audition Stage Bottom Control Strip with Scrubber & Speed */}
            <div className="px-4 py-3 bg-[#0E1017] border-t border-white/[0.08] space-y-2">
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono text-zinc-400 w-10 tabular-nums shrink-0">
                  {formatClock(heroTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, activeParsedMidi.duration)}
                  step={0.05}
                  value={Math.min(heroTime, activeParsedMidi.duration)}
                  onChange={(e) => handleSeekHero(Number(e.target.value))}
                  aria-label={L('试听舞台播放进度', 'Audition playback progress')}
                  className="studio-slider flex-1"
                />
                <span className="text-[11px] font-mono text-zinc-500 w-10 text-right tabular-nums shrink-0">
                  {formatClock(activeParsedMidi.duration)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={toggleHeroPlay}
                    className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center transition-colors shrink-0"
                    aria-label={heroPlaying ? L('暂停试听', 'Pause preview') : L('播放试听', 'Play preview')}
                  >
                    {heroPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">
                      {getPresetDisplayName(auditionPreset, locale)} · {activeDemoDisplay.shortTitle}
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
                        onClick={() => setHeroSpeed(spd)}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          heroSpeed === spd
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
                    onClick={() => setHeroMuted(!heroMuted)}
                    className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                    aria-label={heroMuted ? L('取消静音', 'Unmute') : L('静音', 'Mute')}
                  >
                    {heroMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* When user has saved local works, surface them immediately below Hero */}
        {projects.length > 0 && renderMyProjectsSection()}

        {/* Featured Presets Grid (Hover-to-play GPU optimized) */}
        <section id="preset-gallery" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-white">
                {L('精选视效风格', 'Featured Visual Styles')}
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                {L(
                  '鼠标悬停卡片即可预览动态效果，点击即可创建作品并支持进入工作室自由微调',
                  'Hover any card to preview live motion; click to create a project and customize every parameter in Studio.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-xs text-zinc-400 font-mono">
                {L(`当前示范曲：${activeDemoDisplay.shortTitle}`, `Demo: ${activeDemoDisplay.shortTitle}`)}
              </span>
              <button
                type="button"
                onClick={() => {
                  stopHeroAudio();
                  onNavigate('preset-gallery');
                }}
                className="text-xs font-medium text-[#F2B705] hover:text-[#F5C531] flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                {L(
                  `进入预设画廊查看全部 ${PRESET_FAMILIES.length} 类 · ${VISUALIZER_PRESETS.length} 款与自定义预设`,
                  `Explore All ${PRESET_FAMILIES.length} Engines · ${VISUALIZER_PRESETS.length} Presets & Custom`
                )}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {HOMEPAGE_FEATURED_PRESET_IDS.map((defaultPresetId, index) => {
              const defaultPreset = getPresetById(defaultPresetId);
              const family =
                PRESET_FAMILIES.find((f) => f.id === defaultPreset.familyId) ?? PRESET_FAMILIES[0];
              const selectedVariantId = featuredVariantByFamily[family.id] ?? defaultPreset.id;
              const preset =
                family.variants.find((v) => v.id === selectedVariantId) ?? family.variants[0];
              const presetName = getPresetDisplayName(preset, locale);
              const familyName = getFamilyDisplayName(family, locale);
              const isAuditioning = preset.id === auditionPresetId;
              const isCardHovered = hoveredFamilyId === family.id;

              return (
                <article
                  key={family.id}
                  onMouseEnter={() => setHoveredFamilyId(family.id)}
                  onMouseLeave={() =>
                    setHoveredFamilyId((prev) => (prev === family.id ? null : prev))
                  }
                  className={`group rounded-2xl overflow-hidden border transition-colors bg-[#0E1017] flex flex-col ${
                    isAuditioning
                      ? 'border-[#F2B705]/60'
                      : 'border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  {/* Live Hover-Animated Mini-Stage */}
                  <div
                    onClick={() => handleCreateClick(preset.id)}
                    className="relative aspect-[16/10] bg-[#05060A] cursor-pointer overflow-hidden"
                  >
                    <PresetCardPreview
                      cacheKey={`home:${family.id}:${preset.id}`}
                      parsedMidi={activeParsedMidi}
                      config={preset.config}
                      currentTime={2.5 + index * 1.4}
                      isPlaying={isCardHovered}
                      loopPreview
                      previewStartTime={1.0}
                      previewDuration={Math.min(12, activeParsedMidi.duration)}
                      maxDpr={1}
                      fpsLimit={20}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-4">
                      <span className="text-xs font-medium text-white">
                        {L(`点击基于「${presetName}」创建作品`, `Create project with "${presetName}"`)}
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#F2B705]" />
                    </div>
                  </div>

                  {/* Card Body (Zero-pill clean unboxed metadata) */}
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-lg font-semibold text-white truncate">
                          {familyName}
                        </h3>
                        <span className="text-xs font-mono text-zinc-500 shrink-0">
                          {getLayoutName(family.layoutMode, locale)} ·{' '}
                          {L(`${family.variants.length} 变体`, `${family.variants.length} themes`)}
                        </span>
                      </div>
                      <div className="text-xs text-[#F2B705]/90 mt-1 truncate">
                        {presetName} · {getPresetStyleLabelLocalized(preset, locale)}
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed mt-2 line-clamp-2">
                        {getPresetDisplayDesc(preset, family, locale)}
                      </p>

                      {/* Level-2 Variant Inline Switcher */}
                      {family.variants.length > 1 && (
                        <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                          {family.variants.map((variant) => {
                            const active = variant.id === preset.id;
                            return (
                              <button
                                key={variant.id}
                                type="button"
                                onClick={() =>
                                  setFeaturedVariantByFamily((prev) => ({
                                    ...prev,
                                    [family.id]: variant.id,
                                  }))
                                }
                                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors flex items-center gap-1.5 ${
                                  active
                                    ? 'bg-white/[0.12] text-white'
                                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]'
                                }`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: variant.config.primaryColor }}
                                />
                                {getPresetVariantDisplayName(variant, locale)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => handleQuickStartClick(preset.id)}
                        className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold bg-white/[0.07] hover:bg-[#F2B705] text-white hover:text-[#08090D] transition-colors whitespace-nowrap"
                        title={L('直接用当前示范曲和该预设进入工作室', 'Launch Studio immediately with active demo & this preset')}
                      >
                        {L('一键进入工作室', 'Quick Open Studio')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCreateClick(preset.id)}
                        className="py-2 px-2.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0"
                        title={L('选择本地 MIDI 文件并套用此预设创建', 'Upload your own MIDI with this preset')}
                      >
                        {L('配 MIDI', '+ MIDI')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAuditionPreset(preset.id)}
                        className="py-2 px-3 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title={L('在顶部主舞台试听效果', 'Audition on top stage')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {L('试听', 'Preview')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportPresetToFile(presetName, preset.config, {
                            subtitle: preset.subtitle,
                            description: getPresetDisplayDesc(preset, family, locale),
                            styleLabel: getPresetStyleLabelLocalized(preset, locale),
                          })
                        }
                        className="p-2 rounded-lg text-zinc-400 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors shrink-0"
                        title={L('导出预设 JSON 文件', 'Export preset JSON')}
                        aria-label={L(`导出预设 ${presetName}`, `Export preset ${presetName}`)}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* When user has no saved works yet, show empty #my-projects below presets */}
        {projects.length === 0 && renderMyProjectsSection()}

        {/* Semantic FAQ & Feature Directory Footer (enhances real-DOM EN/CN search indexing cleanly) */}
        <footer className="pt-10 border-t border-white/[0.08] space-y-8 pb-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="font-display text-lg font-semibold text-white">
                {L('关于 Chordvis MIDI Studio', 'About Chordvis MIDI Studio')}
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                {SEO_ROUTE_COPY.gallery[locale].summary}
              </p>
              <nav
                aria-label={L('快捷入口', 'Quick links')}
                className="pt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium"
              >
                {(
                  [
                    {
                      view: 'preset-gallery',
                      label: L(
                        `${PRESET_FAMILIES.length} 种视觉预设库`,
                        `${PRESET_FAMILIES.length} Visual Presets`
                      ),
                    },
                    { view: 'live-play', label: L('USB MIDI 实时演奏与和弦识别', 'USB MIDI Live Chords') },
                    { view: 'practice', label: L('等待模式跟弹与视奏训练', 'Wait-Mode Practice & Drills') },
                  ] as const
                ).map((item) => (
                  <a
                    key={item.view}
                    href={buildAppHref({ view: item.view, locale })}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      stopHeroAudio();
                      onNavigate(item.view);
                    }}
                    className="text-zinc-300 hover:text-[#F2B705] transition-colors underline underline-offset-4 decoration-white/15 hover:decoration-[#F2B705]/60"
                  >
                    {item.label}
                  </a>
                ))}
                <a
                  href={UNMIXER_URL}
                  target="_blank"
                  className="text-zinc-300 hover:text-[#F2B705] transition-colors underline underline-offset-4 decoration-white/15 hover:decoration-[#F2B705]/60"
                >
                  {L('在线人声分离与伴奏提取', 'Online Vocal Remover & Stem Splitter')}
                </a>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-[#F2B705] transition-colors underline underline-offset-4 decoration-white/15 hover:decoration-[#F2B705]/60"
                >
                  <GitHubIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{L('GitHub 开源仓库', 'GitHub Repository')}</span>
                </a>
              </nav>
            </div>

            <div className="lg:col-span-7 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {L('常见问题', 'Frequently Asked Questions')}
              </h2>
              <div className="divide-y divide-white/[0.07] rounded-xl bg-[#0E1017]/80 border border-white/[0.07]">
                {SEO_ROUTE_COPY.gallery[locale].faqs.map((faq, idx) => (
                  <details
                    key={faq.question}
                    open={idx === 0}
                    className="group px-4 py-3 text-sm"
                  >
                    <summary className="cursor-pointer list-none flex items-center justify-between gap-3 font-medium text-zinc-200 group-open:text-[#F2B705] transition-colors">
                      <span>{faq.question}</span>
                      <span
                        aria-hidden="true"
                        className="text-zinc-500 text-xs shrink-0 transition-transform group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-2 text-xs sm:text-sm leading-relaxed text-zinc-400">
                      {faq.answer}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </footer>
      </main>

      <ProjectLibraryModal
        isOpen={isLibraryModalOpen}
        projects={projects}
        initialFilter={projectFilter}
        initialQuery={projectQuery}
        onClose={() => setIsLibraryModalOpen(false)}
        onOpenProject={(proj) => {
          stopHeroAudio();
          onOpenProject(proj);
        }}
        onOpenProjectInPractice={(proj) => {
          stopHeroAudio();
          onOpenProjectInPractice(proj);
        }}
        onTogglePinProject={onTogglePinProject}
        onDuplicateProject={onDuplicateProject}
        onDeleteProject={onDeleteProject}
        onBatchDeleteProjects={onBatchDeleteProjects}
        onOpenUploadModal={() => {
          stopHeroAudio();
          onOpenUploadModal();
        }}
        onLibraryRestored={onLibraryRestored}
      />
    </div>
  );
};
