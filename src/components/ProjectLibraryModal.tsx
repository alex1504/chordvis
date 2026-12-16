import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  List,
  Package,
  Pin,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { getLayoutName, getPresetDisplayName } from '../lib/presetI18n';
import { getPresetById } from '../lib/presets';
import {
  StorageUsageEstimate,
  estimateLocalStorageUsage,
  exportFullLibraryBackup,
  exportSingleProjectPackage,
  importFullLibraryBackup,
  importSingleProjectPackage,
} from '../lib/storage';
import { SavedProject } from '../types/visualizer';

export type ProjectFilterKey = 'all' | 'pinned' | 'teaching' | 'audio';
export type ProjectSortKey = 'recent' | 'name' | 'duration';
export type ProjectViewMode = 'grid' | 'list';

interface ProjectLibraryModalProps {
  isOpen: boolean;
  projects: SavedProject[];
  initialFilter?: ProjectFilterKey;
  initialQuery?: string;
  onClose: () => void;
  onOpenProject: (project: SavedProject) => void;
  onOpenProjectInPractice: (project: SavedProject) => void;
  onTogglePinProject: (projectId: string) => Promise<void>;
  onDuplicateProject?: (project: SavedProject) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onBatchDeleteProjects: (projectIds: string[]) => Promise<void>;
  onOpenUploadModal: () => void;
  onLibraryRestored?: () => Promise<void>;
}

export function hasProjectTeachingWidgets(proj: SavedProject): boolean {
  return (
    proj.config.layoutMode === 'teaching' ||
    Boolean(
      proj.config.teachingWidgets &&
        (proj.config.teachingWidgets.chord.visible ||
          proj.config.teachingWidgets.staff.visible ||
          proj.config.teachingWidgets.jianpu.visible)
    )
  );
}

export function hasProjectCustomAudio(proj: SavedProject): boolean {
  return Boolean(proj.hasCustomAudio || (proj.customAudioBytes && proj.customAudioBytes.byteLength > 0));
}

export function filterAndSortProjects(
  projects: SavedProject[],
  options: {
    query: string;
    filter: ProjectFilterKey;
    sort: ProjectSortKey;
    locale: 'cn' | 'en';
  }
): SavedProject[] {
  const q = options.query.trim().toLowerCase();

  const filtered = projects.filter((proj) => {
    if (options.filter === 'pinned' && !proj.pinned) return false;
    if (options.filter === 'teaching' && !hasProjectTeachingWidgets(proj)) return false;
    if (options.filter === 'audio' && !hasProjectCustomAudio(proj)) return false;

    if (!q) return true;
    const preset = getPresetById(proj.presetId);
    const layoutCn = getLayoutName(proj.config.layoutMode, 'cn').toLowerCase();
    const layoutEn = getLayoutName(proj.config.layoutMode, 'en').toLowerCase();
    const presetName = getPresetDisplayName(preset, options.locale).toLowerCase();

    return (
      proj.name.toLowerCase().includes(q) ||
      proj.midiFileName.toLowerCase().includes(q) ||
      layoutCn.includes(q) ||
      layoutEn.includes(q) ||
      presetName.includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    // Pinned items always appear first
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;

    if (options.sort === 'name') {
      return a.name.localeCompare(b.name, options.locale === 'cn' ? 'zh-Hans-CN' : 'en');
    }
    if (options.sort === 'duration') {
      return b.parsedMidi.duration - a.parsedMidi.duration;
    }
    return b.updatedAt - a.updatedAt;
  });
}

const formatClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

const formatDateShort = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
};

