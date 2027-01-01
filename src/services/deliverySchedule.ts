import { DeliverySlot, StoreSettings } from '../types/store';

export const DELIVERY_TIMING_NOTICE_HI =
  'आपका ऑर्डर लगभग 1 घंटे में डिलीवर किया जाएगा।';

export const CANCELLATION_LOCK_NOTICE_HI =
  'एक बार आपका ऑर्डर डिलीवरी के लिए निकल जाने के बाद उसे कैंसिल नहीं किया जा सकता।';

export const CANCELLATION_LOCK_NOTICE_EN =
  'Your order is out for delivery and can no longer be cancelled.';

export const CANCELLATION_REQUEST_RECEIVED_HI =
  'आपकी कैंसिलेशन रिक्वेस्ट प्राप्त हो गई है। Admin की मंजूरी का इंतजार करें।';

export const CANCELLATION_REQUEST_APPROVED_HI =
  'आपकी ऑर्डर कैंसिलेशन रिक्वेस्ट स्वीकार कर ली गई है।';

export const CANCELLATION_REQUEST_REJECTED_HI =
  'आपकी ऑर्डर कैंसिलेशन रिक्वेस्ट स्वीकार नहीं की गई है। आपका ऑर्डर अभी Active है।';

export const CANCELLATION_REASON_OPTIONS = [
  'Ordered by mistake',
  'Need to change items or quantity',
  'Wrong delivery address or phone number',
  'Delivery timing does not suit me',
  'Found better price elsewhere',
  'Other reason',
] as const;

export const MAIN_TO_PENDING_MS = 30 * 60 * 1000; // 30 minutes
export const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

const IST_TIMEZONE = 'Asia/Kolkata';

export interface ISTDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  minutesFromMidnight: number;
  dateKey: string; // YYYY-MM-DD in IST
}

/**
 * Extracts exact India Standard Time (Asia/Kolkata, UTC+5:30) calendar & clock
 * parts from any Date object, independent of the device's local timezone.
 */
export function getISTParts(date: Date = new Date()): ISTDateParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const pick = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const rawHour = pick('hour');
  const hour = rawHour === 24 ? 0 : rawHour;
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
    minutesFromMidnight: hour * 60 + minute,
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
  };
}

/**
 * Builds an exact UTC Date representing the given IST wall-clock date/time.
 * IST is permanently UTC+05:30 (no Daylight Saving Time).
 */
export function makeISTDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0
): Date {
  const utcMs =
    Date.UTC(year, month - 1, day, hour, minute, 0, 0) - 5.5 * 60 * 60 * 1000;
  return new Date(utcMs);
}

/**
 * Returns IST parts for the calendar day offset by `days` from `baseDate`.
 */
export function getISTDayOffset(
  baseDate: Date,
  offsetDays: number
): Pick<ISTDateParts, 'year' | 'month' | 'day' | 'dateKey'> {
  const p = getISTParts(baseDate);
  const shifted = new Date(
    Date.UTC(p.year, p.month - 1, p.day + offsetDays, 12, 0, 0)
  );
  const shiftedParts = getISTParts(shifted);
  return {
    year: shiftedParts.year,
    month: shiftedParts.month,
    day: shiftedParts.day,
    dateKey: shiftedParts.dateKey,
  };
}

export function formatISTTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatISTDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  });
}

