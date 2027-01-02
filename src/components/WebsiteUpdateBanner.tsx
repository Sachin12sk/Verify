import React, { useState } from 'react';
import { AlertTriangle, Download, Smartphone, X } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { openApkDownloadUrl } from '../services/appUpdateService';

/**
 * Non-blocking Website Update Reminder Banner.
 * Displayed only on web/PWA browsers when Admin has enabled an active Android
 * APK update with a validated HTTPS download URL.
 * Honestly discloses that websites cannot automatically inspect installed APKs.
 */
export const WebsiteUpdateBanner: React.FC = () => {
  const { websiteBanner, dismissWebsiteBanner } = useAppUpdate();
  const [downloadError, setDownloadError] = useState('');
  const [downloadStarted, setDownloadStarted] = useState(false);

  if (!websiteBanner.shouldShow) {
    return null;
  }

  const handleUpdateClick = () => {
    setDownloadError('');
    const result = openApkDownloadUrl(websiteBanner.apkDownloadUrl);
    if (!result.ok) {
      setDownloadError(
        result.error ||
          'अपडेट APK लिंक खोलने में समस्या आई। कृपया थोड़ी देर बाद फिर प्रयास करें।'
      );
      return;
    }
    setDownloadStarted(true);
  };

  return (
    <div
      role="region"
      aria-label="VEGIFY Android App Update Notice"
      className={`border-b px-4 py-2.5 transition-colors ${
        websiteBanner.isForceReminder
          ? 'bg-emerald-50 border-emerald-300'
          : 'bg-[#E9F4EE] border-[#CBE5D6]'
      }`}
    >
      <div className="mx-auto max-w-7xl flex flex-col gap-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 h-8 w-8 rounded-xl bg-[#157A45] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Smartphone className="h-4 w-4" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[#132219] leading-snug">
                {websiteBanner.message}
              </p>
              <p className="mt-0.5 text-[11px] text-[#435249] leading-snug">
                Android APK v{websiteBanner.latestVersionName} (Code{' '}
                {websiteBanner.latestVersionCode}) • अगर आपके फोन में VEGIFY ऐप पहले से इंस्टॉल है तो डाउनलोड कर सामान्य Android इंस्टॉलर से अपडेट करें।
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 pl-10 sm:pl-0">
            <button
              type="button"
              onClick={handleUpdateClick}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#157A45] hover:bg-[#0F5C33] active:scale-[0.98] text-white text-[12.5px] font-bold shadow-xs shadow-[#157A45]/20 transition-all whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={2.3} />
              <span>{websiteBanner.buttonLabel}</span>
            </button>
            <button
              type="button"
              onClick={dismissWebsiteBanner}
              aria-label="अपडेट सूचना बंद करें"
              className="h-8 w-8 rounded-lg bg-white/80 hover:bg-white border border-[#CBE5D6] text-[#435249] hover:text-[#132219] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {downloadError && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[12px] text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>{downloadError}</span>
          </div>
        )}

        {downloadStarted && (
          <div className="rounded-xl bg-white/90 border border-[#CBE5D6] px-3 py-2 text-[11.5px] text-[#0F5C33] leading-snug">
            आधिकारिक VEGIFY APK डाउनलोड शुरू हो गया है। पूरा होने पर APK खोलकर{' '}
            <strong>Install</strong> दबाएँ (जरूरत पड़ने पर{' '}
            <strong>Settings → Install unknown apps → Allow from this source</strong>{' '}
            चालू करें)। आपका Login, Cart और Order History सुरक्षित रहेगा।
          </div>
        )}
      </div>
    </div>
  );
};
