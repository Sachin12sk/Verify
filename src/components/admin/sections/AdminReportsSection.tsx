import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BarChart3,
  Download,
  IndianRupee,
  Package,
  PieChart as PieChartIcon,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useStore } from '../../../context/StoreContext';
import {
  buildAnalyticsSnapshot,
  DateRangePreset,
  downloadCsvFile,
  SalesGranularity,
  toISTDateKey,
} from '../../../services/analyticsEngine';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABEL,
} from '../../../services/expenseRepository';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { formatRupees, roundMoney } from '../../../services/pricingEngine';
import { AdminSection, ExpenseCategory } from '../../../types/store';

interface AdminReportsSectionProps {
  onNavigate?: (section: AdminSection) => void;
}

type TrendMetric = 'sales' | 'orders' | 'grossProfit';
type ProductSortKey = 'revenue' | 'profit' | 'qty' | 'lowest';

const PRESET_OPTIONS: { id: DateRangePreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'year', label: 'This Year' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom' },
];

const GRANULARITY_OPTIONS: { id: SalesGranularity; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
];

const METRIC_META: Record<
  TrendMetric,
  { label: string; color: string; format: (v: number) => string }
> = {
  sales: {
    label: 'Sales (₹)',
    color: '#157A45',
    format: (v) => formatRupees(v),
  },
  orders: {
    label: 'Orders',
    color: '#1D4ED8',
    format: (v) => String(Math.round(v)),
  },
  grossProfit: {
    label: 'Gross Profit (₹)',
    color: '#0D9488',
    format: (v) => formatRupees(v),
  },
};

function truncateLabel(text: string, max = 14): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatAxisCompactRupees(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

interface EmptyChartStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
}

const EmptyChartState: React.FC<EmptyChartStateProps> = ({
  icon,
  title,
  description,
}) => (
  <div className="flex flex-col items-center justify-center text-center py-10 px-4 rounded-xl bg-[#FCFCFA] border border-dashed border-[#E0DACB] min-h-[210px]">
    <div className="h-10 w-10 rounded-xl bg-[#F5F3EB] text-[#738079] flex items-center justify-center mb-3">
      {icon}
    </div>
    <p className="text-[13px] font-semibold text-[#132219]">{title}</p>
    <p className="text-[12px] text-[#64726A] mt-1 max-w-[290px] leading-relaxed">
      {description}
    </p>
  </div>
);

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}

interface SimpleTooltipProps {
  active?: boolean;
  label?: string;
  payload?: CustomTooltipPayloadItem[];
  valueFormatter?: (value: number, item: CustomTooltipPayloadItem) => string;
  footerFormatter?: (payload: CustomTooltipPayloadItem[]) => string | null;
}