export function formatISTDateTime(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (!Number.isFinite(date.getTime())) {
    return '—';
  }
  const dateStr = date.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = date.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${dateStr}, ${timeStr} IST`;
}

function formatHourRangeLabel(startHour: number, endHour: number): string {
  const fmt = (h: number) => {
    const mod = ((h % 24) + 24) % 24;
    const suffix = mod >= 12 ? 'PM' : 'AM';
    const hr12 = mod % 12 === 0 ? 12 : mod % 12;
    return `${hr12}:00 ${suffix}`;
  };
  return `${fmt(startHour)} – ${fmt(endHour)}`;
}

export function formatHourLabel(hour: number): string {
  const mod = ((hour % 24) + 24) % 24;
  const suffix = mod >= 12 ? 'PM' : 'AM';
  const hr12 = mod % 12 === 0 ? 12 : mod % 12;
  return `${hr12}:00 ${suffix}`;
}

export interface DeliveryScheduleSnapshot {
  nowIST: ISTDateParts;
  nowFormattedIST: string;
  isWithinOperatingHours: boolean;
  isAfterClose: boolean;
  isBeforeOpen: boolean;
  sameDayExpressAvailable: boolean;
  operatingHoursLabel: string;
  estimatedSummary: string;
  slots: DeliverySlot[];
  defaultSlot: DeliverySlot | null;
}

/**
 * Computes all currently selectable IST delivery slots and the store's
 * live operating state from StoreSettings.
 *
 * Rules:
 * - Operating hours: default 9:00 AM to 9:00 PM IST (configurable by Admin).
 * - Orders placed during operating hours get an ~1 hour Express estimate
 *   (unless Admin pauses same-day express) plus upcoming 1-hour windows.
 * - Orders placed after 9:00 PM IST MUST be scheduled for the next day at
 *   10:00 AM IST or later (earlier/past slots are marked unavailable).
 * - Orders placed before 9:00 AM IST are scheduled for today starting at
 *   10:00 AM IST or later.
 */
export function buildDeliverySchedule(
  settings: StoreSettings,
  now: Date = new Date()
): DeliveryScheduleSnapshot {
  const openHour = Math.max(0, Math.min(22, Math.floor(settings.operatingOpenHour)));
  const closeHour = Math.max(
    openHour + 1,
    Math.min(23, Math.floor(settings.operatingCloseHour))
  );
  const afterHoursFirstSlotHour = Math.max(
    openHour,
    Math.min(closeHour - 1, Math.floor(settings.afterHoursFirstSlotHour))
  );
  const estMinutes = Math.max(
    15,
    Math.min(180, Math.round(settings.estimatedDeliveryMinutes))
  );

  const nowIST = getISTParts(now);
  const openMin = openHour * 60;
  const closeMin = closeHour * 60;

  const isBeforeOpen = nowIST.minutesFromMidnight < openMin;
  const isAfterClose = nowIST.minutesFromMidnight >= closeMin;
  const isWithinOperatingHours = !isBeforeOpen && !isAfterClose;
  const sameDayExpressAvailable =
    isWithinOperatingHours && !settings.pauseSameDayExpress;

  const operatingHoursLabel = `${formatHourLabel(openHour)} – ${formatHourLabel(closeHour)} IST`;
  const slots: DeliverySlot[] = [];

  if (sameDayExpressAvailable) {
    const etaDate = new Date(now.getTime() + estMinutes * 60 * 1000);
    const etaIST = getISTParts(etaDate);
    const cappedBeforeClose = etaIST.minutesFromMidnight <= closeMin + 30;
    const etaLabel = cappedBeforeClose
      ? `~${estMinutes === 60 ? '1 hour' : `${estMinutes} mins`} (by ${formatISTTime(etaDate)} IST)`
      : `~${estMinutes === 60 ? '1 hour' : `${estMinutes} mins`} (today / morning IST)`;

    slots.push({
      id: 'express-today',
      kind: 'express',
      dateKey: nowIST.dateKey,
      dayLabel: 'Today',
      timeLabel: etaLabel,
      shortLabel: `Express · ${etaLabel}`,
      estimatedIso: etaDate.toISOString(),
      available: true,
    });
  }

  // Generate hourly slots for Today (if before close) and Tomorrow
  const daysToBuild: Array<{ offset: number; label: string }> = isAfterClose
    ? [{ offset: 1, label: 'Tomorrow' }]
    : [
        { offset: 0, label: 'Today' },
        { offset: 1, label: 'Tomorrow' },
      ];

  for (const dayInfo of daysToBuild) {
    const targetDay = getISTDayOffset(now, dayInfo.offset);
    const formattedDate = formatISTDate(
      makeISTDate(targetDay.year, targetDay.month, targetDay.day, 12, 0)
    );

    const startFromHour =
      dayInfo.offset === 0 && isBeforeOpen
        ? afterHoursFirstSlotHour
        : dayInfo.offset === 1 && isAfterClose
          ? afterHoursFirstSlotHour
          : openHour;

    for (let h = openHour; h < closeHour; h++) {
      const slotStartDate = makeISTDate(
        targetDay.year,
        targetDay.month,
        targetDay.day,
        h,
        0
      );
      const slotEndDate = makeISTDate(
        targetDay.year,
        targetDay.month,
        targetDay.day,
        h + 1,
        0
      );

      let available = true;
      let unavailableReason: string | undefined;

      if (dayInfo.offset === 0) {
        if (isBeforeOpen && h < startFromHour) {
          available = false;
          unavailableReason = `Opens for scheduled slots at ${formatHourLabel(afterHoursFirstSlotHour)}`;
        } else if (isWithinOperatingHours) {
          // Require slot start to be at least ~45 mins ahead of current IST time
          const minAllowedMs = now.getTime() + 45 * 60 * 1000;
          if (slotStartDate.getTime() < minAllowedMs) {
            available = false;
            unavailableReason = 'Too soon / passed';
          }
        }
      } else if (dayInfo.offset === 1 && isAfterClose && h < startFromHour) {
        available = false;
        unavailableReason = `After 9 PM orders start at ${formatHourLabel(afterHoursFirstSlotHour)} IST`;
      }

      const rangeLabel = formatHourRangeLabel(h, h + 1);
      const dayLabel = `${dayInfo.label} (${formattedDate})`;
      slots.push({
        id: `slot-${targetDay.dateKey}-${String(h).padStart(2, '0')}`,
        kind: 'scheduled',
        dateKey: targetDay.dateKey,
        dayLabel,
        timeLabel: `${rangeLabel} IST`,
        shortLabel: `${dayInfo.label}, ${rangeLabel} IST`,
        startIso: slotStartDate.toISOString(),
        endIso: slotEndDate.toISOString(),
        estimatedIso: slotStartDate.toISOString(),
        available,
        unavailableReason,
      });
    }
  }

  const availableSlots = slots.filter((s) => s.available);
  const defaultSlot = availableSlots[0] ?? null;

  let estimatedSummary: string;
  if (sameDayExpressAvailable && defaultSlot) {
    estimatedSummary = defaultSlot.shortLabel;
  } else if (isAfterClose) {
    estimatedSummary = defaultSlot
      ? `Store closed (${operatingHoursLabel}). Next available: ${defaultSlot.shortLabel}`
      : `Store closed. Next day delivery from ${formatHourLabel(afterHoursFirstSlotHour)} IST`;
  } else if (isBeforeOpen) {
    estimatedSummary = defaultSlot
      ? `Before opening hours. Earliest delivery: ${defaultSlot.shortLabel}`
      : `Opens at ${formatHourLabel(openHour)} IST; deliveries from ${formatHourLabel(afterHoursFirstSlotHour)} IST`;
  } else {
    estimatedSummary = defaultSlot
      ? `Express paused. Next slot: ${defaultSlot.shortLabel}`
      : 'No slots available right now';
  }

  return {
    nowIST,
    nowFormattedIST: formatISTDateTime(now),
    isWithinOperatingHours,
    isAfterClose,
    isBeforeOpen,
    sameDayExpressAvailable,
    operatingHoursLabel,
    estimatedSummary,
    slots,
    defaultSlot,
  };
}

/**
 * Checks whether a customer is permitted to cancel an order based on its status.
 * Rule: Customers may cancel ONLY before the order is marked "Out for Delivery".
 */
export function canCustomerCancelOrder(status: string): boolean {
  return (
    status === 'Order Received' ||
    status === 'Awaiting Confirmation' ||
    status === 'Pending Approval' ||
    status === 'Awaiting Price Approval' ||
    status === 'Confirmed' ||
    status === 'Approved' ||
    status === 'Order Accepted' ||
    status === 'Preparing Order' ||
    status === 'Accepted by Delivery Partner'
  );
}

export function resolveOrderApprovalStage(
  order: {
    status: string;
    approvalStage?: string;
    previousApprovalStage?: string;
    previousOrderStatus?: string;
    createdAt: string;
    pendingApprovalDueAt?: string;
  },
  nowMs: number = Date.now()
): 'pending_confirmation' | 'main' | 'pending_approval' | 'approved' | 'cancelled' {
  if (order.status === 'Cancelled' || order.approvalStage === 'cancelled') {
    return 'cancelled';
  }
  const effectiveStatus =
    order.status === 'Cancellation Requested' && order.previousOrderStatus
      ? order.previousOrderStatus
      : order.status;
  const effectiveStage =
    order.status === 'Cancellation Requested' && order.previousApprovalStage
      ? order.previousApprovalStage
      : order.approvalStage;
  if (
    effectiveStage === 'approved' ||
    effectiveStatus === 'Confirmed' ||
    effectiveStatus === 'Approved' ||
    effectiveStatus === 'Order Accepted' ||
    effectiveStatus === 'Preparing Order' ||
    effectiveStatus === 'Accepted by Delivery Partner' ||
    effectiveStatus === 'Out for Delivery' ||
    effectiveStatus === 'Delivered'
  ) {
    return 'approved';
  }
  if (
    effectiveStage === 'pending_confirmation' ||
    effectiveStatus === 'Awaiting Confirmation' ||
    effectiveStatus === 'Awaiting Price Approval'
  ) {
    return 'pending_confirmation';
  }
  if (
    effectiveStage === 'pending_approval' ||
    effectiveStatus === 'Pending Approval'
  ) {
    return 'pending_approval';
  }
  const dueMs = getPendingApprovalDueMs(order);
  if (dueMs !== null && nowMs >= dueMs) {
    return 'pending_approval';
  }
  return 'main';
}

export function getPendingApprovalDueMs(order: {
  createdAt: string;
  pendingApprovalDueAt?: string;
}): number | null {
  if (order.pendingApprovalDueAt) {
    const parsed = Date.parse(order.pendingApprovalDueAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  const created = Date.parse(order.createdAt);
  if (!Number.isFinite(created)) return null;
  return created + MAIN_TO_PENDING_MS;
}

export function getPendingCountdownMs(
  order: { createdAt: string; pendingApprovalDueAt?: string },
  nowMs: number = Date.now()
): number {
  const dueMs = getPendingApprovalDueMs(order);
  if (dueMs === null) return 0;
  return Math.max(0, dueMs - nowMs);
}

export function formatCountdownMMSS(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
