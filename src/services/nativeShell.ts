/**
 * Runtime detection and native UX bridge helpers for Capacitor Android APK vs PWA vs Web.
 * Uses Capacitor's injected global bridge (window.Capacitor) so web/PWA builds require zero
 * native package dependencies while packaged Android APKs get hardware back button,
 * lifecycle visibility sync, status bar theming, and keyboard scroll safety automatically.
 */

export type AppRuntimePlatform = 'android-capacitor' | 'ios-capacitor' | 'pwa-standalone' | 'web';

interface CapacitorPluginApp {
  addListener?: (
    eventName: string,
    handler: (data?: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
  exitApp?: () => Promise<void> | void;
  getInfo?: () => Promise<{
    name?: string;
    id?: string;
    build?: string;
    version?: string;
  }>;
}

interface CapacitorPluginSplashScreen {
  hide?: (options?: { fadeOutDuration?: number }) => Promise<void> | void;
}

interface CapacitorPluginStatusBar {
  setBackgroundColor?: (options: { color: string }) => Promise<void> | void;
  setStyle?: (options: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }) => Promise<void> | void;
  setOverlaysWebView?: (options: { overlay: boolean }) => Promise<void> | void;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: CapacitorPluginApp;
    SplashScreen?: CapacitorPluginSplashScreen;
    StatusBar?: CapacitorPluginStatusBar;
  };
}

function getCapacitor(): CapacitorBridge | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor;
  return cap && typeof cap === 'object' ? cap : null;
}

export function isCapacitorNative(): boolean {
  const cap = getCapacitor();
  if (!cap) return false;
  if (typeof cap.isNativePlatform === 'function') {
    try {
      return Boolean(cap.isNativePlatform());
    } catch {
      return false;
    }
  }
  const platform = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
  return platform === 'android' || platform === 'ios';
}

export function getAppRuntimePlatform(): AppRuntimePlatform {
  if (typeof window === 'undefined') return 'web';
  const cap = getCapacitor();
  if (isCapacitorNative()) {
    const p = typeof cap?.getPlatform === 'function' ? cap.getPlatform() : 'android';
    return p === 'ios' ? 'ios-capacitor' : 'android-capacitor';
  }
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (isStandalone) return 'pwa-standalone';
  return 'web';
}

export function configureNativeShellOnBoot(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.platform = getAppRuntimePlatform();
  }
  const cap = getCapacitor();
  if (!cap || !isCapacitorNative()) return;

  try {
    // Match status bar with VEGIFY canvas while keeping edge-to-edge safe area insets clean
    cap.Plugins?.StatusBar?.setBackgroundColor?.({ color: '#157A45' });
    cap.Plugins?.StatusBar?.setStyle?.({ style: 'DARK' });
    cap.Plugins?.StatusBar?.setOverlaysWebView?.({ overlay: false });
  } catch {
    // Non-fatal if StatusBar plugin is not installed in older APK shells
  }

  try {
    cap.Plugins?.SplashScreen?.hide?.({ fadeOutDuration: 220 });
  } catch {
    // Non-fatal if SplashScreen plugin is not installed
  }
}

export interface InstalledNativeAppInfo {
  versionName: string;
  versionCode: number;
  packageId: string;
  platform: AppRuntimePlatform;
}

/**
 * Reads the installed app's versionName/versionCode from Capacitor App plugin
 * when running as a native Android/iOS APK, falling back to Vite build constants.
 */
export async function getInstalledAppInfo(): Promise<InstalledNativeAppInfo> {
  const platform = getAppRuntimePlatform();
  const fallbackVersionName =
    typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';
  const fallbackVersionCode =
    typeof __APP_VERSION_CODE__ !== 'undefined' &&
    Number.isInteger(__APP_VERSION_CODE__) &&
    __APP_VERSION_CODE__ >= 1
      ? __APP_VERSION_CODE__
      : 1;

  if (isCapacitorNative()) {
    const cap = getCapacitor();
    const getInfo = cap?.Plugins?.App?.getInfo;
    if (typeof getInfo === 'function') {
      try {
        const info = await getInfo();
        const parsedBuild = Number.parseInt(String(info?.build ?? ''), 10);
        const versionCode =
          Number.isInteger(parsedBuild) && parsedBuild >= 1
            ? parsedBuild
            : fallbackVersionCode;
        const versionName =
          typeof info?.version === 'string' && info.version.trim()
            ? info.version.trim()
            : fallbackVersionName;
        const packageId =
          typeof info?.id === 'string' && info.id.trim()
            ? info.id.trim()
            : 'com.vegify.store';
        return { versionName, versionCode, packageId, platform };
      } catch {
        // Fall back to Vite build-time constants if native bridge fails
      }
    }
  }

  return {
    versionName: fallbackVersionName,
    versionCode: fallbackVersionCode,
    packageId: 'com.vegify.store',
    platform,
  };
}

