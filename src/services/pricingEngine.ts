import {
  BuyingMode,
  CartItem,
  CartSelectionMeta,
  Product,
  UnitType,
} from '../types/store';

export const ALL_WEIGHT_PRESETS_GRAMS = [
  100, 200, 250, 300, 400, 500, 750, 1000, 2000, 5000,
] as const;

export const ALL_PRICE_PRESETS = [10, 15, 20, 30, 50, 100] as const;

export const ALL_UNIT_TYPES: UnitType[] = [
  'kg',
  'g',
  'piece',
  'bunch',
  'packet',
];

export const UNIT_LABELS: Record<UnitType, string> = {
  kg: 'Kilogram (kg)',
  g: 'Gram (g)',
  piece: 'Piece',
  bunch: 'Bunch',
  packet: 'Packet',
};

export const UNIT_SHORT: Record<UnitType, string> = {
  kg: 'kg',
  g: 'g',
  piece: 'piece',
  bunch: 'bunch',
  packet: 'packet',
};

const EPS = 1e-6;

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Formats integer money nicely (₹20), keeping decimals only when meaningful (₹12.50).
 */
export function formatRupees(value: number): string {
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 0.01) {
    return `₹${rounded}`;
  }
  return `₹${value.toFixed(2)}`;
}

/**
 * Converts grams into clean human text: 250g, 500g, 1kg, 1.25kg, 2kg.
 */
export function formatWeight(grams: number): string {
  const clean = Math.max(0, Math.round(grams));
  if (clean < 1000) return `${clean}g`;
  const kg = clean / 1000;
  const formatted = Number.isInteger(kg)
    ? String(kg)
    : kg.toFixed(3).replace(/\.?0+$/, '');
  return `${formatted}kg`;
}

export function formatUnitQty(qty: number, unit: UnitType): string {
  if (unit === 'kg') return formatWeight(qty * 1000);
  if (unit === 'g') return formatWeight(qty);
  const rounded = Math.round(qty * 100) / 100;
  const label = UNIT_SHORT[unit];
  if (rounded === 1) return `1 ${label}`;
  if (unit === 'bunch') return `${rounded} bunches`;
  return `${rounded} ${label}s`;
}

export function isWeightBasedProduct(product: Product): boolean {
  return (
    product.buyingConfig.baseUnit === 'kg' ||
    product.buyingConfig.baseUnit === 'g'
  );
}

/**
 * Converts a quantity in `baseUnit` to kilograms (only when weight-based).
 */
export function toPricePerKg(product: Product): number {
  const { baseUnit, pricePerUnit } = product.buyingConfig;
  if (baseUnit === 'kg') return pricePerUnit;
  if (baseUnit === 'g') return pricePerUnit * 1000;
  return pricePerUnit;
}

export function toMrpPerKg(product: Product): number {
  const { baseUnit, mrpPerUnit } = product.buyingConfig;
  if (baseUnit === 'kg') return mrpPerUnit;
  if (baseUnit === 'g') return mrpPerUnit * 1000;
  return mrpPerUnit;
}

export function getAvailableModes(product: Product): BuyingMode[] {
  const cfg = product.buyingConfig;
  const modes: BuyingMode[] = [];
  if (cfg.enableWeightMode && isWeightBasedProduct(product)) {
    modes.push('weight');
  }
  if (cfg.enablePriceMode && isWeightBasedProduct(product)) {
    modes.push('price');
  }
  if (cfg.enableUnitMode) {
    modes.push('unit');
  }
  if (modes.length === 0) {
    modes.push(isWeightBasedProduct(product) ? 'weight' : 'unit');
  }
  return modes;
}

export function getCartUsedStock(
  cartItems: CartItem[],
  productId: string
): number {
  const total = cartItems
    .filter((i) => i.productId === productId)
    .reduce((sum, i) => sum + i.selection.quantityInBase * i.quantity, 0);
  return Math.round(total * 10000) / 10000;
}

export function getRemainingStock(
  product: Product,
  cartItems: CartItem[]
): number {
  const remaining =
    product.buyingConfig.availableStock - getCartUsedStock(cartItems, product.id);
  return Math.max(0, Math.round(remaining * 10000) / 10000);
}

export function getRemainingStockGrams(
  product: Product,
  cartItems: CartItem[]
): number {
  const rem = getRemainingStock(product, cartItems);
  if (product.buyingConfig.baseUnit === 'kg') return Math.floor(rem * 1000);
  if (product.buyingConfig.baseUnit === 'g') return Math.floor(rem);
  return 0;
}

