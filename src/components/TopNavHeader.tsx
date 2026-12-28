import React from 'react';
import { ArrowUpRight, FolderOpen, Upload } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { buildAppHref, UNMIXER_URL } from '../lib/seoData';
import { AppView, SavedProject } from '../types/visualizer';
import { GITHUB_REPO_URL, GitHubIcon } from './GitHubIcon';
import { LanguageToggle } from './LanguageToggle';
import { PWAInstallButton } from './PwaControls';

interface TopNavHeaderProps {
  currentView: Exclude<AppView, 'editor'>;
  projectCount: number;
  activeProject?: SavedProject | null;
  onNavigate: (view: AppView, options?: { scrollToProjects?: boolean }) => void;
  onOpenUploadModal?: () => void;
  onReturnToProject?: (project: SavedProject) => void;
  rightSlot?: React.ReactNode;
}

export const TopNavHeader: React.FC<TopNavHeaderProps> = ({
  currentView,
  projectCount,
  activeProject,
  onNavigate,
  onOpenUploadModal,
  onReturnToProject,
  rightSlot,
}) => {
  const { locale, L } = useI18n();

  const navItems: { id: Exclude<AppView, 'editor'>; label: string; href: string }[] = [
    { id: 'gallery', label: L('概览画廊', 'Overview'), href: buildAppHref({ view: 'gallery', locale }) },
    { id: 'preset-gallery', label: L('预设画廊', 'Presets'), href: buildAppHref({ view: 'preset-gallery', locale }) },
    { id: 'live-play', label: L('实时弹奏', 'Live Play'), href: buildAppHref({ view: 'live-play', locale }) },
    { id: 'practice', label: L('练习与学习', 'Practice'), href: buildAppHref({ view: 'practice', locale }) },
  ];

  const projectsHref = buildAppHref({ view: 'gallery', locale, scrollToProjects: true });

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    view: Exclude<AppView, 'editor'>,
    options?: { scrollToProjects?: boolean }
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(view, options);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#08090D]/90 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Zone 1: Brand Wordmark */}
        <a
          href={buildAppHref({ view: 'gallery', locale })}
          onClick={(e) => handleLinkClick(e, 'gallery')}
          className="flex items-center gap-2.5 text-left group shrink-0 whitespace-nowrap"
          aria-label={L('Chordvis 首页', 'Chordvis Home')}
        >
          <img
            src="/favicon.svg"
            alt=""
            className="w-7 h-7 rounded-md shrink-0"
          />
          <span className="font-display text-base sm:text-lg font-semibold tracking-tight text-white group-hover:text-[#F2B705] transition-colors">
            Chordvis
          </span>
        </a>

        {/* Zone 2: Desktop Navigation Links (real crawlable anchor links + instant SPA transitions) */}
        <nav
          aria-label={L('主导航', 'Main navigation')}
          className="hidden md:flex items-center gap-1 lg:gap-1.5 text-xs sm:text-sm min-w-0"
        >
          {navItems.map((item) => {
            const active = currentView === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={(e) => handleLinkClick(e, item.id)}
                aria-current={active ? 'page' : undefined}
                className={`px-2.5 lg:px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#F2B705]/12 text-[#F2B705]'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {item.label}
              </a>
            );
          })}

          <a
            href={projectsHref}
            onClick={(e) => handleLinkClick(e, 'gallery', { scrollToProjects: true })}
            className="px-2.5 lg:px-3 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title={L('跳转到我的本地作品库', 'Jump to My Local Projects')}
          >
            <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
            <span className="tabular-nums">
              {L(`本地作品 (${projectCount})`, `Projects (${projectCount})`)}
            </span>
          </a>

          <span className="h-3.5 w-px bg-white/[0.1] mx-0.5 shrink-0" aria-hidden="true" />

          <a
            href={UNMIXER_URL}
            target="_blank"
            className="px-2.5 lg:px-3 py-1.5 rounded-lg text-zinc-300 hover:text-[#F2B705] hover:bg-white/[0.04] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            title={L('Chordvis 人声与伴奏分离工具 (Unmixer)', 'Chordvis Vocal & Stem Remover (Unmixer)')}
          >
            <span>{L('人声分离', 'Vocal Remover')}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
          </a>
        </nav>

        {/* Zone 3: Language Switcher + Primary CTA + Optional Contextual Resume */}
        <div className="flex items-center gap-2 shrink-0">
          {activeProject && onReturnToProject && (
            <button
              type="button"
              onClick={() => onReturnToProject(activeProject)}
              className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-[#F2B705] hover:bg-white/[0.04] transition-colors whitespace-nowrap max-w-[170px]"
              title={L(`继续编辑「${activeProject.name}」`, `Resume editing "${activeProject.name}"`)}
            >
              <span className="truncate">
                {L(`回到：${activeProject.name}`, `Resume: ${activeProject.name}`)}
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}

          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="w-8 h-8 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20 hover:bg-white/[0.06] flex items-center justify-center transition-colors shrink-0"
            title={L('访问 GitHub 开源仓库', 'View source on GitHub')}
            aria-label={L('访问 Chordvis GitHub 开源仓库', 'Open Chordvis GitHub repository')}
          >
            <GitHubIcon className="w-4 h-4" />
          </a>

          <PWAInstallButton />

          <LanguageToggle compact />

          {rightSlot ? (
            rightSlot
          ) : onOpenUploadModal ? (
            <button
              type="button"
              onClick={onOpenUploadModal}
              title={L(
                '导入 MIDI / MusicXML / MXL / MuseScore / Guitar Pro / ABC 乐谱',
                'Import MIDI, MusicXML, MXL, MuseScore, Guitar Pro, or ABC score'
              )}
              className="px-3.5 py-1.5 rounded-lg bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{L('导入乐谱', 'Import Score')}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Compact Mobile Sub-Nav Strip (< md) */}
      <nav
        aria-label={L('移动端主导航', 'Mobile navigation')}
        className="md:hidden border-t border-white/[0.06] px-3 py-1.5 flex items-center gap-1 overflow-x-auto studio-scroll text-xs"
      >
        {navItems.map((item) => {
          const active = currentView === item.id;
          return (
            <a
              key={item.id}
              href={item.href}
              onClick={(e) => handleLinkClick(e, item.id)}
              aria-current={active ? 'page' : undefined}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#F2B705]/15 text-[#F2B705]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {item.label}
            </a>
          );
        })}
        <a
          href={projectsHref}
          onClick={(e) => handleLinkClick(e, 'gallery', { scrollToProjects: true })}
          className="px-2.5 py-1 rounded-md text-zinc-400 hover:text-white font-medium whitespace-nowrap shrink-0 tabular-nums"
        >
          {L(`作品 (${projectCount})`, `Projects (${projectCount})`)}
        </a>
        <a
          href={UNMIXER_URL}
          target="_blank"
          className="px-2.5 py-1 rounded-md text-zinc-300 hover:text-[#F2B705] font-medium inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
        >
          <span>{L('人声分离', 'Vocal Remover')}</span>
          <ArrowUpRight className="w-3 h-3 text-zinc-500" />
        </a>
        {activeProject && onReturnToProject && (
          <button
            type="button"
            onClick={() => onReturnToProject(activeProject)}
            className="px-2.5 py-1 rounded-md text-amber-300/90 hover:text-[#F2B705] font-medium whitespace-nowrap shrink-0"
          >
            {L('回到工作室', 'Back to Studio')}
          </button>
        )}
      </nav>
    </header>
  );
};
