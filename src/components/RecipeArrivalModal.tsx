import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Check, Sparkles, Wand2, X } from 'lucide-react';
import { DEMO_MIDI_TRACKS } from '../lib/demoMidis';
import { useI18n } from '../lib/i18n';
import { parseMidiFile } from '../lib/midiParser';
import { getDemoTrackDisplay } from '../lib/presetI18n';
import { buildPresetStyleLabel } from '../lib/presets';
import { SavedProject, VisualizerConfig } from '../types/visualizer';
import { PresetCardPreview } from './PresetCardPreview';

interface RecipeArrivalModalProps {
  recipe: { name: string; config: VisualizerConfig };
  activeProject: SavedProject | null;
  onDismiss: () => void;
  onApplyToCurrent: () => Promise<void>;
  onCreateNewWithDemo: (demoId: string) => Promise<void>;
  onSavePresetOnly: () => Promise<void>;
}

export const RecipeArrivalModal: React.FC<RecipeArrivalModalProps> = ({
  recipe,
  activeProject,
  onDismiss,
  onApplyToCurrent,
  onCreateNewWithDemo,
  onSavePresetOnly,
}) => {
  const { locale, L } = useI18n();
  const [selectedDemoId, setSelectedDemoId] = useState<string>(DEMO_MIDI_TRACKS[0].id);
  const [busyAction, setBusyAction] = useState<'apply' | 'new' | 'save' | null>(null);

  const previewMidi = useMemo(() => {
    const track =
      DEMO_MIDI_TRACKS.find((d) => d.id === selectedDemoId) ?? DEMO_MIDI_TRACKS[0];
    return parseMidiFile(track.getBytes(), track.title);
  }, [selectedDemoId]);

  const styleSummary = useMemo(
    () => buildPresetStyleLabel(recipe.config),
    [recipe.config]
  );

  const swatches = [
    { label: L('背景', 'BG'), color: recipe.config.backgroundColor },
    { label: L('右手', 'RH'), color: recipe.config.primaryColor },
    { label: L('左手', 'LH'), color: recipe.config.secondaryColor },
    { label: L('光晕', 'Glow'), color: recipe.config.glowColor },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-label={L('收到分享的视觉预设配方', 'Shared Visual Preset Recipe')}
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#F2B705]/35 bg-[#10121B] shadow-[0_28px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#F2B705] flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />
              {L('收到分享的视觉预设配方', 'Shared Visual Preset Recipe')}
            </div>
            <h2 className="text-base font-bold text-white truncate mt-0.5">
              {recipe.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
            aria-label={L('关闭', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Visual Preview Stage */}
        <div className="p-5 space-y-4">
          <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden border border-white/[0.1] bg-[#08090D]">
            <PresetCardPreview
              cacheKey={`shared-recipe-${recipe.name}-${selectedDemoId}`}
              parsedMidi={previewMidi}
              config={recipe.config}
              currentTime={2.4}
              isPlaying={true}
              loopPreview={true}
              previewStartTime={1.5}
              previewDuration={8}
              maxDpr={1.5}
              fpsLimit={30}
              className="w-full h-full"
            />
            <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-md border border-white/[0.12] text-[10px] font-medium text-zinc-200">
              {styleSummary}
            </div>
          </div>

          {/* Swatches + Demo Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {swatches.map((s) => (
                <div
                  key={s.label}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#08090D] border border-white/[0.08]"
                >
                  <span
                    className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="text-[10px] text-zinc-400">{s.label}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-400">{L('试看曲目', 'Preview Track')}</span>
              <select
                value={selectedDemoId}
                onChange={(e) => setSelectedDemoId(e.target.value)}
                className="bg-[#08090D] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-[#F2B705]"
              >
                {DEMO_MIDI_TRACKS.map((d) => {
                  const disp = getDemoTrackDisplay(d, locale);
                  return (
                    <option key={d.id} value={d.id}>
                      {disp.title}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* 3 Clear Action Options */}
          <div className="space-y-2 pt-1">
            {activeProject && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('apply');
                  try {
                    await onApplyToCurrent();
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-[#F2B705] hover:bg-[#F5C536] text-[#08090D] text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <Wand2 className="w-4 h-4" />
                {L(
                  `直接套用到当前作品「${activeProject.name}」`,
                  `Apply to Current Project "${activeProject.name}"`
                )}
              </button>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('new');
                  try {
                    await onCreateNewWithDemo(selectedDemoId);
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className={`py-2.5 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                  activeProject
                    ? 'bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-white'
                    : 'bg-[#F2B705] hover:bg-[#F5C536] text-[#08090D] font-bold'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {L('用此曲新建可视化作品', 'New Project with Track')}
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={async () => {
                  setBusyAction('save');
                  try {
                    await onSavePresetOnly();
                  } finally {
                    setBusyAction(null);
                  }
                }}
                className="py-2.5 px-3.5 rounded-xl bg-[#08090D] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[#F2B705]" />
                {L('仅保存到我的预设库', 'Save to My Presets Only')}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1">
            <span className="inline-flex items-center gap-1">
              <Check className="w-3 h-3 text-emerald-400" />
              {L('所有操作均在本地浏览器完成，无需登录', '100% local in browser — no account needed')}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              className="text-zinc-400 hover:text-white transition-colors"
            >
              {L('暂不导入', 'Dismiss')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
