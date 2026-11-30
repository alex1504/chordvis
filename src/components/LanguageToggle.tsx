import React from 'react';
import { Globe } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface LanguageToggleProps {
  compact?: boolean;
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({ compact = false }) => {
  const { locale, setLocale } = useI18n();

  return (
    <div
      role="group"
      aria-label={locale === 'cn' ? '切换界面语言' : 'Switch language'}
      className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0D14] p-0.5 text-[11px] font-medium shrink-0"
    >
      {!compact && <Globe className="w-3.5 h-3.5 text-zinc-400 mx-1.5 hidden sm:block shrink-0" />}
      <button
        type="button"
        onClick={() => setLocale('en')}
        aria-pressed={locale === 'en'}
        className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          locale === 'en'
            ? 'bg-[#F2B705] text-[#08090D] font-semibold'
            : 'text-zinc-400 hover:text-white'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLocale('cn')}
        aria-pressed={locale === 'cn'}
        className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
          locale === 'cn'
            ? 'bg-[#F2B705] text-[#08090D] font-semibold'
            : 'text-zinc-400 hover:text-white'
        }`}
      >
        中文
      </button>
    </div>
  );
};
