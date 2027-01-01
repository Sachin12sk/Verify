import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  Clock,
  Loader2,
  Phone,
  Search,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { mirrorOrderAssignmentToFirestore } from '../../services/customerProfileService';
import { deliveryPartnerApi } from '../../services/deliveryPartnerApi';
import { formatISTDateTime } from '../../services/deliverySchedule';
import { formatRupees } from '../../services/pricingEngine';
import { DeliveryPartnerPublic } from '../../types/deliveryPartner';
import { OrderRecord } from '../../types/store';

export interface AssignableOrderSummary {
  id: string;
  ownerUid?: string;
  customerName: string;
  areaText?: string;
  total: number;
  status: string;
  approvalStage?: string;
  assignedPartnerId?: string;
  assignedPartnerName?: string;
  assignedAt?: string;
}

interface AssignPartnerModalProps {
  open: boolean;
  order: AssignableOrderSummary | null;
  partners: DeliveryPartnerPublic[];
  adminToken: string;
  loadingPartners?: boolean;
  onClose: () => void;
  onAssigned: (result: {
    orderId: string;
    partner: DeliveryPartnerPublic | null;
    assignedAt?: string;
    updatedOrder?: OrderRecord;
  }) => Promise<void> | void;
}

function getAvailabilityMeta(partner: DeliveryPartnerPublic): {
  label: string;
  className: string;
} {
  if (partner.isActive === false) {
    return {
      label: 'Inactive',
      className: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
    };
  }
  if (partner.dutyStatus === 'on_duty') {
    return {
      label: 'Available',
      className: 'bg-[#E9F4EE] text-[#0F5C33] border-[#B6DCC6]',
    };
  }
  return {
    label: 'Off Duty',
    className: 'bg-[#FEF3E6] text-[#B45309] border-[#F7D7AD]',
  };
}

