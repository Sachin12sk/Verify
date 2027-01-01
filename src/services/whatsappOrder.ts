import {
  CartLineDetail,
  DeliveryBreakdown,
  DeliverySlot,
  PaymentMethod,
  StoreSettings,
} from '../types/store';
import {
  DELIVERY_TIMING_NOTICE_HI,
  formatISTDateTime,
} from './deliverySchedule';
import { formatRupees, roundMoney } from './pricingEngine';

/**
 * Estimates physical weight (in kg) per 1 pack for non-weight unit items so
 * automatic delivery weight billing stays accurate for mixed baskets.
 */
export function estimateLineWeightKg(line: CartLineDetail): number {
  const { selection, quantity, product } = line;
  if (typeof selection.grams === 'number' && selection.grams > 0) {
    return Math.round(((selection.grams * quantity) / 1000) * 1000) / 1000;
  }
  if (selection.unit === 'kg') {
    return Math.round(selection.quantityInBase * quantity * 1000) / 1000;
  }
  if (selection.unit === 'g') {
    return Math.round(((selection.quantityInBase * quantity) / 1000) * 1000) / 1000;
  }
  // Sensible weight estimates for discrete produce units
  const perUnitKg = getEstimatedUnitKg(product.id, selection.unit);
  return Math.round(perUnitKg * quantity * 1000) / 1000;
}

function getEstimatedUnitKg(productId: string, unit: string): number {
  if (productId === 'cauliflower' || productId === 'green-cabbage') return 0.6;
  if (productId === 'bottle-gourd') return 0.7;
  if (productId === 'broccoli') return 0.35;
  if (productId === 'lemon') return 0.05;
  if (productId === 'sweet-corn') return 0.25;
  if (productId === 'red-bell-pepper' || productId === 'hass-avocado') return 0.2;
  if (unit === 'bunch') return 0.15;
  if (unit === 'packet') return 0.2;
  return 0.25;
}

export function formatWeightKg(kg: number): string {
  const safe = Math.max(0, kg);
  if (safe < 1) return `${Math.round(safe * 1000)}g`;
  const fixed = Number.isInteger(Math.round(safe * 100) / 100)
    ? String(Math.round(safe))
    : safe.toFixed(2).replace(/\.?0+$/, '');
  return `${fixed} kg`;
}

/**
 * Automatic weight-based delivery charge calculator.
 * Default rule:
 *   - Empty cart (0 kg): ₹0
 *   - Up to 5 kg: ₹20
 *   - Above 5 kg: ₹20 + ₹3 for every additional kg (e.g., 6kg = ₹23, 7kg = ₹26, 10kg = ₹35)
 * Guaranteed never to return negative or NaN amounts.
 */
export function calculateDeliveryBreakdown(
  totalWeightKg: number,
  itemCount: number,
  settings: StoreSettings,
  waivedByPromo = false
): DeliveryBreakdown {
  const safeWeight = Math.max(
    0,
    Number.isFinite(totalWeightKg) ? Math.round(totalWeightKg * 1000) / 1000 : 0
  );
  const baseWeightKg = Math.max(0.1, settings.deliveryBaseWeightKg);
  const baseFee = Math.max(0, settings.deliveryBaseFee);
  const extraFeePerKg = Math.max(0, settings.deliveryExtraFeePerKg);

  if (itemCount <= 0 || safeWeight <= 0) {
    return {
      totalWeightKg: 0,
      extraWeightKg: 0,
      billableExtraKg: 0,
      baseWeightKg,
      baseFee,
      extraFeePerKg,
      extraFeeTotal: 0,
      rawFee: 0,
      finalFee: 0,
      waivedByPromo: false,
      explanation: 'Add vegetables to calculate delivery fee',
    };
  }

  const extraWeightKg = Math.max(
    0,
    Math.round((safeWeight - baseWeightKg) * 1000) / 1000
  );

  const billableExtraKg =
    extraWeightKg <= 0
      ? 0
      : settings.deliveryExtraRounding === 'ceil'
        ? Math.ceil(extraWeightKg - 1e-9)
        : Math.round(extraWeightKg * 100) / 100;

  const extraFeeTotal = roundMoney(Math.max(0, billableExtraKg * extraFeePerKg));
  const rawFee = roundMoney(Math.max(0, baseFee + extraFeeTotal));
  const finalFee = waivedByPromo ? 0 : rawFee;

  let explanation: string;
  if (waivedByPromo) {
    explanation = `Waived by promo code (regular fee: ${formatRupees(rawFee)})`;
  } else if (billableExtraKg <= 0) {
    explanation = `Up to ${baseWeightKg} kg flat delivery charge`;
  } else {
    explanation = `${formatRupees(baseFee)} base (first ${baseWeightKg} kg) + ${billableExtraKg} extra kg × ${formatRupees(extraFeePerKg)}`;
  }

  return {
    totalWeightKg: safeWeight,
    extraWeightKg,
    billableExtraKg,
    baseWeightKg,
    baseFee,
    extraFeePerKg,
    extraFeeTotal,
    rawFee,
    finalFee,
    waivedByPromo,
    explanation,
  };
}

