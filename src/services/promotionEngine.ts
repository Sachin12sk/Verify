import {
  OrderRecord,
  Product,
  ProductOfferResolution,
  PromoOffer,
  PromotionLifecycleStatus,
  PromotionType,
} from '../types/store';
import { buildDefaultSelection, formatRupees, roundMoney } from './pricingEngine';

export interface PromotionTypeMeta {
  id: PromotionType;
  label: string;
  shortLabel: string;
  description: string;
  defaultBadge: string;
  defaultAccent: 'green' | 'cream';
}

export const PROMOTION_TYPES: PromotionTypeMeta[] = [
  {
    id: 'todays-best-deals',
    label: "Today's Best Deals",
    shortLabel: "Today's Deals",
    description: 'Top daily markdowns on fresh mandi arrivals.',
    defaultBadge: "Today's Best Deal",
    defaultAccent: 'green',
  },
  {
    id: 'special-vegetable-offers',
    label: 'Special Vegetable Offers',
    shortLabel: 'Special Offers',
    description: 'Curated discounts on hand-picked everyday vegetables.',
    defaultBadge: 'Special Offer',
    defaultAccent: 'cream',
  },
  {
    id: 'limited-time-deals',
    label: 'Limited Time Deals',
    shortLabel: 'Limited Time',
    description: 'Time-boxed flash savings that expire automatically.',
    defaultBadge: 'Limited Time',
    defaultAccent: 'green',
  },
  {
    id: 'combo-offers',
    label: 'Combo Offers',
    shortLabel: 'Combos',
    description: 'Value bundles pairing complementary kitchen vegetables.',
    defaultBadge: 'Combo Offer',
    defaultAccent: 'cream',
  },
  {
    id: 'best-seller-discounts',
    label: 'Best Seller Discounts',
    shortLabel: 'Best Sellers',
    description: 'Extra savings on customer-favorite staples.',
    defaultBadge: 'Best Seller Deal',
    defaultAccent: 'green',
  },
  {
    id: 'weekend-offers',
    label: 'Weekend Offers',
    shortLabel: 'Weekend',
    description: 'Scheduled Saturday & Sunday family basket savings.',
    defaultBadge: 'Weekend Deal',
    defaultAccent: 'cream',
  },
  {
    id: 'seasonal-offers',
    label: 'Seasonal Offers',
    shortLabel: 'Seasonal',
    description: 'Peak-season harvests at special farm-direct prices.',
    defaultBadge: 'Seasonal Pick',
    defaultAccent: 'green',
  },
];

export const PROMOTION_TYPE_MAP: Record<PromotionType, PromotionTypeMeta> =
  PROMOTION_TYPES.reduce(
    (acc, meta) => {
      acc[meta.id] = meta;
      return acc;
    },
    {} as Record<PromotionType, PromotionTypeMeta>
  );

export const MAX_DISCOUNT_PERCENT = 95;

/**
 * Safely parses an ISO / datetime-local string into a timestamp in milliseconds.
 * Strings without a timezone offset are interpreted in IST (+05:30).
 */
export function parseOfferDateMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const hasTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed);
  const normalized = hasTz ? trimmed : `${trimmed}:00+05:30`.replace(':00:00+05:30', ':00+05:30');
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(trimmed);
  return Number.isFinite(fallback) ? fallback : null;
}

/**
 * Formats an ISO timestamp into a `YYYY-MM-DDTHH:mm` string in IST for `<input type="datetime-local">`.
 */
export function toISTDateTimeInput(raw?: string): string {
  const ms = parseOfferDateMs(raw);
  if (ms === null) return '';
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const d = new Date(ms + istOffsetMs);
  return d.toISOString().slice(0, 16);
}

/**
 * Converts a `datetime-local` value (interpreted as IST) into a full ISO string.
 */