export const AssignPartnerModal: React.FC<AssignPartnerModalProps> = ({
  open,
  order,
  partners,
  adminToken,
  loadingPartners = false,
  onClose,
  onAssigned,
}) => {
  const [search, setSearch] = useState('');
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [unassigning, setUnassigning] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !order) return;
    setSearch('');
    setSelectedPartnerId(order.assignedPartnerId || '');
    setError('');
  }, [open, order]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !unassigning) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitting, unassigning]);

  const sortedAndFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = partners.filter((p) => {
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.partnerId.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        (p.area || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      // Active + On Duty first, then Active + Off Duty, then Inactive
      const score = (p: DeliveryPartnerPublic) =>
        p.isActive === false ? 2 : p.dutyStatus === 'on_duty' ? 0 : 1;
      const diff = score(a) - score(b);
      if (diff !== 0) return diff;
      const countDiff =
        (a.activeAssignedOrdersCount ?? 0) - (b.activeAssignedOrdersCount ?? 0);
      if (countDiff !== 0) return countDiff;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [partners, search]);

  if (!open || !order) return null;

  const selectedPartner =
    partners.find((p) => p.partnerId === selectedPartnerId) || null;
  const isSamePartner =
    Boolean(order.assignedPartnerId) &&
    selectedPartnerId === order.assignedPartnerId;
  const canConfirm =
    Boolean(selectedPartner) &&
    selectedPartner?.isActive !== false &&
    !submitting &&
    !unassigning;

  const handleConfirm = async () => {
    if (!selectedPartner || selectedPartner.isActive === false) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await deliveryPartnerApi.adminAssignOrderPartner(
        adminToken,
        order.id,
        selectedPartner.partnerId
      );
      const assignedAt =
        typeof res.order?.assignedAt === 'string'
          ? res.order.assignedAt
          : res.serverTimeIso || new Date().toISOString();
      // Best-effort sync to the existing Firestore /customers/{uid}/orders/{orderId} document
      if (order.ownerUid) {
        void mirrorOrderAssignmentToFirestore(
          {
            id: order.id,
            ownerUid: order.ownerUid,
            status: order.status as OrderRecord['status'],
            approvalStage: order.approvalStage as OrderRecord['approvalStage'],
            assignedAt,
          },
          {
            partnerId: selectedPartner.partnerId,
            fullName: selectedPartner.fullName,
            phone: selectedPartner.phone,
            vehicleInfo: selectedPartner.vehicleInfo,
            area: selectedPartner.area,
            dutyStatus: selectedPartner.dutyStatus,
          }
        );
      }
      await onAssigned({
        orderId: order.id,
        partner: selectedPartner,
        assignedAt,
        updatedOrder: res.order as unknown as OrderRecord | undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to assign delivery partner.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnassign = async () => {
    if (!order.assignedPartnerId) return;
    setUnassigning(true);
    setError('');
    try {
      const res = await deliveryPartnerApi.adminAssignOrderPartner(
        adminToken,
        order.id,
        null
      );
      if (order.ownerUid) {
        void mirrorOrderAssignmentToFirestore(
          {
            id: order.id,
            ownerUid: order.ownerUid,
            status: order.status as OrderRecord['status'],
            approvalStage: order.approvalStage as OrderRecord['approvalStage'],
          },
          null
        );
      }
      await onAssigned({
        orderId: order.id,
        partner: null,
        updatedOrder: res.order as unknown as OrderRecord | undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to unassign delivery partner.'
      );
    } finally {
      setUnassigning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0F1E15]/55 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-partner-modal-title"
      onClick={() => {
        if (!submitting && !unassigning) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#EFECE2] flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-[#E9F4EE] text-[#157A45] flex items-center justify-center shrink-0">
                <Bike className="h-4 w-4" />
              </div>
              <h3
                id="assign-partner-modal-title"
                className="font-display text-[17px] font-bold text-[#132219] truncate"
              >
                {order.assignedPartnerId
                  ? 'Reassign Delivery Partner'
                  : 'Assign Delivery Partner'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#526058]">
              <span className="font-bold text-[#132219] tabular-nums">
                {order.id}
              </span>
              <span>·</span>
              <span className="truncate">{order.customerName}</span>
              <span>·</span>
              <span className="font-semibold text-[#157A45] tabular-nums">
                {formatRupees(order.total)}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#F4F1E8] text-[#435249] text-[11px] font-semibold">
                {order.status}
              </span>
            </div>
            {order.assignedPartnerId && (
              <div className="text-[11.5px] text-[#1D4ED8] flex flex-wrap items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Currently assigned:{' '}
                  <strong>
                    {order.assignedPartnerName || order.assignedPartnerId} (
                    {order.assignedPartnerId})
                  </strong>
                </span>
                {order.assignedAt && (
                  <span className="text-[#526058] tabular-nums">
                    · {formatISTDateTime(order.assignedAt)}
                  </span>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || unassigning}
            aria-label="Close Assign Partner dialog"
            className="h-8 w-8 rounded-lg border border-[#E6E1D3] bg-white text-[#526058] hover:text-[#132219] hover:bg-[#F6F4EE] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search */}
        <div className="px-5 py-3 bg-[#F6F4EE]/70 border-b border-[#EFECE2]">
          <div className="relative">
            <Search className="h-4 w-4 text-[#66736C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search partner by name, Partner ID, mobile, or area..."
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] text-[#132219] placeholder:text-[#8A948E] focus:border-[#157A45] focus:outline-none"
            />
          </div>
        </div>

        {/* Partner List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
          {loadingPartners ? (
            <div className="py-10 text-center text-[13px] text-[#526058] flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[#157A45]" />
              Loading registered delivery partners...
            </div>
          ) : sortedAndFiltered.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <Bike className="h-7 w-7 text-[#9CA6A0] mx-auto" />
              <div className="text-[13.5px] font-semibold text-[#132219]">
                No delivery partners found
              </div>
              <p className="text-[12px] text-[#66736C]">
                {partners.length === 0
                  ? 'Create a delivery partner account in Delivery Partner Management first.'
                  : 'Try a different search query.'}
              </p>
            </div>
          ) : (
            sortedAndFiltered.map((partner) => {
              const isSelected = selectedPartnerId === partner.partnerId;
              const isCurrent = order.assignedPartnerId === partner.partnerId;
              const isInactive = partner.isActive === false;
              const availability = getAvailabilityMeta(partner);
              const assignedCount = partner.activeAssignedOrdersCount ?? 0;

              return (
                <button
                  key={partner.partnerId}
                  type="button"
                  disabled={isInactive}
                  onClick={() => {
                    if (!isInactive) setSelectedPartnerId(partner.partnerId);
                  }}
                  className={`w-full text-left rounded-xl border p-3.5 transition-all flex items-start justify-between gap-3 ${
                    isInactive
                      ? 'bg-[#FAF9F5] border-[#E6E1D3] opacity-60 cursor-not-allowed'
                      : isSelected
                        ? 'bg-[#F0F9F4] border-[#157A45] ring-2 ring-[#157A45]/15 cursor-pointer'
                        : 'bg-white border-[#E6E1D3] hover:border-[#157A45]/60 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`mt-0.5 h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'border-[#157A45] bg-[#157A45]'
                          : 'border-[#C9C2B0] bg-white'
                      }`}
                    >
                      {isSelected && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-white" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-[14.5px] font-bold text-[#132219]">
                          {partner.fullName}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F4F1E8] text-[#435249] tabular-nums">
                          ID: {partner.partnerId}
                        </span>
                        {isCurrent && (
                          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#526058]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Phone className="h-3 w-3 text-[#157A45]" />
                          {partner.phone}
                        </span>
                        {partner.area && (
                          <span className="truncate">{partner.area}</span>
                        )}
                        {partner.vehicleInfo && (
                          <span className="text-[#66736C] truncate">
                            {partner.vehicleInfo}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            partner.dutyStatus === 'on_duty' && !isInactive
                              ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#B6DCC6]'
                              : 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]'
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {partner.dutyStatus === 'on_duty' && !isInactive
                            ? 'On Duty'
                            : 'Off Duty'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${availability.className}`}
                        >
                          {availability.label}
                        </span>
                        <span className="text-[11px] font-semibold text-[#435249] tabular-nums">
                          Assigned Orders: <strong>{assignedCount}</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Error */}
        {error && (
          <div className="mx-5 mb-2 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2 text-[12px] text-[#B42318] flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#EFECE2] flex flex-wrap items-center justify-between gap-2.5">
          <div>
            {order.assignedPartnerId && (
              <button
                type="button"
                onClick={handleUnassign}
                disabled={submitting || unassigning}
                className="h-10 px-3.5 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] text-[12.5px] font-semibold hover:bg-[#FEE4E2] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {unassigning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserX className="h-3.5 w-3.5" />
                )}
                Unassign
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting || unassigning}
              className="h-10 px-4 rounded-xl border border-[#E6E1D3] bg-white text-[#435249] text-[13px] font-semibold hover:bg-[#F6F4EE] cursor-pointer disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!canConfirm}
              className="h-10 px-5 rounded-xl bg-[#157A45] text-white text-[13px] font-bold hover:bg-[#0F5C33] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Assigning...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  {isSamePartner ? 'Confirm Assignment' : 'Confirm Assignment'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