export interface WhatsAppOrderPayload {
  orderId: string;
  createdAtIso: string;
  customerName: string;
  customerPhone: string;
  fullAddress: string;
  areaMohalla: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  lines: CartLineDetail[];
  subtotal: number;
  discount: number;
  promoCode?: string;
  deliveryBreakdown: DeliveryBreakdown;
  grandTotal: number;
  settings: StoreSettings;
  deliverySlot?: DeliverySlot;
  estimatedDeliveryText?: string;
}

export function formatPaymentLabel(method: PaymentMethod): string {
  if (method === 'upi') return 'UPI on Delivery';
  if (method === 'card') return 'Card on Delivery';
  return 'Cash on Delivery';
}

export function buildWhatsAppOrderMessage(payload: WhatsAppOrderPayload): string {
  const istTimestamp = formatISTDateTime(payload.createdAtIso);

  const itemLines = payload.lines.map((line, index) => {
    const hindi = line.product.hindiName ? ` (${line.product.hindiName})` : '';
    const packSuffix = line.quantity > 1 ? ` × ${line.quantity}` : '';
    return `${index + 1}. ${line.product.name}${hindi} — ${line.selection.label}${packSuffix} = ${formatRupees(line.lineTotal)}`;
  });

  const parts: string[] = [
    `*NEW ${payload.settings.storeName.toUpperCase()} ORDER*`,
    `Order ID: *${payload.orderId}*`,
    `Date & Time: ${istTimestamp}`,
  ];

  if (payload.estimatedDeliveryText || payload.deliverySlot?.shortLabel) {
    parts.push(
      `Scheduled Delivery: *${payload.estimatedDeliveryText || payload.deliverySlot?.shortLabel}*`
    );
  }
  if (payload.deliverySlot?.kind === 'express') {
    parts.push(DELIVERY_TIMING_NOTICE_HI);
  }

  parts.push(
    ``,
    `*Customer Details*`,
    `Name: ${payload.customerName}`,
    `Mobile: ${payload.customerPhone}`,
    `Area / Mohalla: ${payload.areaMohalla}`,
    `Address: ${payload.fullAddress}`
  );

  if (payload.deliveryInstructions?.trim()) {
    parts.push(`Instructions: ${payload.deliveryInstructions.trim()}`);
  }

  parts.push(
    ``,
    `*Ordered Vegetables*`,
    ...itemLines,
    ``,
    `*Bill Summary*`,
    `Total Vegetable Weight: ${formatWeightKg(payload.deliveryBreakdown.totalWeightKg)}`,
    `Subtotal: ${formatRupees(payload.subtotal)}`
  );

  if (payload.discount > 0) {
    parts.push(
      `Discount${payload.promoCode ? ` (${payload.promoCode})` : ''}: -${formatRupees(payload.discount)}`
    );
  }

  parts.push(
    `Delivery Charge: ${payload.deliveryBreakdown.finalFee === 0 ? 'Free' : formatRupees(payload.deliveryBreakdown.finalFee)} (${payload.deliveryBreakdown.explanation})`,
    `*Final Payable Amount: ${formatRupees(payload.grandTotal)}*`,
    `Payment Mode: ${formatPaymentLabel(payload.paymentMethod)}`,
    ``,
    `Please confirm availability and estimated delivery time. Thank you!`
  );

  return parts.join('\n');
}

export function buildWhatsAppUrl(
  phoneDigits: string,
  encodedMessageSource: string
): string {
  const cleanDigits = phoneDigits.replace(/\D/g, '') || '918381892161';
  return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(encodedMessageSource)}`;
}
