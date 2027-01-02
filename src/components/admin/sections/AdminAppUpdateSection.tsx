import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useStore } from '../../../context/StoreContext';
import { storeApi } from '../../../services/apiClient';
import {
  fetchAppUpdateConfigFromFirestore,
  isSafeApkDownloadUrl,
  saveAppUpdateConfigToFirestore,
} from '../../../services/appUpdateService';
import {
  AppUpdateConfig,
  DEFAULT_APP_UPDATE_CONFIG,
  DEFAULT_FORCE_UPDATE_MESSAGE_HI,
  DEFAULT_FORCE_UPDATE_TITLE_HI,
  LATER_BUTTON_LABEL_HI,
  OPTIONAL_UPDATE_TITLE_HI,
  UPDATE_BUTTON_LABEL_HI,
  WEBSITE_UPDATE_BANNER_MESSAGE_HI,
} from '../../../types/appUpdate';

interface AdminAppUpdateSectionProps {
  adminToken: string;
  adminId: string;
}

export const AdminAppUpdateSection: React.FC<AdminAppUpdateSectionProps> = ({
  adminToken,
  adminId,
}) => {
  const { showToast } = useStore();
  const { firebaseUser } = useAuth();

  const [latestVersionName, setLatestVersionName] = useState(
    DEFAULT_APP_UPDATE_CONFIG.latestVersionName
  );
  const [latestVersionCode, setLatestVersionCode] = useState(
    String(DEFAULT_APP_UPDATE_CONFIG.latestVersionCode)
  );
  const [minimumSupportedVersionCode, setMinimumSupportedVersionCode] = useState(
    String(DEFAULT_APP_UPDATE_CONFIG.minimumSupportedVersionCode)
  );
  const [apkDownloadUrl, setApkDownloadUrl] = useState(
    DEFAULT_APP_UPDATE_CONFIG.apkDownloadUrl
  );
  const [updateNoticeTitle, setUpdateNoticeTitle] = useState(
    DEFAULT_FORCE_UPDATE_TITLE_HI
  );
  const [updateNoticeMessage, setUpdateNoticeMessage] = useState(
    DEFAULT_FORCE_UPDATE_MESSAGE_HI
  );
  const [forceUpdateEnabled, setForceUpdateEnabled] = useState(false);
  const [optionalUpdateEnabled, setOptionalUpdateEnabled] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | undefined>();
  const [lastUpdatedBy, setLastUpdatedBy] = useState<string | undefined>();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [syncStatus, setSyncStatus] = useState<{
    server: 'unknown' | 'ok' | 'error';
    firestore: 'unknown' | 'ok' | 'error' | 'auth-required';
    note?: string;
  }>({ server: 'unknown', firestore: 'unknown' });

  const applyLoadedConfig = (cfg: AppUpdateConfig) => {
    setLatestVersionName(cfg.latestVersionName);
    setLatestVersionCode(String(cfg.latestVersionCode));
    setMinimumSupportedVersionCode(String(cfg.minimumSupportedVersionCode));
    setApkDownloadUrl(cfg.apkDownloadUrl);
    setUpdateNoticeTitle(cfg.updateNoticeTitle);
    setUpdateNoticeMessage(cfg.updateNoticeMessage);
    setForceUpdateEnabled(cfg.forceUpdateEnabled);
    setOptionalUpdateEnabled(cfg.optionalUpdateEnabled);
    setLastUpdatedAt(cfg.updatedAt);
    setLastUpdatedBy(cfg.updatedBy);
  };

  const loadConfig = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [firestoreCfg, serverRes] = await Promise.all([
        fetchAppUpdateConfigFromFirestore().catch(() => null),
        storeApi.getAppUpdateConfig().catch(() => null),
      ]);
      const chosen = firestoreCfg ?? serverRes?.appUpdateConfig ?? null;
      if (chosen) {
        applyLoadedConfig(chosen);
      }
      setSyncStatus({
        server: serverRes ? 'ok' : 'error',
        firestore: firestoreCfg ? 'ok' : 'unknown',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const parsedLatestCode = Number(latestVersionCode);
    const parsedMinCode = Number(minimumSupportedVersionCode);
    const cleanVersionName = latestVersionName.trim();
    const cleanUrl = apkDownloadUrl.trim();
    const cleanTitle = updateNoticeTitle.trim();
    const cleanMessage = updateNoticeMessage.trim();

    if (!cleanVersionName) {
      setErrorMsg('Latest Version Name डालना जरूरी है (उदा. 1.0.1)।');
      return;
    }
    if (
      !Number.isInteger(parsedLatestCode) ||
      parsedLatestCode < 1 ||
      parsedLatestCode > 1_000_000
    ) {
      setErrorMsg('Latest Version Code 1 से 1000000 के बीच पूर्ण संख्या होना चाहिए।');
      return;
    }
    if (
      !Number.isInteger(parsedMinCode) ||
      parsedMinCode < 1 ||
      parsedMinCode > 1_000_000
    ) {
      setErrorMsg(
        'Minimum Supported Version Code 1 से 1000000 के बीच पूर्ण संख्या होना चाहिए।'
      );
      return;
    }
    if (parsedMinCode > parsedLatestCode) {
      setErrorMsg(
        'Minimum Supported Version Code, Latest Version Code से बड़ा नहीं हो सकता।'
      );
      return;
    }
    if (cleanUrl && !isSafeApkDownloadUrl(cleanUrl)) {
      setErrorMsg(
        'APK Download URL एक सुरक्षित https:// लिंक होना चाहिए (http:, javascript:, या data: लिंक अनुमत नहीं हैं)।'
      );
      return;
    }
    if (!cleanTitle || !cleanMessage) {
      setErrorMsg('Update Notice Title और Message दोनों भरें।');
      return;
    }
    if ((forceUpdateEnabled || optionalUpdateEnabled) && !cleanUrl) {
      setErrorMsg(
        'Force या Optional Update चालू करने से पहले आधिकारिक HTTPS APK Download URL दर्ज करें।'
      );
      return;
    }

    const nextConfig: AppUpdateConfig = {
      latestVersionName: cleanVersionName,
      latestVersionCode: parsedLatestCode,
      minimumSupportedVersionCode: parsedMinCode,
      apkDownloadUrl: cleanUrl,
      updateNoticeTitle: cleanTitle,
      updateNoticeMessage: cleanMessage,
      forceUpdateEnabled,
      optionalUpdateEnabled,
    };

    setSaving(true);
    let serverOk = false;
    let firestoreOk = false;
    let firestoreState: 'ok' | 'error' | 'auth-required' = 'unknown' as 'error';
    let firestoreNote = '';

    try {
      const serverSaved = await storeApi.saveAppUpdateConfig(
        adminToken,
        nextConfig
      );
      serverOk = true;
      setLastUpdatedAt(serverSaved.appUpdateConfig.updatedAt);
      setLastUpdatedBy(serverSaved.appUpdateConfig.updatedBy);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Server पर App Update settings सेव नहीं हो सकीं।'
      );
    }

    if (!firebaseUser) {
      firestoreState = 'auth-required';
      firestoreNote =
        'लाइव Firebase (Firestore) सिंक के लिए कृपया इस ब्राउज़र में Admin Google अकाउंट (ashuofficial2093@gmail.com) से साइन इन करें।';
    } else {
      try {
        await saveAppUpdateConfigToFirestore(
          nextConfig,
          firebaseUser.email || adminId || 'admin'
        );
        firestoreOk = true;
        firestoreState = 'ok';
      } catch (err) {
        firestoreState = 'error';
        firestoreNote =
          err instanceof Error
            ? `Firestore सिंक त्रुटि: ${err.message}`
            : 'Firestore में अपडेट सेव नहीं हो सका (जाँचें कि आप Admin Google अकाउंट से साइन इन हैं)।';
      }
    }

    setSyncStatus({
      server: serverOk ? 'ok' : 'error',
      firestore: firestoreState,
      note: firestoreNote || undefined,
    });

    if (serverOk && firestoreOk) {
      showToast(
        'App Update settings saved & synced live to Firebase + Server!',
        'success'
      );
    } else if (serverOk) {
      showToast(
        'Saved to server API. Sign in with Firebase Admin Google account to sync live to Firestore.',
        'info'
      );
    }
    setSaving(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-extrabold tracking-tight text-[#132219] flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-[#157A45]" />
            APP UPDATE MANAGEMENT
          </h2>
          <p className="mt-1 text-[13px] text-[#526058]">
            Control Android APK Force Update &amp; Optional Update notices remotely without editing code or rebuilding the APK.
          </p>
        </div>
        <button
          type="button"
          onClick={loadConfig}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[12.5px] font-semibold text-[#2C3A32] hover:border-[#157A45] cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      {/* Sync status bar */}
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 border font-semibold ${
            syncStatus.server === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : syncStatus.server === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-[#F6F8F5] border-[#E1E8E2] text-[#526058]'
          }`}
        >
          <Cloud className="h-3.5 w-3.5" />
          Backend Order Check: {syncStatus.server === 'ok' ? 'Synced' : syncStatus.server === 'error' ? 'Error' : 'Ready'}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 border font-semibold ${
            syncStatus.firestore === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : syncStatus.firestore === 'auth-required'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : syncStatus.firestore === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-[#F6F8F5] border-[#E1E8E2] text-[#526058]'
          }`}
        >
          {syncStatus.firestore === 'ok' ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <CloudOff className="h-3.5 w-3.5" />
          )}
          Firebase Live Sync:{' '}
          {syncStatus.firestore === 'ok'
            ? 'Live'
            : syncStatus.firestore === 'auth-required'
              ? 'Admin Google Sign-In Required'
              : syncStatus.firestore === 'error'
                ? 'Sync Error'
                : firebaseUser
                  ? 'Connected'
                  : 'Not Signed In'}
        </span>
        {lastUpdatedAt && (
          <span className="text-[#6A776F]">
            Last updated: {new Date(lastUpdatedAt).toLocaleString()}
            {lastUpdatedBy ? ` by ${lastUpdatedBy}` : ''}
          </span>
        )}
      </div>

      {syncStatus.note && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-[12.5px] text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
          <span>{syncStatus.note}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-[13px] text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleSave}
          className="xl:col-span-7 bg-white rounded-2xl border border-[#E6E1D3] p-5 space-y-4 shadow-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block">
              <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
                Latest Version Name
              </span>
              <input
                type="text"
                value={latestVersionName}
                onChange={(e) => setLatestVersionName(e.target.value)}
                placeholder="1.0.1"
                maxLength={40}
                className="w-full h-10 rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 text-[13.5px] text-[#132219] focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
              />
            </label>

            <label className="block">
              <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
                Latest Version Code
              </span>
              <input
                type="number"
                min={1}
                max={1000000}
                step={1}
                value={latestVersionCode}
                onChange={(e) => setLatestVersionCode(e.target.value)}
                className="w-full h-10 rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 text-[13.5px] text-[#132219] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
              />
            </label>

            <label className="block">
              <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
                Min Supported Code
              </span>
              <input
                type="number"
                min={1}
                max={1000000}
                step={1}
                value={minimumSupportedVersionCode}
                onChange={(e) => setMinimumSupportedVersionCode(e.target.value)}
                className="w-full h-10 rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 text-[13.5px] text-[#132219] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
              APK Download URL (HTTPS only)
            </span>
            <input
              type="url"
              value={apkDownloadUrl}
              onChange={(e) => setApkDownloadUrl(e.target.value)}
              placeholder="https://example.com/releases/VEGIFY-latest.apk"
              maxLength={1000}
              className="w-full h-10 rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 text-[13.5px] text-[#132219] focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
            />
            <span className="mt-1 block text-[11px] text-[#6A776F]">
              केवल सुरक्षित <code>https://</code> APK डाउनलोड लिंक दर्ज करें। नया APK उसी package ID{' '}
              <code>com.vegify.store</code> और उसी signing key से sign होना चाहिए।
            </span>
          </label>

          <label className="block">
            <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
              Update Notice Title
            </span>
            <input
              type="text"
              value={updateNoticeTitle}
              onChange={(e) => setUpdateNoticeTitle(e.target.value)}
              maxLength={140}
              className="w-full h-10 rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 text-[13.5px] text-[#132219] focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
            />
          </label>

          <label className="block">
            <span className="block text-[12px] font-bold text-[#2C3A32] mb-1">
              Update Notice Message
            </span>
            <textarea
              rows={4}
              value={updateNoticeMessage}
              onChange={(e) => setUpdateNoticeMessage(e.target.value)}
              maxLength={800}
              className="w-full rounded-xl border border-[#D9D3C3] bg-[#FCFBF7] px-3 py-2.5 text-[13.5px] text-[#132219] focus:outline-none focus:ring-2 focus:ring-[#157A45]/30 focus:border-[#157A45]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-start justify-between gap-3 rounded-2xl border border-[#E6E1D3] bg-[#FCFBF7] p-3.5 cursor-pointer">
              <div>
                <div className="text-[13px] font-bold text-[#132219] flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  Force Update
                </div>
                <div className="text-[11px] text-[#526058] mt-0.5">
                  पुराने Android ऐप को ब्लॉक करेगा और नया ऑर्डर कन्फर्म नहीं होने देगा।
                </div>
              </div>
              <input
                type="checkbox"
                checked={forceUpdateEnabled}
                onChange={(e) => setForceUpdateEnabled(e.target.checked)}
                className="mt-1 h-4.5 w-4.5 accent-[#157A45] cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-start justify-between gap-3 rounded-2xl border border-[#E6E1D3] bg-[#FCFBF7] p-3.5 cursor-pointer">
              <div>
                <div className="text-[13px] font-bold text-[#132219] flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-[#157A45]" />
                  Optional Update
                </div>
                <div className="text-[11px] text-[#526058] mt-0.5">
                  UPDATE NOW और LATER बटन दिखाएगा ताकि ग्राहक बाद में भी अपडेट कर सके।
                </div>
              </div>
              <input
                type="checkbox"
                checked={optionalUpdateEnabled}
                onChange={(e) => setOptionalUpdateEnabled(e.target.checked)}
                className="mt-1 h-4.5 w-4.5 accent-[#157A45] cursor-pointer shrink-0"
              />
            </label>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || loading}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#157A45] hover:bg-[#0F5C33] text-white text-[13.5px] font-bold shadow-sm shadow-[#157A45]/20 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save App Update Settings'}
            </button>
          </div>
        </form>

        {/* Live Notice Preview */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-[#E6E1D3] p-5 space-y-4 shadow-xs">
          <div className="text-[12px] font-bold uppercase tracking-wide text-[#526058]">
            Live Notice Preview (Android APK)
          </div>

          <div className="rounded-2xl border border-[#E1E8E2] bg-[#FCFBF7] p-4 space-y-3">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#157A45]/10 px-2.5 py-0.5 text-[10.5px] font-bold text-[#157A45]">
              {forceUpdateEnabled
                ? 'FORCE UPDATE BLOCKING NOTICE'
                : optionalUpdateEnabled
                  ? 'OPTIONAL UPDATE NOTICE'
                  : 'UPDATE NOTICES CURRENTLY OFF'}
            </div>
            <div className="text-[16px] font-extrabold text-[#132219] leading-snug">
              {!forceUpdateEnabled && optionalUpdateEnabled
                ? updateNoticeTitle === DEFAULT_FORCE_UPDATE_TITLE_HI || !updateNoticeTitle
                  ? OPTIONAL_UPDATE_TITLE_HI
                  : updateNoticeTitle
                : updateNoticeTitle || DEFAULT_FORCE_UPDATE_TITLE_HI}
            </div>
            <p className="text-[12.5px] text-[#435249] leading-relaxed">
              {updateNoticeMessage || DEFAULT_FORCE_UPDATE_MESSAGE_HI}
            </p>
            <div className="text-[11.5px] text-[#6A776F] tabular-nums">
              Latest: <strong>v{latestVersionName || '1.0.0'}</strong> (Code{' '}
              {latestVersionCode || '1'}) · Min Supported Code:{' '}
              <strong>{minimumSupportedVersionCode || '1'}</strong>
            </div>
            <div className="flex gap-2 pt-1">
              {!forceUpdateEnabled && optionalUpdateEnabled && (
                <div className="flex-1 h-9 rounded-xl bg-[#ECE8DA] text-[#2C3A32] text-[12px] font-bold flex items-center justify-center">
                  {LATER_BUTTON_LABEL_HI}
                </div>
              )}
              <div className="flex-1 h-9 rounded-xl bg-[#157A45] text-white text-[12px] font-bold flex items-center justify-center gap-1.5">
                <Download className="h-3.5 w-3.5" />
                {UPDATE_BUTTON_LABEL_HI}
              </div>
            </div>
          </div>

          <div className="pt-1 space-y-2">
            <div className="flex items-center justify-between text-[12px] font-bold uppercase tracking-wide text-[#526058]">
              <span>Website Update Banner Preview</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  (forceUpdateEnabled || optionalUpdateEnabled) &&
                  isSafeApkDownloadUrl(apkDownloadUrl.trim())
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-[#ECE8DA] text-[#526058]'
                }`}
              >
                {(forceUpdateEnabled || optionalUpdateEnabled) &&
                isSafeApkDownloadUrl(apkDownloadUrl.trim())
                  ? 'LIVE ON WEBSITE'
                  : 'HIDDEN'}
              </span>
            </div>
            <div className="rounded-2xl border border-[#CBE5D6] bg-[#E9F4EE] p-3.5 space-y-2.5">
              <p className="text-[12.5px] font-bold text-[#132219] leading-snug">
                {WEBSITE_UPDATE_BANNER_MESSAGE_HI}
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-[#435249] tabular-nums">
                  Android APK v{latestVersionName || '1.0.0'}
                </span>
                <span className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-[#157A45] text-white text-[11px] font-bold">
                  <Download className="h-3 w-3" />
                  {UPDATE_BUTTON_LABEL_HI}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#F6F8F5] border border-[#E1E8E2] p-3.5 text-[11.5px] text-[#435249] space-y-1.5">
            <div className="font-bold text-[#132219]">
              APK Compatibility Checklist
            </div>
            <div>• Package ID (applicationId): <code>com.vegify.store</code> (कभी न बदलें)</div>
            <div>• हर नई APK रिलीज़ में <code>versionCode</code> +1 बढ़ाएँ</div>
            <div>• पुरानी release signing key सुरक्षित रखें ताकि ग्राहक का Login/Cart/Data सुरक्षित रहे</div>
          </div>
        </div>
      </div>
    </div>
  );
};
