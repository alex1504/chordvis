import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { GalleryView } from './components/GalleryView';
import { OfflineIndicator } from './components/PwaControls';
import { StudioLoadingScreen } from './components/StudioLoadingScreen';
import { DEMO_MIDI_TRACKS } from './lib/demoMidis';
import { useI18n } from './lib/i18n';
import { parseMidiFile } from './lib/midiParser';
import { parseMusicFile, stripMusicFileExtension } from './lib/scoreFileParser';
import {
  SharedPresetRecipe,
  clearRecipeParamFromUrl,
  parseSharedPresetRecipeFromUrl,
} from './lib/presetShare';
import { buildPresetStyleLabel, getPresetById, VISUALIZER_PRESETS } from './lib/presets';
import { syncRouteSeo } from './lib/seo';
import { buildAppHref, parseAppLocation } from './lib/seoData';
import {
  deleteCustomPreset,
  deleteProject,
  getAllCustomPresets,
  getAllProjects,
  loadProjectAudioBytes,
  saveCustomPreset,
  saveProject,
} from './lib/storage';
import { AppView, SavedProject, VisualizerPreset } from './types/visualizer';

const StudioEditorView = lazy(() => import('./components/StudioEditorView'));
const LivePlayView = lazy(() => import('./components/LivePlayView'));
const PracticeLearnView = lazy(() => import('./components/PracticeLearnView'));
const PresetGalleryView = lazy(() => import('./components/PresetGalleryView'));
const CreateProjectModal = lazy(() =>
  import('./components/CreateProjectModal').then((m) => ({ default: m.CreateProjectModal }))
);
const RecipeArrivalModal = lazy(() =>
  import('./components/RecipeArrivalModal').then((m) => ({ default: m.RecipeArrivalModal }))
);

const LAST_PROJECT_STORAGE_KEY = 'chordvis_last_project_id_v1';

declare global {
  interface Window {
    _hmt?: Array<unknown[]>;
  }
}

