import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  APP_UPDATE_CONFIG_COLLECTION,
  APP_UPDATE_CONFIG_DOC_ID,
  AppUpdateConfig,
  AppUpdateEvaluation,
  DEFAULT_APP_UPDATE_CONFIG,
  DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  DEFAULT_FORCE_UPDATE_TITLE_HI,
  OPTIONAL_UPDATE_TITLE_HI,
  UPDATE_BUTTON_LABEL_HI,
  WEBSITE_UPDATE_BANNER_MESSAGE_HI,
  WebsiteUpdateBannerEvaluation,
} from '../types/appUpdate';
import { resolveApiUrl } from './apiClient';
import { getInstalledAppInfo } from './nativeShell';

const DISMISSED_OPTIONAL_KEY = 'vegify_dismissed_optional_version_code';
const DISMISSED_WEB_BANNER_KEY = 'vegify_dismissed_web_banner_version_code';

export function isSafeApkDownloadUrl(raw: string): boolean {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return false;
  if (trimmed.length > 1000) return false;
  // Block non-HTTPS schemes, javascript:, data:, relative URLs, whitespace, and control chars
  if (!/^https:\/\/[^\s<>"]+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeVersionCode(val: unknown, fallback = 1): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const intVal = Math.floor(num);
  if (intVal < 1) return fallback;
  return Math.min(1_000_000, intVal);
}

export function normalizeVersionName(val: unknown, fallback = '1.0.0'): string {
  const str = String(val ?? '').trim();
  if (!str) return fallback;
  return str.slice(0, 40);
}

function formatUpdatedAt(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') return raw;
  if (raw instanceof Timestamp) return raw.toDate().toISOString();
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'toDate' in raw &&
    typeof (raw as { toDate: () => Date }).toDate === 'function'
  ) {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function sanitizeAppUpdateConfig(
  raw: Partial<Record<keyof AppUpdateConfig, unknown>> | null | undefined
): AppUpdateConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_UPDATE_CONFIG };
  }
  const latestVersionCode = normalizeVersionCode(
    raw.latestVersionCode,
    DEFAULT_APP_UPDATE_CONFIG.latestVersionCode
  );
  const rawMin = normalizeVersionCode(
    raw.minimumSupportedVersionCode,
    DEFAULT_APP_UPDATE_CONFIG.minimumSupportedVersionCode
  );
  const minimumSupportedVersionCode = Math.min(rawMin, latestVersionCode);
  const rawUrl = String(raw.apkDownloadUrl ?? '').trim();
  const apkDownloadUrl = isSafeApkDownloadUrl(rawUrl) ? rawUrl : '';
  const updateNoticeTitle =
    String(raw.updateNoticeTitle ?? '').trim().slice(0, 140) ||
    DEFAULT_FORCE_UPDATE_TITLE_HI;
  const updateNoticeMessage =
    String(raw.updateNoticeMessage ?? '').trim().slice(0, 800) ||
    DEFAULT_FORCE_UPDATE_MESSAGE_HI;

  return {
    latestVersionName: normalizeVersionName(
      raw.latestVersionName,
      DEFAULT_APP_UPDATE_CONFIG.latestVersionName
    ),
    latestVersionCode,
    minimumSupportedVersionCode,
    apkDownloadUrl,
    updateNoticeTitle,
    updateNoticeMessage,
    forceUpdateEnabled: Boolean(raw.forceUpdateEnabled),
    optionalUpdateEnabled: Boolean(raw.optionalUpdateEnabled),
    updatedAt: formatUpdatedAt(raw.updatedAt),
    updatedBy:
      typeof raw.updatedBy === 'string' && raw.updatedBy.trim()
        ? raw.updatedBy.trim().slice(0, 160)
        : undefined,
  };
}

