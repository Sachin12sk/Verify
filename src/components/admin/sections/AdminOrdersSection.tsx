import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bike,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ChefHat,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Hourglass,
  Lock,
  MessageCircle,
  Moon,
  PackageCheck,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sun,
  Timer,
  Truck,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import {
  BUSINESS_HOURS_LOCK_MESSAGE,
  formatHour12,
  recalculateOrderAgainstCatalog,
} from '../../../services/businessHours';
import {
  AUTO_SYNC_INTERVAL_MS,
  CANCELLATION_LOCK_NOTICE_EN,
  CANCELLATION_LOCK_NOTICE_HI,
  formatCountdownMMSS,
  formatISTDateTime,
  getPendingCountdownMs,
  resolveOrderApprovalStage,
} from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';
import { formatPaymentLabel, formatWeightKg } from '../../../services/whatsappOrder';
import { resolveApiUrl } from '../../../services/apiClient';
import { deliveryPartnerApi } from '../../../services/deliveryPartnerApi';
import { subscribeSseStream } from '../../../services/realtimeClient';
import { DeliveryPartnerPublic } from '../../../types/deliveryPartner';
import { AssignPartnerModal, AssignableOrderSummary } from '../AssignPartnerModal';
import {
  AdminSection,
  OrderPriceRevision,
  OrderRecord,
  OrderStatus,
} from '../../../types/store';

type OrderTab =
  | 'pending_confirmation'
  | 'main'
  | 'pending_approval'
  | 'approved'
  | 'cancelled';

const APPROVED_STAGE_CONTROLS: OrderStatus[] = [
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
  'Out for Delivery',
  'Delivered',
];

const QUICK_CANCEL_REASONS = [
  'Items currently out of stock',
  'Delivery area temporarily unavailable',
  'Unable to confirm with customer',
  'Customer requested cancellation',
];

function getStageIcon(status: OrderStatus) {
  if (status === 'Awaiting Confirmation') return <Moon className="h-3.5 w-3.5" />;
  if (status === 'Awaiting Price Approval')
    return <AlertTriangle className="h-3.5 w-3.5" />;
  if (status === 'Confirmed') return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (status === 'Order Accepted') return <CheckCircle2 className="h-3.5 w-3.5" />;
  if (status === 'Preparing Order') return <ChefHat className="h-3.5 w-3.5" />;
  if (status === 'Accepted by Delivery Partner') return <Bike className="h-3.5 w-3.5" />;
  if (status === 'Cancellation Requested') return <Ban className="h-3.5 w-3.5" />;
  if (status === 'Out for Delivery') return <Truck className="h-3.5 w-3.5" />;
  if (status === 'Delivered') return <PackageCheck className="h-3.5 w-3.5" />;
  if (status === 'Cancelled') return <XCircle className="h-3.5 w-3.5" />;
  if (status === 'Pending Approval') return <Hourglass className="h-3.5 w-3.5" />;
  return <Clock className="h-3.5 w-3.5" />;
}

interface AdminOrdersSectionProps {
  onNavigate?: (section: AdminSection) => void;
  adminToken?: string;
}

