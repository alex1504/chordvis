import React, { useEffect, useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Module-level singleton store so beforeinstallprompt is never lost across view/route switches
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalIsInstalled = false;
let globalListenersAttached = false;
const pwaListeners = new Set<() => void>();

function notifyPwaListeners() {
  pwaListeners.forEach((fn) => fn());
}

function initGlobalPwaListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  globalIsInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyPwaListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalIsInstalled = true;
    globalDeferredPrompt = null;
    notifyPwaListeners();
  });
}

// Attach immediately on module import so early browser events are captured even on views without TopNavHeader
initGlobalPwaListeners();

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(() => globalIsInstalled);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    initGlobalPwaListeners();

    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) &&
      !(window as unknown as { MSStream?: unknown }).MSStream;
    setIsIOS(ios);

    const sync = () => {
      setDeferredPrompt(globalDeferredPrompt);
      setIsInstalled(globalIsInstalled);
    };
    sync();
    pwaListeners.add(sync);
    return () => {
      pwaListeners.delete(sync);
    };
  }, []);

  const promptInstall = async () => {
    const promptEvent = globalDeferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    globalDeferredPrompt = null;
    notifyPwaListeners();
    return outcome === 'accepted';
  };

  return {
    canInstall: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    promptInstall,
  };
}

export const PWAInstallButton: React.FC = () => {
  const { L } = useI18n();
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIOS)) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void promptInstall();
          } else if (isIOS) {
            setShowIOSGuide(true);
          }
        }}
        className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border border-[#F2B705]/40 bg-[#F2B705]/10 text-[#F2B705] hover:bg-[#F2B705]/20 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
        title={L('安装为离线桌面应用（无网络也能练琴和导出视频）', 'Install offline desktop/home-screen app')}
        aria-label={L('安装离线版', 'Install App')}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{L('安装离线版', 'Install App')}</span>
        <span className="sm:hidden text-[11px]">{L('安装', 'Install')}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#11131B] border border-white/10 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {L('添加到主屏幕（iOS 离线版）', 'Install on iOS / iPadOS')}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                aria-label={L('关闭', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {L(
                '在 Safari 底部工具栏点击「分享」图标，然后向下滑动选择「添加到主屏幕」，即可离线全屏使用 Chordvis。',
                'Tap the Share button in Safari, scroll down, and tap "Add to Home Screen" to use Chordvis offline in full screen.'
              )}
            </p>
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#08090D] border border-white/[0.08] text-xs text-zinc-300">
              <Share className="w-4 h-4 text-[#F2B705] shrink-0" />
              <span>
                {L('Safari 分享按钮 → 添加到主屏幕', 'Safari Share → Add to Home Screen')}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const { L } = useI18n();
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#11131B]/95 border border-amber-500/40 text-amber-200 text-xs font-medium shadow-xl backdrop-blur-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>
        {L(
          '离线本地模式运行中 · 练琴、可视化与 MP4 导出均可用',
          'Offline mode active · Practice, visualization & MP4 export work locally'
        )}
      </span>
    </div>
  );
};