export function evaluateAppUpdateStatus(params: {
  installedVersionCode: number;
  installedVersionName: string;
  config: AppUpdateConfig | null;
  isNativeAndroid: boolean;
  isOnline: boolean;
  dismissedVersionCode?: number | null;
}): AppUpdateEvaluation {
  const installedVersionCode = normalizeVersionCode(params.installedVersionCode, 1);
  const installedVersionName = normalizeVersionName(params.installedVersionName, '1.0.0');
  const cfg = params.config ? sanitizeAppUpdateConfig(params.config) : null;

  const base: AppUpdateEvaluation = {
    status: 'up-to-date',
    installedVersionName,
    installedVersionCode,
    latestVersionName: cfg?.latestVersionName ?? installedVersionName,
    latestVersionCode: cfg?.latestVersionCode ?? installedVersionCode,
    minimumSupportedVersionCode: cfg?.minimumSupportedVersionCode ?? 1,
    apkDownloadUrl: cfg?.apkDownloadUrl ?? '',
    title: cfg?.updateNoticeTitle ?? DEFAULT_FORCE_UPDATE_TITLE_HI,
    message: cfg?.updateNoticeMessage ?? DEFAULT_FORCE_UPDATE_MESSAGE_HI,
    isBlocked: false,
    canDismiss: true,
    reason: 'none',
  };

  // Web/PWA builds use Service Worker updates (PWAUpdateBanner), not APK Force Update.
  if (!params.isNativeAndroid) {
    return { ...base, status: 'web-skipped' };
  }

  // Never falsely mark an app outdated while offline or before remote config is loaded.
  if (!params.isOnline || !cfg) {
    return { ...base, status: 'offline-skipped' };
  }

  // 1) Mandatory minimumSupportedVersionCode check (always blocks outdated APKs).
  if (installedVersionCode < cfg.minimumSupportedVersionCode) {
    return {
      ...base,
      status: 'force-update',
      isBlocked: true,
      canDismiss: false,
      reason: 'below-min-version',
    };
  }

  // 2) Admin Force Update toggle ON and app is behind latestVersionCode.
  if (cfg.forceUpdateEnabled && installedVersionCode < cfg.latestVersionCode) {
    return {
      ...base,
      status: 'force-update',
      isBlocked: true,
      canDismiss: false,
      reason: 'force-flag-outdated',
    };
  }

  // 3) Optional Update toggle ON and app is behind latestVersionCode (dismissible).
  if (cfg.optionalUpdateEnabled && installedVersionCode < cfg.latestVersionCode) {
    const dismissed =
      typeof params.dismissedVersionCode === 'number' &&
      params.dismissedVersionCode >= cfg.latestVersionCode;
    if (!dismissed) {
      const optionalTitle =
        cfg.updateNoticeTitle === DEFAULT_FORCE_UPDATE_TITLE_HI
          ? OPTIONAL_UPDATE_TITLE_HI
          : cfg.updateNoticeTitle;
      return {
        ...base,
        status: 'optional-update',
        title: optionalTitle,
        isBlocked: false,
        canDismiss: true,
        reason: 'optional-outdated',
      };
    }
  }

  return { ...base, status: 'up-to-date' };
}

/**
 * Evaluates whether the non-blocking Website Update Banner should be shown
 * on web/PWA browsers. The website cannot reliably detect every installed APK,
 * so this banner only reflects Admin-published Android APK release settings.
 */
export function evaluateWebsiteUpdateBanner(params: {
  config: AppUpdateConfig | null;
  isNativeAndroid: boolean;
  isOnline: boolean;
  dismissedBannerVersionCode?: number | null;
}): WebsiteUpdateBannerEvaluation {
  const cfg = params.config ? sanitizeAppUpdateConfig(params.config) : null;
  const empty: WebsiteUpdateBannerEvaluation = {
    shouldShow: false,
    hasActiveUpdate: false,
    isForceReminder: false,
    message: WEBSITE_UPDATE_BANNER_MESSAGE_HI,
    buttonLabel: UPDATE_BUTTON_LABEL_HI,
    latestVersionName: cfg?.latestVersionName ?? '1.0.0',
    latestVersionCode: cfg?.latestVersionCode ?? 1,
    apkDownloadUrl: '',
  };

  if (params.isNativeAndroid || !params.isOnline || !cfg) {
    return empty;
  }

  const hasSafeApk = isSafeApkDownloadUrl(cfg.apkDownloadUrl);
  const hasActiveUpdate =
    hasSafeApk && (cfg.forceUpdateEnabled || cfg.optionalUpdateEnabled);

  if (!hasActiveUpdate) {
    return { ...empty, hasActiveUpdate: false };
  }

  const dismissed =
    typeof params.dismissedBannerVersionCode === 'number' &&
    params.dismissedBannerVersionCode >= cfg.latestVersionCode;

  return {
    shouldShow: !dismissed,
    hasActiveUpdate: true,
    isForceReminder: cfg.forceUpdateEnabled,
    message: WEBSITE_UPDATE_BANNER_MESSAGE_HI,
    buttonLabel: UPDATE_BUTTON_LABEL_HI,
    latestVersionName: cfg.latestVersionName,
    latestVersionCode: cfg.latestVersionCode,
    apkDownloadUrl: cfg.apkDownloadUrl,
  };
}

