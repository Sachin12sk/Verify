import React, { useEffect, useState } from 'react';
import { Clock, MessageCircle, RotateCcw, Save, Truck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatHourLabel } from '../services/deliverySchedule';
import { formatRupees } from '../services/pricingEngine';
import { formatWhatsAppDisplay } from '../services/settingsRepository';
import { calculateDeliveryBreakdown } from '../services/whatsappOrder';
import { StoreSettings } from '../types/store';

const HOUR_OPTIONS = Array.from({ length: 18 }, (_, idx) => idx + 6); // 6 AM to 11 PM

export const StoreSettingsModal: React.FC = () => {
  const {
    isSettingsOpen,
    setIsSettingsOpen,
    settings,
    updateSettings,
    resetSettings,
    schedule,
  } = useStore();

  const [storeName, setStoreName] = useState(settings.storeName);
  const [whatsappInput, setWhatsappInput] = useState(settings.whatsappNumber);
  const [baseWeight, setBaseWeight] = useState(String(settings.deliveryBaseWeightKg));
  const [baseFee, setBaseFee] = useState(String(settings.deliveryBaseFee));
  const [extraFee, setExtraFee] = useState(String(settings.deliveryExtraFeePerKg));
  const [rounding, setRounding] = useState<'ceil' | 'exact'>(
    settings.deliveryExtraRounding
  );
  const [openHour, setOpenHour] = useState(settings.operatingOpenHour);
  const [closeHour, setCloseHour] = useState(settings.operatingCloseHour);
  const [afterHoursFirstSlot, setAfterHoursFirstSlot] = useState(
    settings.afterHoursFirstSlotHour
  );
  const [estimatedMinutes, setEstimatedMinutes] = useState(
    String(settings.estimatedDeliveryMinutes)
  );
  const [pauseExpress, setPauseExpress] = useState(settings.pauseSameDayExpress);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isSettingsOpen) return;
    setStoreName(settings.storeName);
    setWhatsappInput(settings.whatsappNumber);
    setBaseWeight(String(settings.deliveryBaseWeightKg));
    setBaseFee(String(settings.deliveryBaseFee));
    setExtraFee(String(settings.deliveryExtraFeePerKg));
    setRounding(settings.deliveryExtraRounding);
    setOpenHour(settings.operatingOpenHour);
    setCloseHour(settings.operatingCloseHour);
    setAfterHoursFirstSlot(settings.afterHoursFirstSlotHour);
    setEstimatedMinutes(String(settings.estimatedDeliveryMinutes));
    setPauseExpress(settings.pauseSameDayExpress);
    setError('');

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSettingsOpen, settings, setIsSettingsOpen]);

  if (!isSettingsOpen) return null;

  const cleanDigits = whatsappInput.replace(/\D/g, '');
  const previewSettings: StoreSettings = {
    ...settings,
    storeName: storeName.trim() || 'VEGIFY',
    whatsappNumber: cleanDigits.length >= 10 ? cleanDigits : settings.whatsappNumber,
    whatsappDisplayNumber: formatWhatsAppDisplay(
      cleanDigits.length >= 10 ? cleanDigits : settings.whatsappNumber
    ),
    deliveryBaseWeightKg: Math.max(0.1, Number(baseWeight) || 0),
    deliveryBaseFee: Math.max(0, Number(baseFee) || 0),
    deliveryExtraFeePerKg: Math.max(0, Number(extraFee) || 0),
    deliveryExtraRounding: rounding,
    operatingOpenHour: openHour,
    operatingCloseHour: closeHour,
    afterHoursFirstSlotHour: afterHoursFirstSlot,
    estimatedDeliveryMinutes: Math.max(15, Number(estimatedMinutes) || 60),
    pauseSameDayExpress: pauseExpress,
  };

  const sampleWeights = [
    previewSettings.deliveryBaseWeightKg,
    previewSettings.deliveryBaseWeightKg + 1,
    previewSettings.deliveryBaseWeightKg + 2,
    previewSettings.deliveryBaseWeightKg + 5,
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (cleanDigits.length < 10) {
      setError('Enter a valid WhatsApp number with country code (e.g. 918381892161).');
      return;
    }
    const parsedBaseWeight = Number(baseWeight);
    const parsedBaseFee = Number(baseFee);
    const parsedExtraFee = Number(extraFee);
    const parsedEstMins = Number(estimatedMinutes);
    if (!Number.isFinite(parsedBaseWeight) || parsedBaseWeight <= 0) {
      setError('Base weight must be greater than 0 kg.');
      return;
    }
    if (!Number.isFinite(parsedBaseFee) || parsedBaseFee < 0) {
      setError('Base delivery fee cannot be negative.');
      return;
    }
    if (!Number.isFinite(parsedExtraFee) || parsedExtraFee < 0) {
      setError('Additional per-kg fee cannot be negative.');
      return;
    }
    if (closeHour <= openHour) {
      setError('Closing hour must be later than opening hour.');
      return;
    }
    if (afterHoursFirstSlot < openHour || afterHoursFirstSlot >= closeHour) {
      setError('After-hours first slot must fall within operating hours.');
      return;
    }
    if (!Number.isFinite(parsedEstMins) || parsedEstMins < 15 || parsedEstMins > 180) {
      setError('Estimated delivery time must be between 15 and 180 minutes.');
      return;
    }
    setError('');
    updateSettings({
      storeName: storeName.trim() || 'VEGIFY',
      whatsappNumber: cleanDigits,
      whatsappDisplayNumber: formatWhatsAppDisplay(cleanDigits),
      deliveryBaseWeightKg: parsedBaseWeight,
      deliveryBaseFee: parsedBaseFee,
      deliveryExtraFeePerKg: parsedExtraFee,
      deliveryExtraRounding: rounding,
      operatingOpenHour: openHour,
      operatingCloseHour: closeHour,
      afterHoursFirstSlotHour: afterHoursFirstSlot,
      estimatedDeliveryMinutes: parsedEstMins,
      pauseSameDayExpress: pauseExpress,
    });
    setIsSettingsOpen(false);
  };

  const handleReset = () => {
    const defaults = resetSettings();
    setStoreName(defaults.storeName);
    setWhatsappInput(defaults.whatsappNumber);
    setBaseWeight(String(defaults.deliveryBaseWeightKg));
    setBaseFee(String(defaults.deliveryBaseFee));
    setExtraFee(String(defaults.deliveryExtraFeePerKg));
    setRounding(defaults.deliveryExtraRounding);
    setOpenHour(defaults.operatingOpenHour);
    setCloseHour(defaults.operatingCloseHour);
    setAfterHoursFirstSlot(defaults.afterHoursFirstSlotHour);
    setEstimatedMinutes(String(defaults.estimatedDeliveryMinutes));
    setPauseExpress(defaults.pauseSameDayExpress);
    setError('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={() => setIsSettingsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Admin delivery schedule, fee and WhatsApp settings"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 h-16 border-b border-[#E6E1D3] bg-white shrink-0">
          <div>
            <h2 className="font-display text-[17px] font-bold text-[#132219]">
              Delivery & WhatsApp settings
            </h2>
            <p className="text-[12px] text-[#526058]">
              Admin scheduling, operating hours (IST) & billing rules
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsSettingsOpen(false)}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Live IST Clock & Status */}
            <div className="rounded-2xl bg-[#E9F4EE] border border-[#D3E8DC] px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="text-[12px] text-[#0F5C33]">
                <div className="font-semibold">
                  {schedule.isWithinOperatingHours
                    ? 'Store is currently open (IST)'
                    : 'Outside operating hours (IST)'}
                </div>
                <div className="text-[#157A45] tabular-nums mt-0.5">
                  Current time: {schedule.nowFormattedIST}
                </div>
              </div>
              <Clock className="h-5 w-5 text-[#157A45] shrink-0" />
            </div>

            {/* Delivery Timings & Scheduling (IST) */}
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#132219]">
                <Clock className="h-4 w-4 text-[#157A45]" />
                <span>Operating hours & scheduling (IST)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="settings-open-hour"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Opens (IST)
                  </label>
                  <select
                    id="settings-open-hour"
                    value={openHour}
                    onChange={(e) => setOpenHour(Number(e.target.value))}
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5 text-[13px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                  >
                    {HOUR_OPTIONS.filter((h) => h < closeHour).map((h) => (
                      <option key={h} value={h}>
                        {formatHourLabel(h)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="settings-close-hour"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Closes (IST)
                  </label>
                  <select
                    id="settings-close-hour"
                    value={closeHour}
                    onChange={(e) => setCloseHour(Number(e.target.value))}
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5 text-[13px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                  >
                    {HOUR_OPTIONS.filter((h) => h > openHour).map((h) => (
                      <option key={h} value={h}>
                        {formatHourLabel(h)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label
                    htmlFor="settings-first-slot"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Next-day 1st slot
                  </label>
                  <select
                    id="settings-first-slot"
                    value={afterHoursFirstSlot}
                    onChange={(e) =>
                      setAfterHoursFirstSlot(Number(e.target.value))
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5 text-[13px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                  >
                    {HOUR_OPTIONS.filter(
                      (h) => h >= openHour && h < closeHour
                    ).map((h) => (
                      <option key={h} value={h}>
                        {formatHourLabel(h)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label
                    htmlFor="settings-est-mins"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Express ETA (minutes)
                  </label>
                  <input
                    id="settings-est-mins"
                    type="number"
                    min="15"
                    max="180"
                    step="5"
                    value={estimatedMinutes}
                    onChange={(e) => setEstimatedMinutes(e.target.value)}
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2.5 rounded-xl border border-[#E6E1D3] bg-white px-3 py-2.5 cursor-pointer mt-0 sm:mt-4">
                  <input
                    type="checkbox"
                    checked={pauseExpress}
                    onChange={(e) => setPauseExpress(e.target.checked)}
                    className="h-4 w-4 accent-[#157A45]"
                  />
                  <span className="text-[12px] font-medium text-[#132219]">
                    Pause same-day express (~1 hr)
                  </span>
                </label>
              </div>
              <p className="text-[11px] text-[#526058]">
                Orders after {formatHourLabel(closeHour)} IST are automatically
                restricted to next-day slots starting{' '}
                <strong>{formatHourLabel(afterHoursFirstSlot)} IST</strong>.
              </p>
            </section>

            {/* WhatsApp Order Number */}
            <section className="space-y-3 pt-4 border-t border-[#E6E1D3]">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#132219]">
                <MessageCircle className="h-4 w-4 text-[#157A45]" />
                <span>Order WhatsApp number</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="settings-store-name"
                    className="block text-[12px] font-medium text-[#526058] mb-1"
                  >
                    Store name
                  </label>
                  <input
                    id="settings-store-name"
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-wa-number"
                    className="block text-[12px] font-medium text-[#526058] mb-1"
                  >
                    WhatsApp number (with country code)
                  </label>
                  <input
                    id="settings-wa-number"
                    type="tel"
                    value={whatsappInput}
                    onChange={(e) => setWhatsappInput(e.target.value)}
                    placeholder="918381892161"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
              </div>
              <p className="text-[12px] text-[#526058]">
                Orders will open WhatsApp to{' '}
                <strong className="text-[#132219] tabular-nums">
                  {previewSettings.whatsappDisplayNumber}
                </strong>
              </p>
            </section>

            {/* Delivery Charge Rules */}
            <section className="space-y-3 pt-4 border-t border-[#E6E1D3]">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#132219]">
                <Truck className="h-4 w-4 text-[#157A45]" />
                <span>Automatic weight-based delivery rules</span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="settings-base-weight"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Base weight (kg)
                  </label>
                  <input
                    id="settings-base-weight"
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={baseWeight}
                    onChange={(e) => setBaseWeight(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-base-fee"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Base fee (₹)
                  </label>
                  <input
                    id="settings-base-fee"
                    type="number"
                    min="0"
                    step="1"
                    value={baseFee}
                    onChange={(e) => setBaseFee(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-extra-fee"
                    className="block text-[11px] font-medium text-[#526058] mb-1"
                  >
                    Extra / kg (₹)
                  </label>
                  <input
                    id="settings-extra-fee"
                    type="number"
                    min="0"
                    step="0.5"
                    value={extraFee}
                    onChange={(e) => setExtraFee(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="text-[12px] font-medium text-[#526058] mb-1.5">
                  Extra weight calculation mode
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRounding('ceil')}
                    className={`h-10 rounded-xl border text-[12px] font-semibold transition-colors cursor-pointer ${
                      rounding === 'ceil'
                        ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33]'
                        : 'border-[#E6E1D3] bg-white text-[#526058]'
                    }`}
                  >
                    Round up per started kg
                  </button>
                  <button
                    type="button"
                    onClick={() => setRounding('exact')}
                    className={`h-10 rounded-xl border text-[12px] font-semibold transition-colors cursor-pointer ${
                      rounding === 'exact'
                        ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33]'
                        : 'border-[#E6E1D3] bg-white text-[#526058]'
                    }`}
                  >
                    Exact proportional weight
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5">
                <div className="text-[12px] font-semibold text-[#132219] mb-2">
                  Live delivery fee preview
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {sampleWeights.map((kg) => {
                    const cleanKg = Math.round(kg * 100) / 100;
                    const breakdown = calculateDeliveryBreakdown(
                      cleanKg,
                      1,
                      previewSettings
                    );
                    return (
                      <div
                        key={cleanKg}
                        className="rounded-xl bg-white border border-[#E6E1D3] p-2.5 text-center tabular-nums"
                      >
                        <div className="text-[11px] font-medium text-[#526058]">
                          {cleanKg} kg
                        </div>
                        <div className="font-display text-[15px] font-bold text-[#157A45] mt-0.5">
                          {formatRupees(breakdown.finalFee)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {error && (
              <p className="text-[13px] font-medium text-[#B42318]">{error}</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[#E6E1D3] bg-white pb-safe shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 h-11 px-3.5 rounded-xl border border-[#E6E1D3] bg-[#F5F3EB] text-[13px] font-semibold text-[#435249] hover:text-[#132219] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Defaults
            </button>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 flex-1 h-11 px-5 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] transition-colors cursor-pointer"
            >
              <Save className="h-4 w-4" />
              Save settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
