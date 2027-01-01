import React from 'react';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  getGpsErrorGuidance,
  GpsErrorCode,
} from '../../services/geolocationService';

export type LocationActionIntent =
  | 'navigate'
  | 'live_navigate'
  | 'start_delivery';

interface LocationPermissionModalProps {
  open: boolean;
  mode: 'explain' | 'error';
  intent: LocationActionIntent;
  errorCode?: GpsErrorCode | null;
  busy?: boolean;
  fallbackMapsUrl?: string | null;
  onAllowOrRetry: () => void;
  onClose: () => void;
  onStartWithoutGps?: () => void;
}

export const LocationPermissionModal: React.FC<
  LocationPermissionModalProps
> = ({
  open,
  mode,
  intent,
  errorCode,
  busy = false,
  fallbackMapsUrl,
  onAllowOrRetry,
  onClose,
  onStartWithoutGps,
}) => {
  if (!open) return null;

  const isStart = intent === 'start_delivery';
  const guidance = getGpsErrorGuidance(errorCode || 'permission_denied');

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-[#0F1E15]/60 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-perm-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md max-h-[90vh] flex flex-col rounded-3xl bg-white border border-[#D8EADF] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
            mode === 'error'
              ? 'bg-[#FEF3F2] border-[#FECDCA]'
              : 'bg-[#E9F4EE] border-[#CBE5D6]'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                mode === 'error'
                  ? 'bg-[#D92D20] text-white'
                  : 'bg-[#157A45] text-white'
              }`}
            >
              {mode === 'error' ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <Crosshair className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              {mode === 'error' && (
                <span className="inline-block text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white border border-[#FECDCA] text-[#B42318]">
                  {guidance.badgeEn}
                </span>
              )}
              <h3
                id="location-perm-modal-title"
                className="font-display text-[16.5px] font-bold text-[#132219] leading-snug"
              >
                {mode === 'error'
                  ? guidance.titleEn
                  : 'Allow GPS Location Access'}
              </h3>
              <p className="text-[12.5px] font-semibold text-[#435249] leading-snug">
                {mode === 'error'
                  ? guidance.titleHi
                  : 'कृपया GPS लोकेशन की अनुमति दें'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close location dialog"
            className="h-8 w-8 rounded-lg bg-white/80 border border-[#D8EADF] text-[#435249] hover:text-[#132219] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-[12.5px] text-[#334139]">
          {mode === 'explain' ? (
            <>
              <div className="space-y-1.5">
                <p className="leading-relaxed">
                  {isStart
                    ? 'When you start this delivery, VEGIFY reads your real current GPS location so Admin can track active deliveries and Google Maps can guide you to the customer.'
                    : 'VEGIFY needs your real current GPS location to open Google Maps turn-by-turn directions from your current position to the customer.'}
                </p>
                <p className="leading-relaxed text-[#435249] font-medium">
                  {isStart
                    ? 'डिलीवरी शुरू करने पर, VEGIFY आपकी असली GPS लोकेशन लेता है ताकि आप Google Maps से कस्टमर तक पहुँच सकें और Admin लाइव लोकेशन देख सकें।'
                    : 'आपकी मौजूदा जगह से कस्टमर तक Google Maps रास्ता दिखाने के लिए VEGIFY को आपकी असली GPS लोकेशन चाहिए।'}
                </p>
              </div>
              <div className="rounded-2xl bg-[#F4F9F6] border border-[#DCEAE1] p-3 space-y-2 text-[12px]">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#157A45] shrink-0 mt-0.5" />
                  <span>
                    Tracking runs <strong>only during active delivery</strong> and
                    stops automatically when marked Delivered or Cancelled.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="h-4 w-4 text-[#157A45] shrink-0 mt-0.5" />
                  <span>
                    VEGIFY never uses fake or default coordinates.
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <p className="leading-relaxed">{guidance.summaryEn}</p>
                <p className="leading-relaxed font-medium text-[#435249]">
                  {guidance.summaryHi}
                </p>
              </div>

              {/* Chrome Instructions */}
              <div className="rounded-2xl bg-[#F6F8FA] border border-[#DCE3EA] p-3 space-y-2">
                <div className="text-[11.5px] font-bold uppercase tracking-wide text-[#1D4ED8]">
                  Chrome Browser Steps / Chrome सेटिंग्स
                </div>
                <ol className="list-decimal pl-4 space-y-1 text-[12px] text-[#2C3A32]">
                  {guidance.chromeStepsEn.map((step, i) => (
                    <li key={`ce-${i}`} className="leading-snug">
                      <div>{step}</div>
                      {guidance.chromeStepsHi[i] && (
                        <div className="text-[#526058] text-[11.5px]">
                          {guidance.chromeStepsHi[i]}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </div>

              {/* Android Settings Instructions */}
              <div className="rounded-2xl bg-[#F4F9F6] border border-[#CBE5D6] p-3 space-y-2">
                <div className="text-[11.5px] font-bold uppercase tracking-wide text-[#0F5C33] flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5" />
                  Android Settings / Android फ़ोन सेटिंग्स
                </div>
                <ol className="list-decimal pl-4 space-y-1 text-[12px] text-[#2C3A32]">
                  {guidance.androidStepsEn.map((step, i) => (
                    <li key={`ae-${i}`} className="leading-snug">
                      <div>{step}</div>
                      {guidance.androidStepsHi[i] && (
                        <div className="text-[#526058] text-[11.5px]">
                          {guidance.androidStepsHi[i]}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 bg-[#FCFCFA] border-t border-[#E4EDE7] space-y-2">
          {mode === 'explain' ? (
            <button
              type="button"
              disabled={busy}
              onClick={onAllowOrRetry}
              className="w-full h-11 rounded-xl bg-[#157A45] text-white text-[13.5px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Requesting GPS…
                </>
              ) : (
                <>
                  <Crosshair className="h-4 w-4" />
                  Allow Location Access / अनुमति दें
                </>
              )}
            </button>
          ) : (
            guidance.canRetry && (
              <button
                type="button"
                disabled={busy}
                onClick={onAllowOrRetry}
                className="w-full h-11 rounded-xl bg-[#157A45] text-white text-[13.5px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking GPS…
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    Retry Location Permission
                  </>
                )}
              </button>
            )
          )}

          {mode === 'error' && !isStart && fallbackMapsUrl && (
            <a
              href={fallbackMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-10 rounded-xl border border-[#157A45]/40 bg-white text-[#0F5C33] text-[12px] font-bold hover:bg-[#E9F4EE] flex items-center justify-center gap-1.5"
            >
              Open Maps with Customer Address Only
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          {mode === 'error' && isStart && onStartWithoutGps && (
            <button
              type="button"
              disabled={busy}
              onClick={onStartWithoutGps}
              className="w-full h-10 rounded-xl border border-[#D8EADF] bg-white text-[#435249] text-[12px] font-semibold hover:bg-[#F4F9F6] cursor-pointer disabled:opacity-60"
            >
              Start Delivery Without Live GPS (Retry Later)
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="w-full h-9 rounded-xl text-[#526058] text-[12.5px] font-semibold hover:bg-[#EDF3EF] cursor-pointer disabled:opacity-50"
          >
            {mode === 'explain' ? 'Not Now' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