export function getDismissedOptionalVersionCode(): number | null {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_OPTIONAL_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function setDismissedOptionalVersionCode(versionCode: number): void {
  try {
    window.sessionStorage.setItem(DISMISSED_OPTIONAL_KEY, String(normalizeVersionCode(versionCode)));
  } catch {
    // Ignore storage errors
  }
}

export function getDismissedWebsiteBannerVersionCode(): number | null {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_WEB_BANNER_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function setDismissedWebsiteBannerVersionCode(versionCode: number): void {
  try {
    window.sessionStorage.setItem(
      DISMISSED_WEB_BANNER_KEY,
      String(normalizeVersionCode(versionCode))
    );
  } catch {
    // Ignore storage errors
  }
}

export function subscribeAppUpdateConfig(
  onData: (config: AppUpdateConfig | null, source: 'firestore') => void,
  onError?: (err: Error) => void
): () => void {
  const ref = doc(db, APP_UPDATE_CONFIG_COLLECTION, APP_UPDATE_CONFIG_DOC_ID);
  return onSnapshot(
    ref,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null, 'firestore');
        return;
      }
      onData(
        sanitizeAppUpdateConfig(snapshot.data() as Record<string, unknown>),
        'firestore'
      );
    },
    (err) => {
      if (onError) onError(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function fetchAppUpdateConfigFromFirestore(): Promise<AppUpdateConfig | null> {
  const ref = doc(db, APP_UPDATE_CONFIG_COLLECTION, APP_UPDATE_CONFIG_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return sanitizeAppUpdateConfig(snap.data() as Record<string, unknown>);
}

export async function fetchAppUpdateConfigFromServer(): Promise<AppUpdateConfig | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(resolveApiUrl('/api/store/app-update'), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      appUpdateConfig?: Record<string, unknown>;
    } | null;
    if (!data || !data.appUpdateConfig) return null;
    return sanitizeAppUpdateConfig(data.appUpdateConfig);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function saveAppUpdateConfigToFirestore(
  config: AppUpdateConfig,
  updatedBy: string
): Promise<AppUpdateConfig> {
  const sanitized = sanitizeAppUpdateConfig({ ...config, updatedBy });
  const rawUrl = String(config.apkDownloadUrl ?? '').trim();
  if (rawUrl && !isSafeApkDownloadUrl(rawUrl)) {
    throw new Error('APK Download URL must be a valid https:// link.');
  }
  const ref = doc(db, APP_UPDATE_CONFIG_COLLECTION, APP_UPDATE_CONFIG_DOC_ID);
  const payload = {
    latestVersionName: sanitized.latestVersionName,
    latestVersionCode: sanitized.latestVersionCode,
    minimumSupportedVersionCode: sanitized.minimumSupportedVersionCode,
    apkDownloadUrl: rawUrl ? rawUrl : '',
    updateNoticeTitle: sanitized.updateNoticeTitle,
    updateNoticeMessage: sanitized.updateNoticeMessage,
    forceUpdateEnabled: sanitized.forceUpdateEnabled,
    optionalUpdateEnabled: sanitized.optionalUpdateEnabled,
    updatedBy: String(updatedBy || 'admin').slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return { ...sanitized, updatedAt: new Date().toISOString() };
}

export function openApkDownloadUrl(rawUrl: string): { ok: boolean; error?: string } {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error:
        'अपडेट APK लिंक अभी सेट नहीं है। कृपया थोड़ी देर बाद फिर से कोशिश करें या VEGIFY सहायता से संपर्क करें।',
    };
  }
  if (!isSafeApkDownloadUrl(trimmed)) {
    return {
      ok: false,
      error:
        'अपडेट लिंक सुरक्षित (HTTPS) नहीं है। सुरक्षा कारणों से इसे नहीं खोला गया।',
    };
  }
  try {
    const anchor = document.createElement('a');
    anchor.href = trimmed;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer external';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      try {
        document.body.removeChild(anchor);
      } catch {
        // Ignore cleanup errors
      }
    }, 500);
    return { ok: true };
  } catch {
    try {
      window.location.assign(trimmed);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error:
          'डाउनलोड लिंक खोलने में समस्या आई। कृपया अपने मोबाइल ब्राउज़र से आधिकारिक VEGIFY APK डाउनलोड करें।',
      };
    }
  }
}

export async function getClientVersionHeaders(): Promise<Record<string, string>> {
  try {
    const info = await getInstalledAppInfo();
    return {
      'x-vegify-platform': info.platform,
      'x-vegify-version-code': String(info.versionCode),
      'x-vegify-version-name': info.versionName,
    };
  } catch {
    return {};
  }
}