export function exitCapacitorApp(): void {
  const cap = getCapacitor();
  if (!cap || !isCapacitorNative()) return;
  try {
    cap.Plugins?.App?.exitApp?.();
  } catch {
    // Ignore
  }
}

/**
 * Subscribe to Android hardware back button when running inside Capacitor Android.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeCapacitorBackButton(handler: () => void): () => void {
  const cap = getCapacitor();
  const appPlugin = cap?.Plugins?.App;
  if (!isCapacitorNative() || !appPlugin?.addListener) {
    return () => {};
  }

  let removed = false;
  let listenerHandle: { remove: () => Promise<void> | void } | null = null;

  try {
    const result = appPlugin.addListener('backButton', () => {
      if (!removed) handler();
    });
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<{ remove: () => Promise<void> | void }>)
        .then((handle) => {
          if (removed) {
            Promise.resolve(handle?.remove?.()).catch(() => {});
          } else {
            listenerHandle = handle;
          }
        })
        .catch(() => {});
    } else if (result && typeof (result as { remove?: unknown }).remove === 'function') {
      listenerHandle = result as { remove: () => Promise<void> | void };
    }
  } catch {
    return () => {};
  }

  return () => {
    removed = true;
    try {
      Promise.resolve(listenerHandle?.remove?.()).catch(() => {});
    } catch {
      // Ignore cleanup errors
    }
  };
}

/**
 * Ensures soft keyboard opening on Android/iOS keeps the focused input scrolled
 * cleanly into view above the keyboard.
 */
export function installKeyboardViewportHelper(): () => void {
  if (typeof window === 'undefined') return () => {};

  const scrollFocusedIntoView = () => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      window.setTimeout(() => {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          // Ignore older WebViews
        }
      }, 120);
    }
  };

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
      document.documentElement.classList.add('vegify-input-focused');
      scrollFocusedIntoView();
    }
  };

  const onFocusOut = () => {
    window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (
        !active ||
        (active.tagName !== 'INPUT' && active.tagName !== 'TEXTAREA' && active.tagName !== 'SELECT')
      ) {
        document.documentElement.classList.remove('vegify-input-focused');
      }
    }, 80);
  };

  const vv = window.visualViewport;
  const onViewportResize = () => {
    if (!vv) return;
    const keyboardHeight = Math.max(0, window.innerHeight - vv.height);
    document.documentElement.style.setProperty('--vegify-keyboard-offset', `${keyboardHeight}px`);
    if (keyboardHeight > 120) {
      document.documentElement.classList.add('vegify-keyboard-open');
      scrollFocusedIntoView();
    } else {
      document.documentElement.classList.remove('vegify-keyboard-open');
    }
  };

  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  vv?.addEventListener('resize', onViewportResize);

  return () => {
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    vv?.removeEventListener('resize', onViewportResize);
    document.documentElement.style.removeProperty('--vegify-keyboard-offset');
    document.documentElement.classList.remove('vegify-keyboard-open', 'vegify-input-focused');
  };
}

/**
 * Syncs Capacitor Android appStateChange (background/foreground) with standard
 * browser visibilitychange checks so polling and real-time listeners pause cleanly.
 */
export function subscribeCapacitorLifecycle(onResume: () => void): () => void {
  const cap = getCapacitor();
  const appPlugin = cap?.Plugins?.App;
  if (!isCapacitorNative() || !appPlugin?.addListener) {
    return () => {};
  }

  let removed = false;
  let listenerHandle: { remove: () => Promise<void> | void } | null = null;

  try {
    const result = appPlugin.addListener('appStateChange', (data) => {
      if (removed) return;
      if (data && data.isActive === true) {
        onResume();
      }
    });
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<{ remove: () => Promise<void> | void }>)
        .then((handle) => {
          if (removed) {
            Promise.resolve(handle?.remove?.()).catch(() => {});
          } else {
            listenerHandle = handle;
          }
        })
        .catch(() => {});
    }
  } catch {
    return () => {};
  }

  return () => {
    removed = true;
    try {
      Promise.resolve(listenerHandle?.remove?.()).catch(() => {});
    } catch {
      // Ignore
    }
  };
}