const ChartTooltipCard: React.FC<SimpleTooltipProps> = ({
  active,
  label,
  payload,
  valueFormatter,
  footerFormatter,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const footer = footerFormatter ? footerFormatter(payload) : null;
  return (
    <div className="rounded-xl bg-[#132219] text-white px-3 py-2.5 shadow-lg border border-white/10 text-[12px] space-y-1">
      {label && (
        <div className="font-semibold text-white/95 border-b border-white/10 pb-1 mb-1">
          {label}
        </div>
      )}
      {payload.map((entry, idx) => {
        const num = Number(entry.value ?? 0);
        const formatted = valueFormatter
          ? valueFormatter(num, entry)
          : String(entry.value ?? '');
        return (
          <div key={`${entry.dataKey ?? entry.name ?? idx}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-white/80">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#157A45' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-semibold tabular-nums text-white">{formatted}</span>
          </div>
        );
      })}
      {footer && (
        <div className="pt-1 border-t border-white/10 text-[11px] text-white/75 tabular-nums">
          {footer}
        </div>
      )}
    </div>
  );
};

export const AdminReportsSection: React.FC<AdminReportsSectionProps> = ({
  onNavigate,
}) => {
  const {
    orders,
    expenses,
    saveExpense,
    deleteExpense,
    allProducts,
    allCategories,
    showToast,
  } = useStore();

  const todayIST = toISTDateKey(new Date());
  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState<string>(todayIST);
  const [customTo, setCustomTo] = useState<string>(todayIST);
  const [granularity, setGranularity] = useState<SalesGranularity>('daily');
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('sales');

  // Product table controls
  const [productQuery, setProductQuery] = useState('');
  const [productSort, setProductSort] = useState<ProductSortKey>('revenue');

  // Expense form state
  const [expDate, setExpDate] = useState<string>(todayIST);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('delivery');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNote, setExpNote] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  const analytics = useMemo(
    () =>
      buildAnalyticsSnapshot({
        orders,
        expenses,
        products: allProducts,
        categories: allCategories,
        preset,
        customFrom,
        customTo,
      }),
    [orders, expenses, allProducts, allCategories, preset, customFrom, customTo]
  );

  const activeSeries = useMemo(() => {
    switch (granularity) {
      case 'daily':
        return analytics.dailySeries;
      case 'weekly':
        return analytics.weeklySeries;
      case 'monthly':
        return analytics.monthlySeries;
      case 'yearly':
        return analytics.yearlySeries;
    }
  }, [analytics, granularity]);

  const statusChartData = useMemo(
    () => analytics.statusRows.filter((s) => s.count > 0),
    [analytics.statusRows]
  );

  const bestSellingChartData = useMemo(
    () =>
      analytics.bestSellingProducts.map((row) => ({
        ...row,
        shortName: truncateLabel(row.name, 14),
      })),
    [analytics.bestSellingProducts]
  );

  const categoryChartData = useMemo(
    () =>
      analytics.categoryRows.map((row) => ({
        ...row,
        shortLabel: truncateLabel(row.label, 15),
      })),
    [analytics.categoryRows]
  );

  const filteredProductRows = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = analytics.productRows.filter((r) => {
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.hindiName ?? '').toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    switch (productSort) {
      case 'revenue':
        sorted.sort(
          (a, b) => b.sellingRevenue - a.sellingRevenue || b.orderLines - a.orderLines
        );
        break;
      case 'profit':
        sorted.sort(
          (a, b) => (b.grossProfit ?? -Infinity) - (a.grossProfit ?? -Infinity)
        );
        break;
      case 'qty':
        sorted.sort(
          (a, b) => b.quantitySoldBase - a.quantitySoldBase || b.orderLines - a.orderLines
        );
        break;
      case 'lowest':
        sorted.sort(
          (a, b) =>
            a.sellingRevenue - b.sellingRevenue ||
            a.orderLines - b.orderLines ||
            a.name.localeCompare(b.name)
        );
        break;
    }
    return sorted;
  }, [analytics.productRows, productQuery, productSort]);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = expTitle.trim();
    const numericAmount = Number(expAmount);
    if (!expDate) {
      setExpError('Please select a date for this expense.');
      return;
    }
    if (!trimmedTitle) {
      setExpError('Enter a short description (e.g., Petrol, Carry bags, Helper wage).');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setExpError('Enter an expense amount greater than ₹0.');
      return;
    }

    saveExpense({
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: expDate,
      category: expCategory,
      title: trimmedTitle,
      amount: roundMoney(numericAmount),
      note: expNote.trim() || undefined,
      createdAt: new Date().toISOString(),
    });
    setExpTitle('');
    setExpAmount('');
    setExpNote('');
    setExpError(null);
    showToast('Expense recorded for net profit calculation', 'success');
  };

  const dateSlug = preset === 'custom' ? `${customFrom || 'start'}_to_${customTo || 'end'}` : preset;

  const exportOrdersCsv = () => {
    if (analytics.filteredOrders.length === 0) {
      showToast('No orders in this date range to export.', 'info');
      return;
    }
    downloadCsvFile(
      `vegify-orders-${dateSlug}.csv`,
      [
        'Order ID',
        'Date (IST)',
        'Customer Name',
        'Phone',
        'Area',
        'Status',
        'Payment Method',
        'Items Count',
        'Weight (kg)',
        'Subtotal (INR)',
        'Discount (INR)',
        'Delivery Fee (INR)',
        'Total (INR)',
      ],
      analytics.filteredOrders.map((o) => [
        o.id,
        formatISTDateTime(o.createdAt),
        o.customerName,
        o.customerPhone,
        o.areaMohalla,
        o.status,
        o.paymentMethod,
        o.items.length,
        o.totalWeightKg,
        o.subtotal,
        o.discount ?? 0,
        o.deliveryFee,
        o.total,
      ])
    );
    showToast('Orders report exported to CSV', 'success');
  };

  const exportProductProfitCsv = () => {
    if (analytics.productRows.length === 0) {
      showToast('No products to export.', 'info');
      return;
    }
    downloadCsvFile(
      `vegify-product-profit-${dateSlug}.csv`,
      [
        'Product',
        'Hindi Name',
        'Category',
        'Unit',
        'Purchase Cost / Unit (INR)',
        'Selling Price / Unit (INR)',
        'Quantity Sold (Base)',
        'Order Lines',
        'Weight (kg)',
        'Selling Revenue (INR)',
        'Purchase Cost Total (INR)',
        'Gross Profit (INR)',
        'Margin %',
      ],
      analytics.productRows.map((r) => [
        r.name,
        r.hindiName ?? '',
        r.categoryLabel,
        r.baseUnit,
        r.costPrice !== null ? r.costPrice : 'Not Set',
        r.sellingPrice,
        r.quantitySoldBase,
        r.orderLines,
        r.weightKg,
        r.sellingRevenue,
        r.hasMissingCost ? 'Cost Missing' : r.purchaseCost,
        r.grossProfit !== null ? r.grossProfit : 'Cost Missing',
        r.marginPercent !== null ? `${r.marginPercent}%` : '—',
      ])
    );
    showToast('Product profitability CSV exported', 'success');
  };

  const exportDeliveryExpensesCsv = () => {
    if (
      analytics.deliveryDailyRows.length === 0 &&
      analytics.filteredExpenses.length === 0
    ) {
      showToast('No delivery or expense records in this date range.', 'info');
      return;
    }
    const rows: unknown[][] = [];
    analytics.deliveryDailyRows.forEach((d) => {
      rows.push([
        'Daily Delivery Summary',
        d.dateKey,
        'Delivery',
        `${d.orders} order(s), ${d.weightKg} kg`,
        d.collected,
        d.expenses,
        roundMoney(d.collected - d.expenses),
      ]);
    });
    analytics.filteredExpenses.forEach((e) => {
      rows.push([
        'Expense Entry',
        e.date,
        EXPENSE_CATEGORY_LABEL[e.category],
        e.note ? `${e.title} (${e.note})` : e.title,
        0,
        e.amount,
        roundMoney(-e.amount),
      ]);
    });
    downloadCsvFile(
      `vegify-delivery-expenses-${dateSlug}.csv`,
      [
        'Record Type',
        'Date (IST)',
        'Category',
        'Description',
        'Delivery Fees Collected (INR)',
        'Expense Amount (INR)',
        'Net Impact (INR)',
      ],
      rows
    );
    showToast('Delivery & expenses CSV exported', 'success');
  };

  const metricInfo = METRIC_META[trendMetric];
  const avgDeliveryFee =
    analytics.totalOrders > 0
      ? roundMoney(analytics.totalDeliveryCharges / analytics.totalOrders)
      : 0;

  return (
    <div className="space-y-6">
      {/* Toolbar: Date Range & CSV Exports */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-[19px] font-bold text-[#132219]">
              Business Analytics &amp; Reports
            </h2>
            <p className="text-[12px] text-[#526058] mt-0.5 tabular-nums">
              Showing real saved order, pricing, and expense data for{' '}
              <span className="font-semibold text-[#132219]">
                {analytics.rangeLabel}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportOrdersCsv}
              className="h-9 px-3 rounded-xl bg-[#F5F3EB] hover:bg-[#EAE6DA] border border-[#E6E1D3] text-[#132219] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#157A45]" />
              Orders CSV
            </button>
            <button
              type="button"
              onClick={exportProductProfitCsv}
              className="h-9 px-3 rounded-xl bg-[#F5F3EB] hover:bg-[#EAE6DA] border border-[#E6E1D3] text-[#132219] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#157A45]" />
              Product Profit CSV
            </button>
            <button
              type="button"
              onClick={exportDeliveryExpensesCsv}
              className="h-9 px-3 rounded-xl bg-[#157A45] hover:bg-[#0F5C33] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Delivery &amp; Expenses CSV
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-3 border-t border-[#EFECE2]">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3]">
            {PRESET_OPTIONS.map((opt) => {
              const active = preset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreset(opt.id)}
                  className={`h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#157A45] text-white shadow-xs'
                      : 'text-[#435249] hover:text-[#132219]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <label className="flex items-center gap-1.5 text-[#526058]">
                From
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 px-2.5 rounded-xl bg-[#FCFCFA] border border-[#E6E1D3] text-[#132219] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[#526058]">
                To
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 px-2.5 rounded-xl bg-[#FCFCFA] border border-[#E6E1D3] text-[#132219] tabular-nums"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Total Sales
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E9F4EE] text-[#157A45]">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {formatRupees(analytics.totalSales)}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            {analytics.cancelledOrders > 0
              ? `Excludes ${analytics.cancelledOrders} cancelled`
              : analytics.totalDiscounts > 0
                ? `${formatRupees(analytics.totalDiscounts)} discounts applied`
                : 'Incl. delivery charges'}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Total Orders
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {analytics.totalOrders}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            {analytics.filteredOrders.length} placed ({analytics.cancelledOrders} cancelled)
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Total Customers
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#132219]">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {analytics.totalCustomers}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1">
            Unique customers in range
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Total Products
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#132219]">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {analytics.totalProducts}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            Active across {allCategories.length} categories
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Delivery Charges
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF8EB] text-[#B26510]">
              <Truck className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {formatRupees(analytics.totalDeliveryCharges)}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            {analytics.totalWeightKg} kg total dispatched
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Est. Gross Profit
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E9F4EE] text-[#157A45]">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`font-display text-[22px] sm:text-[26px] font-bold mt-2 tabular-nums ${
              analytics.estimatedGrossProfit < 0 ? 'text-[#B42318]' : 'text-[#132219]'
            }`}
          >
            {formatRupees(analytics.estimatedGrossProfit)}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1">
            {analytics.itemsWithoutCostCount > 0 ? (
              <button
                type="button"
                onClick={() => onNavigate?.('pricing')}
                className="text-[#B26510] font-semibold hover:underline cursor-pointer"
              >
                {analytics.itemsWithoutCostCount} sold line(s) missing cost
              </button>
            ) : (
              'Selling revenue − purchase cost'
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Net Profit Estimate
            </span>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                analytics.estimatedNetProfit < 0
                  ? 'bg-[#FEF3F2] text-[#B42318]'
                  : 'bg-[#E9F4EE] text-[#0F5C33]'
              }`}
            >
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`font-display text-[22px] sm:text-[26px] font-bold mt-2 tabular-nums ${
              analytics.estimatedNetProfit < 0 ? 'text-[#B42318]' : 'text-[#0F5C33]'
            }`}
          >
            {formatRupees(analytics.estimatedNetProfit)}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            {analytics.totalExpenses > 0
              ? `After ${formatRupees(analytics.totalExpenses)} expenses`
              : 'No expenses recorded yet'}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#526058]">
              Average Order Value
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
              <Receipt className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[22px] sm:text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {formatRupees(analytics.averageOrderValue)}
          </div>
          <div className="text-[11.5px] text-[#64726A] mt-1 tabular-nums">
            Avg delivery fee {formatRupees(avgDeliveryFee)}
          </div>
        </div>
      </div>

      {/* Interactive Sales Trend Chart (Daily / Weekly / Monthly / Yearly) */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Sales Performance Trend
            </h3>
            <p className="text-[12px] text-[#64726A] mt-0.5">
              Compare {metricInfo.label.toLowerCase()} across{' '}
              {granularity} buckets (IST).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3]">
              {(Object.keys(METRIC_META) as TrendMetric[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTrendMetric(m)}
                  className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                    trendMetric === m
                      ? 'bg-white text-[#132219] shadow-xs border border-[#E6E1D3]'
                      : 'text-[#526058] hover:text-[#132219]'
                  }`}
                >
                  {METRIC_META[m].label}
                </button>
              ))}
            </div>
            <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3]">
              {GRANULARITY_OPTIONS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGranularity(g.id)}
                  className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer ${
                    granularity === g.id
                      ? 'bg-[#157A45] text-white'
                      : 'text-[#526058] hover:text-[#132219]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {activeSeries.length === 0 ? (
          <EmptyChartState
            icon={<BarChart3 className="h-5 w-5" />}
            title="No sales data in this period"
            description="Orders placed on the storefront during the selected date range will appear here automatically."
          />
        ) : (
          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={activeSeries}
                margin={{ top: 10, right: 14, left: 4, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="vegifyTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={metricInfo.color} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={metricInfo.color} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#EFECE2" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64726A', fontSize: 11 }}
                  axisLine={{ stroke: '#E6E1D3' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64726A', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) =>
                    trendMetric === 'orders'
                      ? String(Math.round(Number(v)))
                      : formatAxisCompactRupees(Number(v))
                  }
                  width={56}
                />
                <Tooltip
                  content={
                    <ChartTooltipCard
                      valueFormatter={(val) => metricInfo.format(val)}
                      footerFormatter={(payload) => {
                        const row = payload[0]?.payload;
                        if (!row) return null;
                        const ordersCount = Number(row.orders ?? 0);
                        const del = Number(row.deliveryFees ?? 0);
                        return `${ordersCount} order${ordersCount === 1 ? '' : 's'} · Delivery ${formatRupees(del)}`;
                      }}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey={trendMetric}
                  name={metricInfo.label}
                  stroke={metricInfo.color}
                  strokeWidth={2.5}
                  fill="url(#vegifyTrendFill)"
                  dot={{ r: 3.5, fill: metricInfo.color, stroke: '#fff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Profit Accounting & Expense Recorder */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Profit Calculation Card */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                Profit &amp; Loss Breakdown
              </h3>
              <p className="text-[12px] text-[#64726A] mt-0.5">
                Transparent calculation from real selling prices, purchase costs &amp; expenses.
              </p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('pricing')}
                className="h-8 px-3 rounded-lg bg-[#E9F4EE] text-[#0F5C33] text-[11.5px] font-semibold hover:bg-[#D5ECDF] cursor-pointer shrink-0"
              >
                Edit Costs
              </button>
            )}
          </div>

          {analytics.itemsWithoutCostCount > 0 && (
            <div className="rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#8A560E]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>{analytics.itemsWithoutCostCount}</strong> sold item line(s) do not have a purchase cost configured yet. Set purchase costs in{' '}
                {onNavigate ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('pricing')}
                    className="font-bold underline cursor-pointer"
                  >
                    Pricing Management
                  </button>
                ) : (
                  'Pricing Management'
                )}{' '}
                for exact gross profit accuracy.
              </span>
            </div>
          )}

          <div className="divide-y divide-[#EFECE2] text-[13px]">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[#435249]">Product Selling Revenue (net of discounts)</span>
              <span className="font-semibold text-[#132219] tabular-nums">
                {formatRupees(analytics.productSellingRevenue)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[#435249]">− Purchase Cost (COGS)</span>
              <span className="font-semibold text-[#B42318] tabular-nums">
                − {formatRupees(analytics.totalPurchaseCost)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 bg-[#FCFCFA] px-2.5 -mx-2.5 rounded-lg">
              <span className="font-bold text-[#132219]">
                = Estimated Gross Profit
              </span>
              <span
                className={`font-bold tabular-nums ${
                  analytics.estimatedGrossProfit < 0 ? 'text-[#B42318]' : 'text-[#157A45]'
                }`}
              >
                {formatRupees(analytics.estimatedGrossProfit)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[#435249]">+ Delivery Charges Collected</span>
              <span className="font-semibold text-[#132219] tabular-nums">
                + {formatRupees(analytics.totalDeliveryCharges)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[#435249]">− Delivery Expenses (recorded)</span>
              <span className="font-semibold text-[#B42318] tabular-nums">
                − {formatRupees(analytics.deliveryExpenses)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-[#435249]">− Other Recorded Expenses</span>
              <span className="font-semibold text-[#B42318] tabular-nums">
                − {formatRupees(analytics.otherExpenses)}
              </span>
            </div>
          </div>

          <div
            className={`rounded-xl px-4 py-3.5 border flex items-center justify-between gap-3 ${
              analytics.estimatedNetProfit < 0
                ? 'bg-[#FEF3F2] border-[#FECDCA]'
                : 'bg-[#E9F4EE] border-[#CBE5D6]'
            }`}
          >
            <div>
              <div className="text-[12px] font-bold uppercase tracking-wider text-[#0F5C33]">
                Estimated Net Profit
              </div>
              <div className="text-[11.5px] text-[#435249] mt-0.5">
                {analytics.totalExpenses > 0
                  ? 'After deducting recorded delivery & business expenses'
                  : 'Record delivery & business expenses on the right to refine'}
              </div>
            </div>
            <div
              className={`font-display text-[22px] font-bold tabular-nums shrink-0 ${
                analytics.estimatedNetProfit < 0 ? 'text-[#B42318]' : 'text-[#0F5C33]'
              }`}
            >
              {formatRupees(analytics.estimatedNetProfit)}
            </div>
          </div>
        </div>

        {/* Recorded Expenses Tracker */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                Recorded Expenses
              </h3>
              <p className="text-[12px] text-[#64726A] mt-0.5">
                Log delivery fuel, rider fees, bags, wastage, or mandi costs.
              </p>
            </div>
            <span className="rounded-lg bg-[#FEF3F2] text-[#B42318] px-2.5 py-1 text-[12px] font-bold tabular-nums shrink-0">
              {formatRupees(analytics.totalExpenses)}
            </span>
          </div>

          <form onSubmit={handleAddExpense} className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block text-[11px] font-semibold text-[#526058]">
                Date (IST)
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12.5px] text-[#132219] tabular-nums"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#526058]">
                Category
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12.5px] text-[#132219]"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block sm:col-span-2 text-[11px] font-semibold text-[#526058]">
                Description
                <input
                  type="text"
                  value={expTitle}
                  onChange={(e) => {
                    setExpTitle(e.target.value);
                    if (expError) setExpError(null);
                  }}
                  placeholder="e.g., Rider fuel, carry bags"
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12.5px] text-[#132219]"
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#526058]">
                Amount (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={expAmount}
                  onChange={(e) => {
                    setExpAmount(e.target.value);
                    if (expError) setExpError(null);
                  }}
                  placeholder="0"
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12.5px] text-[#132219] tabular-nums"
                />
              </label>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder="Optional note (e.g., vendor or bill ref)"
                className="flex-1 h-9 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12.5px] text-[#132219]"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#157A45] hover:bg-[#0F5C33] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </button>
            </div>

            {expError && (
              <p className="text-[12px] font-medium text-[#B42318]">{expError}</p>
            )}
          </form>

          {analytics.filteredExpenses.length === 0 ? (
            <div className="py-6 text-center text-[12.5px] text-[#64726A] border border-dashed border-[#E0DACB] rounded-xl bg-[#FCFCFA]">
              No expenses recorded for this date range.
            </div>
          ) : (
            <div className="max-h-[210px] overflow-y-auto divide-y divide-[#EFECE2] border border-[#EFECE2] rounded-xl">
              {analytics.filteredExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FCFCFA]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-semibold text-[#132219] truncate">
                        {exp.title}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          exp.category === 'delivery'
                            ? 'bg-[#FFF8EB] text-[#8A560E]'
                            : 'bg-[#F5F3EB] text-[#526058]'
                        }`}
                      >
                        {EXPENSE_CATEGORY_LABEL[exp.category]}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#738079] tabular-nums mt-0.5">
                      {exp.date}
                      {exp.note ? ` · ${exp.note}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[12.5px] font-bold text-[#B42318] tabular-nums">
                      − {formatRupees(exp.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        deleteExpense(exp.id);
                        showToast('Expense removed', 'info');
                      }}
                      aria-label={`Delete ${exp.title}`}
                      className="h-7 w-7 rounded-lg text-[#738079] hover:text-[#B42318] hover:bg-[#FEF3F2] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Order Status Breakdown + Most Popular Categories */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Order Status Breakdown */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Order Status Breakdown
            </h3>
            <p className="text-[12px] text-[#64726A] mt-0.5 tabular-nums">
              Across all {analytics.filteredOrders.length} orders placed in this period.
            </p>
          </div>

          {statusChartData.length === 0 ? (
            <EmptyChartState
              icon={<PieChartIcon className="h-5 w-5" />}
              title="No orders to break down"
              description="Status distribution across Received, Preparing, Out for Delivery, Delivered, and Cancelled will show here."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusChartData}
                      dataKey="count"
                      nameKey="status"
                      innerRadius={56}
                      outerRadius={88}
                      paddingAngle={2}
                      stroke="#fff"
                      strokeWidth={2}
                    >
                      {statusChartData.map((entry) => (
                        <Cell key={entry.status} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltipCard
                          valueFormatter={(val, item) => {
                            const pct = Number(item.payload?.percent ?? 0);
                            return `${val} (${pct}%)`;
                          }}
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                {analytics.statusRows.map((row) => (
                  <div
                    key={row.status}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="text-[#2C3A32] truncate">{row.status}</span>
                    </span>
                    <span className="font-semibold text-[#132219] tabular-nums shrink-0">
                      {row.count} ({row.percent}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Most Popular Categories */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Most Popular Categories
            </h3>
            <p className="text-[12px] text-[#64726A] mt-0.5">
              Ranked by net product revenue in the selected range.
            </p>
          </div>

          {categoryChartData.length === 0 ? (
            <EmptyChartState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No category sales yet"
              description="Once customers place orders, you will see which vegetable categories drive the most revenue."
            />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
                >
                  <CartesianGrid stroke="#EFECE2" strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: '#64726A', fontSize: 11 }}
                    axisLine={{ stroke: '#E6E1D3' }}
                    tickLine={false}
                    tickFormatter={(v) => formatAxisCompactRupees(Number(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortLabel"
                    tick={{ fill: '#2C3A32', fontSize: 11.5 }}
                    axisLine={false}
                    tickLine={false}
                    width={112}
                  />
                  <Tooltip
                    content={
                      <ChartTooltipCard
                        valueFormatter={(val, item) => {
                          const share = Number(item.payload?.sharePercent ?? 0);
                          return `${formatRupees(val)} (${share}%)`;
                        }}
                        footerFormatter={(payload) => {
                          const row = payload[0]?.payload;
                          if (!row) return null;
                          return `${Number(row.orderLines ?? 0)} line(s) · ${Number(row.weightKg ?? 0)} kg`;
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey="revenue"
                    name="Revenue"
                    fill="#157A45"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Best-Selling & Lowest-Selling Vegetables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Best-Selling Vegetables */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                Best-Selling Vegetables
              </h3>
              <p className="text-[12px] text-[#64726A] mt-0.5">
                Top performers by net selling revenue.
              </p>
            </div>
            <span className="h-8 w-8 rounded-xl bg-[#E9F4EE] text-[#157A45] flex items-center justify-center shrink-0">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>

          {bestSellingChartData.length === 0 ? (
            <EmptyChartState
              icon={<TrendingUp className="h-5 w-5" />}
              title="No best sellers yet"
              description="Complete at least one customer order to rank top-selling vegetables."
            />
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bestSellingChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
                >
                  <CartesianGrid stroke="#EFECE2" strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: '#64726A', fontSize: 11 }}
                    axisLine={{ stroke: '#E6E1D3' }}
                    tickLine={false}
                    tickFormatter={(v) => formatAxisCompactRupees(Number(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortName"
                    tick={{ fill: '#2C3A32', fontSize: 11.5 }}
                    axisLine={false}
                    tickLine={false}
                    width={106}
                  />
                  <Tooltip
                    content={
                      <ChartTooltipCard
                        valueFormatter={(val) => formatRupees(val)}
                        footerFormatter={(payload) => {
                          const row = payload[0]?.payload;
                          if (!row) return null;
                          return `${Number(row.orderLines ?? 0)} sold · ${Number(row.weightKg ?? 0)} kg`;
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey="sellingRevenue"
                    name="Revenue"
                    fill="#0D9488"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={20}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Lowest-Selling Vegetables */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                Lowest-Selling Vegetables
              </h3>
              <p className="text-[12px] text-[#64726A] mt-0.5">
                Slow-moving or zero-sale active items to watch for offers or stock reduction.
              </p>
            </div>
            <span className="h-8 w-8 rounded-xl bg-[#FFF8EB] text-[#B26510] flex items-center justify-center shrink-0">
              <TrendingDown className="h-4 w-4" />
            </span>
          </div>

          {analytics.lowestSellingProducts.length === 0 ? (
            <EmptyChartState
              icon={<TrendingDown className="h-5 w-5" />}
              title="No sales baseline yet"
              description="Once orders are recorded, slow-moving and unsold active vegetables will appear here."
            />
          ) : (
            <div className="divide-y divide-[#EFECE2] border border-[#EFECE2] rounded-xl overflow-hidden">
              {analytics.lowestSellingProducts.map((row) => (
                <div
                  key={row.productId}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white hover:bg-[#FCFCFA]"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-[#132219] truncate">
                      {row.name}
                      {row.hindiName && (
                        <span className="font-normal text-[#64726A] ml-1.5">
                          ({row.hindiName})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#738079]">
                      {row.categoryLabel}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[12.5px] font-bold text-[#132219]">
                      {formatRupees(row.sellingRevenue)}
                    </div>
                    <div className="text-[11px] text-[#64726A]">
                      {row.orderLines === 0 ? 'No sales' : `${row.orderLines} line(s)`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Delivery Charge Report */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Delivery Charge Report
            </h3>
            <p className="text-[12px] text-[#64726A] mt-0.5">
              Daily delivery fees collected vs recorded delivery expenses.
            </p>
          </div>
          <span className="text-[12px] text-[#526058] tabular-nums">
            Total Weight: <strong className="text-[#132219]">{analytics.totalWeightKg} kg</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3">
            <div className="text-[11px] text-[#64726A]">Collected Fees</div>
            <div className="font-display text-[18px] font-bold text-[#132219] tabular-nums mt-0.5">
              {formatRupees(analytics.totalDeliveryCharges)}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3">
            <div className="text-[11px] text-[#64726A]">Delivery Expenses</div>
            <div className="font-display text-[18px] font-bold text-[#B42318] tabular-nums mt-0.5">
              {formatRupees(analytics.deliveryExpenses)}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3">
            <div className="text-[11px] text-[#64726A]">Net Delivery Balance</div>
            <div
              className={`font-display text-[18px] font-bold tabular-nums mt-0.5 ${
                analytics.netDeliveryBalance < 0 ? 'text-[#B42318]' : 'text-[#157A45]'
              }`}
            >
              {formatRupees(analytics.netDeliveryBalance)}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3">
            <div className="text-[11px] text-[#64726A]">Avg Fee / Order</div>
            <div className="font-display text-[18px] font-bold text-[#132219] tabular-nums mt-0.5">
              {formatRupees(avgDeliveryFee)}
            </div>
          </div>
        </div>

        {analytics.deliveryDailyRows.length === 0 ? (
          <EmptyChartState
            icon={<Truck className="h-5 w-5" />}
            title="No delivery charges or expenses in range"
            description="Orders and Delivery Expenses logged in this date range will be compared day by day here."
          />
        ) : (
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.deliveryDailyRows}
                margin={{ top: 10, right: 14, left: 4, bottom: 4 }}
              >
                <CartesianGrid stroke="#EFECE2" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64726A', fontSize: 11 }}
                  axisLine={{ stroke: '#E6E1D3' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64726A', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatAxisCompactRupees(Number(v))}
                  width={54}
                />
                <Tooltip
                  content={
                    <ChartTooltipCard
                      valueFormatter={(val) => formatRupees(val)}
                      footerFormatter={(payload) => {
                        const row = payload[0]?.payload;
                        if (!row) return null;
                        return `${Number(row.orders ?? 0)} order(s) · ${Number(row.weightKg ?? 0)} kg`;
                      }}
                    />
                  }
                />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                />
                <Bar
                  dataKey="collected"
                  name="Fees Collected"
                  fill="#157A45"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="expenses"
                  name="Delivery Expenses"
                  fill="#D97706"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Product-Wise Revenue & Profitability Report */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="p-5 border-b border-[#EFECE2] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Product-Wise Revenue &amp; Profit Report
            </h3>
            <p className="text-[12px] text-[#64726A] mt-0.5">
              Gross Profit = Selling Revenue − Purchase Cost (net of discounts).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Search vegetable or category..."
                className="h-9 pl-8 pr-3 rounded-xl bg-[#FCFCFA] border border-[#E6E1D3] text-[12.5px] text-[#132219] w-56"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-[#FCFCFA] border border-[#E6E1D3] text-[12px] text-[#526058]">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
              <select
                value={productSort}
                onChange={(e) => setProductSort(e.target.value as ProductSortKey)}
                aria-label="Sort product report"
                className="bg-transparent text-[#132219] font-semibold focus:outline-none cursor-pointer"
              >
                <option value="revenue">Highest Revenue</option>
                <option value="profit">Highest Gross Profit</option>
                <option value="qty">Most Qty Sold</option>
                <option value="lowest">Lowest Selling</option>
              </select>
            </div>
          </div>
        </div>

        {filteredProductRows.length === 0 ? (
          <div className="p-10 text-center text-[13px] text-[#64726A]">
            No matching products found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">Cost / Unit</th>
                  <th className="px-4 py-3 text-right">Sell / Unit</th>
                  <th className="px-4 py-3 text-right">Qty Sold</th>
                  <th className="px-4 py-3 text-right">Weight</th>
                  <th className="px-4 py-3 text-right">Selling Rev</th>
                  <th className="px-4 py-3 text-right">Purchase Cost</th>
                  <th className="px-4 py-3 text-right">Gross Profit</th>
                  <th className="px-4 py-3 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {filteredProductRows.map((row) => (
                  <tr key={row.productId} className="hover:bg-[#FCFCFA]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#132219]">
                        {row.name}
                        {row.hindiName && (
                          <span className="font-normal text-[#64726A] ml-1">
                            ({row.hindiName})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#738079]">
                        {row.categoryLabel}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {row.costPrice !== null ? (
                        <span className="text-[#435249]">
                          {formatRupees(row.costPrice)}/{row.baseUnit}
                        </span>
                      ) : onNavigate ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('pricing')}
                          className="text-[11px] font-semibold text-[#B26510] hover:underline cursor-pointer"
                        >
                          Set cost
                        </button>
                      ) : (
                        <span className="text-[#94A39B]">Not set</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-[#435249] tabular-nums whitespace-nowrap">
                      {formatRupees(row.sellingPrice)}/{row.baseUnit}
                    </td>
                    <td className="px-4 py-3 text-right text-[#435249] tabular-nums whitespace-nowrap">
                      {row.quantitySoldBase > 0
                        ? `${row.quantitySoldBase} ${row.baseUnit}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#435249] tabular-nums whitespace-nowrap">
                      {row.weightKg > 0 ? `${row.weightKg} kg` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[#132219] tabular-nums">
                      {formatRupees(row.sellingRevenue)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#526058] tabular-nums">
                      {row.hasMissingCost ? (
                        <span className="text-[#94A39B]">—</span>
                      ) : (
                        formatRupees(row.purchaseCost)
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {row.grossProfit === null ? (
                        <span className="text-[#94A39B]">—</span>
                      ) : (
                        <span
                          className={
                            row.grossProfit < 0
                              ? 'text-[#B42318]'
                              : row.grossProfit > 0
                                ? 'text-[#157A45]'
                                : 'text-[#526058]'
                          }
                        >
                          {formatRupees(row.grossProfit)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {row.marginPercent === null ? (
                        <span className="text-[#94A39B]">—</span>
                      ) : (
                        <span
                          className={`inline-block rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                            row.marginPercent < 0
                              ? 'bg-[#FEF3F2] text-[#B42318]'
                              : 'bg-[#E9F4EE] text-[#0F5C33]'
                          }`}
                        >
                          {row.marginPercent}%
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
