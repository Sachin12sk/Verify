import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  HelpCircle,
  MoreVertical,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { openApkDownloadUrl } from '../services/appUpdateService';
import { isCapacitorNative } from '../services/nativeShell';
import { INSTALL_APP_LABEL_HI, UPDATE_APP_LABEL_HI } from '../types/appUpdate';

interface PWAInstallButtonProps {
  variant?: 'header' | 'mobile-bar' | 'footer';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const { websiteBanner } = useAppUpdate();
  const [showGuide, setShowGuide] = useState(false);
  const [dismissNotice, setDismissNotice] = useState(false);
  const [apkError, setApkError] = useState('');

  // Never show browser install UI when already running inside native Capacitor APK
  if (isCapacitorNative()) {
    return null;
  }

  const hasApkUpdate = websiteBanner.hasActiveUpdate;

  // Hide when PWA is already installed unless there is an active APK update notice for footer/header
  if (isInstalled && !hasApkUpdate) {
    return null;
  }

  const handleOpenApkUpdate = () => {
    setApkError('');
    const result = openApkDownloadUrl(websiteBanner.apkDownloadUrl);
    if (!result.ok) {
      setApkError(
        result.error ||
          'अपडेट APK लिंक खोलने में समस्या आई। कृपया थोड़ी देर बाद फिर प्रयास करें।'
      );
    }
  };

  const handleNativeInstall = async () => {
    setDismissNotice(false);
    const outcome = await install();
    if (outcome === 'dismissed') {
      setDismissNotice(true);
    } else if (outcome === 'unavailable') {
      setShowGuide(true);
    }
    // On 'accepted', usePWAInstall sets isInstalled=true only after browser acceptance/appinstalled
  };

  // Determine whether we have a genuine native install prompt from the browser
  const hasNativePrompt = isInstallable;

  // On desktop when neither native install prompt nor APK update is available, hide header/mobile-bar buttons
  if (!hasNativePrompt && !hasApkUpdate && !isIOS && !isAndroid && variant !== 'footer') {
    return null;
  }

  const nativeGreenClasses =
    variant === 'footer'
      ? 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
      : variant === 'mobile-bar'
        ? 'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
        : 'inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#157A45] text-white text-[12.5px] font-semibold hover:bg-[#0F5C33] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-sm shadow-[#157A45]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45] focus-visible:ring-offset-2';

