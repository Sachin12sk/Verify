import {
  OrderItemPriceComparison,
  OrderPriceRevision,
  OrderRecord,
  Product,
  PromoOffer,
} from '../types/store';
import { roundMoney } from './pricingEngine';
import { resolveBestProductOffer } from './promotionEngine';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_BUSINESS_OPEN_HOUR = 9; // 9:00 AM IST (inclusive)
export const DEFAULT_BUSINESS_CLOSE_HOUR = 21; // 9:00 PM IST (exclusive)

export const AFTER_HOURS_CONFIRMATION_NOTICE_HI =
  'आपका ऑर्डर प्राप्त हो गया है। आपके ऑर्डर की पुष्टि सुबह 9 बजे के बाद स्टॉक और आज के बाजार भाव की जाँच के बाद की जाएगी।';

export const AFTER_HOURS_CONFIRMATION_NOTICE_EN =
  'Your order has been received. Confirmation will happen after 9:00 AM IST once today’s stock and market prices are checked.';

export const BUSINESS_HOURS_LOCK_MESSAGE =
  'Order confirmation is only permitted between 9:00 AM and 9:00 PM IST. Pending orders are preserved safely for 9:00 AM IST.';

export interface ISTClockParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  dateKey: string; // YYYY-MM-DD
}

export interface BusinessHoursStatus {
  isOpen: boolean;
  openHour: number;
  closeHour: number;
  timezone: 'Asia/Kolkata';
  ist: ISTClockParts;
  formattedIST: string;
  nextChangeIso: string;
  nextChangeLabel: string;
  statusLabel: string;
  msUntilNextChange: number;
  countdownLabel: string;
}

/**
 * Extracts calendar and clock parts strictly in Asia/Kolkata (IST, fixed UTC+05:30).
 */
export function getISTParts(dateOrMs: Date | number = Date.now()): ISTClockParts {
  const ms = dateOrMs instanceof Date ? dateOrMs.getTime() : dateOrMs;
  const date = new Date(ms);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const pick = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = pick('hour');
  if (hour === 24) hour = 0;
  const minute = pick('minute');
  const second = pick('second');
  const pad = (n: number) => String(n).padStart(2, '0');

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
  };
}

/**
 * Converts an IST calendar date + hour/minute directly into an exact UTC timestamp (ms).
 * India Standard Time is fixed UTC+05:30 (no daylight saving transitions).
 */
export function istDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0
): number {
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  return Date.UTC(year, month - 1, day, hour, minute, second) - IST_OFFSET_MS;
}

/**
 * Returns the exact next 9:00 AM IST timestamp (or configured openHour) strictly in the future
 * when currently outside business hours, or the current day's open time when inside business hours.
 */
export function getNextConfirmationEligibleIso(
  nowMs: number = Date.now(),
  openHour: number = DEFAULT_BUSINESS_OPEN_HOUR,
  closeHour: number = DEFAULT_BUSINESS_CLOSE_HOUR
): string {
  const ist = getISTParts(nowMs);
  if (ist.hour >= openHour && ist.hour < closeHour) {
    return new Date(nowMs).toISOString();
  }
  const targetDayOffset = ist.hour >= closeHour ? 1 : 0;
  const targetUtcMs = istDateTimeToUtcMs(
    ist.year,
    ist.month,
    ist.day + targetDayOffset,
    openHour,
    0,
    0
  );
  return new Date(targetUtcMs).toISOString();
}

export function formatHour12(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix} IST`;
}

export function formatDurationHM(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}h ${pad(mins)}m`;
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Authoritative client-side mirror of the server business-hours check.
 * Order confirmation is strictly allowed during [openHour, closeHour) IST (default 9 AM – 9 PM IST).
 */