export function fromISTDateTimeInput(value: string): string | undefined {
  const clean = value.trim();
  if (!clean) return undefined;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(clean)) return clean;
  const withSeconds = clean.length === 16 ? `${clean}:00` : clean;
  const parsed = Date.parse(`${withSeconds}+05:30`);
  if (!Number.isFinite(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

export function formatOfferDateShort(raw?: string): string {
  const ms = parseOfferDateMs(raw);
  if (ms === null) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString('en-IN');
  }
}

export function formatOfferWindowLabel(
  offer: PromoOffer,
  nowMs: number = Date.now()
): string | null {
  const status = getOfferLifecycleStatus(offer, nowMs);
  if (status === 'scheduled' && offer.startAt) {
    return `Starts ${formatOfferDateShort(offer.startAt)} IST`;
  }
  if (status === 'expired' && offer.endAt) {
    return `Ended ${formatOfferDateShort(offer.endAt)} IST`;
  }
  if (status === 'live' && offer.endAt) {
    const endMs = parseOfferDateMs(offer.endAt);
    if (endMs !== null) {
      const diffHours = Math.max(0, (endMs - nowMs) / (1000 * 60 * 60));
      if (diffHours < 1) {
        const mins = Math.max(1, Math.round((endMs - nowMs) / 60000));
        return `Ends in ${mins} min`;
      }
      if (diffHours < 24) {
        return `Ends today, ${formatOfferDateShort(offer.endAt)}`;
      }
    }
    return `Valid till ${formatOfferDateShort(offer.endAt)}`;
  }
  if (offer.startAt) {
    return `Live since ${formatOfferDateShort(offer.startAt)}`;
  }
  return null;
}

/**
 * Evaluates an offer's live lifecycle status against current time & limits.
 */
export function getOfferLifecycleStatus(
  offer: PromoOffer,
  nowMs: number = Date.now()
): PromotionLifecycleStatus {
  if (offer.isActive === false) return 'paused';
  if (
    typeof offer.usageLimit === 'number' &&
    offer.usageLimit > 0 &&
    (offer.usedCount ?? 0) >= offer.usageLimit
  ) {
    return 'limit-reached';
  }
  const startMs = parseOfferDateMs(offer.startAt);
  if (startMs !== null && nowMs < startMs) return 'scheduled';
  const endMs = parseOfferDateMs(offer.endAt);
  if (endMs !== null && nowMs > endMs) return 'expired';
  return 'live';
}

export function isOfferLive(
  offer: PromoOffer,
  nowMs: number = Date.now()
): boolean {
  return getOfferLifecycleStatus(offer, nowMs) === 'live';
}

export function getOfferStatusLabel(status: PromotionLifecycleStatus): string {
  switch (status) {
    case 'live':
      return 'Live';
    case 'scheduled':
      return 'Scheduled';
    case 'expired':
      return 'Expired';
    case 'paused':
      return 'Paused';
    case 'limit-reached':
      return 'Limit Reached';
  }
}

export function getOfferDiscountSummary(offer: PromoOffer): string {
  if (offer.discountType === 'percent') {
    const cap =
      typeof offer.maxDiscount === 'number' && offer.maxDiscount > 0
        ? ` (max ${formatRupees(offer.maxDiscount)})`
        : '';
    return `${offer.discountValue}% off${cap}`;
  }
  if (offer.discountType === 'flat') {
    return `Flat ${formatRupees(offer.discountValue)} off`;
  }
  if (offer.discountType === 'fixed-price') {
    return `Deal price ${formatRupees(offer.discountValue)}`;
  }
  return 'Free delivery';
}

/**
 * Strict validation preventing invalid discounts, negative prices, or broken schedules.
 */
export function validateOffer(
  offer: PromoOffer,
  allProducts: Product[]
): string | null {
  if (!offer.title.trim()) {
    return 'Banner heading / offer title is required.';
  }
  if (!Number.isFinite(offer.minOrder) || offer.minOrder < 0) {
    return 'Minimum order value cannot be negative.';
  }
  const val = Number(offer.discountValue);
  if (!Number.isFinite(val)) {
    return 'Discount value must be a valid number.';
  }
  if (offer.discountType === 'percent') {
    if (val <= 0 || val > MAX_DISCOUNT_PERCENT) {
      return `Discount percentage must be between 1% and ${MAX_DISCOUNT_PERCENT}%.`;
    }
    if (
      offer.maxDiscount !== undefined &&
      (!Number.isFinite(offer.maxDiscount) || offer.maxDiscount <= 0)
    ) {
      return 'Maximum discount cap must be greater than ₹0.';
    }
  } else if (offer.discountType === 'flat') {
    if (val <= 0) {
      return 'Flat discount amount must be greater than ₹0.';
    }
  } else if (offer.discountType === 'fixed-price') {
    if (val <= 0) {
      return 'Fixed deal price must be greater than ₹0.';
    }
    const targetIds = offer.targetProductIds ?? [];
    if (targetIds.length === 0 && !offer.categoryId) {
      return 'Select at least one product or category for a fixed-price deal.';
    }
    if (offer.type === 'combo-offers' && targetIds.length > 0) {
      const bundleBaseTotal = targetIds.reduce((sum, pid) => {
        const prod = allProducts.find((p) => p.id === pid);
        return sum + (prod ? buildDefaultSelection(prod).unitPrice : 0);
      }, 0);
      if (bundleBaseTotal > 0 && val >= bundleBaseTotal) {
        return `Combo price (${formatRupees(val)}) must be lower than the combined default pack total (${formatRupees(bundleBaseTotal)}).`;
      }
    } else if (offer.type !== 'combo-offers' && targetIds.length > 0) {
      for (const pid of targetIds) {
        const prod = allProducts.find((p) => p.id === pid);
        if (prod && val >= prod.buyingConfig.pricePerUnit) {
          return `Fixed price (${formatRupees(val)}) must be lower than ${prod.name}'s price (${formatRupees(prod.buyingConfig.pricePerUnit)}).`;
        }
      }
    }
  }

  if (offer.productOverrides && offer.productOverrides.length > 0) {
    for (const ov of offer.productOverrides) {
      const prod = allProducts.find((p) => p.id === ov.productId);
      if (!Number.isFinite(ov.discountValue) || ov.discountValue <= 0) {
        return `Invalid custom discount for ${prod?.name ?? 'selected product'}.`;
      }
      if (ov.discountType === 'percent' && ov.discountValue > MAX_DISCOUNT_PERCENT) {
        return `Custom % discount for ${prod?.name ?? 'product'} must be 1%–${MAX_DISCOUNT_PERCENT}%.`;
      }
      if (
        prod &&
        ov.discountType === 'flat' &&
        ov.discountValue >= prod.buyingConfig.pricePerUnit
      ) {
        return `Flat discount for ${prod.name} (${formatRupees(ov.discountValue)}) cannot make the price ₹0 or negative.`;
      }
      if (
        prod &&
        ov.discountType === 'fixed-price' &&
        ov.discountValue >= prod.buyingConfig.pricePerUnit
      ) {
        return `Fixed price for ${prod.name} (${formatRupees(ov.discountValue)}) must be lower than ${formatRupees(prod.buyingConfig.pricePerUnit)}.`;
      }
    }
  }

  const startMs = parseOfferDateMs(offer.startAt);
  const endMs = parseOfferDateMs(offer.endAt);
  if (offer.startAt && startMs === null) {
    return 'Start date/time is invalid.';
  }
  if (offer.endAt && endMs === null) {
    return 'End date/time is invalid.';
  }
  if (startMs !== null && endMs !== null && endMs <= startMs) {
    return 'End date & time must be after the start date & time.';
  }

  if (
    offer.usageLimit !== undefined &&
    (!Number.isFinite(offer.usageLimit) || offer.usageLimit < 1)
  ) {
    return 'Total usage limit must be at least 1.';
  }
  if (
    offer.perCustomerLimit !== undefined &&
    (!Number.isFinite(offer.perCustomerLimit) || offer.perCustomerLimit < 1)
  ) {
    return 'Per-customer limit must be at least 1.';
  }
  return null;
}

/**
 * Checks whether a single product is targeted by an auto-applied product offer.
 * Note: combo offers are showcased as bundle cards rather than overriding individual unit prices.
 */
function offerAppliesToProduct(offer: PromoOffer, product: Product): boolean {
  if (offer.discountType === 'free-delivery') return false;
  if (offer.type === 'combo-offers') return false;
  // Coupon-only offers without targeted products apply at cart level rather than changing unit card prices
  const hasProductTargets =
    Boolean(offer.targetProductIds && offer.targetProductIds.length > 0) ||
    Boolean(offer.productOverrides && offer.productOverrides.length > 0);
  if (offer.code && offer.code.trim().length > 0 && !hasProductTargets) {
    return false;
  }
  if (hasProductTargets) {
    return Boolean(
      offer.targetProductIds?.includes(product.id) ||
        offer.productOverrides?.some((o) => o.productId === product.id)
    );
  }
  if (offer.categoryId) {
    return (
      product.categoryId === offer.categoryId ||
      Boolean(product.secondaryCategoryIds?.includes(offer.categoryId))
    );
  }
  return false;
}

export function computeDiscountedUnitPrice(
  basePrice: number,
  discountType: 'percent' | 'flat' | 'fixed-price',
  discountValue: number,
  maxDiscount?: number
): number {
  if (basePrice <= 0) return 0;
  let discounted = basePrice;
  if (discountType === 'percent') {
    const pct = Math.min(MAX_DISCOUNT_PERCENT, Math.max(0, discountValue));
    let off = (basePrice * pct) / 100;
    if (typeof maxDiscount === 'number' && maxDiscount > 0) {
      off = Math.min(off, maxDiscount);
    }
    discounted = basePrice - off;
  } else if (discountType === 'flat') {
    const safeOff = Math.max(0, discountValue);
    discounted = basePrice - safeOff;
  } else if (discountType === 'fixed-price') {
    if (discountValue > 0 && discountValue < basePrice) {
      discounted = discountValue;
    }
  }
  // Never allow negative or zero product price from promotions
  return Math.max(1, roundMoney(Math.min(basePrice, discounted)));
}

/**
 * Finds the single best live, valid product-specific promotion for a product.
 * Guarantees prices never become negative and original/discounted/savings stay consistent.
 */
export function resolveBestProductOffer(
  product: Product,
  liveOffers: PromoOffer[],
  nowMs: number = Date.now()
): ProductOfferResolution | null {
  const basePrice = product.buyingConfig.pricePerUnit;
  if (basePrice <= 1) return null;

  const originalPricePerUnit = Math.max(basePrice, product.buyingConfig.mrpPerUnit);
  let best: ProductOfferResolution | null = null;

  for (const offer of liveOffers) {
    if (!isOfferLive(offer, nowMs)) continue;
    if (!offerAppliesToProduct(offer, product)) continue;

    const override = offer.productOverrides?.find(
      (o) => o.productId === product.id
    );
    const dtype = override?.discountType ?? offer.discountType;
    if (dtype === 'free-delivery') continue;
    const dval = override?.discountValue ?? offer.discountValue;

    const discountedPricePerUnit = computeDiscountedUnitPrice(
      basePrice,
      dtype,
      dval,
      override ? undefined : offer.maxDiscount
    );
    if (discountedPricePerUnit >= basePrice - 0.01) continue;

    const savingsPerUnit = Math.max(
      0,
      roundMoney(originalPricePerUnit - discountedPricePerUnit)
    );
    const discountPercent =
      originalPricePerUnit > 0
        ? Math.round((savingsPerUnit / originalPricePerUnit) * 100)
        : 0;
    const label =
      offer.productLabel?.trim() ||
      PROMOTION_TYPE_MAP[offer.type]?.defaultBadge ||
      'Special Offer';

    if (
      !best ||
      discountedPricePerUnit < best.discountedPricePerUnit - 0.01
    ) {
      best = {
        offer,
        originalPricePerUnit,
        discountedPricePerUnit,
        savingsPerUnit,
        discountPercent,
        label,
      };
    }
  }

  return best;
}

/**
 * Returns a product with its live promotional selling price reflected inside `buyingConfig`
 * (keeping `mrpPerUnit` as the true original price so all weight/price/unit math works automatically!).
 */
export function applyOfferToProduct(
  product: Product,
  liveOffers: PromoOffer[],
  nowMs: number = Date.now()
): { product: Product; resolution: ProductOfferResolution | null } {
  const resolution = resolveBestProductOffer(product, liveOffers, nowMs);
  if (!resolution) {
    return { product, resolution: null };
  }
  const effectiveProduct: Product = {
    ...product,
    buyingConfig: {
      ...product.buyingConfig,
      mrpPerUnit: Math.max(
        product.buyingConfig.mrpPerUnit,
        product.buyingConfig.pricePerUnit
      ),
      pricePerUnit: resolution.discountedPricePerUnit,
    },
  };
  return { product: effectiveProduct, resolution };
}

export interface ComboDealSummary {
  offer: PromoOffer;
  products: Product[];
  originalTotal: number;
  discountedTotal: number;
  savings: number;
  discountPercent: number;
}

/**
 * Computes accurate original price, bundle deal price, and savings for a combo offer.
 */
export function calculateComboDealSummary(
  offer: PromoOffer,
  products: Product[]
): ComboDealSummary | null {
  const targetProducts = (offer.targetProductIds ?? [])
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  if (targetProducts.length === 0) return null;

  const originalTotal = roundMoney(
    targetProducts.reduce((sum, p) => {
      const sel = buildDefaultSelection(p);
      return sum + Math.max(sel.unitMrp, sel.unitPrice);
    }, 0)
  );
  const sellingSum = roundMoney(
    targetProducts.reduce((sum, p) => sum + buildDefaultSelection(p).unitPrice, 0)
  );

  let discountedTotal = sellingSum;
  if (offer.discountType === 'fixed-price') {
    discountedTotal =
      offer.discountValue > 0 && offer.discountValue < originalTotal
        ? roundMoney(offer.discountValue)
        : sellingSum;
  } else if (offer.discountType === 'percent') {
    let off = (sellingSum * Math.min(MAX_DISCOUNT_PERCENT, offer.discountValue)) / 100;
    if (offer.maxDiscount && offer.maxDiscount > 0) {
      off = Math.min(off, offer.maxDiscount);
    }
    discountedTotal = Math.max(1, roundMoney(sellingSum - off));
  } else if (offer.discountType === 'flat') {
    discountedTotal = Math.max(1, roundMoney(sellingSum - Math.max(0, offer.discountValue)));
  }

  const savings = Math.max(0, roundMoney(originalTotal - discountedTotal));
  const discountPercent =
    originalTotal > 0 ? Math.round((savings / originalTotal) * 100) : 0;

  return {
    offer,
    products: targetProducts,
    originalTotal,
    discountedTotal,
    savings,
    discountPercent,
  };
}

/**
 * Counts how many times a given customer phone used a promo code across non-cancelled orders.
 */
export function countCustomerOfferUsage(
  orders: OrderRecord[],
  offerCode: string,
  customerPhone?: string
): number {
  const cleanCode = offerCode.trim().toUpperCase();
  const cleanPhone = (customerPhone ?? '').replace(/\D/g, '').slice(-10);
  if (!cleanCode || !cleanPhone) return 0;
  return orders.filter((o) => {
    if (o.status === 'Cancelled') return false;
    const oPhone = o.customerPhone.replace(/\D/g, '').slice(-10);
    return (
      oPhone === cleanPhone &&
      o.promoCode?.toUpperCase() === cleanCode
    );
  }).length;
}
