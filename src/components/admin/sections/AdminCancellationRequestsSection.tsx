import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  Hourglass,
  MessageSquareText,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';
import { formatPaymentLabel } from '../../../services/whatsappOrder';
import { CancellationRequestRecord, CancellationRequestStatus } from '../../../types/store';

type CancellationTab = 'pending' | 'approved' | 'rejected';

interface AdminCancellationRequestsSectionProps {
  adminId: string;
}

export const AdminCancellationRequestsSection: React.FC<
  AdminCancellationRequestsSectionProps
> = ({ adminId }) => {
  const {
    cancellationRequests,
    orders,
    refreshAdminCancellationRequests,
    approveCancellationRequest,
    rejectCancellationRequest,
  } = useStore();

  const [activeTab, setActiveTab] = useState<CancellationTab>('pending');
  const [query, setQuery] = useState('');
  const [remarksById, setRemarksById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    refreshAdminCancellationRequests({ silent: true });
  }, [refreshAdminCancellationRequests]);

  const orderMap = useMemo(
    () => new Map(orders.map((o) => [o.id, o])),
    [orders]
  );

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of cancellationRequests) {
      if (r.status === 'approved') approved += 1;
      else if (r.status === 'rejected') rejected += 1;
      else pending += 1;
    }
    return { pending, approved, rejected, total: cancellationRequests.length };
  }, [cancellationRequests]);

  const filteredRequests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cancellationRequests
      .filter((r) => r.status === activeTab)
      .filter((r) => {
        if (!q) return true;
        return (
          r.orderId.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          r.customerPhone.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          (r.requestedByPartnerId ?? '').toLowerCase().includes(q) ||
          (r.requestedByPartnerName ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
  }, [cancellationRequests, activeTab, query]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshAdminCancellationRequests();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleDecision = async (
    req: CancellationRequestRecord,
    decision: 'approved' | 'rejected'
  ) => {
    setBusyId(req.id);
    const remark = (remarksById[req.id] ?? '').trim();
    try {
      const res =
        decision === 'approved'
          ? await approveCancellationRequest(req.id, remark, adminId)
          : await rejectCancellationRequest(req.id, remark, adminId);
      if (res.ok) {
        setRemarksById((prev) => {
          const next = { ...prev };
          delete next[req.id];
          return next;
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const tabs: {
    id: CancellationTab;
    label: string;
    count: number;
    badgeClass: string;
    activeClass: string;
  }[] = [
    {
      id: 'pending',
      label: 'New Cancellation Requests',
      count: counts.pending,
      badgeClass: 'bg-[#FFF1F2] text-[#BE123C]',
      activeClass: 'bg-[#BE123C] text-white border-[#BE123C]',
    },
    {
      id: 'approved',
      label: 'Approved Cancellations',
      count: counts.approved,
      badgeClass: 'bg-[#FEF3F2] text-[#B42318]',
      activeClass: 'bg-[#B42318] text-white border-[#B42318]',
    },
    {
      id: 'rejected',
      label: 'Rejected Cancellations',
      count: counts.rejected,
      badgeClass: 'bg-[#E9F4EE] text-[#157A45]',
      activeClass: 'bg-[#157A45] text-white border-[#157A45]',
    },
  ];

  const getStatusBadge = (status: CancellationRequestStatus) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] px-2.5 py-1 text-[11px] font-bold text-[#B42318]">
          <XCircle className="h-3.5 w-3.5" />
          Approved · Cancelled
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg bg-[#E9F4EE] border border-[#CBE5D6] px-2.5 py-1 text-[11px] font-bold text-[#157A45]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Rejected · Order Active
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] px-2.5 py-1 text-[11px] font-bold text-[#BE123C]">
        <Hourglass className="h-3.5 w-3.5" />
        Pending Review
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Ban className="h-5 w-5 text-[#BE123C]" />
            <h2 className="font-display text-[19px] font-bold text-[#132219]">
              CANCELLATION REQUESTS
            </h2>
          </div>
          <p className="text-[13px] text-[#526058]">
            Review customer cancellation requests before cancelling any order.
            All requests, customer remarks, Admin remarks, and decision timestamps
            are stored permanently and never deleted.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[13px] font-semibold text-[#132219] hover:bg-[#EAE6D8] transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
          />
          {isRefreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {/* 3 Tabs + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 h-10 px-3.5 rounded-xl border text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? tab.activeClass
                    : 'bg-white border-[#E6E1D3] text-[#435249] hover:bg-[#F5F3EB]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : tab.badgeClass
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Order ID or Customer Name…"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-white border border-[#E6E1D3] text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45]"
          />
        </div>
      </div>

      {/* Request Cards */}
      {filteredRequests.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-12 text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#F5F3EB] text-[#157A45] flex items-center justify-center">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h3 className="font-display text-[16px] font-bold text-[#132219]">
            {query.trim()
              ? 'No matching cancellation requests'
              : activeTab === 'pending'
                ? 'No new cancellation requests'
                : activeTab === 'approved'
                  ? 'No approved cancellations yet'
                  : 'No rejected cancellations yet'}
          </h3>
          <p className="text-[13px] text-[#526058] max-w-md mx-auto">
            {query.trim()
              ? 'Try searching with a different Order ID or customer name.'
              : activeTab === 'pending'
                ? 'When a customer clicks Cancel Order and submits a reason, it will appear here for manual approval or rejection.'
                : 'Completed cancellation decisions remain archived here permanently with remarks and IST timestamps.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const liveOrder = orderMap.get(req.orderId);
            const currentOrderStatus =
              liveOrder?.status ?? req.currentOrderStatus;
            const isBusy = busyId === req.id;
            const remarkValue = remarksById[req.id] ?? '';
            const isLockedForApprove =
              currentOrderStatus === 'Out for Delivery' ||
              currentOrderStatus === 'Delivered';

            return (
              <div
                key={req.id}
                className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4"
              >
                {/* Top Row */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#EFECE2]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[17px] font-bold text-[#132219] tabular-nums">
                        Order {req.orderId}
                      </span>
                      <span className="text-[11px] font-mono text-[#738079] bg-[#F5F3EB] px-2 py-0.5 rounded-md">
                        {req.id}
                      </span>
                      {getStatusBadge(req.status)}
                      {req.requestedByRole === 'delivery_partner' && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 text-[11px] font-bold text-[#1D4ED8]">
                          Delivery Partner: {req.requestedByPartnerName || req.requestedByPartnerId || 'Partner'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#435249]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#132219]">
                        <User className="h-3.5 w-3.5 text-[#157A45]" />
                        {req.customerName}
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-[#157A45]" />
                        {req.customerPhone}
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums text-[#526058]">
                        <Clock className="h-3.5 w-3.5" />
                        Requested: {formatISTDateTime(req.requestedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
                      Order Amount
                    </div>
                    <div className="font-display text-[20px] font-bold text-[#132219]">
                      {formatRupees(req.orderAmount)}
                    </div>
                    <div className="text-[11px] text-[#526058]">
                      {formatPaymentLabel(req.paymentMethod || 'cod')}
                      {req.estimatedDeliveryText
                        ? ` · ${req.estimatedDeliveryText}`
                        : ''}
                    </div>
                  </div>
                </div>

                {/* Status Context & Customer Reason */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] p-3.5 space-y-1.5 text-[12.5px]">
                    <div className="font-bold text-[#9F1239] flex items-center gap-1.5">
                      <MessageSquareText className="h-4 w-4" />
                      {req.requestedByRole === 'delivery_partner'
                        ? 'Delivery Partner Cancellation Details'
                        : 'Customer Cancellation Details'}
                    </div>
                    <div className="text-[#132219]">
                      <span className="font-semibold text-[#9F1239]">
                        Reason:{' '}
                      </span>
                      {req.reason}
                    </div>
                    <div className="text-[#435249]">
                      <span className="font-semibold text-[#9F1239]">
                        {req.requestedByRole === 'delivery_partner'
                          ? 'Partner Remarks: '
                          : 'Customer Remarks: '}
                      </span>
                      {req.customerRemarks?.trim()
                        ? req.customerRemarks
                        : 'No additional remarks provided'}
                    </div>
                    <div className="text-[11.5px] text-[#BE123C] pt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>
                        <strong>Current Order Status:</strong>{' '}
                        {currentOrderStatus}
                      </span>
                      <span>
                        <strong>Previous Active Status:</strong>{' '}
                        {req.previousOrderStatus}
                      </span>
                    </div>
                  </div>

                  {/* Ordered Products Snapshot */}
                  <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 space-y-2 text-[12px]">
                    <div className="font-bold text-[#132219]">
                      Ordered Products ({req.items.length})
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-[#E6E1D3] tabular-nums pr-1">
                      {req.items.map((item, idx) => (
                        <div
                          key={`${req.id}-${item.productId}-${idx}`}
                          className="flex items-center justify-between gap-2 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[#132219]">
                              {item.name}
                            </span>
                            {item.hindiName ? (
                              <span className="text-[#526058]">
                                {' '}
                                ({item.hindiName})
                              </span>
                            ) : null}
                            <div className="text-[11px] text-[#526058]">
                              {item.variantLabel} × {item.quantity} @{' '}
                              {formatRupees(item.unitPrice)}
                            </div>
                          </div>
                          <span className="font-bold text-[#132219] shrink-0">
                            {formatRupees(item.lineTotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Admin Decision Controls (Pending) OR Permanent Audit Record (Approved/Rejected) */}
                {req.status === 'pending' ? (
                  <div className="rounded-xl bg-[#FCFCFA] border border-[#E6E1D3] p-4 space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor={`admin-remark-${req.id}`}
                        className="block text-[12.5px] font-bold text-[#132219]"
                      >
                        Admin Remark
                      </label>
                      <textarea
                        id={`admin-remark-${req.id}`}
                        rows={2}
                        maxLength={500}
                        value={remarkValue}
                        onChange={(e) =>
                          setRemarksById((prev) => ({
                            ...prev,
                            [req.id]: e.target.value,
                          }))
                        }
                        placeholder="Enter an explanation for the customer before approving or rejecting…"
                        className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3 py-2 text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45] resize-none"
                      />
                    </div>

                    {isLockedForApprove && (
                      <div className="rounded-lg bg-[#FFF8EB] border border-[#F2DFB6] px-3 py-2 text-[12px] text-[#8A560E]">
                        This order is currently{' '}
                        <strong>{currentOrderStatus}</strong> and can no longer
                        be cancelled. You may reject the request with an
                        explanation.
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={isBusy || isLockedForApprove}
                        onClick={() => handleDecision(req, 'approved')}
                        className="flex-1 min-w-[200px] h-11 px-4 rounded-xl bg-[#B42318] text-white text-[13px] font-bold hover:bg-[#912018] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
                      >
                        <XCircle className="h-4 w-4" />
                        {isBusy ? 'Processing…' : 'APPROVE CANCELLATION'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(req, 'rejected')}
                        className="flex-1 min-w-[200px] h-11 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-bold hover:bg-[#0F5C33] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {isBusy ? 'Processing…' : 'REJECT CANCELLATION'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`rounded-xl border p-3.5 text-[12.5px] space-y-1 ${
                      req.status === 'approved'
                        ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#912018]'
                        : 'bg-[#E9F4EE] border-[#CBE5D6] text-[#0F5C33]'
                    }`}
                  >
                    <div className="font-bold flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {req.status === 'approved'
                          ? 'Cancellation Approved — Permanent Record'
                          : `Cancellation Rejected — Order Restored to ${req.currentOrderStatus}`}
                      </span>
                      {req.decidedAt && (
                        <span className="text-[11px] font-semibold tabular-nums">
                          {formatISTDateTime(req.decidedAt)}
                          {req.decidedBy ? ` · By ${req.decidedBy}` : ''}
                        </span>
                      )}
                    </div>
                    <div>
                      <strong>Admin Remark:</strong>{' '}
                      {req.adminRemark?.trim()
                        ? req.adminRemark
                        : 'No remark entered'}
                    </div>
                    {req.customerNotificationHi && (
                      <div className="text-[11.5px] opacity-90 pt-0.5">
                        <strong>Customer Notification:</strong>{' '}
                        {req.customerNotificationHi}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
