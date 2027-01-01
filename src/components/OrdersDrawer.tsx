import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Hourglass,
  MessageCircle,
  Moon,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { AFTER_HOURS_CONFIRMATION_NOTICE_HI } from '../services/businessHours';
import {
  canCustomerCancelOrder,
  CANCELLATION_LOCK_NOTICE_EN,
  CANCELLATION_LOCK_NOTICE_HI,
  CANCELLATION_REASON_OPTIONS,
  CANCELLATION_REQUEST_APPROVED_HI,
  CANCELLATION_REQUEST_RECEIVED_HI,
  CANCELLATION_REQUEST_REJECTED_HI,
  DELIVERY_TIMING_NOTICE_HI,
  formatISTDateTime,
} from '../services/deliverySchedule';
import { formatRupees } from '../services/pricingEngine';
import { formatPaymentLabel, formatWeightKg } from '../services/whatsappOrder';
import { OrderRecord, OrderStatus } from '../types/store';
import { FreshImage } from './FreshImage';

const STATUS_SEQUENCE: OrderStatus[] = [
  'Order Received',
  'Pending Approval',
  'Confirmed',
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
  'Out for Delivery',
  'Delivered',
];

const STATUS_META: Record<
  OrderStatus,
  { label: string; className: string; icon: React.ReactNode }
