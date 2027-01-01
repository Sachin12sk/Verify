import { StoreSettings } from '../types/store';

const SETTINGS_KEY = 'vegify_store_settings_v1';

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'VEGIFY',
  whatsappNumber: '918381892161',
  whatsappDisplayNumber: '+91 83818 92161',
  deliveryBaseWeightKg: 5,
  deliveryBaseFee: 20,
  deliveryExtraFeePerKg: 3,
  deliveryExtraRounding: 'ceil',
  operatingOpenHour: 9,
  operatingCloseHour: 21,
  afterHoursFirstSlotHour: 10,
  estimatedDeliveryMinutes: 60,
  pauseSameDayExpress: false,
  supportPhone: '+91 83818 92161',
  supportEmail: 'orders@vegifyfresh.in',
  storeAddress: 'Main Mandi Road, Fresh Hub, India',
  businessHoursNote: 'Open 9:00 AM – 9:00 PM IST daily',
  taxOrLicenseNote: '',
  lowStockThreshold: 5,
};

function sanitizeSettings(raw: Partial<StoreSettings>): StoreSettings {
  const digits = String(
    raw.whatsappNumber ?? DEFAULT_STORE_SETTINGS.whatsappNumber
  ).replace(/\D/g, '');
  const safeNumber = digits.length >= 10 ? digits : DEFAULT_STORE_SETTINGS.whatsappNumber;

  const baseWeight = Number(raw.deliveryBaseWeightKg);
  const baseFee = Number(raw.deliveryBaseFee);
  const extraFee = Number(raw.deliveryExtraFeePerKg);
  const openHour = Number(raw.operatingOpenHour);
  const closeHour = Number(raw.operatingCloseHour);
  const afterHoursFirst = Number(raw.afterHoursFirstSlotHour);
  const estMins = Number(raw.estimatedDeliveryMinutes);

  const safeOpen =
    Number.isFinite(openHour) && openHour >= 0 && openHour <= 22
      ? Math.floor(openHour)
      : DEFAULT_STORE_SETTINGS.operatingOpenHour;
  const safeClose =
    Number.isFinite(closeHour) && closeHour > safeOpen && closeHour <= 23
      ? Math.floor(closeHour)
      : Math.max(safeOpen + 1, DEFAULT_STORE_SETTINGS.operatingCloseHour);
  const safeAfterHoursFirst =
    Number.isFinite(afterHoursFirst) &&
    afterHoursFirst >= safeOpen &&
    afterHoursFirst < safeClose
      ? Math.floor(afterHoursFirst)
      : Math.min(safeClose - 1, Math.max(safeOpen, DEFAULT_STORE_SETTINGS.afterHoursFirstSlotHour));

  return {
    storeName: (raw.storeName ?? DEFAULT_STORE_SETTINGS.storeName).trim() || 'VEGIFY',
    whatsappNumber: safeNumber,
    whatsappDisplayNumber:
      raw.whatsappDisplayNumber?.trim() || formatWhatsAppDisplay(safeNumber),
    deliveryBaseWeightKg:
      Number.isFinite(baseWeight) && baseWeight > 0
        ? Math.round(baseWeight * 100) / 100
        : DEFAULT_STORE_SETTINGS.deliveryBaseWeightKg,
    deliveryBaseFee:
      Number.isFinite(baseFee) && baseFee >= 0
        ? Math.round(baseFee * 100) / 100
        : DEFAULT_STORE_SETTINGS.deliveryBaseFee,
    deliveryExtraFeePerKg:
      Number.isFinite(extraFee) && extraFee >= 0
        ? Math.round(extraFee * 100) / 100
        : DEFAULT_STORE_SETTINGS.deliveryExtraFeePerKg,
    deliveryExtraRounding:
      raw.deliveryExtraRounding === 'exact' ? 'exact' : 'ceil',
    operatingOpenHour: safeOpen,
    operatingCloseHour: safeClose,
    afterHoursFirstSlotHour: safeAfterHoursFirst,
    estimatedDeliveryMinutes:
      Number.isFinite(estMins) && estMins >= 15 && estMins <= 180
        ? Math.round(estMins)
        : DEFAULT_STORE_SETTINGS.estimatedDeliveryMinutes,
    pauseSameDayExpress: Boolean(raw.pauseSameDayExpress),
    supportPhone:
      (raw.supportPhone ?? DEFAULT_STORE_SETTINGS.supportPhone).trim() ||
      DEFAULT_STORE_SETTINGS.supportPhone,
    supportEmail:
      (raw.supportEmail ?? DEFAULT_STORE_SETTINGS.supportEmail).trim() ||
      DEFAULT_STORE_SETTINGS.supportEmail,
    storeAddress:
      (raw.storeAddress ?? DEFAULT_STORE_SETTINGS.storeAddress).trim() ||
      DEFAULT_STORE_SETTINGS.storeAddress,
    businessHoursNote:
      (raw.businessHoursNote ?? DEFAULT_STORE_SETTINGS.businessHoursNote).trim() ||
      DEFAULT_STORE_SETTINGS.businessHoursNote,
    taxOrLicenseNote: (raw.taxOrLicenseNote ?? '').trim(),
    lowStockThreshold:
      Number.isFinite(Number(raw.lowStockThreshold)) &&
      Number(raw.lowStockThreshold) >= 0
        ? Math.round(Number(raw.lowStockThreshold) * 100) / 100
        : DEFAULT_STORE_SETTINGS.lowStockThreshold,
  };
}

export function formatWhatsAppDisplay(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 12 && clean.startsWith('91')) {
    return `+91 ${clean.slice(2, 7)} ${clean.slice(7)}`;
  }
  return `+${clean}`;
}

export const settingsRepository = {
  load(): StoreSettings {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return DEFAULT_STORE_SETTINGS;
      return sanitizeSettings(JSON.parse(raw) as Partial<StoreSettings>);
    } catch {
      return DEFAULT_STORE_SETTINGS;
    }
  },

  save(settings: Partial<StoreSettings>): StoreSettings {
    const clean = sanitizeSettings(settings);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage errors in restricted environments
    }
    return clean;
  },

  reset(): StoreSettings {
    try {
      window.localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(DEFAULT_STORE_SETTINGS)
      );
    } catch {
      // Ignore
    }
    return DEFAULT_STORE_SETTINGS;
  },
};