export const AdminOrdersSection: React.FC<AdminOrdersSectionProps> = ({
  onNavigate,
  adminToken,
}) => {
  const {
    orders,
    allProducts,
    activeOffers,
    businessHours,
    serverClockOffsetMs,
    lastOrdersSyncAt,
    approveOrder,
    requestOrderPriceApproval,
    cancelOrderByAdmin,
    updateOrderStatus,
    rescheduleOrderDelivery,
    refreshAdminOrders,
    schedule,
    showToast,
  } = useStore();

  const [activeTab, setActiveTab] = useState<OrderTab>('main');
  const [query, setQuery] = useState('');
  const [slotPick, setSlotPick] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isSyncing, setIsSyncing] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [recalcByOrderId, setRecalcByOrderId] = useState<
    Record<string, OrderPriceRevision>
  >({});
  const [nextSyncAtMs, setNextSyncAtMs] = useState<number>(
    () => Date.now() + AUTO_SYNC_INTERVAL_MS
  );
  const [partners, setPartners] = useState<DeliveryPartnerPublic[]>([]);
  const [loadingPartners, setLoadingPartners] = useState(false);
  const [assignModalOrder, setAssignModalOrder] =
    useState<AssignableOrderSummary | null>(null);
  const lastReconcileTriggerRef = useRef<number>(0);

  const serverNowMs = nowMs + serverClockOffsetMs;

  // 1-second UI tick strictly for live 30-min countdown & next 15-min sync label
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Reconcile overdue orders immediately when Admin opens Orders section
  useEffect(() => {
    refreshAdminOrders({ silent: true });
    setNextSyncAtMs(Date.now() + AUTO_SYNC_INTERVAL_MS);
  }, [refreshAdminOrders]);

  // Automatic 15-minute READ-ONLY order synchronization (NEVER auto-approves!)
  useEffect(() => {
    const interval = window.setInterval(() => {
      refreshAdminOrders({ silent: true });
      setNextSyncAtMs(Date.now() + AUTO_SYNC_INTERVAL_MS);
    }, AUTO_SYNC_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [refreshAdminOrders]);

  // Load delivery partners list (reused by modal + real-time SSE refreshes)
  const loadPartners = useCallback(async () => {
    if (!adminToken) return;
    setLoadingPartners(true);
    try {
      const res = await deliveryPartnerApi.adminListPartners(adminToken);
      setPartners(res.partners);
    } catch {
      // Keep current list silently if unavailable
    } finally {
      setLoadingPartners(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadPartners();
  }, [loadPartners]);

  // Real-time authenticated SSE subscription so new orders, assignments, partner duty changes, and delivery updates appear immediately
  useEffect(() => {
    if (!adminToken) return;
    const handle = subscribeSseStream({
      url: resolveApiUrl('/api/admin/events'),
      token: adminToken,
      onEvent: (event, data) => {
        if (
          event === 'order:created' ||
          event === 'order:updated' ||
          event === 'order:assigned' ||
          event === 'cancellation:updated'
        ) {
          void refreshAdminOrders({ silent: true });
          if (event === 'order:assigned' || event === 'order:updated') {
            void loadPartners();
          }
          if (event === 'order:created' && data && typeof data === 'object') {
            const ord = (data as { order?: { id?: string; customerName?: string } }).order;
            if (ord?.id) {
              showToast(
                `New order received: ${ord.id}${ord.customerName ? ` (${ord.customerName})` : ''}`,
                'success'
              );
            }
          }
        } else if (event === 'partner:updated' || event === 'attendance:updated') {
          void loadPartners();
        }
      },
      onReconnect: () => {
        void refreshAdminOrders({ silent: true });
        void loadPartners();
      },
    });
    return () => handle.close();
  }, [adminToken, refreshAdminOrders, loadPartners, showToast]);

  const openAssignModal = (order: OrderRecord) => {
    setAssignModalOrder({
      id: order.id,
      ownerUid: order.ownerUid,
      customerName: order.customerName,
      areaText: order.areaMohalla || order.address?.area,
      total: order.total,
      status: order.status,
      approvalStage: order.approvalStage,
      assignedPartnerId: order.assignedPartnerId,
      assignedPartnerName: order.assignedPartnerName,
      assignedAt: order.assignedAt,
    });
    void loadPartners();
  };

  // Partition orders cleanly into the 5 approval buckets using actual timestamps
  const partitioned = useMemo(() => {
    const pending_confirmation: OrderRecord[] = [];
    const main: OrderRecord[] = [];
    const pending_approval: OrderRecord[] = [];
    const approved: OrderRecord[] = [];
    const cancelled: OrderRecord[] = [];

    orders.forEach((order) => {
      const stage = resolveOrderApprovalStage(order, serverNowMs);
      if (stage === 'pending_confirmation') pending_confirmation.push(order);
      else if (stage === 'main') main.push(order);
      else if (stage === 'pending_approval') pending_approval.push(order);
      else if (stage === 'approved') approved.push(order);
      else cancelled.push(order);
    });

    return {
      pending_confirmation,
      main,
      pending_approval,
      approved,
      cancelled,
    };
  }, [orders, serverNowMs]);

  // Auto-select Pending Confirmation on initial load when overnight orders exist
  const autoSelectedRef = useRef(false);
  useEffect(() => {
    if (autoSelectedRef.current) return;
    if (partitioned.pending_confirmation.length > 0) {
      setActiveTab('pending_confirmation');
      autoSelectedRef.current = true;
    }
  }, [partitioned.pending_confirmation.length]);

  // Trigger a single debounced server reconciliation right when a Main Order hits 00:00
  useEffect(() => {
    const hasOverdueMain = orders.some(
      (o) =>
        (o.approvalStage === 'main' || o.status === 'Order Received') &&
        getPendingCountdownMs(o, serverNowMs) === 0
    );
    if (!hasOverdueMain) return;
    const now = Date.now();
    if (now - lastReconcileTriggerRef.current < 15000) return;
    lastReconcileTriggerRef.current = now;
    refreshAdminOrders({ silent: true });
  }, [orders, serverNowMs, refreshAdminOrders]);

  const availableSlots = useMemo(
    () => schedule.slots.filter((s) => s.available),
    [schedule.slots]
  );

  const visibleOrders = useMemo(() => {
    const list = partitioned[activeTab];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.areaMohalla.toLowerCase().includes(q)
    );
  }, [partitioned, activeTab, query]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await refreshAdminOrders({ silent: false });
      setNextSyncAtMs(Date.now() + AUTO_SYNC_INTERVAL_MS);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRecalculateOrder = (order: OrderRecord) => {
    const rev = recalculateOrderAgainstCatalog(
      order,
      allProducts,
      activeOffers,
      serverNowMs
    );
    setRecalcByOrderId((prev) => ({ ...prev, [order.id]: rev }));
    if (rev.hasPriceChanges || rev.hasUnavailableItems) {
      showToast(
        `Changes detected for ${order.id}: review highlighted items before confirming.`,
        'info'
      );
    } else {
      showToast(`All prices and stock verified for ${order.id}.`, 'success');
    }
  };

  const handleRequestPriceApproval = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await requestOrderPriceApproval(
        orderId,
        'Updated against today’s market prices and live stock'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleApprove = async (orderId: string) => {
    if (!businessHours.isOpen) {
      showToast(BUSINESS_HOURS_LOCK_MESSAGE, 'error');
      return;
    }
    setBusyOrderId(orderId);
    try {
      await approveOrder(orderId);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleConfirmCancel = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const res = await cancelOrderByAdmin(
        orderId,
        cancelReason.trim() || 'Cancelled by store admin'
      );
      if (res.ok) {
        setCancelTargetId(null);
        setCancelReason('');
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleStageUpdate = async (orderId: string, status: OrderStatus) => {
    setBusyOrderId(orderId);
    try {
      await updateOrderStatus(orderId, status);
    } finally {
      setBusyOrderId(null);
    }
  };

  const nextSyncCountdown = formatCountdownMMSS(Math.max(0, nextSyncAtMs - nowMs));

  const tabs: Array<{
    id: OrderTab;
    label: string;
    count: number;
    activeClass: string;
    badgeActiveClass: string;
    badgeIdleClass: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'pending_confirmation',
      label: 'Pending Confirmation',
      count: partitioned.pending_confirmation.length,
      activeClass: 'bg-[#7C2D12] text-white border-[#7C2D12]',
      badgeActiveClass: 'bg-white/20 text-white',
      badgeIdleClass: 'bg-[#FEF3C7] text-[#92400E]',
      icon: <Moon className="h-4 w-4" />,
    },
    {
      id: 'main',
      label: 'Main Orders',
      count: partitioned.main.length,
      activeClass: 'bg-[#132219] text-white border-[#132219]',
      badgeActiveClass: 'bg-white/20 text-white',
      badgeIdleClass: 'bg-[#EFF6FF] text-[#1D4ED8]',
      icon: <Clock className="h-4 w-4" />,
    },
    {
      id: 'pending_approval',
      label: 'Pending Approval',
      count: partitioned.pending_approval.length,
      activeClass: 'bg-[#C2410C] text-white border-[#C2410C]',
      badgeActiveClass: 'bg-white/20 text-white',
      badgeIdleClass: 'bg-[#FFF7ED] text-[#C2410C]',
      icon: <Hourglass className="h-4 w-4" />,
    },
    {
      id: 'approved',
      label: 'Approved',
      count: partitioned.approved.length,
      activeClass: 'bg-[#157A45] text-white border-[#157A45]',
      badgeActiveClass: 'bg-white/20 text-white',
      badgeIdleClass: 'bg-[#E9F4EE] text-[#157A45]',
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    {
      id: 'cancelled',
      label: 'Cancelled',
      count: partitioned.cancelled.length,
      activeClass: 'bg-[#B42318] text-white border-[#B42318]',
      badgeActiveClass: 'bg-white/20 text-white',
      badgeIdleClass: 'bg-[#FEF3F2] text-[#B42318]',
      icon: <XCircle className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Live IST Business-Hours Confirmation Gate Banner */}
      <div
        className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
          businessHours.isOpen
            ? 'bg-[#E9F4EE] border-[#CBE5D6] text-[#0F5C33]'
            : 'bg-[#FFF7ED] border-[#FDBA74] text-[#7C2D12]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`h-10 w-10 rounded-xl shrink-0 flex items-center justify-center ${
              businessHours.isOpen
                ? 'bg-[#157A45] text-white'
                : 'bg-[#C2410C] text-white'
            }`}
          >
            {businessHours.isOpen ? (
              <Sun className="h-5 w-5" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[15px] font-bold">
                {businessHours.isOpen
                  ? 'Order Confirmation OPEN'
                  : 'Order Confirmation CLOSED (9 PM – 9 AM IST)'}
              </span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-lg tabular-nums ${
                  businessHours.isOpen
                    ? 'bg-white/80 text-[#0F5C33]'
                    : 'bg-white/80 text-[#9A3412]'
                }`}
              >
                {businessHours.isOpen
                  ? `Closes in ${businessHours.countdownLabel}`
                  : `Opens in ${businessHours.countdownLabel}`}
              </span>
            </div>
            <p className="text-[12px] opacity-90 tabular-nums">
              Confirmation window:{' '}
              <strong>
                {formatHour12(businessHours.openHour)} –{' '}
                {formatHour12(businessHours.closeHour)}
              </strong>{' '}
              · Live IST: <strong>{businessHours.formattedIST}</strong>
              {!businessHours.isOpen &&
                ' · Server blocks order confirmation until 9:00 AM IST. Pending orders stay safely saved.'}
            </p>
          </div>
        </div>

        {onNavigate && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('bulk-pricing')}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-current/20 text-[12px] font-semibold hover:bg-white/90 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Bulk Price Manager
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-current/20 text-[12px] font-semibold hover:bg-white/90 cursor-pointer"
            >
              <Boxes className="h-3.5 w-3.5" />
              Inventory / Stock
            </button>
          </div>
        )}
      </div>

      {/* Top Controls: Search + 15-Minute Auto-Sync Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Order ID, customer name, or phone..."
            className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E6E1D3] px-3 h-10 text-[#435249] tabular-nums">
            <Timer className="h-3.5 w-3.5 text-[#157A45]" />
            <span>
              Auto-sync in <strong>{nextSyncCountdown}</strong>
            </span>
            {lastOrdersSyncAt && (
              <span className="hidden sm:inline text-[#738079]">
                · Last: {formatISTDateTime(lastOrdersSyncAt)}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleManualSync}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#1E3528] disabled:opacity-60 cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Sync Now
          </button>
        </div>
      </div>

      {/* 5 Dedicated Admin Order Section Tabs */}
      <div
        role="tablist"
        aria-label="Order approval sections"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => {
                setActiveTab(tab.id);
                setCancelTargetId(null);
                setCancelReason('');
              }}
              className={`flex items-center justify-between gap-2 px-3 py-3 rounded-2xl border transition-all cursor-pointer text-left ${
                isActive
                  ? `${tab.activeClass} shadow-sm`
                  : 'bg-white text-[#2C3A32] border-[#E6E1D3] hover:border-[#157A45]/50'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold truncate">
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </span>
              <span
                className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-lg text-[11px] font-bold tabular-nums ${
                  isActive ? tab.badgeActiveClass : tab.badgeIdleClass
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Contextual Workflow Notice */}
      {activeTab === 'pending_confirmation' && (
        <div className="rounded-xl bg-[#FEF3C7] border border-[#FCD34D] px-4 py-2.5 text-[12px] text-[#78350F] flex items-start gap-2">
          <Moon className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Overnight orders placed outside{' '}
            <strong>9:00 AM – 9:00 PM IST</strong> and orders awaiting customer
            approval of revised market prices. At <strong>9:00 AM IST</strong>:
            update daily rates in Bulk Price Manager, check stock, click{' '}
            <strong>Check Current Prices &amp; Stock</strong>, then request
            customer approval if totals changed or confirm manually.
          </span>
        </div>
      )}
      {activeTab === 'main' && (
        <div className="rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] px-4 py-2.5 text-[12px] text-[#1E3A8A] flex items-start gap-2">
          <Clock className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            New orders placed during business hours stay in{' '}
            <strong>Main Orders</strong> for <strong>30 minutes</strong> from
            the server order timestamp, then automatically move to{' '}
            <strong>Pending Approval</strong>. No order is ever auto-approved.
          </span>
        </div>
      )}
      {activeTab === 'pending_approval' && (
        <div className="rounded-xl bg-[#FFF7ED] border border-[#FED7AA] px-4 py-2.5 text-[12px] text-[#9A3412] flex items-start gap-2">
          <Hourglass className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Manual review required. Click <strong>CONFIRM ORDER</strong>{' '}
            (enabled strictly 9:00 AM – 9:00 PM IST) to lock the confirmed price
            snapshot and move an order to Approved Orders, or{' '}
            <strong>CANCEL ORDER</strong> to move it permanently to Cancelled
            Orders.
          </span>
        </div>
      )}
      {activeTab === 'approved' && (
        <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] px-4 py-2.5 text-[12px] text-[#0F5C33] flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Manually confirmed orders with locked price snapshots. Update
            fulfillment stage below — customers see updates in{' '}
            <strong>My Orders</strong>. Once marked{' '}
            <strong>Out for Delivery</strong>, cancellation is permanently
            locked.
          </span>
        </div>
      )}
      {activeTab === 'cancelled' && (
        <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-2.5 text-[12px] text-[#912018] flex items-start gap-2">
          <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Permanent archive of cancelled orders with full details, date, time,
            and reason. Cancelled order records are never deleted.
          </span>
        </div>
      )}

      {/* Order Cards */}
      {visibleOrders.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center space-y-1.5">
          <div className="font-display text-[16px] font-bold text-[#132219]">
            {query.trim()
              ? 'No matching orders found'
              : activeTab === 'pending_confirmation'
                ? 'No overnight or awaiting-confirmation orders'
                : activeTab === 'main'
                  ? 'No orders in Main Orders'
                  : activeTab === 'pending_approval'
                    ? 'No orders pending manual approval'
                    : activeTab === 'approved'
                      ? 'No confirmed orders yet'
                      : 'No cancelled orders'}
          </div>
          <p className="text-[13px] text-[#526058]">
            {query.trim()
              ? 'Try another Order ID, customer name, or mobile number.'
              : activeTab === 'pending_confirmation'
                ? 'Orders placed between 9:00 PM and 9:00 AM IST are held safely here until morning review.'
                : activeTab === 'main'
                  ? 'Newly placed business-hours orders appear here immediately with a live 30-minute timer.'
                  : activeTab === 'pending_approval'
                    ? 'Orders automatically move here 30 minutes after placement for your manual review.'
                    : activeTab === 'approved'
                      ? 'Orders you manually confirm between 9:00 AM and 9:00 PM IST appear here.'
                      : 'Cancelled orders are permanently stored here with timestamp and reason.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => {
            const pickId = slotPick[order.id] ?? availableSlots[0]?.id ?? '';
            const remainingMs = getPendingCountdownMs(order, serverNowMs);
            const isBusy = busyOrderId === order.id;
            const isLockedAfterDispatch =
              order.status === 'Out for Delivery' ||
              order.status === 'Delivered';
            const awaitingCustomerPrice =
              order.status === 'Awaiting Price Approval' ||
              order.customerPriceApprovalStatus === 'pending';
            const activeRevision = recalcByOrderId[order.id] ?? order.priceRevision;
            const hasDiffs = Boolean(
              activeRevision &&
                (activeRevision.hasPriceChanges ||
                  activeRevision.hasUnavailableItems)
            );
            const confirmBlockedReason = !businessHours.isOpen
              ? `Opens ${businessHours.nextChangeLabel}`
              : awaitingCustomerPrice
                ? 'Waiting for customer price approval'
                : null;

            const statusBadgeClass =
              activeTab === 'cancelled'
                ? 'bg-[#B42318] text-white border-[#B42318]'
                : order.status === 'Awaiting Confirmation'
                  ? 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]'
                  : order.status === 'Awaiting Price Approval'
                    ? 'bg-[#FFEDD5] text-[#9A3412] border-[#FB923C]'
                    : activeTab === 'pending_approval'
                      ? 'bg-[#FFF7ED] text-[#C2410C] border-[#FDBA74]'
                      : activeTab === 'approved'
                        ? 'bg-[#E9F4EE] text-[#157A45] border-[#CBE5D6]'
                        : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';

            return (
              <div
                key={order.id}
                className={`rounded-2xl bg-white border p-4 sm:p-5 space-y-4 ${
                  activeTab === 'cancelled'
                    ? 'border-[#FECDCA]'
                    : activeTab === 'pending_confirmation'
                      ? 'border-[#FCD34D]'
                      : activeTab === 'pending_approval'
                        ? 'border-[#FDBA74]'
                        : activeTab === 'approved'
                          ? 'border-[#CBE5D6]'
                          : 'border-[#E6E1D3]'
                }`}
              >
                {/* Header Row */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[17px] font-bold text-[#132219] tabular-nums">
                        {order.id}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold rounded-lg border px-2.5 py-0.5 uppercase tracking-wide ${statusBadgeClass}`}
                      >
                        {getStageIcon(order.status)}
                        {activeTab === 'cancelled' ? 'CANCELLED' : order.status}
                      </span>
                      {order.placedOutsideHours &&
                        activeTab !== 'cancelled' && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold rounded-lg bg-[#FEF3C7] text-[#92400E] px-2 py-0.5">
                            <Moon className="h-3 w-3" />
                            Overnight
                          </span>
                        )}
                      {order.customerPriceApprovalStatus === 'approved' &&
                        activeTab !== 'cancelled' && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold rounded-lg bg-[#E9F4EE] text-[#0F5C33] px-2 py-0.5">
                            Price Approved by Customer
                          </span>
                        )}
                      {order.status === 'Cancellation Requested' &&
                        activeTab !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => onNavigate?.('cancellation-requests')}
                            className="inline-flex items-center gap-1 text-[11px] font-bold rounded-lg bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3] px-2.5 py-0.5 hover:bg-[#FFE4E6] cursor-pointer"
                          >
                            <Ban className="h-3 w-3" />
                            Review Cancellation Request
                          </button>
                        )}
                      {activeTab === 'main' && (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-bold rounded-lg bg-[#FFF7ED] text-[#C2410C] border border-[#FDBA74] px-2.5 py-0.5 tabular-nums">
                          <Timer className="h-3.5 w-3.5" />
                          {remainingMs > 0
                            ? `${formatCountdownMMSS(remainingMs)} to Pending`
                            : 'Moving to Pending…'}
                        </span>
                      )}
                    </div>

                    <div className="text-[13px] text-[#2C3A32] font-semibold">
                      {order.customerName} ·{' '}
                      <span className="tabular-nums font-medium">
                        {order.customerPhone}
                      </span>
                    </div>
                    <div className="text-[12px] text-[#526058]">
                      {order.address.street} ({order.areaMohalla})
                    </div>
                    {order.deliveryInstructions && (
                      <div className="text-[12px] text-[#526058] italic">
                        Note: {order.deliveryInstructions}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#738079] tabular-nums pt-0.5">
                      <span>Ordered: {formatISTDateTime(order.createdAt)}</span>
                      <span>· {formatPaymentLabel(order.paymentMethod)}</span>
                      {order.confirmationEligibleAt &&
                        order.placedOutsideHours && (
                          <span className="text-[#92400E] font-medium">
                            · Confirm from:{' '}
                            {formatISTDateTime(order.confirmationEligibleAt)}
                          </span>
                        )}
                      {order.movedToPendingAt && (
                        <span className="text-[#C2410C]">
                          · Pending since:{' '}
                          {formatISTDateTime(order.movedToPendingAt)}
                        </span>
                      )}
                      {(order.confirmedAt || order.approvedAt) && (
                        <span className="text-[#157A45] font-medium">
                          · Confirmed:{' '}
                          {formatISTDateTime(
                            order.confirmedAt ?? order.approvedAt!
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="sm:text-right shrink-0 space-y-1">
                    <div className="font-display text-[21px] font-bold text-[#132219] tabular-nums">
                      {formatRupees(order.total)}
                    </div>
                    <div className="text-[12px] text-[#526058] tabular-nums">
                      {formatWeightKg(order.totalWeightKg)} · Delivery{' '}
                      {order.deliveryFee === 0
                        ? 'Free'
                        : formatRupees(order.deliveryFee)}
                    </div>
                    {order.whatsappUrl &&
                      order.whatsappUrl.startsWith('https://wa.me/') && (
                        <a
                          href={order.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#157A45] hover:underline"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Open WhatsApp
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                  </div>
                </div>

                {/* Items List */}
                <div className="rounded-xl bg-[#FCFCFA] border border-[#EFECE2] p-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                  {order.items.map((item, idx) => (
                    <div
                      key={`${item.productId}-${idx}`}
                      className="flex justify-between gap-2 tabular-nums"
                    >
                      <span className="truncate text-[#2C3A32]">
                        {item.name}
                        {item.hindiName ? ` (${item.hindiName})` : ''} ·{' '}
                        {item.variantLabel}
                        {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                      </span>
                      <span className="font-semibold text-[#132219] shrink-0">
                        {formatRupees(
                          item.lineTotal ?? item.unitPrice * item.quantity
                        )}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Morning Recalculation Comparison Panel */}
                {activeRevision &&
                  (activeTab === 'pending_confirmation' ||
                    activeTab === 'pending_approval') && (
                    <div
                      className={`rounded-xl border p-3.5 space-y-3 text-[12px] ${
                        hasDiffs
                          ? 'bg-[#FFFBEB] border-[#FCD34D]'
                          : 'bg-[#E9F4EE]/60 border-[#CBE5D6]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#132219] flex items-center gap-1.5">
                          {hasDiffs ? (
                            <AlertTriangle className="h-4 w-4 text-[#B45309]" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 text-[#157A45]" />
                          )}
                          <span>
                            {hasDiffs
                              ? 'Price / Stock Changes Detected'
                              : 'All Prices & Stock Match Current Catalog'}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#526058] tabular-nums">
                          Checked:{' '}
                          {formatISTDateTime(activeRevision.calculatedAtIso)}
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[11.5px]">
                          <thead>
                            <tr className="border-b border-[#E6E1D3] text-[#526058]">
                              <th className="py-1.5 pr-2 font-semibold">Item</th>
                              <th className="py-1.5 px-2 font-semibold text-right">
                                Original
                              </th>
                              <th className="py-1.5 px-2 font-semibold text-right">
                                Current
                              </th>
                              <th className="py-1.5 pl-2 font-semibold text-right">
                                Status
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFECE2] tabular-nums">
                            {activeRevision.items.map((row, idx) => (
                              <tr
                                key={`${row.productId}-${idx}`}
                                className={
                                  !row.available
                                    ? 'bg-[#FEF2F2]/80'
                                    : row.priceChanged
                                      ? 'bg-[#FEF3C7]/70'
                                      : ''
                                }
                              >
                                <td className="py-1.5 pr-2 font-medium text-[#132219]">
                                  {row.name}
                                  {row.hindiName ? ` (${row.hindiName})` : ''} ·{' '}
                                  {row.variantLabel}
                                  {row.quantity > 1 ? ` × ${row.quantity}` : ''}
                                  {!row.available && row.unavailableReason && (
                                    <div className="text-[10.5px] text-[#B42318] font-semibold">
                                      {row.unavailableReason}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right text-[#526058]">
                                  {formatRupees(row.originalLineTotal)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-semibold text-[#132219]">
                                  {row.available
                                    ? formatRupees(row.revisedLineTotal)
                                    : '₹0'}
                                </td>
                                <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                                  {!row.available ? (
                                    <span className="inline-block rounded-md bg-[#FEE2E2] text-[#B91C1C] px-1.5 py-0.5 text-[10px] font-bold">
                                      Unavailable
                                    </span>
                                  ) : row.priceChanged ? (
                                    <span className="inline-block rounded-md bg-[#FDE68A] text-[#92400E] px-1.5 py-0.5 text-[10px] font-bold">
                                      {row.delta > 0 ? '+' : ''}
                                      {formatRupees(row.delta)}
                                    </span>
                                  ) : (
                                    <span className="inline-block rounded-md bg-[#E9F4EE] text-[#157A45] px-1.5 py-0.5 text-[10px] font-bold">
                                      Unchanged
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6E1D3] tabular-nums">
                        <span className="text-[#526058]">
                          Original Total:{' '}
                          <strong className="text-[#132219]">
                            {formatRupees(activeRevision.originalTotal)}
                          </strong>
                        </span>
                        <span className="text-[13px]">
                          Revised Total:{' '}
                          <strong
                            className={
                              activeRevision.revisedTotal !==
                              activeRevision.originalTotal
                                ? 'text-[#B45309]'
                                : 'text-[#157A45]'
                            }
                          >
                            {formatRupees(activeRevision.revisedTotal)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}

                {/* Inline Cancel Reason Box (Admin) */}
                {cancelTargetId === order.id && activeTab !== 'cancelled' && (
                  <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] p-3.5 space-y-2.5">
                    <div className="text-[12px] font-bold text-[#912018]">
                      Cancel Order {order.id} (Permanent record — customer will be
                      notified)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_CANCEL_REASONS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setCancelReason(preset)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            cancelReason === preset
                              ? 'bg-[#B42318] text-white border-[#B42318]'
                              : 'bg-white text-[#912018] border-[#FECDCA] hover:bg-[#FEE4E2]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Enter cancellation reason (optional)"
                      className="w-full h-9 rounded-lg border border-[#FECDCA] bg-white px-3 text-[12px] text-[#132219] focus:outline-none focus:border-[#B42318]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleConfirmCancel(order.id)}
                        className="h-9 px-4 rounded-lg bg-[#B42318] text-white text-[12px] font-bold hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                      >
                        {isBusy ? 'Cancelling…' : 'Confirm Cancel Order'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTargetId(null);
                          setCancelReason('');
                        }}
                        className="h-9 px-3.5 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] cursor-pointer"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}

                {/* SECTION-SPECIFIC ACTION CONTROLS */}
                {activeTab === 'pending_confirmation' && (
                  <div className="pt-3 border-t border-[#FCD34D] space-y-2.5">
                    {awaitingCustomerPrice && (
                      <div className="rounded-xl bg-[#FFEDD5] border border-[#FB923C] px-3 py-2 text-[12px] text-[#9A3412] flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                          Waiting for customer to approve or reject the revised
                          market total. Confirmation is blocked until customer
                          responds.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRecalculateOrder(order)}
                        className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[#132219] text-[12px] font-semibold hover:border-[#157A45] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#157A45]" />
                        Check Current Prices &amp; Stock
                      </button>
                      {hasDiffs && !awaitingCustomerPrice && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRequestPriceApproval(order.id)}
                          className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#C2410C] text-white text-[12px] font-bold hover:bg-[#9A3412] disabled:opacity-60 cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {isBusy ? 'Sending…' : 'Request Customer Approval'}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={
                          isBusy ||
                          !businessHours.isOpen ||
                          awaitingCustomerPrice
                        }
                        onClick={() => handleApprove(order.id)}
                        title={confirmBlockedReason ?? undefined}
                        className="h-11 rounded-xl bg-[#157A45] text-white text-[13px] font-bold tracking-wide hover:bg-[#0F5C33] disabled:bg-[#9AA59F] disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center justify-center gap-2 shadow-sm shadow-[#157A45]/20"
                      >
                        {!businessHours.isOpen ? (
                          <Lock className="h-4 w-4" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        {isBusy
                          ? 'Processing…'
                          : confirmBlockedReason
                            ? `CONFIRM LOCKED (${confirmBlockedReason})`
                            : 'CONFIRM ORDER'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setCancelTargetId(
                            cancelTargetId === order.id ? null : order.id
                          );
                          setCancelReason('');
                        }}
                        className="h-11 rounded-xl bg-[#B42318] text-white text-[13px] font-bold tracking-wide hover:bg-[#912018] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                      >
                        <XCircle className="h-4 w-4" />
                        CANCEL ORDER
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'main' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#EFECE2]">
                    <div className="text-[12px] text-[#435249] flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-[#157A45] shrink-0" />
                      <span>Slot: {order.estimatedDeliveryText}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setCancelTargetId(
                            cancelTargetId === order.id ? null : order.id
                          );
                          setCancelReason('');
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[12px] font-semibold hover:bg-[#FEE4E2] cursor-pointer"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Cancel Order
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'pending_approval' && (
                  <div className="pt-3 border-t border-[#FED7AA] space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRecalculateOrder(order)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-[#E6E1D3] text-[#132219] text-[12px] font-semibold hover:border-[#157A45] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#157A45]" />
                        Check Prices &amp; Stock
                      </button>
                      {hasDiffs && !awaitingCustomerPrice && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRequestPriceApproval(order.id)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#C2410C] text-white text-[12px] font-bold hover:bg-[#9A3412] disabled:opacity-60 cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Request Customer Approval
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={
                          isBusy ||
                          !businessHours.isOpen ||
                          awaitingCustomerPrice
                        }
                        onClick={() => handleApprove(order.id)}
                        title={confirmBlockedReason ?? undefined}
                        className="h-11 rounded-xl bg-[#157A45] text-white text-[13px] font-bold tracking-wide hover:bg-[#0F5C33] disabled:bg-[#9AA59F] disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center justify-center gap-2 shadow-sm shadow-[#157A45]/20"
                      >
                        {!businessHours.isOpen ? (
                          <Lock className="h-4 w-4" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        {isBusy
                          ? 'Processing…'
                          : confirmBlockedReason
                            ? `LOCKED (${confirmBlockedReason})`
                            : 'APPROVE & CONFIRM ORDER'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setCancelTargetId(
                            cancelTargetId === order.id ? null : order.id
                          );
                          setCancelReason('');
                        }}
                        className="h-11 rounded-xl bg-[#B42318] text-white text-[13px] font-bold tracking-wide hover:bg-[#912018] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                      >
                        <XCircle className="h-4 w-4" />
                        CANCEL ORDER
                      </button>
                    </div>
                    <div className="text-[11px] text-[#738079] flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5 text-[#C2410C]" />
                      <span>Requested slot: {order.estimatedDeliveryText}</span>
                    </div>
                  </div>
                )}

                {activeTab === 'approved' && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#EFECE2]">
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#526058]">
                        Fulfillment Status Controls
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {APPROVED_STAGE_CONTROLS.map((st) => {
                          const isCurrent = order.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleStageUpdate(order.id, st)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[12px] font-semibold transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#157A45] text-white border-[#157A45]'
                                  : 'bg-white text-[#2C3A32] border-[#E6E1D3] hover:border-[#157A45]'
                              }`}
                            >
                              {getStageIcon(st)}
                              {st}
                            </button>
                          );
                        })}
                        {!isLockedAfterDispatch && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setCancelTargetId(
                                cancelTargetId === order.id ? null : order.id
                              );
                              setCancelReason('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] text-[12px] font-semibold hover:bg-[#FEE4E2] cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        )}
                      </div>
                      {isLockedAfterDispatch && (
                        <div className="flex items-start gap-1.5 rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] px-3 py-2 text-[11.5px] text-[#8A560E]">
                          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <div className="font-semibold">
                              {CANCELLATION_LOCK_NOTICE_EN}
                            </div>
                            <div>{CANCELLATION_LOCK_NOTICE_HI}</div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#526058]">
                        <CalendarClock className="h-3.5 w-3.5 text-[#157A45]" />
                        Scheduled Slot: {order.estimatedDeliveryText}
                      </div>
                      {order.status !== 'Delivered' &&
                        availableSlots.length > 0 && (
                          <div className="flex gap-2">
                            <select
                              value={pickId}
                              onChange={(e) =>
                                setSlotPick((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              className="flex-1 min-w-0 h-9 rounded-lg border border-[#E6E1D3] bg-white px-2.5 text-[12px] focus:border-[#157A45] focus:outline-none"
                            >
                              {availableSlots.map((slot) => (
                                <option key={slot.id} value={slot.id}>
                                  {slot.shortLabel}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                const found = availableSlots.find(
                                  (s) => s.id === pickId
                                );
                                if (found) rescheduleOrderDelivery(order.id, found);
                              }}
                              className="h-9 px-3.5 rounded-lg bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] cursor-pointer shrink-0"
                            >
                              Update Slot
                            </button>
                          </div>
                        )}
                    </div>
                  </div>
                )}

                {adminToken &&
                  activeTab !== 'cancelled' &&
                  order.status !== 'Cancelled' && (
                    <div className="rounded-xl bg-[#F6F4EE]/75 border border-[#E6E1D3] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[#526058] flex items-center gap-1.5">
                          <Bike className="h-3.5 w-3.5 text-[#157A45]" />
                          Assign Delivery Partner
                        </div>
                        {order.assignedPartnerId ? (
                          <div className="text-[12px] text-[#132219] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-bold text-[#0F5C33]">
                              {order.assignedPartnerName || order.assignedPartnerId}{' '}
                              <span className="tabular-nums font-semibold text-[#526058]">
                                ({order.assignedPartnerId})
                              </span>
                            </span>
                            {order.assignedAt && (
                              <span className="text-[11px] text-[#66736C] tabular-nums">
                                · Assigned {formatISTDateTime(order.assignedAt)}
                              </span>
                            )}
                            <span className="text-[11px] font-semibold text-[#1D4ED8]">
                              · Status: {order.status}
                            </span>
                          </div>
                        ) : (
                          <div className="text-[12px] text-[#66736C]">
                            Unassigned — select a Delivery Partner to push this order live.
                          </div>
                        )}
                      </div>
                      {order.status !== 'Delivered' && (
                        <button
                          type="button"
                          onClick={() => openAssignModal(order)}
                          className={`h-9 px-3.5 rounded-lg text-[12px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                            order.assignedPartnerId
                              ? 'bg-white border border-[#157A45] text-[#157A45] hover:bg-[#E9F4EE]'
                              : 'bg-[#157A45] text-white hover:bg-[#0F5C33]'
                          }`}
                        >
                          <Bike className="h-3.5 w-3.5" />
                          {order.assignedPartnerId
                            ? 'Reassign Partner'
                            : 'Assign Partner'}
                        </button>
                      )}
                    </div>
                  )}

                {activeTab === 'cancelled' && (
                  <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] p-3 text-[12px] text-[#912018] space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <XCircle className="h-4 w-4" />
                      CANCELLED — Permanent Record
                    </div>
                    <div className="tabular-nums">
                      Cancelled on:{' '}
                      <strong>
                        {order.cancelledAt
                          ? formatISTDateTime(order.cancelledAt)
                          : formatISTDateTime(
                              order.statusUpdatedAt ?? order.createdAt
                            )}
                      </strong>
                      {order.cancelledBy ? ` · By ${order.cancelledBy}` : ''}
                    </div>
                    <div>
                      Reason:{' '}
                      <strong>
                        {order.cancellationReason || 'No reason specified'}
                      </strong>
                    </div>
                    {order.cancellationCustomerRemarks && (
                      <div>
                        Customer Remarks:{' '}
                        <strong>{order.cancellationCustomerRemarks}</strong>
                      </div>
                    )}
                    {order.cancellationAdminRemark && (
                      <div>
                        Admin Remark:{' '}
                        <strong>{order.cancellationAdminRemark}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {adminToken && (
        <AssignPartnerModal
          open={Boolean(assignModalOrder)}
          order={assignModalOrder}
          partners={partners}
          adminToken={adminToken}
          loadingPartners={loadingPartners}
          onClose={() => setAssignModalOrder(null)}
          onAssigned={async ({ orderId, partner }) => {
            await Promise.all([
              refreshAdminOrders({ silent: true }),
              loadPartners(),
            ]);
            showToast(
              partner
                ? `Order ${orderId} assigned to ${partner.fullName} (${partner.partnerId})`
                : `Delivery partner unassigned from ${orderId}`,
              'success'
            );
          }}
        />
      )}
    </div>
  );
};
