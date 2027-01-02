import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { openApkDownloadUrl } from '../services/appUpdateService';
import { VegifyLogo } from './VegifyLogo';

export const AppUpdateModal: React.FC = () => {
  const {
    evaluation,
    isChecking,
    recheckNow,
    dismissOptionalUpdate,
  } = useAppUpdate();
  const [downloadError, setDownloadError] = useState('');
  const [downloadStarted, setDownloadStarted] = useState(false);

  if (
    evaluation.status !== 'force-update' &&
    evaluation.status !== 'optional-update'
  ) {
    return null;
  }

  const isForce = evaluation.status === 'force-update';

  const handleUpdateClick = () => {
    setDownloadError('');
    const result = openApkDownloadUrl(evaluation.apkDownloadUrl);
    if (!result.ok) {
      setDownloadError(
        result.error ||
          'अपडेट डाउनलोड शुरू नहीं हो सका। कृपया थोड़ी देर बाद फिर प्रयास करें।'
      );
      return;
    }
    setDownloadStarted(true);
  };

  const handleRecheck = async () => {
    setDownloadError('');
    await recheckNow();
  };

  if (isForce) {
    return (
      <div
        className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#0F2418]/92 backdrop-blur-md p-4 pt-safe pb-safe overflow-y-auto"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="vegify-force-update-title"
        aria-describedby="vegify-force-update-desc"
      >
        <div className="w-full max-w-md rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl overflow-hidden my-auto">
          <div className="bg-[#157A45] px-6 py-5 text-white flex flex-col items-center text-center gap-2">
            <div className="rounded-2xl bg-white px-3.5 py-2 shadow-sm">
              <VegifyLogo compact />
            </div>
            <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide">
              <ShieldAlert className="h-3.5 w-3.5" />
              REQUIRED ANDROID UPDATE
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="text-center space-y-2">
              <h1
                id="vegify-force-update-title"
                className="text-[20px] font-extrabold leading-snug text-[#132219]"
              >
                {evaluation.title}
              </h1>
              <p
                id="vegify-force-update-desc"
                className="text-[13.5px] leading-relaxed text-[#435249]"
              >
                {evaluation.message}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#F6F8F5] border border-[#E1E8E2] p-3 text-center">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#6A776F]">
                  मौजूदा वर्जन
                </div>
                <div className="mt-0.5 text-[14px] font-bold text-[#132219] tabular-nums">
                  v{evaluation.installedVersionName}
                </div>
                <div className="text-[10.5px] text-[#6A776F] tabular-nums">
                  Code {evaluation.installedVersionCode}
                </div>
              </div>
              <div className="border-l border-[#DDE5DF]">
                <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#157A45]">
                  नया वर्जन
                </div>
                <div className="mt-0.5 text-[14px] font-bold text-[#157A45] tabular-nums">
                  v{evaluation.latestVersionName}
                </div>
                <div className="text-[10.5px] text-[#435249] tabular-nums">
                  Code {evaluation.latestVersionCode}
                </div>
              </div>
            </div>

            {downloadError && (
              <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-[12.5px] text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{downloadError}</span>
              </div>
            )}

            {downloadStarted && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 text-[12px] leading-relaxed text-emerald-950 space-y-1">
                <div className="font-bold">
                  डाउनलोड शुरू हो गया है — इंस्टॉल करने का तरीका:
                </div>
                <p>
                  1. डाउनलोड पूरा होने पर APK फ़ाइल खोलें और <strong>Install</strong> दबाएँ।
                </p>
                <p>
                  2. अगर Android अनुमति माँगे तो{' '}
                  <strong>Settings → Install unknown apps → Allow from this source</strong>{' '}
                  चालू करें।
                </p>
                <p className="text-emerald-800">
                  Update करते समय आपका Login, Cart, Profile और Order History सुरक्षित रहेगा।
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={handleUpdateClick}
              className="w-full h-12 rounded-2xl bg-[#157A45] hover:bg-[#0F5C33] active:scale-[0.99] text-white text-[14.5px] font-bold shadow-md shadow-[#157A45]/25 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Download className="h-4.5 w-4.5" strokeWidth={2.3} />
              <span>UPDATE NOW · अभी ऐप अपडेट करें</span>
            </button>

            <button
              type="button"
              onClick={handleRecheck}
              disabled={isChecking}
              className="w-full h-10 rounded-xl bg-[#F5F3EB] hover:bg-[#ECE8DA] text-[#2C3A32] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`}
              />
              {isChecking
                ? 'वर्जन चेक हो रहा है...'
                : 'अपडेट के बाद फिर से चेक करें / Re-check'}
            </button>

            <div className="flex items-start gap-2 rounded-xl bg-[#FCFBF7] border border-[#E6E1D3] px-3 py-2 text-[11px] text-[#526058] leading-snug">
              <Smartphone className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#157A45]" />
              <span>
                Android APK अपडेट के लिए ब्राउज़र / फाइल मैनेजर में{' '}
                <strong>Allow from this source</strong> की अनुमति लग सकती है।
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Optional Update (dismissible with LATER)
  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-[#132219]/50 backdrop-blur-xs p-3 sm:p-4 pb-safe animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vegify-optional-update-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl overflow-hidden">
        <div className="px-5 pt-5 pb-3 flex items-start gap-3">
          <div className="h-11 w-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#157A45] flex items-center justify-center shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#157A45]">
              New Update Available · v{evaluation.latestVersionName}
            </div>
            <h2
              id="vegify-optional-update-title"
              className="mt-0.5 text-[16px] font-extrabold text-[#132219] leading-snug"
            >
              {evaluation.title}
            </h2>
          </div>
        </div>

        <div className="px-5 pb-5 space-y-3.5">
          <p className="text-[13px] text-[#435249] leading-relaxed">
            {evaluation.message}
          </p>

          <div className="flex items-center justify-between rounded-xl bg-[#F6F8F5] border border-[#E1E8E2] px-3 py-2 text-[12px] text-[#435249] tabular-nums">
            <span>
              Installed: <strong>v{evaluation.installedVersionName}</strong> ({evaluation.installedVersionCode})
            </span>
            <span className="text-[#157A45] font-bold">
              Latest: v{evaluation.latestVersionName}
            </span>
          </div>

          {downloadError && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[12px] text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{downloadError}</span>
            </div>
          )}

          {downloadStarted && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11.5px] text-emerald-900">
              APK डाउनलोड शुरू हो गया है। पूरा होने पर <strong>Install</strong> दबाएँ (जरूरत पड़ने पर{' '}
              <strong>Allow from this source</strong> चालू करें)।
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={dismissOptionalUpdate}
              className="h-11 rounded-xl bg-[#F5F3EB] hover:bg-[#ECE8DA] text-[#2C3A32] text-[13.5px] font-bold transition-colors cursor-pointer"
            >
              LATER · बाद में
            </button>
            <button
              type="button"
              onClick={handleUpdateClick}
              className="h-11 rounded-xl bg-[#157A45] hover:bg-[#0F5C33] text-white text-[13.5px] font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-sm shadow-[#157A45]/20"
            >
              <Download className="h-4 w-4" />
              <span>UPDATE NOW</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