  const secondaryGuideClasses =
    variant === 'footer'
      ? 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[#435249] text-[12px] font-medium hover:border-[#157A45] hover:text-[#157A45] transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'mobile-bar'
        ? 'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-[#CBE5D6] text-[#0F5C33] text-[11.5px] font-semibold hover:bg-[#F5F3EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        : 'inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-[#CBE5D6] text-[#0F5C33] text-[12px] font-semibold hover:bg-[#E9F4EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const guideLabel = isIOS ? 'Add to Home Screen' : INSTALL_APP_LABEL_HI;

  const updateButton = hasApkUpdate ? (
    <button
      type="button"
      onClick={handleOpenApkUpdate}
      aria-label={UPDATE_APP_LABEL_HI}
      className={
        variant === 'footer'
          ? 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F5C33] text-white text-[12px] font-semibold hover:bg-[#0A4225] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
          : 'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F5C33] text-white text-[11.5px] font-semibold hover:bg-[#0A4225] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
      }
    >
      <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
      <span>{UPDATE_APP_LABEL_HI}</span>
    </button>
  ) : null;

  const triggerElement = isInstalled ? (
    updateButton
  ) : hasNativePrompt ? (
    <button
      type="button"
      onClick={handleNativeInstall}
      aria-label={INSTALL_APP_LABEL_HI}
      className={nativeGreenClasses}
    >
      <span aria-hidden="true" className="leading-none text-[13px]">
        ⬇
      </span>
      <span>{INSTALL_APP_LABEL_HI}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setShowGuide(true)}
      aria-label={isIOS ? 'iPhone Safari installation instructions' : 'Manual app installation instructions'}
      className={secondaryGuideClasses}
    >
      {isIOS ? (
        <Share className="h-3.5 w-3.5 shrink-0 text-[#157A45]" strokeWidth={2.2} />
      ) : (
        <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#157A45]" strokeWidth={2.2} />
      )}
      <span>{guideLabel}</span>
    </button>
  );

  return (
    <>
      {variant === 'mobile-bar' ? (
        <div
          className={`md:hidden border-b px-4 py-1.5 ${
            hasNativePrompt
              ? 'border-[#CBE5D6] bg-[#E9F4EE]'
              : 'border-[#E6E1D3] bg-[#F5F3EB]'
          }`}
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 min-w-0 text-[11.5px] font-medium truncate ${
                hasNativePrompt ? 'text-[#0F5C33]' : 'text-[#435249]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span className="truncate">
                {dismissNotice
                  ? 'Install cancelled — you can install anytime'
                  : hasNativePrompt
                    ? 'Install ready for fast access'
                    : isIOS
                      ? 'Add VEGIFY to your iPhone Home Screen'
                      : 'How to add VEGIFY to your phone'}
              </span>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {triggerElement}
              {!isInstalled && updateButton}
            </div>
          </div>
        </div>
      ) : (
        <div className="inline-flex items-center gap-2">
          {triggerElement}
          {!isInstalled && variant === 'footer' && updateButton}
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/55 backdrop-blur-xs p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-[#E6E1D3] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-install-guide-title"
                  className="font-display text-[17px] font-bold text-[#132219]"
                >
                  {isIOS
                    ? 'Install VEGIFY on iPhone'
                    : isAndroid
                      ? 'Install VEGIFY on Android Chrome'
                      : 'Install VEGIFY App'}
                </h3>
                <p className="text-[12px] text-[#526058] mt-0.5">
                  {isIOS
                    ? 'iPhone (Safari) में ऐप जोड़ने का तरीका'
                    : 'ब्राउज़र में सीधे इंस्टॉल प्रॉम्प्ट उपलब्ध नहीं होने पर ये स्टेप अपनाएँ'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] hover:text-[#132219] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-3 text-[13px] text-[#435249] leading-relaxed">
                <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 space-y-1.5">
                  <div className="font-semibold text-[#132219]">English (Safari)</div>
                  <p>
                    1. Open VEGIFY in <strong>Safari</strong>.
                    <br />
                    2. Tap the{' '}
                    <Share className="inline h-3.5 w-3.5 mx-0.5 text-[#157A45]" />{' '}
                    <strong>Share</strong> button.
                    <br />
                    3. Choose <strong>Add to Home Screen</strong> → tap{' '}
                    <strong>Add</strong>.
                  </p>
                </div>
                <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] p-3 space-y-1.5 text-[#0F5C33]">
                  <div className="font-semibold">हिन्दी</div>
                  <p>
                    1. Safari में <strong>Share</strong> बटन दबाएँ।
                    <br />
                    2. <strong>Add to Home Screen</strong> चुनें।
                    <br />
                    3. ऊपर दाएँ <strong>Add</strong> दबाएँ।
                  </p>
                </div>
              </div>
            ) : isAndroid ? (
              <div className="space-y-3 text-[13px] text-[#435249] leading-relaxed">
                <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 space-y-1.5">
                  <div className="font-semibold text-[#132219]">English (Android Chrome)</div>
                  <p>
                    1. Open the deployed HTTPS VEGIFY URL directly in{' '}
                    <strong>Google Chrome</strong> (not inside an embedded preview or in-app browser).
                    <br />
                    2. Tap the{' '}
                    <MoreVertical className="inline h-3.5 w-3.5 mx-0.5 text-[#157A45]" />{' '}
                    <strong>three-dot menu</strong> at the top right.
                    <br />
                    3. Tap <strong>Install app</strong> or{' '}
                    <strong>Add to Home screen</strong>, then confirm.
                  </p>
                </div>
                <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] p-3 space-y-1.5 text-[#0F5C33]">
                  <div className="font-semibold">हिन्दी</div>
                  <p>
                    1. VEGIFY की HTTPS वेबसाइट सीधे <strong>Google Chrome</strong> में खोलें।
                    <br />
                    2. ऊपर दाएँ तीन डॉट (⋮) मेन्यू दबाएँ।
                    <br />
                    3. <strong>Install app</strong> या <strong>Add to Home screen</strong> चुनकर पुष्टि करें।
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-[13px] text-[#435249] leading-relaxed">
                <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 space-y-1.5">
                  <div className="font-semibold text-[#132219]">Manual Browser Install</div>
                  <p>
                    The automatic install prompt is not currently available in this browser tab
                    (embedded preview frames restrict PWA installation). Open the deployed HTTPS
                    VEGIFY URL in Chrome or Edge, then use the address-bar install icon or menu (⋮)
                    → <strong>Install VEGIFY</strong>.
                  </p>
                </div>
                <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] p-3 space-y-1.5 text-[#0F5C33]">
                  <div className="font-semibold">हिन्दी</div>
                  <p>
                    प्रीव्यू फ़्रेम में ऑटोमैटिक इंस्टॉल प्रॉम्प्ट उपलब्ध नहीं होता। कृपया deployed HTTPS
                    लिंक को सीधे Chrome या Edge में खोलकर मेन्यू (⋮) से{' '}
                    <strong>Install VEGIFY</strong> चुनें।
                  </p>
                </div>
              </div>
            )}

            {hasApkUpdate && (
              <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] p-3 space-y-2 text-[12px] text-[#0F5C33]">
                <div className="font-bold">
                  पहले से Android ऐप इंस्टॉल है? (v{websiteBanner.latestVersionName})
                </div>
                <p className="leading-relaxed text-[#2C3A32]">
                  वेबसाइट यह अपने-आप नहीं जांच सकती कि आपके फोन में कौन-सा APK वर्जन इंस्टॉल है।
                  अगर आपके पास VEGIFY Android ऐप पहले से इंस्टॉल है तो नीचे{' '}
                  <strong>{UPDATE_APP_LABEL_HI}</strong> दबाएँ।
                </p>
                {apkError && (
                  <div className="flex items-start gap-1.5 text-[11.5px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{apkError}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleOpenApkUpdate}
                  className="w-full h-9 rounded-lg bg-[#0F5C33] hover:bg-[#0A4225] text-white text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{UPDATE_APP_LABEL_HI}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] transition-colors cursor-pointer"
            >
              Close / बंद करें
            </button>
          </div>
        </div>
      )}
    </>
  );
};