export function getBusinessHoursStatus(
  nowMs: number = Date.now(),
  openHour: number = DEFAULT_BUSINESS_OPEN_HOUR,
  closeHour: number = DEFAULT_BUSINESS_CLOSE_HOUR
): BusinessHoursStatus {
  const safeOpen = Math.max(0, Math.min(23, Math.floor(openHour)));
  const safeClose = Math.max(safeOpen + 1, Math.min(24, Math.floor(closeHour)));
  const ist = getISTParts(nowMs);
  const isOpen = ist.hour >= safeOpen && ist.hour < safeClose;

  let nextChangeMs: number;
  let nextChangeLabel: string;
  if (isOpen) {
    nextChangeMs = istDateTimeToUtcMs(
      ist.year,
      ist.month,
      ist.day,
      safeClose,
      0,
      0
    );
    nextChangeLabel = `Today at ${formatHour12(safeClose)}`;
  } else {
    const dayOffset = ist.hour >= safeClose ? 1 : 0;
    nextChangeMs = istDateTimeToUtcMs(
      ist.year,
      ist.month,
      ist.day + dayOffset,
      safeOpen,
      0,
      0
    );
    nextChangeLabel =
      dayOffset === 1
        ? `Tomorrow at ${formatHour12(safeOpen)}`
        : `Today at ${formatHour12(safeOpen)}`;
  }

  const msUntilNextChange = Math.max(0, nextChangeMs - nowMs);
  const formattedIST = new Intl.DateTimeFormat('en-IN', {
    timeZone: BUSINESS_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(nowMs)) + ' IST';

  return {
    isOpen,
    openHour: safeOpen,
    closeHour: safeClose,
    timezone: BUSINESS_TIMEZONE,
    ist,
    formattedIST,
    nextChangeIso: new Date(nextChangeMs).toISOString(),
    nextChangeLabel,
    statusLabel: isOpen
      ? `Confirmation Open (${formatHour12(safeOpen)} – ${formatHour12(safeClose)})`
      : `Confirmation Closed · Opens ${nextChangeLabel}`,
    msUntilNextChange,
    countdownLabel: formatDurationHM(msUntilNextChange),
  };
}

/**
 * Pure helper to recalculate an order's line items and totals against current catalog prices & stock.
 * Never mutates the original order object.
 */
export function recalculateOrderAgainstCatalog(
  order: OrderRecord,
  products: Product[],
  liveOffers: PromoOffer[] = [],
  nowMs: number = Date.now()
): OrderPriceRevision {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const items: OrderItemPriceComparison[] = [];

  let originalSubtotal = 0;
  let revisedSubtotal = 0;
  let hasPriceChanges = false;
  let hasUnavailableItems = false;

  for (const item of order.items) {
    const prod = productMap.get(item.productId);
    const qty = Math.max(1, Number(item.quantity) || 1);
    const origUnitPrice = roundMoney(
      typeof item.snapshotUnitPrice === 'number'
        ? item.snapshotUnitPrice
        : Number(item.unitPrice) || 0
    );
    const origLineTotal = roundMoney(origUnitPrice * qty);
    originalSubtotal += origLineTotal;

    const qtyInBase = Number(item.selection?.quantityInBase);
    const neededBaseStock =
      Number.isFinite(qtyInBase) && qtyInBase > 0 ? qtyInBase * qty : qty;

    if (!prod || prod.isActive === false || !prod.inStock) {
      hasUnavailableItems = true;
      items.push({
        productId: item.productId,
        name: item.name,
        hindiName: item.hindiName,
        variantLabel: item.variantLabel,
        quantity: qty,
        originalUnitPrice: origUnitPrice,
        revisedUnitPrice: 0,
        originalLineTotal: origLineTotal,
        revisedLineTotal: 0,
        priceChanged: false,
        available: false,
        unavailableReason: !prod
          ? 'Removed from catalog'
          : !prod.isActive
          ? 'Currently inactive'
          : 'Out of stock',
        delta: roundMoney(-origLineTotal),
        deltaPercent: -100,
      });
      continue;
    }

    const availableStock = Number(prod.buyingConfig.availableStock);
    const lowStockUnavailable =
      Number.isFinite(availableStock) && availableStock + 1e-6 < neededBaseStock;

    if (lowStockUnavailable) {
      hasUnavailableItems = true;
    }

    const offerRes = resolveBestProductOffer(prod, liveOffers, nowMs);
    const currentBasePrice = offerRes
      ? offerRes.discountedPricePerUnit
      : prod.buyingConfig.pricePerUnit;

    const factor =
      Number.isFinite(qtyInBase) && qtyInBase > 0 ? qtyInBase : 1;
    const revUnitPrice = Math.max(1, roundMoney(currentBasePrice * factor));
    const revLineTotal = roundMoney(revUnitPrice * qty);
    const delta = roundMoney(revLineTotal - origLineTotal);
    const priceChanged = Math.abs(revUnitPrice - origUnitPrice) > 0.05;
    if (priceChanged) hasPriceChanges = true;

    revisedSubtotal += lowStockUnavailable ? 0 : revLineTotal;
    items.push({
      productId: item.productId,
      name: prod.name,
      hindiName: prod.hindiName ?? item.hindiName,
      variantLabel: item.variantLabel,
      quantity: qty,
      originalUnitPrice: origUnitPrice,
      revisedUnitPrice: revUnitPrice,
      originalLineTotal: origLineTotal,
      revisedLineTotal: lowStockUnavailable ? 0 : revLineTotal,
      priceChanged,
      available: !lowStockUnavailable,
      unavailableReason: lowStockUnavailable
        ? `Only ${availableStock} ${prod.buyingConfig.baseUnit} left in stock`
        : undefined,
      delta: lowStockUnavailable ? roundMoney(-origLineTotal) : delta,
      deltaPercent:
        origLineTotal > 0
          ? Math.round(
              (((lowStockUnavailable ? 0 : revLineTotal) - origLineTotal) /
                origLineTotal) *
                1000
            ) / 10
          : 0,
    });
  }

  originalSubtotal = roundMoney(originalSubtotal);
  revisedSubtotal = roundMoney(revisedSubtotal);
  const discount = roundMoney(Math.max(0, Number(order.discount) || 0));
  const deliveryFee = roundMoney(Math.max(0, Number(order.deliveryFee) || 0));
  const originalTotal = roundMoney(Math.max(0, Number(order.total) || originalSubtotal - discount + deliveryFee));
  const effectiveDiscount = Math.min(discount, revisedSubtotal);
  const revisedTotal = roundMoney(
    Math.max(0, revisedSubtotal - effectiveDiscount + deliveryFee)
  );

  return {
    calculatedAtIso: new Date(nowMs).toISOString(),
    originalSubtotal,
    revisedSubtotal,
    originalTotal,
    revisedTotal,
    discount: effectiveDiscount,
    deliveryFee,
    hasPriceChanges,
    hasUnavailableItems,
    items,
  };
}