export default function App() {
  const { locale, setLocale, L } = useI18n();
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [customPresets, setCustomPresets] = useState<VisualizerPreset[]>([]);
  const [currentView, setCurrentView] = useState<AppView>(
    () => parseAppLocation(window.location.pathname, window.location.hash).view
  );
  const [fromView, setFromView] = useState<Exclude<AppView, 'editor'>>('gallery');
  const [activeProject, setActiveProject] = useState<SavedProject | null>(null);
  const [pendingScrollToProjects, setPendingScrollToProjects] = useState<boolean>(() =>
    Boolean(parseAppLocation(window.location.pathname, window.location.hash).scrollToProjects)
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const [sharedRecipe, setSharedRecipe] = useState<SharedPresetRecipe | null>(() =>
    parseSharedPresetRecipeFromUrl()
  );

  const lastTrackedPathRef = useRef<string | null>(null);

  useEffect(() => {
    syncRouteSeo({
      view: currentView,
      locale,
      projectName: currentView === 'editor' ? activeProject?.name : undefined,
    });
  }, [currentView, locale, activeProject?.name]);

  const [createModalState, setCreateModalState] = useState<{
    isOpen: boolean;
    presetId: string;
    demoId: string;
    sourceMode: 'upload' | 'builtin';
  }>({
    isOpen: false,
    presetId: VISUALIZER_PRESETS[0].id,
    demoId: DEMO_MIDI_TRACKS[0].id,
    sourceMode: 'builtin',
  });

  const syncBrowserUrl = useCallback(
    (
      view: AppView,
      options?: {
        projectId?: string;
        scrollToProjects?: boolean;
        replace?: boolean;
        targetLocale?: 'cn' | 'en';
        preserveSearch?: boolean;
      }
    ) => {
      const baseHref = buildAppHref({
        view,
        locale: options?.targetLocale ?? locale,
        projectId: options?.projectId,
        scrollToProjects: options?.scrollToProjects,
      });
      const search = options?.preserveSearch ? window.location.search : '';
      const hashIdx = baseHref.indexOf('#');
      const nextUrl =
        search && hashIdx >= 0
          ? `${baseHref.slice(0, hashIdx)}${search}${baseHref.slice(hashIdx)}`
          : `${baseHref}${search}`;
      const currentFull = `${window.location.pathname}${options?.preserveSearch ? window.location.search : ''}${window.location.hash}`;
      if (currentFull !== nextUrl) {
        if (options?.replace) {
          window.history.replaceState(null, '', nextUrl);
        } else {
          window.history.pushState(null, '', nextUrl);
        }
      }
    },
    [locale]
  );

  const syncBrowserUrlRef = useRef(syncBrowserUrl);
  syncBrowserUrlRef.current = syncBrowserUrl;

  // Align URL language prefix (/en/... <-> /zh/...) whenever user switches language on a localized path
  useEffect(() => {
    const parsed = parseAppLocation(window.location.pathname, window.location.hash);
    if (parsed.pathLocale && parsed.pathLocale !== locale) {
      syncBrowserUrl(currentView, {
        projectId: currentView === 'editor' ? activeProject?.id : undefined,
        scrollToProjects: parsed.scrollToProjects,
        replace: true,
        targetLocale: locale,
        preserveSearch: true,
      });
    }
  }, [locale, currentView, activeProject?.id, syncBrowserUrl]);

  // Report SPA route changes to Baidu Tongji (skip initial page load since hm.js tracks it automatically)
  useEffect(() => {
    const pageUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (lastTrackedPathRef.current === null) {
      lastTrackedPathRef.current = pageUrl;
      return;
    }
    if (lastTrackedPathRef.current !== pageUrl) {
      lastTrackedPathRef.current = pageUrl;
      window._hmt = window._hmt || [];
      window._hmt.push(['_trackPageview', pageUrl]);
    }
  }, [currentView, locale, activeProject?.id]);

  // Load initial IndexedDB data & reconcile initial path/hash route strictly once on mount
  useEffect(() => {
    let mounted = true;
    Promise.all([getAllProjects(), getAllCustomPresets()])
      .then(([projectList, presetList]) => {
        if (!mounted) return;
        setProjects(projectList);
        setCustomPresets(presetList);

        const initialRoute = parseAppLocation(window.location.pathname, window.location.hash);
        const storedLastId = (() => {
          try {
            return localStorage.getItem(LAST_PROJECT_STORAGE_KEY);
          } catch {
            return null;
          }
        })();

        if (initialRoute.view === 'editor' && initialRoute.projectId) {
          const matched = projectList.find((p) => p.id === initialRoute.projectId);
          if (matched) {
            setActiveProject(matched);
            setCurrentView('editor');
          } else {
            // Stale or deleted project ID -> gracefully return to gallery
            setCurrentView('gallery');
            syncBrowserUrlRef.current('gallery', { replace: true });
          }
        } else {
          setCurrentView(initialRoute.view);
          if (storedLastId) {
            const remembered = projectList.find((p) => p.id === storedLastId) ?? null;
            setActiveProject(remembered);
          }
        }
        setIsLoaded(true);
      })
      .catch(() => {
        if (mounted) setIsLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Listen for browser Back/Forward path & hash navigation
  useEffect(() => {
    const handleRouteChange = () => {
      const route = parseAppLocation(window.location.pathname, window.location.hash);
      if (route.pathLocale && route.pathLocale !== locale) {
        setLocale(route.pathLocale);
      }
      if (route.view === 'editor' && route.projectId) {
        const found = projects.find((p) => p.id === route.projectId);
        if (found) {
          setActiveProject(found);
          setCurrentView('editor');
        } else {
          setCurrentView('gallery');
        }
      } else {
        setCurrentView(route.view);
        if (route.scrollToProjects) {
          setPendingScrollToProjects(true);
        }
      }
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, [projects, locale, setLocale]);

  // Scroll to #my-projects whenever Gallery becomes active with pendingScrollToProjects
  useEffect(() => {
    if (!isLoaded || currentView !== 'gallery' || !pendingScrollToProjects) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById('my-projects');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setPendingScrollToProjects(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isLoaded, currentView, pendingScrollToProjects]);

  const rememberProject = (projectId: string | null) => {
    try {
      if (projectId) {
        localStorage.setItem(LAST_PROJECT_STORAGE_KEY, projectId);
      } else {
        localStorage.removeItem(LAST_PROJECT_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  };

  const handleOpenCreateModal = (
    presetId: string,
    demoId: string,
    sourceMode: 'upload' | 'builtin' = 'builtin'
  ) => {
    setCreateModalState({
      isOpen: true,
      presetId,
      demoId,
      sourceMode,
    });
  };

  const handleOpenUploadModal = () => {
    handleOpenCreateModal(VISUALIZER_PRESETS[0].id, DEMO_MIDI_TRACKS[0].id, 'upload');
  };

  const handleOpenProjectInEditor = (
    proj: SavedProject,
    originView?: Exclude<AppView, 'editor'>
  ) => {
    if (originView) {
      setFromView(originView);
    } else if (currentView !== 'editor') {
      setFromView(currentView);
    }
    setActiveProject(proj);
    rememberProject(proj.id);
    setCurrentView('editor');
    syncBrowserUrl('editor', { projectId: proj.id });
  };

  const handleCreateProject = async (project: SavedProject) => {
    await saveProject(project);
    setProjects((prev) => [project, ...prev.filter((p) => p.id !== project.id)]);
    setCreateModalState((prev) => ({ ...prev, isOpen: false }));
    handleOpenProjectInEditor(project, currentView === 'editor' ? fromView : currentView);
  };

  const handleUpdateProject = async (updated: SavedProject) => {
    await saveProject(updated);
    setActiveProject(updated);
    rememberProject(updated.id);
    setProjects((prev) => {
      const rest = prev.filter((p) => p.id !== updated.id);
      return [updated, ...rest];
    });
  };

  const handleTogglePinProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    const updated: SavedProject = {
      ...target,
      pinned: !target.pinned,
    };
    await saveProject(updated);
    if (activeProject?.id === projectId) {
      setActiveProject(updated);
    }
    setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)));
  };

  const handleDuplicateProject = async (source: SavedProject) => {
    const now = Date.now();
    let customAudioBytes = source.customAudioBytes;
    if (source.hasCustomAudio && !customAudioBytes) {
      customAudioBytes = await loadProjectAudioBytes(source.id);
    }
    const copySuffix = L('副本', 'Copy');
    const duplicate: SavedProject = {
      ...source,
      id: `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${source.name} (${copySuffix})`,
      pinned: false,
      config: structuredClone(source.config),
      customAudioBytes,
      hasCustomAudio: Boolean(customAudioBytes && customAudioBytes.byteLength > 0),
      createdAt: now,
      updatedAt: now,
    };
    await saveProject(duplicate);
    const lightweightCopy: SavedProject = duplicate.customAudioBytes
      ? { ...duplicate, customAudioBytes: undefined }
      : duplicate;
    setProjects((prev) => [lightweightCopy, ...prev]);
  };

  const handleQuickDropMidi = async (file: File, presetId: string) => {
    const { parsedMidi, midiBytes } = await parseMusicFile(file);
    const preset = getPresetById(presetId, customPresets);
    const cleanName = stripMusicFileExtension(file.name) || parsedMidi.name || L('未命名乐谱', 'Untitled Score');
    const now = Date.now();
    const project: SavedProject = {
      id: `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      midiFileName: file.name,
      midiSourceType: 'upload',
      midiBytes,
      parsedMidi,
      presetId: preset.id,
      config: structuredClone(preset.config),
      createdAt: now,
      updatedAt: now,
    };
    await handleCreateProject(project);
  };

  const handleQuickStartDemo = async (presetId: string, demoId: string) => {
    const demo = DEMO_MIDI_TRACKS.find((d) => d.id === demoId) ?? DEMO_MIDI_TRACKS[0];
    const bytes = demo.getBytes();
    const parsedMidi = parseMidiFile(bytes, demo.title);
    const preset = getPresetById(presetId, customPresets);
    const now = Date.now();
    const project: SavedProject = {
      id: `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: demo.title,
      midiFileName: `${demo.id}.mid`,
      midiSourceType: 'builtin',
      builtinMidiId: demo.id,
      midiBytes: bytes,
      parsedMidi,
      presetId: preset.id,
      config: structuredClone(preset.config),
      createdAt: now,
      updatedAt: now,
    };
    await handleCreateProject(project);
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProject?.id === projectId) {
      setActiveProject(null);
      rememberProject(null);
      if (currentView === 'editor') {
        setCurrentView('gallery');
        syncBrowserUrl('gallery');
      }
    }
  };

  const handleBatchDeleteProjects = async (projectIds: string[]) => {
    if (projectIds.length === 0) return;
    const idSet = new Set(projectIds);
    await Promise.all(projectIds.map((id) => deleteProject(id)));
    setProjects((prev) => prev.filter((p) => !idSet.has(p.id)));
    if (activeProject && idSet.has(activeProject.id)) {
      setActiveProject(null);
      rememberProject(null);
      if (currentView === 'editor') {
        setCurrentView('gallery');
        syncBrowserUrl('gallery');
      }
    }
  };

  const handleSaveCustomPreset = async (preset: VisualizerPreset) => {
    await saveCustomPreset(preset);
    setCustomPresets((prev) => [preset, ...prev.filter((p) => p.id !== preset.id)]);
  };

  const handleDeleteCustomPreset = async (presetId: string) => {
    await deleteCustomPreset(presetId);
    setCustomPresets((prev) => prev.filter((p) => p.id !== presetId));
  };

  const handleLibraryRestored = async () => {
    const [reloadedProjects, reloadedPresets] = await Promise.all([
      getAllProjects(),
      getAllCustomPresets(),
    ]);
    setProjects(reloadedProjects);
    setCustomPresets(reloadedPresets);
  };

  const saveSharedRecipeAsPreset = async (): Promise<VisualizerPreset | null> => {
    if (!sharedRecipe) return null;
    const now = Date.now();
    const savedPreset: VisualizerPreset = {
      id: `shared_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: sharedRecipe.name,
      subtitle: 'Shared Recipe',
      description: L(
        '通过分享链接导入的本地视觉配方预设。',
        'Visual preset recipe imported via shareable link.'
      ),
      styleLabel: buildPresetStyleLabel(sharedRecipe.config),
      config: structuredClone(sharedRecipe.config),
      isCustom: true,
      createdAt: now,
      updatedAt: now,
    };
    await handleSaveCustomPreset(savedPreset);
    clearRecipeParamFromUrl();
    setSharedRecipe(null);
    return savedPreset;
  };

  const handleApplySharedRecipeToCurrent = async () => {
    const savedPreset = await saveSharedRecipeAsPreset();
    if (!savedPreset || !activeProject) return;
    const updated: SavedProject = {
      ...activeProject,
      presetId: savedPreset.id,
      config: {
        ...structuredClone(savedPreset.config),
        hiddenTracks: activeProject.config.hiddenTracks,
        trackHandOverrides: activeProject.config.trackHandOverrides,
        handSplitMidi: activeProject.config.handSplitMidi,
      },
      updatedAt: Date.now(),
    };
    await handleUpdateProject(updated);
    handleOpenProjectInEditor(updated, currentView === 'editor' ? fromView : currentView);
  };

  const handleCreateProjectWithSharedRecipe = async (demoId: string) => {
    const savedPreset = await saveSharedRecipeAsPreset();
    if (!savedPreset) return;
    const now = Date.now();
    const demo = DEMO_MIDI_TRACKS.find((d) => d.id === demoId) ?? DEMO_MIDI_TRACKS[0];
    const bytes = demo.getBytes();
    const parsedMidi = parseMidiFile(bytes, demo.title);
    const proj: SavedProject = {
      id: `proj-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${savedPreset.name} · ${demo.title}`,
      midiFileName: `${demo.id}.mid`,
      midiSourceType: 'builtin',
      builtinMidiId: demo.id,
      midiBytes: bytes,
      parsedMidi,
      presetId: savedPreset.id,
      config: structuredClone(savedPreset.config),
      createdAt: now,
      updatedAt: now,
    };
    await handleCreateProject(proj);
  };

  const handleSaveSharedRecipeOnly = async () => {
    await saveSharedRecipeAsPreset();
  };

  const handleNavigate = (
    view: AppView,
    options?: { scrollToProjects?: boolean }
  ) => {
    if (view === 'editor') return;
    setCurrentView(view);
    if (view === 'gallery' && options?.scrollToProjects) {
      setPendingScrollToProjects(true);
      syncBrowserUrl('gallery', { scrollToProjects: true });
    } else {
      syncBrowserUrl(view);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  if (!isLoaded) {
    return (
      <StudioLoadingScreen
        message={L('正在加载本地 MIDI 作品库...', 'Loading local MIDI library...')}
        subtitle={L('纯前端本地初始化 · 即将进入钢琴舞台', 'Initializing local studio · Preparing piano stage')}
      />
    );
  }

  const viewFallback = (
    <StudioLoadingScreen
      message={L('正在加载工作台模块...', 'Loading studio workspace...')}
      subtitle={L('准备粒子视觉引擎与音频模块', 'Preparing visual engine & audio modules')}
    />
  );

  return (
    <>
      <Suspense fallback={viewFallback}>
        {currentView === 'editor' && activeProject ? (
          <StudioEditorView
            project={activeProject}
            customPresets={customPresets}
            fromView={fromView}
            onUpdateProject={handleUpdateProject}
            onDuplicateProject={handleDuplicateProject}
            onSaveCustomPreset={handleSaveCustomPreset}
            onOpenInPractice={() => handleNavigate('practice')}
            onBack={() => handleNavigate(fromView)}
          />
        ) : currentView === 'live-play' ? (
          <LivePlayView
            projects={projects}
            customPresets={customPresets}
            projectCount={projects.length}
            activeProject={activeProject}
            onNavigate={handleNavigate}
            onReturnToProject={(proj) => handleOpenProjectInEditor(proj, 'live-play')}
            onSaveAsProject={handleCreateProject}
          />
        ) : currentView === 'preset-gallery' ? (
          <PresetGalleryView
            projectCount={projects.length}
            customPresets={customPresets}
            activeProject={activeProject}
            onNavigate={handleNavigate}
            onReturnToProject={(proj) => handleOpenProjectInEditor(proj, 'preset-gallery')}
            onOpenUploadModal={handleOpenUploadModal}
            onSelectPresetToCreate={(presetId, demoId) =>
              handleOpenCreateModal(presetId, demoId, 'builtin')
            }
            onQuickDropMidi={handleQuickDropMidi}
            onImportPreset={handleSaveCustomPreset}
            onDeleteCustomPreset={handleDeleteCustomPreset}
          />
        ) : currentView === 'practice' ? (
          <PracticeLearnView
            projects={projects}
            customPresets={customPresets}
            initialProject={activeProject}
            onNavigate={handleNavigate}
            onOpenUploadModal={handleOpenUploadModal}
            onUpdateProject={handleUpdateProject}
            onCreateProject={handleCreateProject}
            onOpenInEditor={(proj) => handleOpenProjectInEditor(proj, 'practice')}
          />
        ) : (
          <GalleryView
            projects={projects}
            activeProject={activeProject}
            onNavigate={handleNavigate}
            onOpenUploadModal={handleOpenUploadModal}
            onReturnToProject={(proj) => handleOpenProjectInEditor(proj, 'gallery')}
            onSelectPresetToCreate={(presetId, demoId) =>
              handleOpenCreateModal(presetId, demoId, 'builtin')
            }
            onQuickStartDemo={handleQuickStartDemo}
            onOpenProject={(proj) => handleOpenProjectInEditor(proj, 'gallery')}
            onOpenProjectInPractice={(proj) => {
              setActiveProject(proj);
              rememberProject(proj.id);
              handleNavigate('practice');
            }}
            onTogglePinProject={handleTogglePinProject}
            onDuplicateProject={handleDuplicateProject}
            onQuickDropMidi={handleQuickDropMidi}
            onDeleteProject={handleDeleteProject}
            onBatchDeleteProjects={handleBatchDeleteProjects}
            onLibraryRestored={handleLibraryRestored}
          />
        )}

        {createModalState.isOpen && (
          <CreateProjectModal
            isOpen={createModalState.isOpen}
            initialPresetId={createModalState.presetId}
            initialDemoId={createModalState.demoId}
            initialSourceMode={createModalState.sourceMode}
            customPresets={customPresets}
            onClose={() => setCreateModalState((prev) => ({ ...prev, isOpen: false }))}
            onCreateProject={handleCreateProject}
            onImportPreset={handleSaveCustomPreset}
          />
        )}
      </Suspense>

      {sharedRecipe && (
        <Suspense fallback={null}>
          <RecipeArrivalModal
            recipe={sharedRecipe}
            activeProject={activeProject}
            onDismiss={() => {
              clearRecipeParamFromUrl();
              setSharedRecipe(null);
            }}
            onApplyToCurrent={handleApplySharedRecipeToCurrent}
            onCreateNewWithDemo={handleCreateProjectWithSharedRecipe}
            onSavePresetOnly={handleSaveSharedRecipeOnly}
          />
        </Suspense>
      )}
      <OfflineIndicator />
    </>
  );
}
