import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { midiToNoteName } from '../lib/midiInput';
import { resolveKeyboardMidiRange } from '../lib/visualizerEngine';
import { KeyRangeMode, VisualizerConfig } from '../types/visualizer';

function isBlackMidi(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

function snapDownToWhiteMidi(midi: number): number {
  let m = Math.max(21, Math.min(96, Math.round(midi)));
  while (m > 21 && isBlackMidi(m)) {
    m--;
  }
  return m;
}

const WHITE_START_OPTIONS: number[] = (() => {
  const res: number[] = [];
  for (let m = 21; m <= 96; m++) {
    if (!isBlackMidi(m)) {
      res.push(m);
    }
  }
  return res;
})();

const CUSTOM_QUICK_COUNTS = [
  { count: 32, start: 41 }, // F2–C5
  { count: 44, start: 41 }, // F2–C6
  { count: 54, start: 36 }, // C2–F6
  { count: 73, start: 28 }, // E1–E7 (Rhodes 73)
];

const HEIGHT_QUICK_PRESETS = [
  { ratio: 0.12, cn: '紧凑', en: 'Compact' },
  { ratio: 0.19, cn: '标准', en: 'Standard' },
  { ratio: 0.28, cn: '大键', en: 'Tall' },
];

export type KeyboardRangeHeightPatch = Partial<
  Pick<
    VisualizerConfig,
    'keyRangeMode' | 'customKeyCount' | 'customKeyStartMidi' | 'keyboardHeightRatio'
  >
>;

interface KeyboardRangeHeightControlProps {
  config: Pick<
    VisualizerConfig,
    'keyRangeMode' | 'customKeyCount' | 'customKeyStartMidi' | 'keyboardHeightRatio' | 'layoutMode'
  >;
  onChange: (patch: KeyboardRangeHeightPatch) => void;
  showAutoOption?: boolean;
  showHeightControl?: boolean;
  show1080pPxHint?: boolean;
  heightLabel?: string;
  compact?: boolean;
}

export const KeyboardRangeHeightControl: React.FC<KeyboardRangeHeightControlProps> = ({
  config,
  onChange,
  showAutoOption = false,
  showHeightControl = true,
  show1080pPxHint = false,
  heightLabel,
  compact = false,
}) => {
  const { L } = useI18n();

  const resolvedRange = useMemo(
    () => resolveKeyboardMidiRange(config, 0, null),
    [config.keyRangeMode, config.customKeyCount, config.customKeyStartMidi]
  );

  const keyStats = useMemo(() => {
    let white = 0;
    let black = 0;
    for (let m = resolvedRange.minMidi; m <= resolvedRange.maxMidi; m++) {
      const pc = m % 12;
      if (pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10) black++;
      else white++;
    }
    return { total: white + black, white, black };
  }, [resolvedRange]);

  const customCount = Math.max(12, Math.min(88, Math.round(config.customKeyCount ?? keyStats.total)));
  const maxValidStart = 108 - customCount + 1;
  const customStart = snapDownToWhiteMidi(
    Math.max(21, Math.min(maxValidStart, Math.round(config.customKeyStartMidi ?? resolvedRange.minMidi)))
  );

  const [countDraft, setCountDraft] = useState<string>(String(customCount));
  useEffect(() => {
    setCountDraft(String(customCount));
  }, [customCount]);

  const validStartOptions = useMemo(
    () => WHITE_START_OPTIONS.filter((m) => m <= maxValidStart),
    [maxValidStart]
  );

  const handleSelectMode = (mode: KeyRangeMode) => {
    if (mode === 'custom') {
      const cur = resolveKeyboardMidiRange(config, 0, null);
      const count = Math.max(12, Math.min(88, cur.maxMidi - cur.minMidi + 1));
      onChange({
        keyRangeMode: 'custom',
        customKeyCount: config.customKeyCount ?? count,
        customKeyStartMidi: snapDownToWhiteMidi(config.customKeyStartMidi ?? cur.minMidi),
      });
    } else {
      onChange({ keyRangeMode: mode });
    }
  };

  const updateCustomCount = (nextRaw: number) => {
    if (!Number.isFinite(nextRaw)) return;
    const nextCount = Math.max(12, Math.min(88, Math.round(nextRaw)));
    const nextMaxStart = 108 - nextCount + 1;
    const nextStart = snapDownToWhiteMidi(Math.max(21, Math.min(nextMaxStart, customStart)));
    onChange({
      keyRangeMode: 'custom',
      customKeyCount: nextCount,
      customKeyStartMidi: nextStart,
    });
  };

  const commitCountDraft = () => {
    const parsed = parseInt(countDraft, 10);
    if (Number.isNaN(parsed)) {
      setCountDraft(String(customCount));
      return;
    }
    const clamped = Math.max(12, Math.min(88, parsed));
    setCountDraft(String(clamped));
    if (clamped !== customCount) {
      updateCustomCount(clamped);
    }
  };

  const updateCustomStart = (nextRaw: number) => {
    const nextStart = snapDownToWhiteMidi(Math.max(21, Math.min(maxValidStart, Math.round(nextRaw))));
    onChange({
      keyRangeMode: 'custom',
      customKeyCount: customCount,
      customKeyStartMidi: nextStart,
    });
  };

  const presetButtons: { id: KeyRangeMode; label: string; sub: string }[] = [
    { id: 'full88', label: L('88 键', '88 Keys'), sub: 'A0–C8' },
    { id: 'keys76', label: L('76 键', '76 Keys'), sub: 'E1–G7' },
    { id: 'keys61', label: L('61 键', '61 Keys'), sub: 'C2–C7' },
    { id: 'keys49', label: L('49 键', '49 Keys'), sub: 'C2–C6' },
    { id: 'keys37', label: L('37 键', '37 Keys'), sub: 'C3–C6' },
    { id: 'keys25', label: L('25 键', '25 Keys'), sub: 'C3–C5' },
    ...(showAutoOption
      ? [{ id: 'auto' as KeyRangeMode, label: L('智能贴合', 'Auto-Fit'), sub: L('自适应', 'Song') }]
      : []),
    { id: 'custom', label: L('自定义', 'Custom'), sub: L('12–88键', '12–88') },
  ];

  const activeStartPct = ((resolvedRange.minMidi - 21) / 88) * 100;
  const activeWidthPct = ((resolvedRange.maxMidi - resolvedRange.minMidi + 1) / 88) * 100;
  const clampedRatio = Math.max(0.08, Math.min(0.38, config.keyboardHeightRatio));

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3.5'}>
      {/* Key Count & Pitch Range Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-300">
            {L('键盘按键数量与音域', 'Keyboard Key Count & Range')}
          </span>
          <span className="text-[11px] font-mono text-[#F2B705] tabular-nums">
            {config.keyRangeMode === 'auto'
              ? L('自动贴合曲目', 'Auto-Fit')
              : `${midiToNoteName(resolvedRange.minMidi)}–${midiToNoteName(resolvedRange.maxMidi)} (${keyStats.total})`}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {presetButtons.map((opt) => {
            const active = config.keyRangeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectMode(opt.id)}
                className={`px-1.5 py-1.5 rounded-lg border text-center transition-colors ${
                  active
                    ? 'bg-[#F2B705]/12 border-[#F2B705] text-white'
                    : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/20'
                }`}
              >
                <div className="text-[11px] font-semibold leading-tight whitespace-nowrap">
                  {opt.label}
                </div>
                <div className="text-[9px] font-mono text-zinc-500 mt-0.5 leading-none">
                  {opt.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom Key Count & Start Note Controls */}
        {config.keyRangeMode === 'custom' && (
          <div className="rounded-xl bg-[#08090D] border border-[#F2B705]/30 p-2.5 space-y-2.5">
            {/* Key Count Row */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300 font-medium">
                  {L('自定义按键数', 'Custom Key Count')}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateCustomCount(customCount - 1)}
                    disabled={customCount <= 12}
                    className="w-6 h-6 rounded-md border border-white/[0.1] bg-[#11131B] text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center"
                    aria-label={L('减少一个键', 'Decrease key count')}
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min={12}
                    max={88}
                    value={countDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCountDraft(raw);
                      const val = parseInt(raw, 10);
                      if (!Number.isNaN(val) && val >= 12 && val <= 88) {
                        updateCustomCount(val);
                      }
                    }}
                    onBlur={commitCountDraft}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitCountDraft();
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-12 h-6 rounded-md bg-[#11131B] border border-white/[0.12] text-center font-mono text-xs font-semibold text-[#F2B705] tabular-nums"
                    aria-label={L('按键数量', 'Key count')}
                  />
                  <button
                    type="button"
                    onClick={() => updateCustomCount(customCount + 1)}
                    disabled={customCount >= 88}
                    className="w-6 h-6 rounded-md border border-white/[0.1] bg-[#11131B] text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center"
                    aria-label={L('增加一个键', 'Increase key count')}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <input
                type="range"
                min={12}
                max={88}
                step={1}
                value={customCount}
                onChange={(e) => updateCustomCount(parseInt(e.target.value, 10))}
                className="studio-slider w-full"
                aria-label={L('拖动调整按键数量', 'Slide to set key count')}
              />

              {/* Quick chips for popular niche physical MIDI keyboards */}
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] text-zinc-500 whitespace-nowrap">
                  {L('常见非标：', 'Quick:')}
                </span>
                <div className="flex items-center gap-1 flex-wrap justify-end">
                  {CUSTOM_QUICK_COUNTS.map((q) => (
                    <button
                      key={q.count}
                      type="button"
                      onClick={() =>
                        onChange({
                          keyRangeMode: 'custom',
                          customKeyCount: q.count,
                          customKeyStartMidi: q.start,
                        })
                      }
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                        customCount === q.count
                          ? 'bg-[#F2B705]/15 border-[#F2B705]/60 text-[#F2B705]'
                          : 'border-white/[0.08] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {q.count}{L('键', 'k')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Start Key Selector */}
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
              <span className="text-[11px] text-zinc-300 font-medium whitespace-nowrap">
                {L('最低起始键', 'Start Key')}
              </span>
              <select
                value={
                  validStartOptions.includes(customStart)
                    ? customStart
                    : validStartOptions[validStartOptions.length - 1] ?? 21
                }
                onChange={(e) => updateCustomStart(parseInt(e.target.value, 10))}
                className="bg-[#11131B] border border-white/[0.12] rounded-md px-2 py-1 text-xs font-mono text-zinc-100"
                aria-label={L('选择键盘最低起始音', 'Select starting piano key')}
              >
                {validStartOptions.map((m) => (
                  <option key={m} value={m}>
                    {midiToNoteName(m)} (MIDI {m})
                  </option>
                ))}
              </select>
            </div>

            {/* Mini 88-Key Visual Span Preview */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span>
                  {midiToNoteName(resolvedRange.minMidi)} – {midiToNoteName(resolvedRange.maxMidi)}
                </span>
                <span>
                  {L(
                    `${keyStats.white}白 + ${keyStats.black}黑`,
                    `${keyStats.white}W + ${keyStats.black}B`
                  )}
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden relative">
                <div
                  className="absolute top-0 bottom-0 rounded-full bg-[#F2B705]/85 transition-all"
                  style={{
                    left: `${activeStartPct}%`,
                    width: `${Math.max(4, activeWidthPct)}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Adjustable Keyboard Height Control */}
      {showHeightControl && (
        <div className="pt-2.5 border-t border-white/[0.08] space-y-1.5">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="text-zinc-300 font-medium">
              {heightLabel ?? L('底部钢琴高度', 'Keyboard Height')}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[#F2B705] tabular-nums">
                {Math.round(clampedRatio * 100)}%
                {show1080pPxHint ? ` (${Math.round(clampedRatio * 1080)}px)` : ''}
              </span>
              {Math.abs(clampedRatio - 0.19) > 0.005 && (
                <button
                  type="button"
                  onClick={() => onChange({ keyboardHeightRatio: 0.19 })}
                  className="p-0.5 rounded text-zinc-400 hover:text-white"
                  title={L('重置为默认高度 (19%)', 'Reset to default height (19%)')}
                  aria-label={L('重置钢琴高度', 'Reset keyboard height')}
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <input
            type="range"
            min={0.08}
            max={0.38}
            step={0.01}
            value={clampedRatio}
            onChange={(e) =>
              onChange({ keyboardHeightRatio: parseFloat(e.target.value) })
            }
            className="studio-slider w-full"
            aria-label={L('调节钢琴键盘高度', 'Adjust piano keyboard height')}
          />

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {HEIGHT_QUICK_PRESETS.map((p) => {
                const isNear = Math.abs(clampedRatio - p.ratio) < 0.015;
                return (
                  <button
                    key={p.ratio}
                    type="button"
                    onClick={() => onChange({ keyboardHeightRatio: p.ratio })}
                    className={`px-2 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                      isNear
                        ? 'bg-[#F2B705]/15 border-[#F2B705]/60 text-[#F2B705]'
                        : 'bg-[#08090D] border-white/[0.08] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {L(p.cn, p.en)} {Math.round(p.ratio * 100)}%
                  </button>
                );
              })}
            </div>
            <span className="text-[10px] text-zinc-500 truncate">
              {L('支持舞台上沿拖拽', 'Drag edge on stage')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
