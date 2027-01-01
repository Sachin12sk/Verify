import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { isCapacitorNative } from '../services/nativeShell';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // Check every 60 minutes

export const PWAUpdateBanner: React.FC = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    // Capacitor Android APKs bundle their own web assets and require a new APK/AAB build
    // for UI/code updates; live Firebase data still syncs automatically. Skip browser SW inside APK.
    if (
      !import.meta.env.PROD ||
      typeof window === 'undefined' ||
      isCapacitorNative() ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    let intervalId: number | undefined;
    let activeReg: ServiceWorkerRegistration | undefined;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && activeReg && navigator.onLine) {
        activeReg.update().catch(() => {});
      }
    };

    try {
      const updateSW = registerSW({
        immediate: false,
        onNeedRefresh() {
          setDismissed(false);
          setUpdateAvailable(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          activeReg = registration;
          intervalId = window.setInterval(() => {
            if (navigator.onLine) {
              registration.update().catch(() => {});
            }
          }, UPDATE_CHECK_INTERVAL_MS);
          document.addEventListener('visibilitychange', handleVisibilityChange);
        },
        onRegisterError(err) {
          // Ignore non-fatal SW registration blocks inside restricted webviews/iframes
          console.warn('Service worker registration skipped:', err);
        },
      });
      updateSWRef.current = updateSW;
    } catch (err) {
      console.warn('Service worker initialization skipped:', err);
    }

    return () => {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  if (!updateAvailable || dismissed) {
    return null;
  }

  const handleUpdateNow = async () => {
    setIsUpdating(true);
    try {
      if (updateSWRef.current) {
        await updateSWRef.current(true);
      } else {
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[128px] md:bottom-5 right-3 left-3 md:right-4 sm:left-auto z-50 sm:max-w-sm rounded-2xl bg-[#132219] text-white border border-white/15 p-3.5 shadow-2xl flex items-start gap-3"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#157A45] text-white mt-0.5">
        <RefreshCw className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`} strokeWidth={2.2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold leading-snug">
          New VEGIFY Update Available
        </p>
        <p className="text-[11.5px] text-white/75 mt-0.5 leading-snug">
          Your saved cart stays safe. Refresh for the latest features and fixes.
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={handleUpdateNow}
            disabled={isUpdating}
            className="inline-flex items-center justify-center h-8 px-3.5 rounded-lg bg-[#157A45] hover:bg-[#199153] text-white text-[12px] font-semibold transition-colors disabled:opacity-70 cursor-pointer"
          >
            {isUpdating ? 'Updating…' : 'Update Now'}
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            disabled={isUpdating}
            className="inline-flex items-center justify-center h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white/90 text-[12px] font-medium transition-colors cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="h-7 w-7 rounded-lg text-white/60 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
