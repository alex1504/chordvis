import React, { useEffect, useRef, useState } from 'react';
import { FileMusic, Music2, Upload, X, Check, FileUp } from 'lucide-react';
import { DEMO_MIDI_TRACKS } from '../lib/demoMidis';
import { useI18n } from '../lib/i18n';
import { parseMidiFile } from '../lib/midiParser';
import {
  parseMusicFile,
  stripMusicFileExtension,
  SUPPORTED_MUSIC_ACCEPT,
} from '../lib/scoreFileParser';
import {
  getDemoTrackDisplay,
  getFamilyDisplayName,
  getPresetDisplayName,
  getPresetStyleLabelLocalized,
  getPresetVariantDisplayName,
} from '../lib/presetI18n';
import {
  PRESET_FAMILIES,
  VISUALIZER_PRESETS,
  getPresetById,
  parseImportedPresetJson,
} from '../lib/presets';
import { ParsedMidi, SavedProject, VisualizerPreset } from '../types/visualizer';

interface CreateProjectModalProps {
  isOpen: boolean;
  initialPresetId: string;
  initialDemoId?: string;
  initialSourceMode?: 'upload' | 'builtin';
  customPresets: VisualizerPreset[];
  onClose: () => void;
  onCreateProject: (project: SavedProject) => Promise<void>;
  onImportPreset: (preset: VisualizerPreset) => Promise<void>;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  initialPresetId,
  initialDemoId,
  initialSourceMode = 'builtin',
  customPresets,
  onClose,
  onCreateProject,
  onImportPreset,
}) => {
  const { locale, L } = useI18n();
  const [selectedPresetId, setSelectedPresetId] = useState(initialPresetId);
  const [midiSourceType, setMidiSourceType] = useState<'builtin' | 'upload'>(initialSourceMode);
  const [selectedDemoId, setSelectedDemoId] = useState(
    initialDemoId || DEMO_MIDI_TRACKS[0].id
  );
  const [projectName, setProjectName] = useState('');
  const [hasCustomName, setHasCustomName] = useState(false);

  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedFormatLabel, setUploadedFormatLabel] = useState('');
  const [uploadedBytes, setUploadedBytes] = useState<Uint8Array | null>(null);
  const [uploadedParsed, setUploadedParsed] = useState<ParsedMidi | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [presetImportMsg, setPresetImportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState<string>('all');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const presetFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedPresetId(initialPresetId);
      const demoId = initialDemoId || DEMO_MIDI_TRACKS[0].id;
      setSelectedDemoId(demoId);
      const demo = DEMO_MIDI_TRACKS.find((d) => d.id === demoId) ?? DEMO_MIDI_TRACKS[0];
      const demoDisp = getDemoTrackDisplay(demo, locale);
      const preset = getPresetById(initialPresetId, customPresets);
      const presetName = getPresetDisplayName(preset, locale);
      setProjectName(
        initialSourceMode === 'upload'
          ? ''
          : `${demoDisp.title.split(' · ')[0]} · ${presetName}`
      );
      setHasCustomName(false);
      setMidiSourceType(initialSourceMode);
      setUploadedBytes(null);
      setUploadedParsed(null);
      setUploadedFileName('');
      setUploadedFormatLabel('');
      setUploadError(null);
      setPresetImportMsg(null);
      setSelectedFamilyFilter(preset.isCustom ? 'custom' : preset.familyId ?? 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPresetId, initialDemoId, initialSourceMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const allPresets = [...customPresets, ...VISUALIZER_PRESETS];
  const selectedPreset = getPresetById(selectedPresetId, customPresets);
  const selectedPresetDisplayName = getPresetDisplayName(selectedPreset, locale);
  const filteredPresets =
    selectedFamilyFilter === 'all'
      ? allPresets
      : selectedFamilyFilter === 'custom'
      ? customPresets
      : PRESET_FAMILIES.find((f) => f.id === selectedFamilyFilter)?.variants ?? allPresets;

  const handleSelectDemo = (demoId: string) => {
    setSelectedDemoId(demoId);
    if (!hasCustomName) {
      const demo = DEMO_MIDI_TRACKS.find((d) => d.id === demoId);
      if (demo) {
        const disp = getDemoTrackDisplay(demo, locale);
        setProjectName(`${disp.title.split(' · ')[0]} · ${selectedPresetDisplayName}`);
      }
    }
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    if (!hasCustomName) {
      const preset = getPresetById(presetId, customPresets);
      const pName = getPresetDisplayName(preset, locale);
      if (midiSourceType === 'builtin') {
        const demo = DEMO_MIDI_TRACKS.find((d) => d.id === selectedDemoId);
        if (demo) {
          const disp = getDemoTrackDisplay(demo, locale);
          setProjectName(`${disp.title.split(' · ')[0]} · ${pName}`);
        }
      } else if (uploadedFileName) {
        const base = uploadedFileName.replace(/\.(mid|midi)$/i, '');
        setProjectName(`${base} · ${pName}`);
      }
    }
  };

  const handleImportPresetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPresetImportMsg(null);
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.(chordvis|lumiere)-preset\.json$|\.json$/i, '');
      const imported = parseImportedPresetJson(text, baseName);
      await onImportPreset(imported);
      setSelectedPresetId(imported.id);
      if (!hasCustomName) {
        if (midiSourceType === 'builtin') {
          const demo = DEMO_MIDI_TRACKS.find((d) => d.id === selectedDemoId);
          if (demo) {
            const disp = getDemoTrackDisplay(demo, locale);
            setProjectName(`${disp.title.split(' · ')[0]} · ${imported.name}`);
          }
        } else if (uploadedFileName) {
          const base = stripMusicFileExtension(uploadedFileName);
          setProjectName(`${base} · ${imported.name}`);
        }
      }
      setPresetImportMsg({
        type: 'ok',
        text: L(
          `已导入预设「${imported.name}」并自动选中`,
          `Imported preset "${imported.name}" and selected it`
        ),
      });
    } catch (err) {
      setPresetImportMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : L('导入预设失败，请检查 JSON 文件格式', 'Failed to import preset. Please check the JSON format.'),
      });
    }
  };

  const processFile = async (file: File) => {
    setUploadError(null);
    try {
      const { parsedMidi, midiBytes, formatLabel } = await parseMusicFile(file);
      setUploadedBytes(midiBytes);
      setUploadedParsed(parsedMidi);
      setUploadedFileName(file.name);
      setUploadedFormatLabel(formatLabel);
      setMidiSourceType('upload');
      if (!hasCustomName) {
        const base = stripMusicFileExtension(file.name) || parsedMidi.name;
        setProjectName(`${base} · ${selectedPresetDisplayName}`);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : L(
              '乐谱文件解析失败，请确认格式有效',
              'Failed to parse score file. Please verify the file format.'
            )
      );
      setUploadedBytes(null);
      setUploadedParsed(null);
      setUploadedFormatLabel('');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    let finalBytes: Uint8Array;
    let finalParsed: ParsedMidi;
    let fileName: string;

    if (midiSourceType === 'upload') {
      if (!uploadedBytes || !uploadedParsed) {
        setUploadError(
          L(
            '请先上传一个有效的 MIDI / MusicXML / MuseScore / GP / ABC 乐谱文件',
            'Please upload a valid MIDI, MusicXML, MuseScore, Guitar Pro, or ABC file first.'
          )
        );
        return;
      }
      finalBytes = uploadedBytes;
      finalParsed = uploadedParsed;
      fileName = uploadedFileName;
    } else {
      const demo = DEMO_MIDI_TRACKS.find((d) => d.id === selectedDemoId) ?? DEMO_MIDI_TRACKS[0];
      const disp = getDemoTrackDisplay(demo, locale);
      finalBytes = demo.getBytes();
      finalParsed = parseMidiFile(finalBytes, disp.title);
      fileName = `${demo.id}.mid`;
    }

    setIsSubmitting(true);
    try {
      const now = Date.now();
      const newProject: SavedProject = {
        id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: projectName.trim() || finalParsed.name || L('未命名 MIDI 作品', 'Untitled MIDI Project'),
        presetId: selectedPreset.id,
        midiSourceType,
        midiFileName: fileName,
        builtinMidiId: midiSourceType === 'builtin' ? selectedDemoId : undefined,
        midiBytes: finalBytes,
        parsedMidi: finalParsed,
        config: structuredClone(selectedPreset.config),
        createdAt: now,
        updatedAt: now,
      };
      await onCreateProject(newProject);
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const renderMidiSourceSection = () => (
    <div>
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium text-zinc-200">{L('乐谱 / MIDI 数据源', 'Score / MIDI Source')}</span>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090A0F] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              setMidiSourceType('builtin');
              if (!hasCustomName && !projectName.trim()) {
                const demo = DEMO_MIDI_TRACKS.find((d) => d.id === selectedDemoId) ?? DEMO_MIDI_TRACKS[0];
                const disp = getDemoTrackDisplay(demo, locale);
                setProjectName(`${disp.title.split(' · ')[0]} · ${selectedPresetDisplayName}`);
              }
            }}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              midiSourceType === 'builtin'
                ? 'bg-[#1D212E] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {L('内置测试 MIDI', 'Built-in Demos')}
          </button>
          <button
            type="button"
            onClick={() => setMidiSourceType('upload')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              midiSourceType === 'upload'
                ? 'bg-[#1D212E] text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {L('上传本地文件', 'Upload Local File')}
          </button>
        </div>
      </div>

      {midiSourceType === 'builtin' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {DEMO_MIDI_TRACKS.map((track) => {
            const selected = track.id === selectedDemoId;
            const disp = getDemoTrackDisplay(track, locale);
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => handleSelectDemo(track.id)}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  selected
                    ? 'bg-white/[0.06] border-[#F2B705]/70'
                    : 'bg-[#090A0F] border-white/[0.07] hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music2 className={`w-4 h-4 shrink-0 ${selected ? 'text-[#F2B705]' : 'text-zinc-500'}`} />
                    <span className="text-sm font-medium text-white truncate">{disp.title}</span>
                  </div>
                  {selected && <Check className="w-4 h-4 text-[#F2B705] shrink-0" />}
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-400 font-mono">
                  <span>{track.bpm} BPM</span>
                  <span aria-hidden="true">·</span>
                  <span>{track.durationLabel}</span>
                </div>
                <p className="mt-1 text-xs text-zinc-500 truncate">{disp.mood}</p>
              </button>
            );
          })}
        </div>
      ) : (
        <div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-[#F2B705] bg-[#F2B705]/10'
                : 'border-white/15 bg-[#090A0F] hover:border-white/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORTED_MUSIC_ACCEPT}
              onChange={handleFileChange}
              className="hidden"
            />
            <Upload className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-zinc-200">
              {L(
                '点击选择或拖拽 MIDI / MusicXML / MuseScore / GP / ABC 乐谱到此处',
                'Click or drag a MIDI, MusicXML, MuseScore, Guitar Pro, or ABC file here'
              )}
            </p>
            <p className="text-xs text-zinc-500 mt-1.5 font-mono">
              .mid · .midi · .kar · .rmi · .musicxml · .xml · .mxl · .mscz · .mscx · .gp · .abc
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">
              {L(
                '100% 纯浏览器本地解析并自动转为标准多音轨数据，不上传至任何服务器',
                '100% parsed locally in your browser into multi-track visual data; never uploaded'
              )}
            </p>
          </div>

          {uploadError && (
            <p className="mt-2.5 text-xs text-rose-400">{uploadError}</p>
          )}

          {uploadedParsed && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#090A0F] border border-emerald-500/30 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileMusic className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium text-white truncate">{uploadedFileName}</span>
                    {uploadedFormatLabel && (
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#F2B705]/15 text-[#F2B705] shrink-0">
                        {uploadedFormatLabel}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400 font-mono mt-0.5 flex items-center gap-2">
                    <span>{L(`${uploadedParsed.notes.length} 音符`, `${uploadedParsed.notes.length} notes`)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{L(`${uploadedParsed.tracks} 音轨`, `${uploadedParsed.tracks} tracks`)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{uploadedParsed.bpm} BPM</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDuration(uploadedParsed.duration)}</span>
                  </div>
                </div>
              </div>
              <span className="text-xs font-medium text-emerald-400 shrink-0">
                {L('解析成功', 'Parsed')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="create-modal-title" className="text-lg font-semibold text-white">
              {initialSourceMode === 'upload'
                ? L('导入本地 MIDI 创建作品', 'Import Local MIDI Project')
                : L('创建可视化作品', 'Create Visualizer Project')}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {L(
                '作品名称、MIDI 数据与参数配置将保存在本地浏览器中',
                'Project name, MIDI data, and visual settings are saved locally in your browser'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label={L('关闭弹窗', 'Close dialog')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[82vh] overflow-y-auto studio-scroll">
          {initialSourceMode === 'upload' && renderMidiSourceSection()}

          {/* Project Name */}
          <div>
            <label htmlFor="project-name-input" className="block text-sm font-medium text-zinc-200 mb-2">
              {L('作品名称', 'Project Name')}
            </label>
            <input
              id="project-name-input"
              type="text"
              value={projectName}
              onChange={(e) => {
                setProjectName(e.target.value);
                setHasCustomName(true);
              }}
              placeholder={
                midiSourceType === 'upload'
                  ? L('上传 MIDI 后自动填充，或手动输入作品名', 'Auto-filled after uploading MIDI, or enter manually')
                  : L('输入你的 MIDI 可视化作品名称', 'Enter a name for your MIDI visualizer project')
              }
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A0F] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#F2B705]"
              required={midiSourceType !== 'upload'}
            />
          </div>

          {/* Preset Selection Strip */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-medium text-zinc-200 shrink-0">
                  {L('视觉效果预设', 'Visual Preset')}
                </span>
                <span className="text-xs text-zinc-400 truncate">
                  {getPresetStyleLabelLocalized(selectedPreset, locale)}
                </span>
              </div>
              <div className="shrink-0">
                <input
                  ref={presetFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportPresetFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => presetFileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-md text-xs font-medium text-[#F2B705] border border-[#F2B705]/40 hover:bg-[#F2B705]/10 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  {L('导入预设 (.json)', 'Import Preset (.json)')}
                </button>
              </div>
            </div>

            {presetImportMsg && (
              <p
                className={`text-xs mb-2.5 ${
                  presetImportMsg.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {presetImportMsg.text}
              </p>
            )}

            {/* Level-1 Effect Family Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2 studio-scroll">
              <button
                type="button"
                onClick={() => setSelectedFamilyFilter('all')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedFamilyFilter === 'all'
                    ? 'bg-[#F2B705] text-[#08090D] font-semibold'
                    : 'bg-[#090A0F] text-zinc-400 hover:text-zinc-200 border border-white/[0.07]'
                }`}
              >
                {L(`全部 (${allPresets.length})`, `All (${allPresets.length})`)}
              </button>
              {customPresets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedFamilyFilter('custom')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedFamilyFilter === 'custom'
                      ? 'bg-[#F2B705] text-[#08090D] font-semibold'
                      : 'bg-[#090A0F] text-zinc-400 hover:text-zinc-200 border border-white/[0.07]'
                  }`}
                >
                  {L(`自定义 (${customPresets.length})`, `Custom (${customPresets.length})`)}
                </button>
              )}
              {PRESET_FAMILIES.map((family) => {
                const active = selectedFamilyFilter === family.id;
                return (
                  <button
                    key={family.id}
                    type="button"
                    onClick={() => setSelectedFamilyFilter(family.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#F2B705] text-[#08090D] font-semibold'
                        : 'bg-[#090A0F] text-zinc-400 hover:text-zinc-200 border border-white/[0.07]'
                    }`}
                  >
                    {getFamilyDisplayName(family, locale)} ({family.variants.length})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-48 overflow-y-auto studio-scroll pr-1">
              {filteredPresets.map((preset) => {
                const active = preset.id === selectedPresetId;
                const family = preset.familyId
                  ? PRESET_FAMILIES.find((f) => f.id === preset.familyId)
                  : undefined;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetChange(preset.id)}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                      active
                        ? 'bg-[#F2B705]/10 border-[#F2B705] text-white'
                        : 'bg-[#0B0D13] border-white/[0.07] text-zinc-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">
                        {getPresetDisplayName(preset, locale)}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: preset.config.primaryColor }}
                      />
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                      {preset.isCustom
                        ? `${L('自定义', 'Custom')} · ${getPresetStyleLabelLocalized(preset, locale)}`
                        : family
                        ? `${getFamilyDisplayName(family, locale)} · ${getPresetVariantDisplayName(preset, locale)}`
                        : preset.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {initialSourceMode !== 'upload' && renderMidiSourceSection()}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
            >
              {L('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (midiSourceType === 'upload' && !uploadedParsed)}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#F2B705] text-[#08090D] hover:bg-[#F5C531] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              {isSubmitting
                ? L('正在保存...', 'Saving...')
                : L('创建并进入工作室', 'Create & Open Studio')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
