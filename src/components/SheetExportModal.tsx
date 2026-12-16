import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileMusic,
  Moon,
  Printer,
  Sun,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  SheetExportLayout,
  SheetExportTheme,
  downloadScorePng,
  printScorePdf,
  renderPaginatedScoreCanvases,
} from '../lib/sheetExporter';
import { ParsedMidi, VisualizerConfig } from '../types/visualizer';

interface SheetExportModalProps {
  isOpen: boolean;
  parsedMidi: ParsedMidi;
  config: VisualizerConfig;
  title: string;
  onClose: () => void;
  onExported?: (msgCn: string, msgEn: string) => void;
}

export const SheetExportModal: React.FC<SheetExportModalProps> = ({
  isOpen,
  parsedMidi,
  config,
  title,
  onClose,
  onExported,
}) => {
  const { L } = useI18n();
  const [theme, setTheme] = useState<SheetExportTheme>('paper');
  const [layout, setLayout] = useState<SheetExportLayout>('dual');
  const [pageIdx, setPageIdx] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const rendered = useMemo(() => {
    if (!isOpen) return null;
    try {
      const { pages, summary } = renderPaginatedScoreCanvases(parsedMidi, config, title, {
        theme,
        layout,
      });
      return {
        pageUrls: pages.map((p) => p.toDataURL('image/png')),
        summary,
      };
    } catch {
      return null;
    }
  }, [isOpen, parsedMidi, config, title, theme, layout]);

  useEffect(() => {
    setPageIdx(0);
  }, [layout, theme, isOpen]);

  if (!isOpen) return null;

  const pageUrls = rendered?.pageUrls ?? [];
  const summary = rendered?.summary ?? null;
  const clampedPageIdx = Math.min(pageIdx, Math.max(0, pageUrls.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={L('乐谱导出与分页打印预览', 'Sheet Music Export & Paginated Print Preview')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileMusic className="w-5 h-5 text-[#F2B705] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                {L('导出与打印对照乐谱', 'Export & Print Sheet Music')}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {L(
                  '自动补齐行首高低音谱号与调号 · A4 逐页排版防止跨页截断',
                  'Includes row clefs & key signatures · Paginated A4 prevents mid-staff cuts'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] shrink-0"
            aria-label={L('关闭', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-5 py-3 bg-[#0B0D14] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            {/* Theme Selector */}
            <div className="inline-flex rounded-lg bg-[#08090D] border border-white/[0.08] p-0.5">
              <button
                type="button"
                onClick={() => setTheme('paper')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  theme === 'paper'
                    ? 'bg-[#F2B705] text-[#08090D]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                {L('白纸打印', 'Paper Light')}
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  theme === 'dark'
                    ? 'bg-[#F2B705] text-[#08090D]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                {L('暗夜护眼', 'Studio Dark')}
              </button>
            </div>

            {/* Layout Selector */}
            <div className="inline-flex rounded-lg bg-[#08090D] border border-white/[0.08] p-0.5">
              {(
                [
                  { id: 'dual', cn: '五线谱 + 简谱', en: 'Staff + Jianpu' },
                  { id: 'staff', cn: '纯五线谱', en: 'Grand Staff' },
                  { id: 'jianpu', cn: '纯双行简谱', en: 'Jianpu Only' },
                ] as { id: SheetExportLayout; cn: string; en: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    layout === opt.id
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {L(opt.cn, opt.en)}
                </button>
              ))}
            </div>
          </div>

          {pageUrls.length > 1 && (
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <button
                type="button"
                disabled={clampedPageIdx <= 0}
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                className="p-1 rounded-md border border-white/[0.1] text-zinc-300 hover:text-white disabled:opacity-35"
                aria-label={L('上一页', 'Previous page')}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-zinc-300 px-1.5 tabular-nums">
                {clampedPageIdx + 1} / {pageUrls.length}
              </span>
              <button
                type="button"
                disabled={clampedPageIdx >= pageUrls.length - 1}
                onClick={() => setPageIdx((p) => Math.min(pageUrls.length - 1, p + 1))}
                className="p-1 rounded-md border border-white/[0.1] text-zinc-300 hover:text-white disabled:opacity-35"
                aria-label={L('下一页', 'Next page')}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Live Paginated Sheet Preview */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#06070B] flex flex-col items-center gap-3">
          {summary?.truncated && (
            <div className="w-full max-w-2xl px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {L(
                  `当前曲目共 ${summary.totalBars} 小节，为保证浏览器打印清晰度与内存安全，已导出前 ${summary.renderedBars} 小节。`,
                  `This track has ${summary.totalBars} bars; showing the first ${summary.renderedBars} bars to keep print resolution sharp.`
                )}
              </span>
            </div>
          )}

          {pageUrls[clampedPageIdx] ? (
            <div className="w-full max-w-2xl rounded-xl overflow-hidden border border-white/[0.12] shadow-2xl">
              <img
                src={pageUrls[clampedPageIdx]}
                alt={L(`乐谱预览第 ${clampedPageIdx + 1} 页`, `Sheet preview page ${clampedPageIdx + 1}`)}
                className="w-full h-auto block"
              />
            </div>
          ) : (
            <div className="py-12 text-xs text-zinc-500">
              {L('正在生成乐谱预览...', 'Generating sheet preview...')}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0E1017] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-zinc-400">
            {summary &&
              L(
                `共 ${summary.renderedBars} 小节 · A4 分页 ${summary.pageCount} 页`,
                `${summary.renderedBars} bars · ${summary.pageCount} A4 page(s)`
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pageUrls.length > 1 && pageUrls[clampedPageIdx] && (
              <button
                type="button"
                onClick={() => {
                  const safeName = (title.trim() || parsedMidi.name || 'chordvis-score').replace(
                    /[\\/:*?"<>|]/g,
                    '_'
                  );
                  const a = document.createElement('a');
                  a.href = pageUrls[clampedPageIdx];
                  a.download = `${safeName}_page${clampedPageIdx + 1}.png`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  onExported?.(
                    `已保存第 ${clampedPageIdx + 1} 页高清乐谱 (PNG)`,
                    `Saved Page ${clampedPageIdx + 1} HD sheet (PNG)`
                  );
                }}
                className="px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-medium text-zinc-100 flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                {L(`保存第 ${clampedPageIdx + 1} 页 PNG`, `Save Page ${clampedPageIdx + 1} PNG`)}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                downloadScorePng(parsedMidi, config, title, { theme, layout });
                onExported?.('已导出高清乐谱图片 (PNG)', 'Exported HD sheet image (PNG)');
              }}
              className="px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              {L('下载长图 PNG', 'Download Full PNG')}
            </button>
            <button
              type="button"
              onClick={() => {
                printScorePdf(parsedMidi, config, title, { theme, layout });
                onExported?.('已打开分页 A4 乐谱打印/PDF 视图', 'Opened paginated A4 PDF print view');
              }}
              className="px-4 py-2 rounded-lg bg-[#F2B705] hover:bg-[#F5C536] text-[#08090D] text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              {L('A4 分页打印 / 存为 PDF', 'Print / Save A4 PDF')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