export function getMaxAllowedPrice(
  product: Product,
  cartItems: CartItem[]
): number {
  const remGrams = getRemainingStockGrams(product, cartItems);
  const perKg = toPricePerKg(product);
  return Math.floor((remGrams / 1000) * perKg);
}

export interface CalculatedSelection {
  selection: CartSelectionMeta;
  packCount: number;
  totalPrice: number;
  totalMrp: number;
  totalBaseUnits: number;
  exceedsStock: boolean;
  validationError: string | null;
}

/**
 * Computes exact price, MRP, and stock consumption for weight selection.
 */
export function calculateByWeight(
  product: Product,
  grams: number,
  packCount: number,
  remainingStock: number
): CalculatedSelection {
  const cfg = product.buyingConfig;
  const pricePerKg = toPricePerKg(product);
  const mrpPerKg = toMrpPerKg(product);
  const safeGrams = Math.max(0, Math.round(grams));
  const safePacks = Math.max(1, Math.floor(packCount));

  const unitPrice = roundMoney((safeGrams / 1000) * pricePerKg);
  const unitMrp = roundMoney((safeGrams / 1000) * mrpPerKg);
  const basePerPack = cfg.baseUnit === 'kg' ? safeGrams / 1000 : safeGrams;
  const totalBaseUnits = basePerPack * safePacks;
  const exceedsStock = totalBaseUnits > remainingStock + EPS;

  let validationError: string | null = null;
  if (safeGrams <= 0) {
    validationError = 'Enter a valid weight above 0g.';
  } else if (safeGrams < cfg.minWeightGrams) {
    validationError = `Minimum order weight is ${formatWeight(cfg.minWeightGrams)}.`;
  } else if (exceedsStock) {
    const maxGrams =
      cfg.baseUnit === 'kg'
        ? Math.floor(remainingStock * 1000)
        : Math.floor(remainingStock);
    validationError =
      maxGrams <= 0
        ? 'All available stock is already in your cart.'
        : `Exceeds available stock. Max remaining: ${formatWeight(maxGrams)}.`;
  }

  return {
    selection: {
      mode: 'weight',
      label: formatWeight(safeGrams),
      unit: safeGrams >= 1000 ? 'kg' : 'g',
      quantityInBase: basePerPack,
      unitPrice,
      unitMrp,
      grams: safeGrams,
    },
    packCount: safePacks,
    totalPrice: roundMoney(unitPrice * safePacks),
    totalMrp: roundMoney(unitMrp * safePacks),
    totalBaseUnits,
    exceedsStock,
    validationError,
  };
}

/**
 * Computes exact weight and stock consumption from a chosen rupee amount.
 * Example: at ₹40/kg -> ₹20 = 500g, ₹10 = 250g, ₹40 = 1kg.
 */
export function calculateByPrice(
  product: Product,
  rupeeAmount: number,
  packCount: number,
  remainingStock: number
): CalculatedSelection {
  const cfg = product.buyingConfig;
  const pricePerKg = toPricePerKg(product);
  const mrpPerKg = toMrpPerKg(product);
  const safeAmount = Math.max(0, roundMoney(rupeeAmount));
  const safePacks = Math.max(1, Math.floor(packCount));

  const grams = pricePerKg > 0 ? Math.round((safeAmount / pricePerKg) * 1000) : 0;
  const basePerPack = cfg.baseUnit === 'kg' ? grams / 1000 : grams;
  const totalBaseUnits = basePerPack * safePacks;
  const unitMrp = roundMoney((grams / 1000) * mrpPerKg);
  const exceedsStock = totalBaseUnits > remainingStock + EPS;

  const maxGrams =
    cfg.baseUnit === 'kg'
      ? Math.floor(remainingStock * 1000)
      : Math.floor(remainingStock);
  const maxRupees = Math.floor((maxGrams / 1000) * pricePerKg);

  let validationError: string | null = null;
  if (safeAmount <= 0) {
    validationError = 'Enter a valid amount above ₹0.';
  } else if (safeAmount < cfg.minPrice) {
    validationError = `Minimum purchase amount is ${formatRupees(cfg.minPrice)}.`;
  } else if (exceedsStock) {
    validationError =
      maxRupees <= 0
        ? 'All available stock is already in your cart.'
        : `Exceeds available stock. Max amount: ${formatRupees(maxRupees)} (${formatWeight(maxGrams)}).`;
  }

  return {
    selection: {
      mode: 'price',
      label: `${formatRupees(safeAmount)} (${formatWeight(grams)})`,
      unit: grams >= 1000 ? 'kg' : 'g',
      quantityInBase: basePerPack,
      unitPrice: safeAmount,
      unitMrp: Math.max(safeAmount, unitMrp),
      grams,
      requestedAmount: safeAmount,
    },
    packCount: safePacks,
    totalPrice: roundMoney(safeAmount * safePacks),
    totalMrp: roundMoney(Math.max(safeAmount, unitMrp) * safePacks),
    totalBaseUnits,
    exceedsStock,
    validationError,
  };
}

