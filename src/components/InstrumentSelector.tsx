import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Music2 } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  INSTRUMENTS,
  getInstrumentMeta,
  isInstrumentSampleLoading,
  normalizeInstrumentId,
  subscribeInstrumentLoadState,
} from '../lib/instruments';
import { InstrumentId } from '../types/visualizer';

interface InstrumentSelectorProps {
  value?: InstrumentId;
  onChange: (id: InstrumentId) => void;
  disabled?: boolean;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  compact?: boolean;
  className?: string;
}

export const InstrumentSelector: React.FC<InstrumentSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  align = 'right',
  direction = 'down',
  compact = false,
  className = '',
}) => {
  const { locale, L } = useI18n();
  const activeId = normalizeInstrumentId(value);
  const activeMeta = getInstrumentMeta(activeId);

  const [isOpen, setIsOpen] = useState(false);
  const [, setLoadTick] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeInstrumentLoadState(() => {
      setLoadTick((n) => n + 1);
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const activeLoading = isInstrumentSampleLoading(activeId);

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={L('选择乐器音色', 'Choose instrument timbre')}
        title={L(
          `当前音色：${activeMeta.nameCn}（${activeMeta.descCn}）`,
          `Current instrument: ${activeMeta.nameEn} (${activeMeta.descEn})`
        )}
        className={`flex items-center gap-1.5 rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs font-medium'
        } ${
          isOpen
            ? 'border-[#F2B705] bg-[#F2B705]/15 text-[#F2B705]'
            : 'border-white/[0.12] bg-[#08090D] text-zinc-200 hover:border-[#F2B705]/60 hover:text-white'
        }`}
      >
        {activeLoading ? (
          <Loader2 className="w-3.5 h-3.5 text-[#F2B705] animate-spin shrink-0" />
        ) : (
          <Music2 className="w-3.5 h-3.5 text-[#F2B705] shrink-0" />
        )}
        <span className="max-w-[92px] truncate">
          {locale === 'cn' ? activeMeta.nameCn : activeMeta.nameEn}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 transition-transform shrink-0 ${
            isOpen ? 'rotate-180 text-[#F2B705]' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={L('乐器音色列表', 'Instrument list')}
          className={`absolute w-64 rounded-2xl bg-[#10121A] border border-white/[0.12] shadow-2xl shadow-black/75 z-50 overflow-hidden ${
            direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${align === 'left' ? 'left-0' : 'right-0'}`}
        >
          <div className="px-4 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              {L('乐器', 'Instrument')}
            </span>
            <span className="text-[11px] font-mono text-zinc-500">
              {INSTRUMENTS.length} {L('种音色', 'voices')}
            </span>
          </div>

          <div className="max-h-[340px] overflow-y-auto studio-scroll py-1.5">
            {INSTRUMENTS.map((inst) => {
              const isSelected = inst.id === activeId;
              const isLoading = isInstrumentSampleLoading(inst.id);
              const name = locale === 'cn' ? inst.nameCn : inst.nameEn;
              const desc = locale === 'cn' ? inst.descCn : inst.descEn;

              return (
                <button
                  key={inst.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(inst.id);
                    setIsOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors ${
                    isSelected
                      ? 'bg-[#F2B705]/[0.1] text-white'
                      : 'text-zinc-200 hover:bg-white/[0.05]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                      isSelected ? 'bg-[#F2B705] shadow-[0_0_8px_rgba(242,183,5,0.75)]' : 'bg-zinc-600'
                    }`}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold leading-tight truncate text-white">
                      {name}
                    </div>
                    <div className="text-[11px] text-zinc-400 leading-snug mt-0.5 truncate">
                      {desc}
                    </div>
                  </div>

                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 text-[#F2B705] animate-spin shrink-0" />
                  ) : isSelected ? (
                    <Check className="w-4 h-4 text-[#F2B705] shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
