import React, { useState } from 'react';
import { Clock, RotateCcw, Save, Truck } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { formatHourLabel } from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';
import { calculateDeliveryBreakdown } from '../../../services/whatsappOrder';
import { StoreSettings } from '../../../types/store';

const HOUR_OPTIONS = Array.from({ length: 18 }, (_, i) => i + 6);

export const AdminDeliverySection: React.FC = () => {
  const { settings, updateSettings, resetSettings, schedule, showToast } =
    useStore();

  const [baseWeight, setBaseWeight] = useState(
    String(settings.deliveryBaseWeightKg)
  );
  const [baseFee, setBaseFee] = useState(String(settings.deliveryBaseFee));
  const [extraFee, setExtraFee] = useState(
    String(settings.deliveryExtraFeePerKg)
  );
  const [rounding, setRounding] = useState<'ceil' | 'exact'>(
    settings.deliveryExtraRounding
  );
  const [openHour, setOpenHour] = useState(settings.operatingOpenHour);
  const [closeHour, setCloseHour] = useState(settings.operatingCloseHour);
  const [firstSlot, setFirstSlot] = useState(settings.afterHoursFirstSlotHour);
  const [estMins, setEstMins] = useState(
    String(settings.estimatedDeliveryMinutes)
  );
  const [pauseExpress, setPauseExpress] = useState(settings.pauseSameDayExpress);

  const previewSettings: StoreSettings = {
    ...settings,
    deliveryBaseWeightKg: Math.max(0.1, Number(baseWeight) || 0),
    deliveryBaseFee: Math.max(0, Number(baseFee) || 0),
    deliveryExtraFeePerKg: Math.max(0, Number(extraFee) || 0),
    deliveryExtraRounding: rounding,
    operatingOpenHour: openHour,
    operatingCloseHour: closeHour,
    afterHoursFirstSlotHour: firstSlot,
    estimatedDeliveryMinutes: Math.max(15, Number(estMins) || 60),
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
    if (closeHour <= openHour) {
      showToast('Closing hour must be later than opening hour.', 'error');
      return;
    }
    updateSettings({
      deliveryBaseWeightKg: Math.max(0.1, Number(baseWeight) || 5),
      deliveryBaseFee: Math.max(0, Number(baseFee) || 0),
      deliveryExtraFeePerKg: Math.max(0, Number(extraFee) || 0),
      deliveryExtraRounding: rounding,
      operatingOpenHour: openHour,
      operatingCloseHour: closeHour,
      afterHoursFirstSlotHour: firstSlot,
      estimatedDeliveryMinutes: Math.max(15, Math.min(180, Number(estMins) || 60)),
      pauseSameDayExpress: pauseExpress,
    });
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-5">
      <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] p-4 flex items-center justify-between gap-3">
        <div className="text-[13px] text-[#0F5C33]">
          <div className="font-semibold">
            {schedule.isWithinOperatingHours
              ? 'Store is OPEN (IST)'
              : 'Outside operating hours (IST)'}
          </div>
          <div className="text-[#157A45] tabular-nums mt-0.5">
            Current IST time: {schedule.nowFormattedIST}
          </div>
        </div>
        <Clock className="h-5 w-5 text-[#157A45]" />
      </div>

      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
        <div className="flex items-center gap-2 font-display text-[16px] font-bold text-[#132219]">
          <Truck className="h-4 w-4 text-[#157A45]" />
          Weight-Based Delivery Fee Rules
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Base Weight (kg)
            </label>
            <input
              type="number"
              min="0.1"
              step="0.5"
              value={baseWeight}
              onChange={(e) => setBaseWeight(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Base Charge (₹)
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={baseFee}
              onChange={(e) => setBaseFee(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Extra Charge / kg (₹)
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={extraFee}
              onChange={(e) => setExtraFee(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setRounding('ceil')}
            className={`h-10 rounded-xl border text-[12px] font-semibold cursor-pointer ${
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
            className={`h-10 rounded-xl border text-[12px] font-semibold cursor-pointer ${
              rounding === 'exact'
                ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33]'
                : 'border-[#E6E1D3] bg-white text-[#526058]'
            }`}
          >
            Exact proportional weight
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {sampleWeights.map((kg) => {
            const clean = Math.round(kg * 100) / 100;
            const res = calculateDeliveryBreakdown(clean, 1, previewSettings);
            return (
              <div
                key={clean}
                className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 text-center tabular-nums"
              >
                <div className="text-[11px] text-[#526058]">{clean} kg</div>
                <div className="font-display text-[17px] font-bold text-[#157A45]">
                  {formatRupees(res.finalFee)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
        <div className="flex items-center gap-2 font-display text-[16px] font-bold text-[#132219]">
          <Clock className="h-4 w-4 text-[#157A45]" />
          IST Operating Hours & Slot Scheduling
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Opens (IST)
            </label>
            <select
              value={openHour}
              onChange={(e) => setOpenHour(Number(e.target.value))}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5"
            >
              {HOUR_OPTIONS.filter((h) => h < closeHour).map((h) => (
                <option key={h} value={h}>
                  {formatHourLabel(h)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Closes (IST)
            </label>
            <select
              value={closeHour}
              onChange={(e) => setCloseHour(Number(e.target.value))}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5"
            >
              {HOUR_OPTIONS.filter((h) => h > openHour).map((h) => (
                <option key={h} value={h}>
                  {formatHourLabel(h)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Next-Day 1st Slot
            </label>
            <select
              value={firstSlot}
              onChange={(e) => setFirstSlot(Number(e.target.value))}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-2.5"
            >
              {HOUR_OPTIONS.filter((h) => h >= openHour && h < closeHour).map(
                (h) => (
                  <option key={h} value={h}>
                    {formatHourLabel(h)}
                  </option>
                )
              )}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Express ETA (min)
            </label>
            <input
              type="number"
              min="15"
              max="180"
              step="5"
              value={estMins}
              onChange={(e) => setEstMins(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-[13px] font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={pauseExpress}
            onChange={(e) => setPauseExpress(e.target.checked)}
            className="h-4 w-4 accent-[#157A45]"
          />
          Pause same-day express (~1 hr) delivery
        </label>
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            const d = resetSettings();
            setBaseWeight(String(d.deliveryBaseWeightKg));
            setBaseFee(String(d.deliveryBaseFee));
            setExtraFee(String(d.deliveryExtraFeePerKg));
            setRounding(d.deliveryExtraRounding);
            setOpenHour(d.operatingOpenHour);
            setCloseHour(d.operatingCloseHour);
            setFirstSlot(d.afterHoursFirstSlotHour);
            setEstMins(String(d.estimatedDeliveryMinutes));
            setPauseExpress(d.pauseSameDayExpress);
          }}
          className="inline-flex items-center gap-1.5 h-11 px-4 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[13px] font-semibold text-[#435249] cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" />
          Restore Defaults
        </button>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 h-11 px-6 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
        >
          <Save className="h-4 w-4" />
          Save Delivery Settings
        </button>
      </div>
    </form>
  );
};