/**
 * Computes exact price and stock consumption for discrete unit selection.
 */
export function calculateByUnit(
  product: Product,
  unit: UnitType,
  quantity: number,
  remainingStock: number
): CalculatedSelection {
  const cfg = product.buyingConfig;
  const safeQty = Math.max(1, Math.floor(quantity));

  let basePerItem = 1;
  let unitPrice = cfg.pricePerUnit;
  let unitMrp = cfg.mrpPerUnit;

  if (cfg.baseUnit === 'kg' && unit === 'g') {
    basePerItem = 0.001;
    unitPrice = cfg.pricePerUnit / 1000;
    unitMrp = cfg.mrpPerUnit / 1000;
  } else if (cfg.baseUnit === 'g' && unit === 'kg') {
    basePerItem = 1000;
    unitPrice = cfg.pricePerUnit * 1000;
    unitMrp = cfg.mrpPerUnit * 1000;
  }

  const totalBaseUnits = basePerItem * safeQty;
  const exceedsStock = totalBaseUnits > remainingStock + EPS;

  const maxAllowed =
    basePerItem > 0 ? Math.floor(remainingStock / basePerItem + EPS) : 0;

  let validationError: string | null = null;
  if (exceedsStock) {
    validationError =
      maxAllowed <= 0
        ? 'All available stock is already in your cart.'
        : `Only ${formatUnitQty(maxAllowed, unit)} remaining in stock.`;
  }

  return {
    selection: {
      mode: 'unit',
      label: formatUnitQty(1, unit),
      unit,
      quantityInBase: basePerItem,
      unitPrice: roundMoney(unitPrice),
      unitMrp: roundMoney(unitMrp),
      grams:
        unit === 'kg' ? 1000 : unit === 'g' ? 1 : undefined,
    },
    packCount: safeQty,
    totalPrice: roundMoney(unitPrice * safeQty),
    totalMrp: roundMoney(unitMrp * safeQty),
    totalBaseUnits,
    exceedsStock,
    validationError,
  };
}

/**
 * Generates a unique deterministic key for deduplicating identical cart selections.
 */
export function buildCartKey(
  productId: string,
  selection: CartSelectionMeta
): string {
  if (selection.mode === 'weight') {
    return `${productId}::weight:${selection.grams ?? 0}`;
  }
  if (selection.mode === 'price') {
    return `${productId}::price:${roundMoney(selection.requestedAmount ?? selection.unitPrice)}`;
  }
  return `${productId}::unit:${selection.unit}`;
}

/**
 * Builds the default selection used for quick one-tap Add buttons on ProductCard.
 */
export function buildDefaultSelection(product: Product): CartSelectionMeta {
  const cfg = product.buyingConfig;
  if (isWeightBasedProduct(product)) {
    const defaultGrams = cfg.defaultWeightGrams ?? 500;
    const pricePerKg = toPricePerKg(product);
    const mrpPerKg = toMrpPerKg(product);
    return {
      mode: 'weight',
      label: formatWeight(defaultGrams),
      unit: defaultGrams >= 1000 ? 'kg' : 'g',
      quantityInBase: cfg.baseUnit === 'kg' ? defaultGrams / 1000 : defaultGrams,
      unitPrice: roundMoney((defaultGrams / 1000) * pricePerKg),
      unitMrp: roundMoney((defaultGrams / 1000) * mrpPerKg),
      grams: defaultGrams,
    };
  }
  return {
    mode: 'unit',
    label: formatUnitQty(1, cfg.baseUnit),
    unit: cfg.baseUnit,
    quantityInBase: 1,
    unitPrice: cfg.pricePerUnit,
    unitMrp: cfg.mrpPerUnit,
  };
}

export function formatBasePriceLabel(product: Product): string {
  const cfg = product.buyingConfig;
  if (cfg.baseUnit === 'kg') return `${formatRupees(cfg.pricePerUnit)}/kg`;
  if (cfg.baseUnit === 'g') return `${formatRupees(cfg.pricePerUnit * 1000)}/kg`;
  return `${formatRupees(cfg.pricePerUnit)}/${UNIT_SHORT[cfg.baseUnit]}`;
}

export function formatAvailableStock(product: Product): string {
  const cfg = product.buyingConfig;
  if (cfg.availableStock <= 0) return 'Out of stock';
  return `${formatUnitQty(cfg.availableStock, cfg.baseUnit)} available`;
}
