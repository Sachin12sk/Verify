import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  IndianRupee,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { buildAnalyticsSnapshot } from '../../../services/analyticsEngine';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';
import { AdminSection, OrderStatus } from '../../../types/store';

interface AdminOverviewSectionProps {
  onNavigate: (section: AdminSection) => void;
}

const ALL_STATUSES: OrderStatus[] = [
  'Order Received',
  'Pending Approval',
  'Approved',
  'Order Accepted',
  'Preparing Order',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

export const AdminOverviewSection: React.FC<AdminOverviewSectionProps> = ({
  onNavigate,
}) => {
  const { allProducts, allCategories, orders, expenses, settings, schedule } = useStore();

  const stats = useMemo(() => {
    const snap = buildAnalyticsSnapshot({
      orders,
      expenses,
      products: allProducts,
      categories: allCategories,
      preset: 'all',
      customFrom: '',
      customTo: '',
    });
    const activeOrders = orders.filter(
      (o) => o.status !== 'Delivered' && o.status !== 'Cancelled'
    ).length;
    const lowStockProducts = allProducts.filter(
      (p) =>
        p.inStock &&
        p.buyingConfig.availableStock <= settings.lowStockThreshold
    );
    const outOfStockProducts = allProducts.filter(
      (p) => !p.inStock || p.buyingConfig.availableStock <= 0
    );

    const statusCounts: Record<OrderStatus, number> = {
      'Awaiting Confirmation': 0,
      'Awaiting Price Approval': 0,
      'Order Received': 0,
      'Pending Approval': 0,
      Confirmed: 0,
      Approved: 0,
      'Order Accepted': 0,
      'Preparing Order': 0,
      'Accepted by Delivery Partner': 0,
      'Cancellation Requested': 0,
      'Out for Delivery': 0,
      Delivered: 0,
      Cancelled: 0,
    };
    orders.forEach((o) => {
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    });

    return {
      revenue: snap.totalSales,
      activeOrders,
      totalOrders: orders.length,
      lowStockProducts,
      outOfStockProducts,
      statusCounts,
      estimatedProfit: snap.estimatedGrossProfit,
      estimatedNetProfit: snap.estimatedNetProfit,
      totalExpenses: snap.totalExpenses,
      hasCostData: snap.hasCostData,
    };
  }, [allProducts, allCategories, orders, expenses, settings.lowStockThreshold]);

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#526058]">
              Gross Revenue
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E9F4EE] text-[#157A45]">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {formatRupees(stats.revenue)}
          </div>
          <div className="text-[12px] text-[#526058] mt-1">
            {stats.hasCostData
              ? stats.totalExpenses > 0
                ? `Est. net: ${formatRupees(stats.estimatedNetProfit)}`
                : `Est. profit: ${formatRupees(stats.estimatedProfit)}`
              : 'Set purchase costs in Pricing for profit'}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#526058]">
              Active Orders
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#1D4ED8]">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {stats.activeOrders}
          </div>
          <div className="text-[12px] text-[#526058] mt-1 tabular-nums">
            {stats.totalOrders} total orders recorded
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#526058]">
              Catalog Products
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#132219]">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {allProducts.filter((p) => p.isActive).length}
          </div>
          <div className="text-[12px] text-[#526058] mt-1 tabular-nums">
            {allProducts.length} total · {allCategories.length} categories
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#526058]">
              Stock Alerts
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF8EB] text-[#B26510]">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] mt-2 tabular-nums">
            {stats.lowStockProducts.length + stats.outOfStockProducts.length}
          </div>
          <div className="text-[12px] text-[#526058] mt-1 tabular-nums">
            {stats.lowStockProducts.length} low · {stats.outOfStockProducts.length} out of stock
          </div>
        </div>
      </div>

      {/* Store Schedule Status + Order Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-[16px] font-bold text-[#132219]">
              Order Status Breakdown
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#157A45] hover:underline cursor-pointer"
            >
              Manage orders
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-3">
            {ALL_STATUSES.map((status) => {
              const count = stats.statusCounts[status];
              const pct =
                stats.totalOrders > 0
                  ? Math.round((count / stats.totalOrders) * 100)
                  : 0;
              return (
                <div key={status} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-[#2C3A32]">{status}</span>
                    <span className="text-[#526058] tabular-nums">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F5F3EB] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        status === 'Cancelled'
                          ? 'bg-[#B42318]'
                          : status === 'Pending Approval'
                            ? 'bg-[#EA580C]'
                            : status === 'Delivered'
                              ? 'bg-[#132219]'
                              : 'bg-[#157A45]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0F5C33]">
              <TrendingUp className="h-3.5 w-3.5" />
              Live Operations (IST)
            </span>
            <h3 className="font-display text-[18px] font-bold text-[#132219]">
              {schedule.isWithinOperatingHours ? 'Store Open' : 'Store Closed'}
            </h3>
            <p className="text-[13px] text-[#2C3A32] leading-relaxed">
              Hours: <strong>{schedule.operatingHoursLabel}</strong>
              <br />
              Now: <span className="tabular-nums">{schedule.nowFormattedIST}</span>
              <br />
              Delivery: {formatRupees(settings.deliveryBaseFee)} up to{' '}
              {settings.deliveryBaseWeightKg} kg (+
              {formatRupees(settings.deliveryExtraFeePerKg)}/extra kg)
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="h-10 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
            >
              Analytics &amp; Reports
            </button>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="h-10 rounded-xl bg-white border border-[#CBE5D6] text-[#157A45] text-[12px] font-semibold hover:bg-[#F5F3EB] cursor-pointer"
            >
              Add Product
            </button>
          </div>
        </div>
      </div>

      {/* Recent Orders */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EFECE2] flex items-center justify-between">
          <h3 className="font-display text-[16px] font-bold text-[#132219]">
            Recent Orders
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="text-[12px] font-semibold text-[#157A45] hover:underline cursor-pointer"
          >
            View all
          </button>
        </div>
        {orders.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[#526058]">
            No orders placed yet. Orders from the customer storefront will appear here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
                <tr>
                  <th className="px-5 py-3">Order</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Time (IST)</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {orders.slice(0, 5).map((order) => (
                  <tr key={order.id} className="hover:bg-[#FCFCFA]">
                    <td className="px-5 py-3 font-semibold text-[#132219] tabular-nums">
                      {order.id}
                    </td>
                    <td className="px-5 py-3 text-[#435249]">
                      {order.customerName} · {order.areaMohalla}
                    </td>
                    <td className="px-5 py-3 text-[#526058] tabular-nums whitespace-nowrap">
                      {formatISTDateTime(order.createdAt)}
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-block rounded-lg bg-[#F5F3EB] px-2 py-0.5 text-[11px] font-semibold text-[#132219]">
                        {order.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-bold text-[#132219] tabular-nums">
                      {formatRupees(order.total)}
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
