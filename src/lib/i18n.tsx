import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type Locale = 'cn' | 'en';

const SESSION_LANG_KEY = 'chordvis_session_lang_v1';
const SESSION_LANG_MANUAL_KEY = 'chordvis_session_lang_manual_v1';
const CHINA_REGION_CODES = new Set(['CN', 'HK', 'MO', 'TW']);

let moduleLocale: Locale = 'en';
const localeListeners = new Set<(locale: Locale) => void>();

export function getCurrentLocale(): Locale {
  return moduleLocale;
}

export function subscribeLocaleChange(listener: (locale: Locale) => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}

function updateModuleLocale(next: Locale): void {
  if (moduleLocale !== next) {
    moduleLocale = next;
    localeListeners.forEach((fn) => fn(next));
  }
}

export function tl(cn: string, en: string, locale?: Locale): string {
  return (locale ?? moduleLocale) === 'cn' ? cn : en;
}

function readUrlLangParam(): Locale | null {
  try {
    const pathname = window.location.pathname || '/';
    const firstSegment = pathname.split('/').filter(Boolean)[0]?.toLowerCase();
    if (firstSegment === 'zh' || firstSegment === 'cn') {
      return 'cn';
    }
    if (firstSegment === 'en') {
      return 'en';
    }
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('lang')?.trim().toLowerCase();
    if (!raw) return null;
    if (raw === 'zh' || raw === 'cn' || raw === 'zh-cn' || raw === 'zh-hans') {
      return 'cn';
    }
    if (raw === 'en' || raw === 'en-us' || raw === 'en-gb') {
      return 'en';
    }
  } catch {
    // window.location unavailable
  }
  return null;
}

function readSessionState(): { locale: Locale | null; isManual: boolean } {
  const urlLocale = readUrlLangParam();
  try {
    const raw = window.sessionStorage.getItem(SESSION_LANG_KEY);
    const manual = window.sessionStorage.getItem(SESSION_LANG_MANUAL_KEY) === '1';
    // Explicit /zh/... or /en/... static route always initializes in its matching language
    if (urlLocale) {
      return { locale: urlLocale, isManual: true };
    }
    if (manual && (raw === 'cn' || raw === 'en')) {
      return { locale: raw, isManual: true };
    }
    if (raw === 'cn' || raw === 'en') {
      return { locale: raw, isManual: manual };
    }
  } catch {
    if (urlLocale) {
      return { locale: urlLocale, isManual: true };
    }
  }
  return { locale: null, isManual: false };
}

function persistSessionLocale(next: Locale, manual: boolean): void {
  try {
    window.sessionStorage.setItem(SESSION_LANG_KEY, next);
    if (manual) {
      window.sessionStorage.setItem(SESSION_LANG_MANUAL_KEY, '1');
    }
  } catch {
    // ignore storage quota / privacy errors
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  outerSignal: AbortSignal
): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  outerSignal.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
    outerSignal.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Detect user's country via lightweight CORS-friendly Geo-IP lookup.
 * Returns 'cn' for China region (CN/HK/MO/TW), 'en' for all other regions or on any failure.
 */
async function detectInitialLocaleByRegion(signal: AbortSignal): Promise<Locale> {
  // Primary Geo-IP endpoint
  try {
    const data = (await fetchJsonWithTimeout('https://api.country.is/', 2600, signal)) as {
      country?: unknown;
    };
    if (typeof data?.country === 'string' && /^[A-Za-z]{2}$/.test(data.country.trim())) {
      return CHINA_REGION_CODES.has(data.country.trim().toUpperCase()) ? 'cn' : 'en';
    }
  } catch {
    if (signal.aborted) return 'en';
  }

  // Secondary Geo-IP endpoint
  try {
    const data = (await fetchJsonWithTimeout(
      'https://ipwho.is/?fields=country_code,success',
      2600,
      signal
    )) as {
      success?: unknown;
      country_code?: unknown;
    };
    if (
      data?.success !== false &&
      typeof data?.country_code === 'string' &&
      /^[A-Za-z]{2}$/.test(data.country_code.trim())
    ) {
      return CHINA_REGION_CODES.has(data.country_code.trim().toUpperCase()) ? 'cn' : 'en';
    }
  } catch {
    // Fall back to 'en' on failure per requirement
  }

  return 'en';
}

function syncDocumentLang(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'cn' ? 'zh-CN' : 'en';
}

interface I18nContextValue {
  locale: Locale;
  isCn: boolean;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  L: <T = string>(cn: T, en: T) => T;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSession = useRef<{ locale: Locale | null; isManual: boolean } | null>(null);
  if (initialSession.current === null) {
    initialSession.current = readSessionState();
  }

  const [locale, setLocaleState] = useState<Locale>(() => {
    const start = initialSession.current?.locale ?? 'en';
    moduleLocale = start;
    return start;
  });

  const manualOverrideRef = useRef<boolean>(Boolean(initialSession.current?.isManual));
  const geoAbortRef = useRef<AbortController | null>(null);

  // Sync HTML lang attribute immediately whenever locale updates
  useEffect(() => {
    updateModuleLocale(locale);
    syncDocumentLang(locale);
  }, [locale]);

  // Auto-detect region only on first entry in this session when no language choice exists yet
  useEffect(() => {
    const currentSession = readSessionState();
    if (currentSession.locale !== null || manualOverrideRef.current) {
      return;
    }

    const controller = new AbortController();
    geoAbortRef.current = controller;

    void detectInitialLocaleByRegion(controller.signal).then((detected) => {
      if (controller.signal.aborted || manualOverrideRef.current) {
        return;
      }
      // Double-check sessionStorage in case manual override happened synchronously
      const latestSession = readSessionState();
      if (latestSession.isManual) {
        return;
      }
      persistSessionLocale(detected, false);
      updateModuleLocale(detected);
      setLocaleState(detected);
    });

    return () => {
      controller.abort();
      if (geoAbortRef.current === controller) {
        geoAbortRef.current = null;
      }
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    manualOverrideRef.current = true;
    geoAbortRef.current?.abort();
    geoAbortRef.current = null;
    persistSessionLocale(next, true);
    updateModuleLocale(next);
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(moduleLocale === 'cn' ? 'en' : 'cn');
  }, [setLocale]);

  const L = useCallback(
    <T = string,>(cn: T, en: T): T => (locale === 'cn' ? cn : en),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isCn: locale === 'cn',
      isEn: locale === 'en',
      setLocale,
      toggleLocale,
      L,
    }),
    [locale, setLocale, toggleLocale, L]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
