import {
  BusinessExpense,
  Category,
  OrderRecord,
  OrderStatus,
  Product,
} from '../types/store';
import { roundMoney } from './pricingEngine';

export type DateRangePreset =
  | 'today'
  | '7d'
  | '30d'
  | 'year'
  | 'all'
  | 'custom';

export type SalesGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface SalesSeriesPoint {
  key: string;
  label: string;
  sales: number;
  productRevenue: number;
  grossProfit: number;
  deliveryFees: number;
  orders: number;
}

export interface ProductAnalyticsRow {
  productId: string;
  name: string;
  hindiName?: string;
  categoryLabel: string;
  baseUnit: string;
  costPrice: number | null;
  sellingPrice: number;
  quantitySoldBase: number;
  orderLines: number;
  weightKg: number;
  sellingRevenue: number;
  purchaseCost: number;
  grossProfit: number | null;
  marginPercent: number | null;
  hasMissingCost: boolean;
}

export interface CategoryAnalyticsRow {
  categoryId: string;
  label: string;
  revenue: number;
  orderLines: number;
  weightKg: number;
  sharePercent: number;
}

export interface StatusBreakdownRow {
  status: OrderStatus;
  count: number;
  revenue: number;
  percent: number;
  color: string;
}

export interface DeliveryDailyRow {
  dateKey: string;
  label: string;
  orders: number;
  weightKg: number;
  collected: number;
  expenses: number;
}

export interface AnalyticsSnapshot {
  rangeLabel: string;
  filteredOrders: OrderRecord[];
  validOrders: OrderRecord[];
  filteredExpenses: BusinessExpense[];
  // 8 core KPIs
  totalSales: number;
  productSellingRevenue: number;
  totalDiscounts: number;
  totalOrders: number;
  cancelledOrders: number;
  totalCustomers: number;
  totalProducts: number;
  totalDeliveryCharges: number;
  totalWeightKg: number;
  averageOrderValue: number;
  // Cost & Profit Accounting
  totalPurchaseCost: number;
  estimatedGrossProfit: number;
  itemsWithCostCount: number;
  itemsWithoutCostCount: number;
  hasCostData: boolean;
  deliveryExpenses: number;
  otherExpenses: number;
  totalExpenses: number;
  estimatedNetProfit: number;
  netDeliveryBalance: number;
  // Charts & tables
  dailySeries: SalesSeriesPoint[];
  weeklySeries: SalesSeriesPoint[];
  monthlySeries: SalesSeriesPoint[];
  yearlySeries: SalesSeriesPoint[];
  productRows: ProductAnalyticsRow[];
  bestSellingProducts: ProductAnalyticsRow[];
  lowestSellingProducts: ProductAnalyticsRow[];
  categoryRows: CategoryAnalyticsRow[];
  statusRows: StatusBreakdownRow[];
  deliveryDailyRows: DeliveryDailyRow[];
}

export const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  'Awaiting Confirmation': '#B45309',
  'Awaiting Price Approval': '#C2410C',
  'Order Received': '#2563EB',
  'Pending Approval': '#EA580C',
  Confirmed: '#157A45',
  Approved: '#16A34A',
  'Order Accepted': '#0D9488',
  'Preparing Order': '#D97706',
  'Accepted by Delivery Partner': '#0284C7',
  'Cancellation Requested': '#E11D48',
  'Out for Delivery': '#7C3AED',
  Delivered: '#157A45',
  Cancelled: '#DC2626',
};