export const ProjectLibraryModal: React.FC<ProjectLibraryModalProps> = ({
  isOpen,
  projects,
  initialFilter = 'all',
  initialQuery = '',
  onClose,
  onOpenProject,
  onOpenProjectInPractice,
  onTogglePinProject,
  onDuplicateProject,
  onDeleteProject,
  onBatchDeleteProjects,
  onOpenUploadModal,
  onLibraryRestored,
}) => {
  const { locale, L } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<ProjectFilterKey>(initialFilter);
  const [sort, setSort] = useState<ProjectSortKey>('recent');
  const [viewMode, setViewMode] = useState<ProjectViewMode>('list');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [confirmSingleDeleteId, setConfirmSingleDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [storageInfo, setStorageInfo] = useState<StorageUsageEstimate | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ cn: string; en: string; tone?: 'ok' | 'err' } | null>(null);
  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setQuery(initialQuery);
      setFilter(initialFilter);
      setSelectMode(false);
      setSelectedIds(new Set());
      setConfirmBatchDelete(false);
      setConfirmSingleDeleteId(null);
      setBackupNotice(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialFilter, initialQuery]);

  useEffect(() => {
    if (!isOpen) return;
    void estimateLocalStorageUsage().then(setStorageInfo);
    const validIds = new Set(projects.map((p) => p.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [isOpen, projects]);

  const handleExportBackup = async () => {
    if (isBackupBusy) return;
    setIsBackupBusy(true);
    try {
      const json = await exportFullLibraryBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `chordvis-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotice({
        cn: '已导出整库离线备份文件（含全部 MIDI 工程、自定义预设与练琴档案）',
        en: 'Exported full offline backup (all MIDI projects, custom presets & practice records)',
        tone: 'ok',
      });
    } catch {
      setBackupNotice({
        cn: '备份导出失败，请重试',
        en: 'Failed to export library backup',
        tone: 'err',
      });
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleExportSingleProject = async (proj: SavedProject) => {
    if (isBackupBusy) return;
    setIsBackupBusy(true);
    try {
      const { blob, filename, includesAudio } = await exportSingleProjectPackage(proj);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setBackupNotice({
        cn: includesAudio
          ? `已打包导出「${proj.name}」（含 MIDI、配置与原声）`
          : `已打包导出「${proj.name}」（.chordvis.json 单工程包）`,
        en: includesAudio
          ? `Exported "${proj.name}" package (MIDI, settings & audio)`
          : `Exported "${proj.name}" (.chordvis.json package)`,
        tone: 'ok',
      });
    } catch {
      setBackupNotice({
        cn: '单工程包导出失败，请重试',
        en: 'Failed to export project package',
        tone: 'err',
      });
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsBackupBusy(true);
    try {
      const text = await file.text();
      const rawObj = JSON.parse(text) as { format?: string };
      if (rawObj?.format === 'chordvis-project-package') {
        const imported = await importSingleProjectPackage(text);
        await onLibraryRestored?.();
        void estimateLocalStorageUsage().then(setStorageInfo);
        setBackupNotice({
          cn: `已导入单工程包「${imported.name}」`,
          en: `Imported project package "${imported.name}"`,
          tone: 'ok',
        });
      } else {
        const res = await importFullLibraryBackup(text);
        await onLibraryRestored?.();
        void estimateLocalStorageUsage().then(setStorageInfo);
        setBackupNotice({
          cn: `已恢复 ${res.projects} 个作品、${res.presets} 个自定义预设、${res.practiceRecords} 条练琴记录`,
          en: `Restored ${res.projects} projects, ${res.presets} custom presets, ${res.practiceRecords} practice records`,
          tone: 'ok',
        });
      }
    } catch {
      setBackupNotice({
        cn: '文件格式无效，请选择 Chordvis 备份或单工程包 (.chordvis.json)',
        en: 'Invalid file format. Select a Chordvis backup or .chordvis.json project package.',
        tone: 'err',
      });
    } finally {
      setIsBackupBusy(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const counts = useMemo(() => {
    let pinned = 0;
    let teaching = 0;
    let audio = 0;
    for (const p of projects) {
      if (p.pinned) pinned++;
      if (hasProjectTeachingWidgets(p)) teaching++;
      if (hasProjectCustomAudio(p)) audio++;
    }
    return { all: projects.length, pinned, teaching, audio };
  }, [projects]);

  const visibleProjects = useMemo(
    () => filterAndSortProjects(projects, { query, filter, sort, locale }),
    [projects, query, filter, sort, locale]
  );

  if (!isOpen) return null;

  const toggleSelectId = (id: string) => {
    setConfirmBatchDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    visibleProjects.length > 0 && visibleProjects.every((p) => selectedIds.has(p.id));

  const toggleSelectAllVisible = () => {
    setConfirmBatchDelete(false);
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleProjects.forEach((p) => next.delete(p.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleProjects.forEach((p) => next.add(p.id));
        return next;
      });
    }
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.size === 0 || isDeleting) return;
    setIsDeleting(true);
    try {
      await onBatchDeleteProjects(Array.from(selectedIds));
      setSelectedIds(new Set());
      setConfirmBatchDelete(false);
      setSelectMode(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const filterTabs: { key: ProjectFilterKey; label: string; count: number }[] = [
    { key: 'all', label: L('全部', 'All'), count: counts.all },
    { key: 'pinned', label: L('已置顶', 'Pinned'), count: counts.pinned },
    { key: 'teaching', label: L('含乐谱组件', 'Score Overlays'), count: counts.teaching },
    { key: 'audio', label: L('已绑定原声', 'Linked Audio'), count: counts.audio },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={L('全部本地作品库', 'All Local Projects Library')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0C0E15] border border-white/[0.1] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-white truncate">
                {L('全部本地作品库', 'Local Project Library')}
              </h2>
              <span className="text-xs font-mono text-zinc-400 tabular-nums shrink-0">
                {L(`共 ${projects.length} 个`, `${projects.length} total`)}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5 truncate">
              {L(
                '支持关键词搜索、置顶常用曲目、按风格/乐谱筛选以及批量清理旧工程',
                'Search projects, pin active pieces to the top, filter by overlays or audio, and batch-clean old drafts.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUploadModal();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{L('导入 MIDI', 'Import MIDI')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              aria-label={L('关闭作品库', 'Close library')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search, Filter, Sort & View Controls */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-white/[0.06] bg-[#090B11] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search input */}
            <div className="relative flex-1 min-w-[210px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={L('搜索作品名称、MIDI 文件名或视觉风格...', 'Search by title, MIDI file, or visual style...')}
                className="w-full pl-9 pr-8 py-2 rounded-lg bg-[#121520] border border-white/[0.08] focus:border-[#F2B705]/60 focus:outline-none text-xs text-white placeholder:text-zinc-500 transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                  aria-label={L('清空搜索', 'Clear search')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sort selector */}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as ProjectSortKey)}
              aria-label={L('排序方式', 'Sort projects')}
              className="px-3 py-2 rounded-lg bg-[#121520] border border-white/[0.08] text-xs text-zinc-200 focus:border-[#F2B705]/60 focus:outline-none cursor-pointer"
            >
              <option value="recent">{L('最近编辑', 'Recently Edited')}</option>
              <option value="name">{L('按名称 A–Z', 'Name A–Z')}</option>
              <option value="duration">{L('按时长最长', 'Longest Duration')}</option>
            </select>

            {/* View mode toggle */}
            <div className="flex items-center p-0.5 rounded-lg bg-[#121520] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={L('紧凑列表视图', 'Compact list view')}
                aria-label={L('紧凑列表视图', 'Compact list view')}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={L('卡片网格视图', 'Card grid view')}
                aria-label={L('卡片网格视图', 'Card grid view')}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Batch cleanup mode toggle */}
            {projects.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectMode((prev) => !prev);
                  setSelectedIds(new Set());
                  setConfirmBatchDelete(false);
                }}
                className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  selectMode
                    ? 'bg-[#F2B705]/15 border-[#F2B705]/40 text-[#F2B705]'
                    : 'bg-[#121520] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/20'
                }`}
              >
                {selectMode ? L('退出批量管理', 'Done Selecting') : L('批量清理', 'Batch Manage')}
              </button>
            )}
          </div>

          {/* Segmented filter tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121520] border border-white/[0.06] overflow-x-auto">
              {filterTabs.map((tab) => {
                const active = filter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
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

            {selectMode && visibleProjects.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="text-xs text-zinc-300 hover:text-[#F2B705] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#F2B705]" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-zinc-500" />
                )}
                <span>
                  {allVisibleSelected
                    ? L('取消全选当前结果', 'Deselect Visible')
                    : L(`全选当前 ${visibleProjects.length} 项`, `Select All (${visibleProjects.length})`)}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto studio-scroll p-5 sm:p-6">
          {visibleProjects.length === 0 ? (
            <div className="py-16 text-center space-y-2.5">
              <FolderOpen className="w-8 h-8 text-zinc-600 mx-auto" />
              <div className="text-sm font-medium text-zinc-300">
                {L('没有匹配的本地作品', 'No matching local projects')}
              </div>
              <p className="text-xs text-zinc-500">
                {L('尝试调整关键词或切换筛选分类', 'Try adjusting your search query or filter category.')}
              </p>
              {(query || filter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg text-xs font-medium text-[#F2B705] bg-[#F2B705]/10 hover:bg-[#F2B705]/20 transition-colors"
                >
                  {L('重置筛选条件', 'Reset Filters')}
                </button>
              )}
            </div>
          ) : viewMode === 'list' ? (
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0E1017] overflow-hidden">
              {visibleProjects.map((proj) => {
                const preset = getPresetById(proj.presetId);
                const layoutLabel =
                  getLayoutName(proj.config.layoutMode, locale) || getPresetDisplayName(preset, locale);
                const isSelected = selectedIds.has(proj.id);
                const isConfirming = confirmSingleDeleteId === proj.id;
                const hasTeaching = hasProjectTeachingWidgets(proj);
                const hasAudio = hasProjectCustomAudio(proj);

                return (
                  <div
                    key={proj.id}
                    onClick={selectMode ? () => toggleSelectId(proj.id) : undefined}
                    className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      selectMode ? 'cursor-pointer' : ''
                    } ${
                      isSelected
                        ? 'bg-[#F2B705]/[0.07]'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {selectMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectId(proj.id);
                          }}
                          className="shrink-0 text-zinc-400 hover:text-[#F2B705]"
                          aria-label={L(`选择 ${proj.name}`, `Select ${proj.name}`)}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#F2B705]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}

                      {proj.thumbnailDataUrl ? (
                        <img
                          src={proj.thumbnailDataUrl}
                          alt=""
                          className="w-12 h-8 rounded object-cover border border-white/10 shrink-0 bg-[#05060A]"
                        />
                      ) : (
                        <span
                          className="w-2.5 h-8 rounded-full shrink-0"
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
                          <span className="truncate max-w-[170px]">{proj.midiFileName}</span>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="font-mono tabular-nums text-zinc-500">
                            {formatClock(proj.parsedMidi.duration)}
                          </span>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="font-mono tabular-nums text-zinc-500">
                            {proj.parsedMidi.bpm} BPM
                          </span>
                          {hasTeaching && (
                            <>
                              <span aria-hidden="true" className="text-zinc-600">·</span>
                              <span className="text-sky-400">{L('乐谱组件', 'Score')}</span>
                            </>
                          )}
                          {hasAudio && (
                            <>
                              <span aria-hidden="true" className="text-zinc-600">·</span>
                              <span className="text-emerald-400">{L('原声', 'Audio')}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="hidden md:inline text-zinc-600">·</span>
                          <span className="hidden md:inline font-mono tabular-nums text-zinc-500">
                            {formatDateShort(proj.updatedAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {!selectMode && (
                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenProject(proj);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors whitespace-nowrap"
                        >
                          {L('打开工作室', 'Open Studio')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenProjectInPractice(proj);
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors whitespace-nowrap"
                        >
                          {L('去练琴', 'Practice')}
                        </button>
                        <button
                          type="button"
                          onClick={() => onTogglePinProject(proj.id)}
                          className={`p-1.5 rounded-lg transition-colors ${
                            proj.pinned
                              ? 'text-[#F2B705] bg-[#F2B705]/12 hover:bg-[#F2B705]/20'
                              : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                          }`}
                          title={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶到首页最前', 'Pin to top')}
                          aria-label={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin')}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        {onDuplicateProject && (
                          <button
                            type="button"
                            onClick={() => void onDuplicateProject(proj)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                            title={L('复制工程副本', 'Duplicate project')}
                            aria-label={L(`复制作品 ${proj.name}`, `Duplicate ${proj.name}`)}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBackupBusy}
                          onClick={() => void handleExportSingleProject(proj)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-[#F2B705] hover:bg-white/[0.06] disabled:opacity-40 transition-colors"
                          title={L('导出单工程包 (.chordvis.json)', 'Export portable project package (.chordvis.json)')}
                          aria-label={L(`导出工程包 ${proj.name}`, `Export package ${proj.name}`)}
                        >
                          <Package className="w-3.5 h-3.5" />
                        </button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteProject(proj.id);
                                setConfirmSingleDeleteId(null);
                              }}
                              className="px-2 py-1.5 rounded-lg text-xs font-medium bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
                            >
                              {L('确认', 'Confirm')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmSingleDeleteId(null)}
                              className="px-1.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white whitespace-nowrap"
                            >
                              {L('取消', 'Cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmSingleDeleteId(proj.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] transition-colors"
                            aria-label={L(`删除作品 ${proj.name}`, `Delete ${proj.name}`)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleProjects.map((proj) => {
                const preset = getPresetById(proj.presetId);
                const layoutLabel =
                  getLayoutName(proj.config.layoutMode, locale) || getPresetDisplayName(preset, locale);
                const isSelected = selectedIds.has(proj.id);
                const isConfirming = confirmSingleDeleteId === proj.id;

                return (
                  <article
                    key={proj.id}
                    onClick={selectMode ? () => toggleSelectId(proj.id) : undefined}
                    className={`rounded-xl bg-[#0E1017] border transition-colors overflow-hidden flex flex-col justify-between ${
                      selectMode ? 'cursor-pointer' : ''
                    } ${
                      isSelected
                        ? 'border-[#F2B705]/60 bg-[#F2B705]/[0.05]'
                        : 'border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    {proj.thumbnailDataUrl ? (
                      <div className="relative aspect-[16/9] w-full bg-[#05060A] border-b border-white/[0.06] overflow-hidden">
                        <img
                          src={proj.thumbnailDataUrl}
                          alt={proj.name}
                          className="w-full h-full object-cover"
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
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {selectMode && (
                              <span className="shrink-0 text-zinc-400">
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-[#F2B705]" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </span>
                            )}
                            <h3 className="text-sm font-semibold text-white truncate">{proj.name}</h3>
                          </div>
                          <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                            {formatClock(proj.parsedMidi.duration)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                          <span className="text-[#F2B705]/90 font-medium">{layoutLabel}</span>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="truncate max-w-[135px]">{proj.midiFileName}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-x-2 text-[11px] font-mono text-zinc-500 tabular-nums">
                          <span>{proj.parsedMidi.bpm} BPM</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateShort(proj.updatedAt)}</span>
                        </div>
                      </div>

                      {!selectMode && (
                        <div className="flex items-center gap-1.5 pt-2.5 border-t border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProject(proj);
                            }}
                            className="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] transition-colors whitespace-nowrap"
                          >
                            {L('打开工作室', 'Open Studio')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProjectInPractice(proj);
                            }}
                            className="py-1.5 px-2.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white border border-white/[0.08] hover:bg-white/[0.05] transition-colors whitespace-nowrap"
                          >
                            {L('练琴', 'Practice')}
                          </button>
                          <button
                            type="button"
                            onClick={() => onTogglePinProject(proj.id)}
                            className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                              proj.pinned
                                ? 'text-[#F2B705] bg-[#F2B705]/12'
                                : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                            }`}
                            title={proj.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin')}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          {onDuplicateProject && (
                            <button
                              type="button"
                              onClick={() => void onDuplicateProject(proj)}
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors shrink-0"
                              title={L('复制副本', 'Duplicate')}
                              aria-label={L(`复制作品 ${proj.name}`, `Duplicate ${proj.name}`)}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBackupBusy}
                            onClick={() => void handleExportSingleProject(proj)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-[#F2B705] hover:bg-white/[0.05] disabled:opacity-40 transition-colors shrink-0"
                            title={L('导出单工程包 (.chordvis.json)', 'Export portable project package (.chordvis.json)')}
                            aria-label={L(`导出工程包 ${proj.name}`, `Export package ${proj.name}`)}
                          >
                            <Package className="w-3.5 h-3.5" />
                          </button>
                          {isConfirming ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteProject(proj.id);
                                setConfirmSingleDeleteId(null);
                              }}
                              className="px-2 py-1.5 rounded-lg text-xs font-medium bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
                            >
                              {L('确认', 'Confirm')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmSingleDeleteId(proj.id)}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.05] transition-colors shrink-0"
                              aria-label={L(`删除作品 ${proj.name}`, `Delete ${proj.name}`)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Batch Delete Footer Bar */}
        {selectMode && (
          <div className="px-5 sm:px-6 py-3 border-t border-white/[0.08] bg-[#090B11] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-zinc-300 tabular-nums">
              {L(`已选中 ${selectedIds.size} 个本地作品`, `${selectedIds.size} project(s) selected`)}
            </span>

            <div className="flex items-center gap-2">
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setConfirmBatchDelete(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  {L('清空选择', 'Clear Selection')}
                </button>
              )}

              {confirmBatchDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={handleConfirmBatchDelete}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {isDeleting
                      ? L('正在删除...', 'Deleting...')
                      : L(`确认永久删除 (${selectedIds.size})`, `Confirm Delete (${selectedIds.size})`)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBatchDelete(false)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white transition-colors"
                  >
                    {L('取消', 'Cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmBatchDelete(true)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{L('批量删除所选', 'Delete Selected')}</span>
                </button>
              )}
            </div>
          </div>
        )}
        {/* Storage Usage & Full Library Backup Footer */}
        {!selectMode && (
          <div className="px-5 sm:px-6 py-3 border-t border-white/[0.08] bg-[#090B11] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 text-xs text-zinc-400 min-w-0">
              <HardDrive className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              {storageInfo ? (
                <span className="font-mono text-[11px] truncate">
                  {L('本地占用：', 'Local storage: ')}
                  {(storageInfo.usageBytes / (1024 * 1024)).toFixed(1)} MB
                  {storageInfo.quotaBytes > 0
                    ? ` / ${(storageInfo.quotaBytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
                    : ''}
                </span>
              ) : (
                <span className="text-[11px]">{L('纯本地 IndexedDB 存储', '100% Local IndexedDB')}</span>
              )}
              {backupNotice && (
                <span
                  className={`text-[11px] truncate ${
                    backupNotice.tone === 'err' ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  · {L(backupNotice.cn, backupNotice.en)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                type="button"
                disabled={isBackupBusy}
                onClick={() => void handleExportBackup()}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-200 border border-white/[0.1] hover:border-white/25 hover:bg-white/[0.05] disabled:opacity-50 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                title={L('将全部作品、预设与练琴记录打包为单个 JSON 备份文件', 'Export all projects, custom presets & practice history to a single JSON backup')}
              >
                <Download className="w-3.5 h-3.5 text-[#F2B705]" />
                {L('整库备份', 'Backup Library')}
              </button>
              <button
                type="button"
                disabled={isBackupBusy}
                onClick={() => backupInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-200 border border-white/[0.1] hover:border-white/25 hover:bg-white/[0.05] disabled:opacity-50 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                title={L('支持导入单个 .chordvis.json 工程包或恢复整库备份 JSON', 'Import a single .chordvis.json project package or restore a full library backup')}
              >
                <Upload className="w-3.5 h-3.5 text-zinc-400" />
                {L('导入工程包 / 恢复备份', 'Import Package / Restore')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