> = {
  'Awaiting Confirmation': {
    label: 'Awaiting Confirmation',
    className: 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]',
    icon: <Moon className="h-3.5 w-3.5" />,
  },
  'Awaiting Price Approval': {
    label: 'Price Approval Needed',
    className: 'bg-[#FFEDD5] text-[#9A3412] border-[#FB923C]',
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  },
  'Order Received': {
    label: 'Order Received',
    className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  'Pending Approval': {
    label: 'Pending Approval',
    className: 'bg-[#FFF7ED] text-[#C2410C] border-[#FDBA74]',
    icon: <Hourglass className="h-3.5 w-3.5" />,
  },
  Confirmed: {
    label: 'Confirmed',
    className: 'bg-[#E9F4EE] text-[#157A45] border-[#CBE5D6]',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  Approved: {
    label: 'Approved',
    className: 'bg-[#E9F4EE] text-[#157A45] border-[#CBE5D6]',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  'Order Accepted': {
    label: 'Order Accepted',
    className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  'Preparing Order': {
    label: 'Preparing Order',
    className: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
    icon: <ChefHat className="h-3.5 w-3.5" />,
  },
  'Accepted by Delivery Partner': {
    label: 'Accepted by Delivery Partner',
    className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    icon: <Truck className="h-3.5 w-3.5" />,
  },
  'Cancellation Requested': {
    label: 'Cancellation Requested',
    className: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
    icon: <Hourglass className="h-3.5 w-3.5" />,
  },
  'Out for Delivery': {
    label: 'Out for Delivery',
    className: 'bg-[#E9F4EE] text-[#0F5C33] border-[#CBE5D6]',
    icon: <Truck className="h-3.5 w-3.5" />,
  },
  Delivered: {
    label: 'Delivered',
    className: 'bg-[#F5F3EB] text-[#132219] border-[#E6E1D3]',
    icon: <PackageCheck className="h-3.5 w-3.5" />,
  },
  Cancelled: {
    label: 'CANCELLED',
    className: 'bg-[#B42318] text-white border-[#B42318]',
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
};

export const OrdersDrawer: React.FC = () => {
  const {
    isOrdersOpen,
    setIsOrdersOpen,
    orders,
    reorderPastOrder,
    markOrderWhatsAppOpened,
    requestOrderCancellation,
    submitCustomerPriceDecision,
    refreshCustomerOrders,
    schedule,
    settings,
  } = useStore();
  const {
    firebaseUser,
    customerOrders,
    setIsAccountOpen,
    markOrderWaInFirestore,
    approveOrderPriceRevisionInFirestore,
    cancelOrderInFirestore,
    submitCancellationRequestInFirestore,
  } = useAuth();

  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReasonOption, setCancelReasonOption] = useState<string>('');
  const [cancelCustomReason, setCancelCustomReason] = useState('');
  const [cancelRemarks, setCancelRemarks] = useState('');
  const [cancelFormError, setCancelFormError] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);
  const [busyDecisionId, setBusyDecisionId] = useState<string | null>(null);

  // Strictly scope displayed orders to the authenticated customer's private Firestore orders.
  // Live approval statuses and revised prices are overlaid ONLY by matching order ID — never appending unseen orders.
  const displayOrders: OrderRecord[] = React.useMemo(() => {
    if (!firebaseUser) return [];
    const serverById = new Map(orders.map((o) => [o.id, o]));
    return customerOrders
      .map((cOrd) => {
        const live = serverById.get(cOrd.id);
        return live
          ? {
              ...cOrd,
              status: live.status,
              approvalStage: live.approvalStage,
              placedOutsideHours:
                live.placedOutsideHours ?? cOrd.placedOutsideHours,
              confirmationEligibleAt:
                live.confirmationEligibleAt ?? cOrd.confirmationEligibleAt,
              approvedAt: live.approvedAt ?? cOrd.approvedAt,
              confirmedAt: live.confirmedAt ?? cOrd.confirmedAt,
              priceRevision: live.priceRevision ?? cOrd.priceRevision,
              priceRevisionRequestedAt:
                live.priceRevisionRequestedAt ?? cOrd.priceRevisionRequestedAt,
              customerPriceApprovalStatus:
                live.customerPriceApprovalStatus ??
                cOrd.customerPriceApprovalStatus,
              customerPriceDecisionAt:
                live.customerPriceDecisionAt ?? cOrd.customerPriceDecisionAt,
              subtotal:
                typeof live.subtotal === 'number'
                  ? live.subtotal
                  : cOrd.subtotal,
              discount:
                typeof live.discount === 'number'
                  ? live.discount
                  : cOrd.discount,
              total: typeof live.total === 'number' ? live.total : cOrd.total,
              items:
                Array.isArray(live.items) && live.items.length > 0
                  ? live.items
                  : cOrd.items,
              cancellationRequestId:
                live.cancellationRequestId ?? cOrd.cancellationRequestId,
              cancellationRequestStatus:
                live.cancellationRequestStatus ?? cOrd.cancellationRequestStatus,
              cancellationRequested:
                live.cancellationRequested ?? cOrd.cancellationRequested,
              cancellationRequestedAt:
                live.cancellationRequestedAt ?? cOrd.cancellationRequestedAt,
              cancellationCustomerRemarks:
                live.cancellationCustomerRemarks ??
                cOrd.cancellationCustomerRemarks,
              cancellationAdminRemark:
                live.cancellationAdminRemark ?? cOrd.cancellationAdminRemark,
              cancellationDecidedAt:
                live.cancellationDecidedAt ?? cOrd.cancellationDecidedAt,
              cancellationDecidedBy:
                live.cancellationDecidedBy ?? cOrd.cancellationDecidedBy,
              cancellationNotificationHi:
                live.cancellationNotificationHi ??
                cOrd.cancellationNotificationHi,
              cancellationNotificationAt:
                live.cancellationNotificationAt ??
                cOrd.cancellationNotificationAt,
              previousOrderStatus:
                live.previousOrderStatus ?? cOrd.previousOrderStatus,
              previousApprovalStage:
                live.previousApprovalStage ?? cOrd.previousApprovalStage,
              cancelledAt: live.cancelledAt ?? cOrd.cancelledAt,
              cancelledBy: live.cancelledBy ?? cOrd.cancelledBy,
              cancellationReason:
                live.cancellationReason ?? cOrd.cancellationReason,
              whatsappOpenedAt: live.whatsappOpenedAt ?? cOrd.whatsappOpenedAt,
            }
          : cOrd;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [firebaseUser, customerOrders, orders]);

  useEffect(() => {
    if (!isOrdersOpen) {
      setCancelTargetId(null);
      setCancelReasonOption('');
      setCancelCustomReason('');
      setCancelRemarks('');
      setCancelFormError('');
      return;
    }
    if (firebaseUser && customerOrders.length > 0) {
      refreshCustomerOrders(customerOrders.map((o) => o.id));
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOrdersOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isOrdersOpen,
    setIsOrdersOpen,
    refreshCustomerOrders,
    firebaseUser,
    customerOrders,
  ]);

  if (!isOrdersOpen) return null;

  const resetCancelForm = () => {
    setCancelTargetId(null);
    setCancelReasonOption('');
    setCancelCustomReason('');
    setCancelRemarks('');
    setCancelFormError('');
  };

  const handleSubmitCancellationRequest = async (order: OrderRecord) => {
    const resolvedReason =
      cancelReasonOption === 'Other reason'
        ? cancelCustomReason.trim()
        : cancelReasonOption.trim();

    if (!resolvedReason) {
      setCancelFormError('Please select or enter a cancellation reason (required).');
      return;
    }
    if (order.status === 'Cancellation Requested' || order.cancellationRequestStatus === 'pending') {
      setCancelFormError(CANCELLATION_REQUEST_RECEIVED_HI);
      return;
    }

    setCancelFormError('');
    setIsSubmittingCancel(true);
    try {
      const requestId = `CR-${order.id.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now().toString(36)}`;
      const res = await requestOrderCancellation(order.id, resolvedReason, {
        customerRemarks: cancelRemarks.trim() || undefined,
        phone: order.customerPhone,
        ownerUid: firebaseUser?.uid,
        requestId,
      });
      if (res.ok) {
        if (firebaseUser) {
          submitCancellationRequestInFirestore(order, {
            requestId: res.request?.id || requestId,
            reason: resolvedReason,
            customerRemarks: cancelRemarks.trim() || undefined,
            requestedAtIso: res.request?.requestedAt || new Date().toISOString(),
          }).catch(() => {});
        }
        resetCancelForm();
      } else if (res.message) {
        setCancelFormError(res.message);
      }
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  const handlePriceDecision = async (
    order: OrderRecord,
    decision: 'approve' | 'reject'
  ) => {
    setBusyDecisionId(order.id);
    try {
      const res = await submitCustomerPriceDecision(
        order.id,
        order.customerPhone,
        decision,
        decision === 'reject'
          ? 'Customer rejected revised market prices'
          : undefined
      );
      if (res.ok && res.order && firebaseUser) {
        if (decision === 'approve') {
          const nextStatus =
            res.order.status === 'Awaiting Confirmation'
              ? 'Awaiting Confirmation'
              : 'Pending Approval';
          approveOrderPriceRevisionInFirestore(order.id, nextStatus).catch(
            () => {}
          );
        } else {
          cancelOrderInFirestore(
            order.id,
            'Customer rejected revised market prices',
            true
          ).catch(() => {});
        }
      }
    } finally {
      setBusyDecisionId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#132219]/45 backdrop-blur-xs animate-fade-in"
      onClick={() => setIsOrdersOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Your orders"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] h-dvh flex flex-col bg-[#FCFCFA] border-l border-[#E6E1D3] shadow-2xl animate-slide-left"
      >
        <div className="px-4 sm:px-5 pt-safe min-h-[60px] border-b border-[#E6E1D3] bg-white shrink-0 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[18px] font-bold text-[#132219]">
              Your orders
            </h2>
            <p className="text-[11px] text-[#526058] tabular-nums">
              IST: {schedule.nowFormattedIST} · WhatsApp:{' '}
              {settings.whatsappDisplayNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsOrdersOpen(false)}
            aria-label="Close orders"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-safe space-y-4">
          {!firebaseUser ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-4">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] text-[#157A45]">
                <ShieldCheck className="h-8 w-8" strokeWidth={1.8} />
              </span>
              <div className="space-y-1 max-w-xs">
                <h3 className="font-display text-[18px] font-bold text-[#132219]">
                  Sign in to view your orders
                </h3>
                <p className="text-[13px] text-[#526058] leading-relaxed">
                  Order history is strictly private to your Google account and
                  synced across browsers, phones, and the Android app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsOrdersOpen(false);
                  setIsAccountOpen(true);
                }}
                className="h-11 px-5 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : displayOrders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] text-[#157A45] mb-4">
                <PackageCheck className="h-8 w-8" strokeWidth={1.7} />
              </span>
              <h3 className="font-display text-[18px] font-bold text-[#132219]">
                No orders yet
              </h3>
              <p className="text-[14px] text-[#526058] mt-1 max-w-xs">
                Once you place an order, you can track its IST delivery slot,
                status updates, or cancel before dispatch here.
              </p>
            </div>
          ) : (
            displayOrders.map((order) => {
              const dateLabel = formatISTDateTime(order.createdAt);
              const meta =
                STATUS_META[order.status] ?? STATUS_META['Order Received'];
              const isExpanded = expandedOrderId === order.id;
              const areaText = order.areaMohalla || order.address.area;
              const isCancelPending =
                order.status === 'Cancellation Requested' ||
                order.cancellationRequestStatus === 'pending';
              const isCancelRejected =
                order.cancellationRequestStatus === 'rejected' &&
                order.status !== 'Cancelled' &&
                !isCancelPending;
              const isCancelApproved =
                order.status === 'Cancelled' &&
                order.cancellationRequestStatus === 'approved';
              const cancelAllowed =
                canCustomerCancelOrder(order.status) && !isCancelPending;
              const baseStatusForBar: OrderStatus =
                order.status === 'Cancellation Requested' &&
                order.previousOrderStatus
                  ? order.previousOrderStatus
                  : order.status;
              const normalizedStatusForBar: OrderStatus =
                baseStatusForBar === 'Approved'
                  ? 'Confirmed'
                  : baseStatusForBar === 'Awaiting Confirmation' ||
                      baseStatusForBar === 'Awaiting Price Approval'
                    ? 'Order Received'
                    : baseStatusForBar;
              const stepIdx = STATUS_SEQUENCE.indexOf(normalizedStatusForBar);
              const isLockedAfterDispatch =
                order.status === 'Out for Delivery' ||
                order.status === 'Delivered';
              const isBusyDecision = busyDecisionId === order.id;

              return (
                <div
                  key={order.id}
                  className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display text-[15px] font-bold text-[#132219] tabular-nums">
                        Order {order.id}
                      </div>
                      <div className="text-[11px] text-[#526058] mt-0.5 tabular-nums">
                        {dateLabel}
                      </div>
                      <div className="text-[12px] text-[#435249] mt-0.5 truncate">
                        {areaText}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold shrink-0 ${meta.className}`}
                    >
                      {meta.icon}
                      {meta.label}
                    </span>
                  </div>

                  {order.assignedPartnerName && order.status !== 'Cancelled' && (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-1 text-[11.5px] font-semibold text-[#1D4ED8]">
                      <Truck className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Delivery Partner: {order.assignedPartnerName}
                        {order.assignedPartnerId
                          ? ` (${order.assignedPartnerId})`
                          : ''}
                      </span>
                    </div>
                  )}

                  {order.status !== 'Cancelled' ? (
                    <div className="grid grid-cols-8 gap-1 pt-1">
                      {STATUS_SEQUENCE.map((st, idx) => {
                        const done = stepIdx >= idx;
                        return (
                          <div key={st} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                done
                                  ? (order.status === 'Awaiting Confirmation' ||
                                      order.status ===
                                        'Awaiting Price Approval' ||
                                      st === 'Pending Approval') &&
                                    stepIdx === idx
                                    ? 'bg-[#D97706]'
                                    : 'bg-[#157A45]'
                                  : 'bg-[#EFECE2]'
                              }`}
                            />
                            <div
                              className={`text-[8.5px] leading-tight truncate ${
                                idx === stepIdx
                                  ? 'font-bold text-[#132219]'
                                  : done
                                    ? 'font-medium text-[#157A45]'
                                    : 'text-[#8C9892]'
                              }`}
                            >
                              {st
                                .replace('Order ', '')
                                .replace('Pending Approval', 'Pending')
                                .replace('Accepted by Delivery Partner', 'Partner')
                                .replace('Out for Delivery', 'On Way')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2.5 text-[12px] text-[#912018] space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <XCircle className="h-3.5 w-3.5" />
                        CANCELLED
                        {order.cancelledBy === 'customer'
                          ? ' by customer'
                          : ' by store'}
                      </div>
                      {isCancelApproved && (
                        <div className="font-semibold text-[#912018] bg-white/70 rounded-lg px-2 py-1.5 border border-[#FECDCA]">
                          {order.cancellationNotificationHi || CANCELLATION_REQUEST_APPROVED_HI}
                        </div>
                      )}
                      {order.cancelledAt && (
                        <div className="text-[11px] tabular-nums">
                          {formatISTDateTime(order.cancelledAt)}
                        </div>
                      )}
                      {order.cancellationReason && (
                        <div className="text-[11.5px]">
                          <strong>Reason:</strong> {order.cancellationReason}
                        </div>
                      )}
                      {order.cancellationCustomerRemarks && (
                        <div className="text-[11.5px]">
                          <strong>Your Remarks:</strong> {order.cancellationCustomerRemarks}
                        </div>
                      )}
                      {order.cancellationAdminRemark && (
                        <div className="text-[11.5px] bg-white/70 rounded-lg px-2 py-1 border border-[#FECDCA]">
                          <strong>Admin Remark:</strong> {order.cancellationAdminRemark}
                        </div>
                      )}
                    </div>
                  )}

                  {isCancelPending && (
                    <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3 py-2.5 text-[12px] text-[#9F1239] space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <Hourglass className="h-3.5 w-3.5" />
                        Cancellation Request Pending Admin Approval
                      </div>
                      <div className="font-semibold leading-relaxed">
                        {CANCELLATION_REQUEST_RECEIVED_HI}
                      </div>
                      {order.cancellationRequestedAt && (
                        <div className="text-[11px] tabular-nums text-[#BE123C]">
                          Requested: {formatISTDateTime(order.cancellationRequestedAt)}
                        </div>
                      )}
                      {order.cancellationReason && (
                        <div className="text-[11.5px]">
                          <strong>Reason:</strong> {order.cancellationReason}
                        </div>
                      )}
                      {order.cancellationCustomerRemarks && (
                        <div className="text-[11.5px]">
                          <strong>Your Remarks:</strong> {order.cancellationCustomerRemarks}
                        </div>
                      )}
                      {order.previousOrderStatus && (
                        <div className="text-[11px] text-[#BE123C]">
                          Order is not cancelled yet (previous status: {order.previousOrderStatus}).
                        </div>
                      )}
                    </div>
                  )}

                  {isCancelRejected && (
                    <div className="rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] px-3 py-2.5 text-[12px] text-[#8A560E] space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Cancellation Request Not Approved — Order Active
                      </div>
                      <div className="font-semibold leading-relaxed">
                        {order.cancellationNotificationHi || CANCELLATION_REQUEST_REJECTED_HI}
                      </div>
                      {order.cancellationDecidedAt && (
                        <div className="text-[11px] tabular-nums">
                          Updated: {formatISTDateTime(order.cancellationDecidedAt)}
                        </div>
                      )}
                      {order.cancellationReason && (
                        <div className="text-[11.5px]">
                          <strong>Your Reason:</strong> {order.cancellationReason}
                        </div>
                      )}
                      {order.cancellationAdminRemark && (
                        <div className="text-[11.5px] bg-white/80 rounded-lg px-2 py-1 border border-[#F2DFB6]">
                          <strong>Admin Explanation:</strong> {order.cancellationAdminRemark}
                        </div>
                      )}
                      <div className="text-[11px] pt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>
                          <strong>Active Status:</strong> {order.status}
                        </span>
                        <span>
                          <strong>Payment:</strong> {formatPaymentLabel(order.paymentMethod)}
                        </span>
                        <span>
                          <strong>Delivery:</strong> {order.estimatedDeliveryText || 'Scheduled'}
                        </span>
                      </div>
                    </div>
                  )}

                  {order.status === 'Awaiting Confirmation' && (
                    <div className="rounded-xl bg-[#FEF3C7] border border-[#FCD34D] px-3 py-2.5 text-[12px] text-[#78350F] space-y-1">
                      <div className="font-semibold leading-relaxed">
                        {AFTER_HOURS_CONFIRMATION_NOTICE_HI}
                      </div>
                      {order.confirmationEligibleAt && (
                        <div className="text-[11px] text-[#92400E] tabular-nums">
                          Confirmation opens:{' '}
                          {formatISTDateTime(order.confirmationEligibleAt)}
                        </div>
                      )}
                    </div>
                  )}

                  {order.status === 'Awaiting Price Approval' &&
                    order.priceRevision && (
                      <div className="rounded-xl bg-[#FFEDD5] border border-[#FB923C] p-3 space-y-2.5 text-[12px] text-[#7C2D12]">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#C2410C]" />
                          <div>
                            <div className="font-bold">
                              Updated Market Price — Please Approve
                            </div>
                            <p className="text-[11.5px] leading-snug mt-0.5">
                              Some items changed in today&apos;s market price or
                              stock. Your order will{' '}
                              <strong>not be confirmed</strong> without your
                              approval.
                            </p>
                          </div>
                        </div>

                        <div className="rounded-lg bg-white border border-[#FED7AA] divide-y divide-[#FFEDD5] text-[11.5px] tabular-nums">
                          {order.priceRevision.items
                            .filter((r) => r.priceChanged || !r.available)
                            .map((row, i) => (
                              <div
                                key={`${row.productId}-${i}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#132219] truncate">
                                    {row.name} ({row.variantLabel})
                                  </div>
                                  {!row.available && row.unavailableReason && (
                                    <div className="text-[10.5px] text-[#B42318]">
                                      {row.unavailableReason}
                                    </div>
                                  )}
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="text-[#738079] line-through mr-1.5">
                                    {formatRupees(row.originalLineTotal)}
                                  </span>
                                  <span className="font-bold text-[#132219]">
                                    {row.available
                                      ? formatRupees(row.revisedLineTotal)
                                      : 'Removed'}
                                  </span>
                                </div>
                              </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-between font-bold text-[12.5px] tabular-nums pt-0.5">
                          <span className="text-[#7C2D12]">
                            Old: {formatRupees(order.priceRevision.originalTotal)}
                          </span>
                          <span className="text-[#157A45] text-[13.5px]">
                            Revised:{' '}
                            {formatRupees(order.priceRevision.revisedTotal)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusyDecision}
                            onClick={() => handlePriceDecision(order, 'approve')}
                            className="h-10 rounded-xl bg-[#157A45] text-white text-[12.5px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {isBusyDecision
                              ? 'Saving decision…'
                              : `Approve Revised Total (${formatRupees(order.priceRevision.revisedTotal)})`}
                          </button>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={isBusyDecision}
                              onClick={() => reorderPastOrder(order)}
                              className="h-9 rounded-xl bg-white border border-[#FDBA74] text-[#9A3412] text-[12px] font-semibold hover:bg-[#FFF7ED] cursor-pointer flex items-center justify-center gap-1"
                            >
                              <ShoppingCart className="h-3.5 w-3.5" />
                              Edit in Cart
                            </button>
                            <button
                              type="button"
                              disabled={isBusyDecision}
                              onClick={() => handlePriceDecision(order, 'reject')}
                              className="h-9 rounded-xl bg-[#B42318] text-white text-[12px] font-semibold hover:bg-[#912018] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-1"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject &amp; Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                  {order.status === 'Pending Approval' && (
                    <div className="rounded-xl bg-[#FFF7ED] border border-[#FED7AA] px-3 py-2 text-[11.5px] text-[#9A3412]">
                      Your order is under manual store review. You will see it
                      update immediately once confirmed or cancelled.
                    </div>
                  )}

                  {(order.confirmedAt || order.approvedAt) &&
                    order.status !== 'Cancelled' && (
                      <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] px-3 py-2 text-[11.5px] text-[#0F5C33] tabular-nums">
                        Confirmed by store on{' '}
                        {formatISTDateTime(
                          order.confirmedAt ?? order.approvedAt!
                        )}
                      </div>
                    )}

                  <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] px-3 py-2 text-[12px] space-y-0.5">
                    <div className="flex items-center gap-1.5 font-semibold text-[#132219]">
                      <CalendarClock className="h-3.5 w-3.5 text-[#157A45] shrink-0" />
                      <span>
                        Delivery: {order.estimatedDeliveryText || 'Scheduled'}
                      </span>
                    </div>
                    {order.deliverySlot?.kind === 'express' &&
                      order.status !== 'Delivered' &&
                      order.status !== 'Cancelled' && (
                        <div className="text-[11px] text-[#157A45] pl-5">
                          {DELIVERY_TIMING_NOTICE_HI}
                        </div>
                      )}
                  </div>

                  {order.status === 'Order Received' && (
                    <div className="text-[11px] text-[#526058] bg-[#FFF8EB] border border-[#F2DFB6] rounded-xl px-3 py-2">
                      {order.whatsappOpenedAt
                        ? `WhatsApp opened at ${formatISTDateTime(order.whatsappOpenedAt)} — waiting for store review.`
                        : 'WhatsApp not sent yet. Send the message below so the store can confirm your order.'}
                    </div>
                  )}

                  {isLockedAfterDispatch && (
                    <div className="flex items-start gap-2 rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] px-3 py-2 text-[12px] text-[#8A560E]">
                      <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          {CANCELLATION_LOCK_NOTICE_EN}
                        </div>
                        <div className="text-[11px]">
                          {CANCELLATION_LOCK_NOTICE_HI}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                    {order.items.slice(0, 4).map((item, i) => (
                      <div
                        key={`${item.productId}-${item.variantLabel}-${i}`}
                        className="shrink-0 flex flex-col items-center w-14"
                      >
                        <FreshImage
                          image={item.image}
                          className="h-12 w-12 rounded-xl border border-[#EFECE2]"
                        />
                        <span className="text-[10px] text-[#526058] truncate w-full text-center mt-1 tabular-nums">
                          {item.quantity}× {item.name.split(' ')[0]}
                        </span>
                      </div>
                    ))}
                    {order.items.length > 4 && (
                      <span className="text-[12px] font-semibold text-[#526058] px-2 tabular-nums">
                        +{order.items.length - 4} more
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[12px] text-[#526058] tabular-nums">
                    <span>
                      Weight:{' '}
                      <strong className="text-[#132219]">
                        {formatWeightKg(order.totalWeightKg)}
                      </strong>{' '}
                      · Delivery:{' '}
                      <strong className="text-[#132219]">
                        {order.deliveryFee === 0
                          ? 'Free'
                          : formatRupees(order.deliveryFee)}
                      </strong>
                    </span>
                    <span className="font-display text-[15px] font-bold text-[#132219]">
                      {formatRupees(order.total)}
                    </span>
                  </div>

                  {cancelAllowed && cancelTargetId === order.id && (
                    <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] p-3.5 space-y-2.5">
                      <div>
                        <div className="text-[12.5px] font-bold text-[#B42318]">
                          Cancellation Request — Order {order.id}
                        </div>
                        <p className="text-[11px] text-[#912018] mt-0.5">
                          Your order will not be cancelled automatically. Admin will review and approve or reject your request.
                        </p>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`cancel-reason-${order.id}`}
                          className="block text-[11.5px] font-semibold text-[#132219]"
                        >
                          Cancellation reason <span className="text-[#B42318]">*</span>
                        </label>
                        <select
                          id={`cancel-reason-${order.id}`}
                          value={cancelReasonOption}
                          onChange={(e) => {
                            setCancelReasonOption(e.target.value);
                            setCancelFormError('');
                          }}
                          className="w-full h-9 rounded-lg border border-[#FECDCA] bg-white px-2.5 text-[12px] text-[#132219] focus:outline-none focus:border-[#B42318]"
                        >
                          <option value="">Select a reason…</option>
                          {CANCELLATION_REASON_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      {cancelReasonOption === 'Other reason' && (
                        <input
                          type="text"
                          value={cancelCustomReason}
                          maxLength={300}
                          onChange={(e) => {
                            setCancelCustomReason(e.target.value);
                            setCancelFormError('');
                          }}
                          placeholder="Please specify your cancellation reason *"
                          className="w-full h-9 rounded-lg border border-[#FECDCA] bg-white px-3 text-[12px] text-[#132219] focus:outline-none focus:border-[#B42318]"
                        />
                      )}

                      <div className="space-y-1">
                        <label
                          htmlFor={`cancel-remarks-${order.id}`}
                          className="block text-[11.5px] font-semibold text-[#132219]"
                        >
                          Additional customer remarks (optional)
                        </label>
                        <textarea
                          id={`cancel-remarks-${order.id}`}
                          rows={2}
                          maxLength={500}
                          value={cancelRemarks}
                          onChange={(e) => setCancelRemarks(e.target.value)}
                          placeholder="Add any extra details for Admin review…"
                          className="w-full rounded-lg border border-[#FECDCA] bg-white px-3 py-2 text-[12px] text-[#132219] focus:outline-none focus:border-[#B42318] resize-none"
                        />
                      </div>

                      {cancelFormError && (
                        <div className="text-[11.5px] font-semibold text-[#B42318] bg-white border border-[#FECDCA] rounded-lg px-2.5 py-1.5">
                          {cancelFormError}
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isSubmittingCancel}
                          onClick={() => handleSubmitCancellationRequest(order)}
                          className="flex-1 h-9 rounded-lg bg-[#B42318] text-white text-[12px] font-semibold hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                        >
                          {isSubmittingCancel
                            ? 'Submitting…'
                            : 'Submit Cancellation Request'}
                        </button>
                        <button
                          type="button"
                          disabled={isSubmittingCancel}
                          onClick={resetCancelForm}
                          className="h-9 px-3 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] cursor-pointer"
                        >
                          Keep order
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#EFECE2]">
                    {(order.status === 'Order Received' ||
                      order.status === 'Awaiting Confirmation') &&
                      order.whatsappUrl &&
                      order.whatsappUrl.startsWith('https://wa.me/') && (
                        <a
                          href={order.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            markOrderWhatsAppOpened(order.id);
                            if (firebaseUser) {
                              markOrderWaInFirestore(order.id);
                            }
                          }}
                          className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] transition-colors"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {order.whatsappOpenedAt ? 'Resend WA' : 'Send on WA'}
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                      )}

                    {cancelAllowed &&
                      order.status !== 'Awaiting Price Approval' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (cancelTargetId === order.id) {
                              resetCancelForm();
                            } else {
                              setCancelTargetId(order.id);
                              setCancelReasonOption('');
                              setCancelCustomReason('');
                              setCancelRemarks('');
                              setCancelFormError('');
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[12px] font-semibold hover:bg-[#FDE2E0] transition-colors cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Cancel Order
                        </button>
                      )}

                    {isCancelPending && (
                      <button
                        type="button"
                        disabled
                        title={CANCELLATION_REQUEST_RECEIVED_HI}
                        className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C] text-[12px] font-semibold cursor-not-allowed"
                      >
                        <Hourglass className="h-3.5 w-3.5" />
                        Request Pending
                      </button>
                    )}

                    {isLockedAfterDispatch && (
                      <button
                        type="button"
                        disabled
                        title={CANCELLATION_LOCK_NOTICE_EN}
                        className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[#9AA59F] text-[12px] font-semibold cursor-not-allowed"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Cancel locked
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => reorderPastOrder(order)}
                      className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#E9F4EE] text-[#157A45] text-[12px] font-semibold hover:bg-[#157A45] hover:text-white transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.2} />
                      Reorder
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOrderId(isExpanded ? null : order.id)
                      }
                      className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl bg-[#F5F3EB] text-[#435249] text-[12px] font-semibold hover:text-[#132219] cursor-pointer"
                    >
                      Details
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 space-y-2.5 text-[12px]">
                      <div className="space-y-1 text-[#435249]">
                        <div className="font-semibold text-[#132219]">
                          {order.customerName} ·{' '}
                          <span className="tabular-nums">
                            {order.customerPhone}
                          </span>
                        </div>
                        <div>
                          {order.address.street} ({areaText})
                        </div>
                        {order.deliveryInstructions && (
                          <div className="text-[#526058]">
                            Note: {order.deliveryInstructions}
                          </div>
                        )}
                        <div className="text-[#526058]">
                          Payment: {formatPaymentLabel(order.paymentMethod)}
                        </div>
                      </div>

                      <div className="border-t border-[#E6E1D3] pt-2 space-y-1 tabular-nums">
                        {order.items.map((item, idx) => (
                          <div
                            key={`${item.productId}-row-${idx}`}
                            className="flex justify-between gap-2"
                          >
                            <span className="text-[#2C3A32] truncate">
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
                        {order.deliveryBreakdown?.explanation && (
                          <div className="text-[11px] text-[#526058] pt-1">
                            Delivery rule: {order.deliveryBreakdown.explanation}
                          </div>
                        )}
                      </div>

                      {!isLockedAfterDispatch && (
                        <div className="border-t border-[#E6E1D3] pt-2 text-[11px] text-[#526058]">
                          {CANCELLATION_LOCK_NOTICE_HI}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