const ALL_STATUSES: OrderStatus[] = [
  'Awaiting Confirmation',
  'Awaiting Price Approval',
  'Order Received',
  'Pending Approval',
  'Confirmed',
  'Approved',
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
  'Cancellation Requested',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Converts an ISO timestamp into a YYYY-MM-DD key in IST (Asia/Kolkata).
 */
export function toISTDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function parseDateKeyMs(dateKey: string): number {
  const parsed = Date.parse(`${dateKey}T00:00:00+05:30`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDayShort(dateKey: string): string {
  const ms = parseDateKeyMs(dateKey);
  if (!ms) return dateKey;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(new Date(ms));
}

function formatMonthShort(monthKey: string): string {
  const ms = parseDateKeyMs(`${monthKey}-01`);
  if (!ms) return monthKey;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    year: '2-digit',
  }).format(new Date(ms));
}

function getISOWeekStartKey(dateKey: string): string {
  const ms = parseDateKeyMs(dateKey);
  if (!ms) return dateKey;
  const istDate = new Date(ms + IST_OFFSET_MS);
  const day = istDate.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (day + 6) % 7;
  istDate.setUTCDate(istDate.getUTCDate() - diffToMon);
  return istDate.toISOString().slice(0, 10);
}

export function getPresetDateBounds(
  preset: DateRangePreset,
  customFrom: string,
  customTo: string,
  now: Date = new Date()
): { fromKey: string | null; toKey: string | null; label: string } {
  const todayKey = toISTDateKey(now);
  if (preset === 'all') {
    return { fromKey: null, toKey: null, label: 'All Time' };
  }
  if (preset === 'today') {
    return { fromKey: todayKey, toKey: todayKey, label: 'Today (IST)' };
  }
  if (preset === '7d') {
    const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    return {
      fromKey: toISTDateKey(start),
      toKey: todayKey,
      label: 'Last 7 Days',
    };
  }
  if (preset === '30d') {
    const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    return {
      fromKey: toISTDateKey(start),
      toKey: todayKey,
      label: 'Last 30 Days',
    };
  }
  if (preset === 'year') {
    const year = todayKey.slice(0, 4);
    return {
      fromKey: `${year}-01-01`,
      toKey: todayKey,
      label: `Year ${year}`,
    };
  }
  return {
    fromKey: customFrom || null,
    toKey: customTo || null,
    label:
      customFrom && customTo
        ? `${formatDayShort(customFrom)} – ${formatDayShort(customTo)}`
        : customFrom
          ? `From ${formatDayShort(customFrom)}`
          : customTo
            ? `Till ${formatDayShort(customTo)}`
            : 'Custom Range',
  };
}

function isInRange(
  dateKey: string,
  fromKey: string | null,
  toKey: string | null
): boolean {
  if (!dateKey) return false;
  if (fromKey && dateKey < fromKey) return false;
  if (toKey && dateKey > toKey) return false;
  return true;
}

export function buildAnalyticsSnapshot(params: {
  orders: OrderRecord[];
  expenses: BusinessExpense[];
  products: Product[];
  categories: Category[];
  preset: DateRangePreset;
  customFrom: string;
  customTo: string;
  now?: Date;
}): AnalyticsSnapshot {
  const { orders, expenses, products, categories, preset, customFrom, customTo } =
    params;
  const now = params.now ?? new Date();
  const bounds = getPresetDateBounds(preset, customFrom, customTo, now);

  const filteredOrders = orders.filter((o) =>
    isInRange(toISTDateKey(o.createdAt), bounds.fromKey, bounds.toKey)
  );
  const validOrders = filteredOrders.filter((o) => o.status !== 'Cancelled');
  const cancelledOrders = filteredOrders.length - validOrders.length;

  const filteredExpenses = expenses.filter((e) =>
    isInRange(e.date, bounds.fromKey, bounds.toKey)
  );

  // Totals
  const totalSales = roundMoney(validOrders.reduce((s, o) => s + o.total, 0));
  const totalDeliveryCharges = roundMoney(
    validOrders.reduce((s, o) => s + o.deliveryFee, 0)
  );
  const totalDiscounts = roundMoney(
    validOrders.reduce((s, o) => s + (o.discount ?? 0), 0)
  );
  const productSellingRevenue = roundMoney(
    validOrders.reduce((s, o) => s + Math.max(0, o.subtotal - (o.discount ?? 0)), 0)
  );
  const totalWeightKg =
    Math.round(validOrders.reduce((s, o) => s + (o.totalWeightKg ?? 0), 0) * 1000) /
    1000;
  const averageOrderValue =
    validOrders.length > 0 ? roundMoney(totalSales / validOrders.length) : 0;

  const uniqueCustomers = new Set<string>();
  validOrders.forEach((o) => {
    const key =
      o.customerPhone.replace(/\D/g, '').slice(-10) ||
      o.customerName.trim().toLowerCase();
    if (key) uniqueCustomers.add(key);
  });

  // Lookup maps
  const productMap = new Map(products.map((p) => [p.id, p]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // Per-product aggregation (seed every active product so 0-sale items appear in lowest-selling!)
  const prodAgg = new Map<string, ProductAnalyticsRow>();
  products
    .filter((p) => p.isActive)
    .forEach((p) => {
      const cat = categoryMap.get(p.categoryId);
      prodAgg.set(p.id, {
        productId: p.id,
        name: p.name,
        hindiName: p.hindiName,
        categoryLabel: cat?.label ?? 'Other',
        baseUnit: p.buyingConfig.baseUnit,
        costPrice:
          typeof p.buyingConfig.costPrice === 'number'
            ? p.buyingConfig.costPrice
            : null,
        sellingPrice: p.buyingConfig.pricePerUnit,
        quantitySoldBase: 0,
        orderLines: 0,
        weightKg: 0,
        sellingRevenue: 0,
        purchaseCost: 0,
        grossProfit: null,
        marginPercent: null,
        hasMissingCost: typeof p.buyingConfig.costPrice !== 'number',
      });
    });

  const catAgg = new Map<
    string,
    { label: string; revenue: number; orderLines: number; weightKg: number }
  >();

  let totalPurchaseCost = 0;
  let itemsWithCostCount = 0;
  let itemsWithoutCostCount = 0;

  // Time series maps
  const dailyMap = new Map<string, SalesSeriesPoint>();
  const weeklyMap = new Map<string, SalesSeriesPoint>();
  const monthlyMap = new Map<string, SalesSeriesPoint>();
  const yearlyMap = new Map<string, SalesSeriesPoint>();
  const deliveryMap = new Map<string, DeliveryDailyRow>();

  const ensureBucket = (
    map: Map<string, SalesSeriesPoint>,
    key: string,
    label: string
  ): SalesSeriesPoint => {
    const existing = map.get(key);
    if (existing) return existing;
    const created: SalesSeriesPoint = {
      key,
      label,
      sales: 0,
      productRevenue: 0,
      grossProfit: 0,
      deliveryFees: 0,
      orders: 0,
    };
    map.set(key, created);
    return created;
  };

  validOrders.forEach((order) => {
    const dateKey = toISTDateKey(order.createdAt);
    const weekKey = getISOWeekStartKey(dateKey);
    const monthKey = dateKey.slice(0, 7);
    const yearKey = dateKey.slice(0, 4);

    let orderCost = 0;
    const orderProductNet = Math.max(0, order.subtotal - (order.discount ?? 0));
    const discountRatio =
      order.subtotal > 0 ? orderProductNet / order.subtotal : 1;

    order.items.forEach((item) => {
      const prod = productMap.get(item.productId);
      const rawLineRev = item.lineTotal ?? item.unitPrice * item.quantity;
      const lineRev = roundMoney(rawLineRev * discountRatio);
      const qtyBase = (item.selection?.quantityInBase ?? 1) * item.quantity;
      const lineWeight = item.weightKg ?? 0;

      let itemCost = 0;
      const hasCost = prod && typeof prod.buyingConfig.costPrice === 'number';
      if (hasCost && prod) {
        itemCost = roundMoney((prod.buyingConfig.costPrice ?? 0) * qtyBase);
        totalPurchaseCost += itemCost;
        orderCost += itemCost;
        itemsWithCostCount += 1;
      } else {
        itemsWithoutCostCount += 1;
      }

      const catId = prod?.categoryId ?? 'other';
      const catLabel = categoryMap.get(catId)?.label ?? 'Other';
      const existingProd = prodAgg.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        hindiName: item.hindiName,
        categoryLabel: catLabel,
        baseUnit: prod?.buyingConfig.baseUnit ?? item.selection?.unit ?? 'unit',
        costPrice: hasCost && prod ? prod.buyingConfig.costPrice ?? null : null,
        sellingPrice: prod?.buyingConfig.pricePerUnit ?? item.unitPrice,
        quantitySoldBase: 0,
        orderLines: 0,
        weightKg: 0,
        sellingRevenue: 0,
        purchaseCost: 0,
        grossProfit: null,
        marginPercent: null,
        hasMissingCost: !hasCost,
      };
      existingProd.quantitySoldBase =
        Math.round((existingProd.quantitySoldBase + qtyBase) * 1000) / 1000;
      existingProd.orderLines += item.quantity;
      existingProd.weightKg =
        Math.round((existingProd.weightKg + lineWeight) * 1000) / 1000;
      existingProd.sellingRevenue = roundMoney(existingProd.sellingRevenue + lineRev);
      existingProd.purchaseCost = roundMoney(existingProd.purchaseCost + itemCost);
      prodAgg.set(item.productId, existingProd);

      const existingCat = catAgg.get(catId) ?? {
        label: catLabel,
        revenue: 0,
        orderLines: 0,
        weightKg: 0,
      };
      existingCat.revenue = roundMoney(existingCat.revenue + lineRev);
      existingCat.orderLines += item.quantity;
      existingCat.weightKg =
        Math.round((existingCat.weightKg + lineWeight) * 1000) / 1000;
      catAgg.set(catId, existingCat);
    });

    const orderGrossProfit = roundMoney(orderProductNet - orderCost);

    const dBucket = ensureBucket(dailyMap, dateKey, formatDayShort(dateKey));
    const wBucket = ensureBucket(
      weeklyMap,
      weekKey,
      `Wk ${formatDayShort(weekKey)}`
    );
    const mBucket = ensureBucket(monthlyMap, monthKey, formatMonthShort(monthKey));
    const yBucket = ensureBucket(yearlyMap, yearKey, yearKey);

    for (const b of [dBucket, wBucket, mBucket, yBucket]) {
      b.sales = roundMoney(b.sales + order.total);
      b.productRevenue = roundMoney(b.productRevenue + orderProductNet);
      b.grossProfit = roundMoney(b.grossProfit + orderGrossProfit);
      b.deliveryFees = roundMoney(b.deliveryFees + order.deliveryFee);
      b.orders += 1;
    }

    const delRow = deliveryMap.get(dateKey) ?? {
      dateKey,
      label: formatDayShort(dateKey),
      orders: 0,
      weightKg: 0,
      collected: 0,
      expenses: 0,
    };
    delRow.orders += 1;
    delRow.weightKg =
      Math.round((delRow.weightKg + (order.totalWeightKg ?? 0)) * 1000) / 1000;
    delRow.collected = roundMoney(delRow.collected + order.deliveryFee);
    deliveryMap.set(dateKey, delRow);
  });

  // Finalize expenses (separated into Delivery vs Other recorded expenses)
  let deliveryExpenses = 0;
  let otherExpenses = 0;
  filteredExpenses.forEach((exp) => {
    if (exp.category === 'delivery') {
      deliveryExpenses = roundMoney(deliveryExpenses + exp.amount);
      const delRow = deliveryMap.get(exp.date) ?? {
        dateKey: exp.date,
        label: formatDayShort(exp.date),
        orders: 0,
        weightKg: 0,
        collected: 0,
        expenses: 0,
      };
      delRow.expenses = roundMoney(delRow.expenses + exp.amount);
      deliveryMap.set(exp.date, delRow);
    } else {
      otherExpenses = roundMoney(otherExpenses + exp.amount);
    }
  });
  const totalExpenses = roundMoney(deliveryExpenses + otherExpenses);
  const netDeliveryBalance = roundMoney(totalDeliveryCharges - deliveryExpenses);

  totalPurchaseCost = roundMoney(totalPurchaseCost);
  const estimatedGrossProfit = roundMoney(
    productSellingRevenue - totalPurchaseCost
  );
  // Net profit accounts for Product Gross Profit + collected delivery fees - recorded delivery & other expenses
  const estimatedNetProfit = roundMoney(
    estimatedGrossProfit + totalDeliveryCharges - deliveryExpenses - otherExpenses
  );

  // Finalize product rows
  const productRows: ProductAnalyticsRow[] = Array.from(prodAgg.values()).map(
    (row) => {
      if (row.hasMissingCost || row.sellingRevenue <= 0) {
        return {
          ...row,
          grossProfit:
            row.hasMissingCost ? null : roundMoney(row.sellingRevenue - row.purchaseCost),
          marginPercent: null,
        };
      }
      const gp = roundMoney(row.sellingRevenue - row.purchaseCost);
      return {
        ...row,
        grossProfit: gp,
        marginPercent: Math.round((gp / row.sellingRevenue) * 100),
      };
    }
  );

  const soldProducts = productRows.filter((r) => r.orderLines > 0);
  const bestSellingProducts = [...soldProducts]
    .sort((a, b) => b.sellingRevenue - a.sellingRevenue || b.orderLines - a.orderLines)
    .slice(0, 8);

  const lowestSellingProducts =
    validOrders.length === 0
      ? []
      : [...productRows]
          .sort(
            (a, b) =>
              a.sellingRevenue - b.sellingRevenue ||
              a.orderLines - b.orderLines ||
              a.name.localeCompare(b.name)
          )
          .slice(0, 8);

  const totalCatRevenue = Array.from(catAgg.values()).reduce(
    (s, c) => s + c.revenue,
    0
  );
  const categoryRows: CategoryAnalyticsRow[] = Array.from(catAgg.entries())
    .map(([categoryId, val]) => ({
      categoryId,
      label: val.label,
      revenue: val.revenue,
      orderLines: val.orderLines,
      weightKg: val.weightKg,
      sharePercent:
        totalCatRevenue > 0 ? Math.round((val.revenue / totalCatRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Status breakdown across ALL filtered orders (including Cancelled)
  const statusRows: StatusBreakdownRow[] = ALL_STATUSES.map((status) => {
    const matched = filteredOrders.filter((o) => o.status === status);
    return {
      status,
      count: matched.length,
      revenue: roundMoney(matched.reduce((s, o) => s + o.total, 0)),
      percent:
        filteredOrders.length > 0
          ? Math.round((matched.length / filteredOrders.length) * 100)
          : 0,
      color: ORDER_STATUS_COLORS[status],
    };
  });

  const sortSeries = (map: Map<string, SalesSeriesPoint>) =>
    Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));

  const deliveryDailyRows = Array.from(deliveryMap.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );

  return {
    rangeLabel: bounds.label,
    filteredOrders,
    validOrders,
    filteredExpenses,
    totalSales,
    productSellingRevenue,
    totalDiscounts,
    totalOrders: validOrders.length,
    cancelledOrders,
    totalCustomers: uniqueCustomers.size,
    totalProducts: products.filter((p) => p.isActive).length,
    totalDeliveryCharges,
    totalWeightKg,
    averageOrderValue,
    totalPurchaseCost,
    estimatedGrossProfit,
    itemsWithCostCount,
    itemsWithoutCostCount,
    hasCostData: itemsWithCostCount > 0,
    deliveryExpenses,
    otherExpenses,
    totalExpenses,
    estimatedNetProfit,
    netDeliveryBalance,
    dailySeries: sortSeries(dailyMap),
    weeklySeries: sortSeries(weeklyMap),
    monthlySeries: sortSeries(monthlyMap),
    yearlySeries: sortSeries(yearlyMap),
    productRows: [...productRows].sort(
      (a, b) => b.sellingRevenue - a.sellingRevenue || a.name.localeCompare(b.name)
    ),
    bestSellingProducts,
    lowestSellingProducts,
    categoryRows,
    statusRows,
    deliveryDailyRows,
  };
}

/**
 * Neutralizes spreadsheet formula injection characters in CSV exports.
 */
export function csvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: unknown[][]
): void {
  const csv = [headers, ...rows]
    .map((line) => line.map(csvCell).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
