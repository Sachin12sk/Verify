import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Bike,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  MapPin,
  PackageCheck,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  UserCheck,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { resolveApiUrl } from '../../../services/apiClient';
import { deliveryPartnerApi } from '../../../services/deliveryPartnerApi';
import { mirrorDeliveryPartnerToFirestore } from '../../../services/deliveryPartnerFirestore';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { formatRupees } from '../../../services/pricingEngine';
import { subscribeSseStream } from '../../../services/realtimeClient';
import { formatPaymentLabel } from '../../../services/whatsappOrder';
import { AssignPartnerModal, AssignableOrderSummary } from '../AssignPartnerModal';
import {
  AdminDeliveryOverviewResponse,
  DeliveryAttendanceRecord,
  DeliveryPartnerCancellationRequest,
  DeliveryPartnerOrder,
  DeliveryPartnerPublic,
} from '../../../types/deliveryPartner';

interface AdminDeliveryPartnersSectionProps {
  adminToken: string;
}

function generateStrongTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(10);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join('');
}

function formatDuration(minutes?: number | null): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
    return '—';
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return `${h}h ${m}m`;
}

export const AdminDeliveryPartnersSection: React.FC<
  AdminDeliveryPartnersSectionProps
> = ({ adminToken }) => {
  const { showToast, refreshAdminOrders } = useStore();
  const [partners, setPartners] = useState<DeliveryPartnerPublic[]>([]);
  const [overview, setOverview] = useState<AdminDeliveryOverviewResponse | null>(
    null
  );
  const [activeTab, setActiveTab] = useState<
    'partners' | 'assign' | 'tracking' | 'cancellations'
  >('partners');
  const [trackingFilter, setTrackingFilter] = useState<
    'active' | 'completed' | 'cancelled'
  >('active');
  const [assignModalOrder, setAssignModalOrder] =
    useState<AssignableOrderSummary | null>(null);
  const [historyOrder, setHistoryOrder] = useState<DeliveryPartnerOrder | null>(
    null
  );
  const [adminRemarkMap, setAdminRemarkMap] = useState<Record<string, string>>(
    {}
  );
  const [decidingReqId, setDecidingReqId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'on_duty' | 'inactive'>(
    'all'
  );

  // Create / Edit modal state
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPartner, setEditingPartner] =
    useState<DeliveryPartnerPublic | null>(null);
  const [formPartnerId, setFormPartnerId] = useState('');
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formVehicle, setFormVehicle] = useState('');
  const [formArea, setFormArea] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Reset password modal
  const [resetTarget, setResetTarget] =
    useState<DeliveryPartnerPublic | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetting, setResetting] = useState(false);

  // One-time credential notice after create/reset (never persisted!)
  const [lastIssuedCreds, setLastIssuedCreds] = useState<{
    partnerId: string;
    fullName: string;
    password: string;
    action: 'created' | 'reset';
  } | null>(null);

  // Attendance history modal
  const [historyTarget, setHistoryTarget] =
    useState<DeliveryPartnerPublic | null>(null);
  const [historyRecords, setHistoryRecords] = useState<
    DeliveryAttendanceRecord[]
  >([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadPartners = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const res = await deliveryPartnerApi.adminGetDeliveryOverview(adminToken);
        setOverview(res);
        setPartners(res.partners);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to load delivery partners.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminToken]
  );

  useEffect(() => {
    loadPartners(false);
  }, [loadPartners]);

  // Real-time authenticated SSE subscription for live partner/duty/assignment/delivery updates
  useEffect(() => {
    if (!adminToken) return;
    const handle = subscribeSseStream({
      url: resolveApiUrl('/api/admin/events'),
      token: adminToken,
      onEvent: (event) => {
        if (
          event === 'order:created' ||
          event === 'order:updated' ||
          event === 'order:assigned' ||
          event === 'partner:updated' ||
          event === 'attendance:updated' ||
          event === 'cancellation:updated'
        ) {
          void loadPartners(true);
        }
      },
      onReconnect: () => {
        void loadPartners(true);
      },
    });
    return () => handle.close();
  }, [adminToken, loadPartners]);

  const openAssignModal = (order: DeliveryPartnerOrder) => {
    setAssignModalOrder({
      id: order.id,
      customerName: order.customerName,
      areaText: order.areaMohalla || order.street,
      total: order.total,
      status: order.status,
      assignedPartnerId: order.assignedPartnerId,
      assignedPartnerName: order.assignedPartnerName,
      assignedAt: order.assignedAt,
    });
  };

  const handleDecideCancellation = async (
    req: DeliveryPartnerCancellationRequest,
    decision: 'approve' | 'reject'
  ) => {
    setDecidingReqId(req.id);
    try {
      const remark = (adminRemarkMap[req.id] ?? '').trim();
      await deliveryPartnerApi.adminDecideCancellationRequest(
        adminToken,
        req.id,
        decision,
        remark
      );
      await Promise.all([
        loadPartners(true),
        refreshAdminOrders({ silent: true }),
      ]);
      showToast(
        decision === 'approve'
          ? `Cancellation approved for ${req.orderId}`
          : `Cancellation rejected — ${req.orderId} stays active`,
        decision === 'approve' ? 'info' : 'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not process decision.',
        'error'
      );
    } finally {
      setDecidingReqId(null);
    }
  };

  const counts = useMemo(() => {
    const active = partners.filter((p) => p.isActive).length;
    const onDuty = partners.filter(
      (p) => p.isActive && p.dutyStatus === 'on_duty'
    ).length;
    const inactive = partners.length - active;
    const activeOrders = partners.reduce(
      (sum, p) => sum + (p.activeAssignedOrdersCount ?? 0),
      0
    );
    return { total: partners.length, active, onDuty, inactive, activeOrders };
  }, [partners]);

  const visiblePartners = useMemo(() => {
    const q = query.trim().toLowerCase();
    return partners.filter((p) => {
      if (filter === 'active' && !p.isActive) return false;
      if (filter === 'inactive' && p.isActive) return false;
      if (filter === 'on_duty' && !(p.isActive && p.dutyStatus === 'on_duty'))
        return false;
      if (!q) return true;
      return (
        p.partnerId.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        (p.area ?? '').toLowerCase().includes(q)
      );
    });
  }, [partners, query, filter]);

  const openCreateModal = () => {
    const nextNum = 101 + partners.length;
    setEditingPartner(null);
    setFormPartnerId(`DEL-${nextNum}`);
    setFormName('');
    setFormPhone('');
    setFormVehicle('');
    setFormArea('');
    setFormPassword('');
    setShowFormPassword(true);
    setModalError('');
    setModalMode('create');
  };

  const openEditModal = (partner: DeliveryPartnerPublic) => {
    setEditingPartner(partner);
    setFormPartnerId(partner.partnerId);
    setFormName(partner.fullName);
    setFormPhone(partner.phone);
    setFormVehicle(partner.vehicleInfo ?? '');
    setFormArea(partner.area ?? '');
    setFormPassword('');
    setModalError('');
    setModalMode('edit');
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    const cleanName = formName.trim();
    const digits = formPhone.replace(/\D/g, '');
    if (!cleanName) {
      setModalError('Please enter the partner’s full name.');
      return;
    }
    if (digits.length < 10) {
      setModalError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (modalMode === 'create') {
      const cleanId = formPartnerId.trim().replace(/\s+/g, '').toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(cleanId)) {
        setModalError(
          'Partner ID must be 3–32 characters (letters, numbers, hyphen, or underscore).'
        );
        return;
      }
      if (formPassword.length < 6) {
        setModalError('Password must be at least 6 characters.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await deliveryPartnerApi.adminCreatePartner(adminToken, {
          partnerId: cleanId,
          fullName: cleanName,
          phone: digits.slice(-10),
          vehicleInfo: formVehicle.trim(),
          area: formArea.trim(),
          password: formPassword,
        });
        setPartners((prev) => [res.partner, ...prev]);
        mirrorDeliveryPartnerToFirestore(res.partner).catch(() => {});
        setLastIssuedCreds({
          partnerId: res.partner.partnerId,
          fullName: res.partner.fullName,
          password: formPassword,
          action: 'created',
        });
        setModalMode(null);
        showToast(`Created partner ${res.partner.partnerId}`, 'success');
      } catch (err) {
        setModalError(
          err instanceof Error ? err.message : 'Failed to create partner.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (modalMode === 'edit' && editingPartner) {
      setSubmitting(true);
      try {
        const res = await deliveryPartnerApi.adminUpdatePartner(
          adminToken,
          editingPartner.partnerId,
          {
            fullName: cleanName,
            phone: digits.slice(-10),
            vehicleInfo: formVehicle.trim(),
            area: formArea.trim(),
          }
        );
        setPartners((prev) =>
          prev.map((p) =>
            p.partnerId === res.partner.partnerId ? res.partner : p
          )
        );
        mirrorDeliveryPartnerToFirestore(res.partner).catch(() => {});
        setModalMode(null);
        showToast(`Updated ${res.partner.fullName}`, 'success');
      } catch (err) {
        setModalError(
          err instanceof Error ? err.message : 'Failed to update partner.'
        );
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleToggleActive = async (partner: DeliveryPartnerPublic) => {
    const nextActive = !partner.isActive;
    setTogglingId(partner.partnerId);
    try {
      const res = await deliveryPartnerApi.adminUpdatePartner(
        adminToken,
        partner.partnerId,
        { isActive: nextActive }
      );
      setPartners((prev) =>
        prev.map((p) =>
          p.partnerId === res.partner.partnerId ? res.partner : p
        )
      );
      mirrorDeliveryPartnerToFirestore(res.partner).catch(() => {});
      showToast(
        nextActive
          ? `${res.partner.partnerId} activated`
          : `${res.partner.partnerId} deactivated and signed out`,
        nextActive ? 'success' : 'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not update partner status.',
        'error'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPassword.length < 6) {
      showToast('New password must be at least 6 characters.', 'error');
      return;
    }
    setResetting(true);
    try {
      const res = await deliveryPartnerApi.adminResetPartnerPassword(
        adminToken,
        resetTarget.partnerId,
        resetPassword
      );
      setPartners((prev) =>
        prev.map((p) =>
          p.partnerId === res.partner.partnerId ? res.partner : p
        )
      );
      setLastIssuedCreds({
        partnerId: resetTarget.partnerId,
        fullName: resetTarget.fullName,
        password: resetPassword,
        action: 'reset',
      });
      setResetTarget(null);
      setResetPassword('');
      showToast(
        `Password reset for ${resetTarget.partnerId} (${res.revokedSessions} session(s) signed out)`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Password reset failed.',
        'error'
      );
    } finally {
      setResetting(false);
    }
  };

  const openAttendanceHistory = async (partner: DeliveryPartnerPublic) => {
    setHistoryTarget(partner);
    setHistoryLoading(true);
    setHistoryRecords([]);
    try {
      const res = await deliveryPartnerApi.adminGetPartnerAttendance(
        adminToken,
        partner.partnerId,
        100
      );
      setHistoryRecords(res.records);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not load attendance history.',
        'error'
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  const copyCredentials = async () => {
    if (!lastIssuedCreds) return;
    const text = `VEGIFY Delivery Partner Login\nPartner ID: ${lastIssuedCreds.partnerId}\nPassword: ${lastIssuedCreds.password}\nPortal: ${window.location.origin}/#/delivery/login`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Login credentials copied', 'success');
    } catch {
      showToast('Copy failed — please copy manually', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[20px] font-bold text-[#132219]">
            Delivery Partner Management
          </h2>
          <p className="text-[13px] text-[#526058] mt-0.5">
            Create, manage, activate/deactivate accounts, reset passwords, and monitor live duty attendance.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadPartners(true)}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[13px] font-semibold text-[#132219] hover:border-[#157A45] cursor-pointer"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer shadow-sm shadow-[#157A45]/20"
          >
            <Plus className="h-4 w-4" />
            Add Partner
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] font-medium text-[#526058]">
            Total Partners
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] tabular-nums mt-1">
            {counts.total}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] font-medium text-[#526058]">
            Active Accounts
          </div>
          <div className="font-display text-[26px] font-bold text-[#157A45] tabular-nums mt-1">
            {counts.active}
          </div>
        </div>
        <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] p-4">
          <div className="text-[12px] font-semibold text-[#0F5C33]">
            On Duty Now
          </div>
          <div className="font-display text-[26px] font-bold text-[#0F5C33] tabular-nums mt-1">
            {counts.onDuty}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] font-medium text-[#526058]">
            Assigned Active Orders
          </div>
          <div className="font-display text-[26px] font-bold text-[#132219] tabular-nums mt-1">
            {counts.activeOrders}
          </div>
        </div>
      </div>

      {/* One-time credential confirmation card */}
      {lastIssuedCreds && (
        <div className="rounded-2xl bg-[#E9F4EE] border border-[#157A45]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-[13px] text-[#0F5C33]">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" />
              Partner credentials {lastIssuedCreds.action} — share once securely
            </div>
            <div className="tabular-nums font-mono text-[12.5px] text-[#132219]">
              Partner ID: <strong>{lastIssuedCreds.partnerId}</strong> · Password:{' '}
              <strong>{lastIssuedCreds.password}</strong>
            </div>
            <p className="text-[11.5px] text-[#0F5C33]/85">
              Passwords are stored only as secure server hashes and cannot be viewed again after you close this notice.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={copyCredentials}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
            <button
              type="button"
              onClick={() => setLastIssuedCreds(null)}
              className="h-9 px-3 rounded-xl bg-white border border-[#CBE5D6] text-[12px] font-semibold text-[#0F5C33] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Management Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E6E1D3] pb-3">
        {(
          [
            {
              id: 'partners',
              label: `Partners & Attendance (${counts.total})`,
            },
            {
              id: 'assign',
              label: `Assign / Reassign Orders (${overview?.approvedOrders.length ?? 0})`,
            },
            {
              id: 'tracking',
              label: `Delivery Tracking (${
                (overview?.activeDeliveries.length ?? 0) +
                (overview?.completedDeliveries.length ?? 0) +
                (overview?.cancelledDeliveries.length ?? 0)
              })`,
            },
            {
              id: 'cancellations',
              label: `Partner Cancellations (${
                overview?.summary.pendingPartnerCancellations ?? 0
              } pending)`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`h-9 px-3.5 rounded-xl text-[12.5px] font-bold border transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#157A45] text-white border-[#157A45]'
                : 'bg-white text-[#435249] border-[#E6E1D3] hover:border-[#157A45]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'partners' && (
        <>
      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Partner ID, name, phone, or area..."
            className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All (${counts.total})`],
              ['on_duty', `On Duty (${counts.onDuty})`],
              ['active', `Active (${counts.active})`],
              ['inactive', `Inactive (${counts.inactive})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`h-9 px-3 rounded-xl text-[12px] font-semibold border cursor-pointer transition-colors ${
                filter === id
                  ? 'bg-[#157A45] text-white border-[#157A45]'
                  : 'bg-white text-[#435249] border-[#E6E1D3] hover:border-[#157A45]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-12 flex items-center justify-center gap-2 text-[13px] text-[#526058]">
          <Loader2 className="h-5 w-5 animate-spin text-[#157A45]" />
          Loading delivery partners…
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF3F2] border border-[#FECDCA] p-6 text-[13px] text-[#B42318]">
          {error}
        </div>
      ) : visiblePartners.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center space-y-2">
          <Bike className="h-8 w-8 text-[#157A45] mx-auto" />
          <div className="font-display text-[16px] font-bold text-[#132219]">
            {partners.length === 0
              ? 'No delivery partners created yet'
              : 'No matching delivery partners'}
          </div>
          <p className="text-[13px] text-[#526058]">
            {partners.length === 0
              ? 'Create your first delivery partner account with a unique Partner ID and password.'
              : 'Try a different search query or filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
          {visiblePartners.map((partner) => {
            const isOnDuty = partner.isActive && partner.dutyStatus === 'on_duty';
            const toggling = togglingId === partner.partnerId;
            return (
              <div
                key={partner.partnerId}
                className={`rounded-2xl bg-white border p-4 sm:p-5 space-y-3 ${
                  !partner.isActive
                    ? 'border-[#FECDCA] bg-[#FCFCFA]'
                    : isOnDuty
                      ? 'border-[#157A45]/45'
                      : 'border-[#E6E1D3]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] font-bold px-2 py-0.5 rounded-lg bg-[#F5F3EB] text-[#132219]">
                        {partner.partnerId}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                          !partner.isActive
                            ? 'bg-[#FEF3F2] text-[#B42318]'
                            : isOnDuty
                              ? 'bg-[#E9F4EE] text-[#0F5C33]'
                              : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {!partner.isActive ? (
                          <UserX className="h-3 w-3" />
                        ) : isOnDuty ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {!partner.isActive
                          ? 'Inactive'
                          : isOnDuty
                            ? 'On Duty'
                            : 'Off Duty'}
                      </span>
                    </div>
                    <h3 className="font-display text-[17px] font-bold text-[#132219] truncate">
                      {partner.fullName}
                    </h3>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-[#526058] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5 text-[#157A45]" />
                        {partner.phone}
                      </span>
                      {partner.vehicleInfo && <span>· {partner.vehicleInfo}</span>}
                      {partner.area && <span>· {partner.area}</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[11px] text-[#526058] tabular-nums space-y-0.5">
                    <div>
                      Assigned:{' '}
                      <strong className="text-[#132219]">
                        {partner.activeAssignedOrdersCount ?? 0}
                      </strong>
                    </div>
                    <div>
                      Delivered today:{' '}
                      <strong className="text-[#157A45]">
                        {partner.deliveredTodayCount ?? 0}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="text-[11.5px] text-[#66736C] tabular-nums flex flex-wrap gap-x-3 gap-y-0.5 border-t border-[#EFECE2] pt-2.5">
                  <span>
                    Last Check-In:{' '}
                    <strong className="text-[#132219]">
                      {partner.lastCheckInAt
                        ? formatISTDateTime(partner.lastCheckInAt)
                        : 'Never'}
                    </strong>
                  </span>
                  {partner.lastCheckOutAt && (
                    <span>
                      · Check-Out: {formatISTDateTime(partner.lastCheckOutAt)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(partner)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#132219] hover:border-[#157A45] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(partner);
                      setResetPassword('');
                      setShowResetPassword(true);
                    }}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#132219] hover:border-[#157A45] cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#157A45]" />
                    Reset Password
                  </button>
                  <button
                    type="button"
                    onClick={() => openAttendanceHistory(partner)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#E9F4EE] border border-[#CBE5D6] text-[12px] font-semibold text-[#0F5C33] hover:bg-[#DCEEE3] cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    Attendance
                  </button>
                  <button
                    type="button"
                    disabled={toggling}
                    onClick={() => handleToggleActive(partner)}
                    className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg border text-[12px] font-semibold cursor-pointer ml-auto ${
                      partner.isActive
                        ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318] hover:bg-[#FEE4E2]'
                        : 'bg-[#157A45] border-[#157A45] text-white hover:bg-[#0F5C33]'
                    }`}
                  >
                    {toggling ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : partner.isActive ? (
                      <Power className="h-3.5 w-3.5" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5" />
                    )}
                    {partner.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* TAB 2: Assign / Reassign Approved Customer Orders */}
      {activeTab === 'assign' && (
        <div className="space-y-3">
          {loading ? (
            <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center text-[13px] text-[#526058]">
              Loading approved orders…
            </div>
          ) : (overview?.approvedOrders.length ?? 0) === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center space-y-2">
              <PackageCheck className="h-8 w-8 text-[#157A45] mx-auto" />
              <div className="font-display text-[16px] font-bold text-[#132219]">
                No approved orders waiting for delivery
              </div>
              <p className="text-[13px] text-[#526058]">
                Approve orders in Order Management and they will appear here for partner assignment.
              </p>
            </div>
          ) : (
            overview!.approvedOrders.map((order) => (
              <div
                key={order.id}
                className="rounded-2xl bg-white border border-[#E6E1D3] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-[16px] font-bold text-[#132219] tabular-nums">
                      {order.id}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#E9F4EE] text-[#0F5C33]">
                      {order.status}
                    </span>
                    <span className="text-[12px] font-bold text-[#157A45] tabular-nums">
                      {formatRupees(order.total)} · {formatPaymentLabel(order.paymentMethod)}
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold text-[#132219]">
                    {order.customerName} · {order.customerPhone}
                  </div>
                  <div className="text-[12px] text-[#526058] flex items-start gap-1">
                    <MapPin className="h-3.5 w-3.5 text-[#157A45] shrink-0 mt-0.5" />
                    <span>
                      {order.street}
                      {order.areaMohalla ? `, ${order.areaMohalla}` : ''}
                      {order.city ? `, ${order.city}` : ''}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[#66736C] tabular-nums">
                    {order.items.length} item(s) · Slot: {order.estimatedDeliveryText}
                    {order.assignedPartnerId
                      ? ` · Currently: ${order.assignedPartnerName || order.assignedPartnerId} (${order.assignedPartnerId})`
                      : ' · Unassigned'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openAssignModal(order)}
                    className={`h-10 px-4 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      order.assignedPartnerId
                        ? 'bg-white border border-[#157A45] text-[#157A45] hover:bg-[#E9F4EE]'
                        : 'bg-[#157A45] text-white hover:bg-[#0F5C33]'
                    }`}
                  >
                    <Bike className="h-4 w-4" />
                    {order.assignedPartnerId
                      ? 'Reassign Partner'
                      : 'Assign Partner'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryOrder(order)}
                    className="h-10 px-3 rounded-xl border border-[#E6E1D3] bg-white text-[12px] font-semibold text-[#435249] hover:border-[#157A45] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    History ({order.deliveryHistory?.length ?? 0})
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Delivery Tracking (Active / Completed / Cancelled + History) */}
      {activeTab === 'tracking' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['active', `Active (${overview?.activeDeliveries.length ?? 0})`],
                [
                  'completed',
                  `Completed (${overview?.completedDeliveries.length ?? 0})`,
                ],
                [
                  'cancelled',
                  `Cancelled (${overview?.cancelledDeliveries.length ?? 0})`,
                ],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTrackingFilter(id)}
                className={`h-9 px-3.5 rounded-xl text-[12px] font-semibold border cursor-pointer ${
                  trackingFilter === id
                    ? 'bg-[#157A45] text-white border-[#157A45]'
                    : 'bg-white text-[#435249] border-[#E6E1D3] hover:border-[#157A45]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(() => {
            const list =
              trackingFilter === 'active'
                ? overview?.activeDeliveries ?? []
                : trackingFilter === 'completed'
                  ? overview?.completedDeliveries ?? []
                  : overview?.cancelledDeliveries ?? [];
            if (list.length === 0) {
              return (
                <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center text-[13px] text-[#526058]">
                  No {trackingFilter} deliveries found.
                </div>
              );
            }
            return list.map((order) => (
              <div
                key={order.id}
                className="rounded-2xl bg-white border border-[#E6E1D3] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-[16px] font-bold text-[#132219] tabular-nums">
                      {order.id}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                        order.status === 'Delivered'
                          ? 'bg-[#E9F4EE] text-[#0F5C33]'
                          : order.status === 'Cancelled'
                            ? 'bg-[#FEF3F2] text-[#B42318]'
                            : 'bg-[#EFF6FF] text-[#1D4ED8]'
                      }`}
                    >
                      {order.status}
                    </span>
                    <span className="text-[12px] font-semibold text-[#157A45] inline-flex items-center gap-1">
                      <Truck className="h-3.5 w-3.5" />
                      {order.assignedPartnerName || order.assignedPartnerId} (
                      {order.assignedPartnerId})
                    </span>
                  </div>
                  <div className="text-[12.5px] text-[#435249]">
                    {order.customerName} · {formatRupees(order.total)} ·{' '}
                    {order.areaMohalla}
                  </div>
                  <div className="text-[11px] text-[#66736C] tabular-nums flex flex-wrap gap-x-3">
                    {order.assignedAt && (
                      <span>Assigned: {formatISTDateTime(order.assignedAt)}</span>
                    )}
                    {order.partnerAcceptedAt && (
                      <span>
                        Received: {formatISTDateTime(order.partnerAcceptedAt)}
                      </span>
                    )}
                    {order.partnerStartedAt && (
                      <span>
                        Started: {formatISTDateTime(order.partnerStartedAt)}
                      </span>
                    )}
                    {order.deliveredAt && (
                      <span>
                        Delivered: {formatISTDateTime(order.deliveredAt)}
                      </span>
                    )}
                    {order.cancelledAt && (
                      <span>
                        Cancelled: {formatISTDateTime(order.cancelledAt)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {order.googleMapsUrl && (
                    <a
                      href={order.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-xl border border-[#CBE5D6] bg-[#E9F4EE] text-[#0F5C33] text-[12px] font-semibold inline-flex items-center gap-1"
                    >
                      Map <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setHistoryOrder(order)}
                    className="h-9 px-3 rounded-xl border border-[#E6E1D3] bg-white text-[12px] font-semibold text-[#132219] hover:border-[#157A45] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5 text-[#157A45]" />
                    Timeline ({order.deliveryHistory?.length ?? 0})
                  </button>
                </div>
              </div>
            ));
          })()}
        </div>
      )}

      {/* TAB 4: Delivery Partner Cancellation Requests */}
      {activeTab === 'cancellations' && (
        <div className="space-y-3">
          {(overview?.cancellationRequests.length ?? 0) === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center space-y-2">
              <Ban className="h-8 w-8 text-[#157A45] mx-auto" />
              <div className="font-display text-[16px] font-bold text-[#132219]">
                No delivery partner cancellation requests
              </div>
              <p className="text-[13px] text-[#526058]">
                Requests submitted by delivery partners appear here for Admin approval or rejection.
              </p>
            </div>
          ) : (
            overview!.cancellationRequests.map((req) => {
              const busy = decidingReqId === req.id;
              return (
                <div
                  key={req.id}
                  className="rounded-2xl bg-white border border-[#E6E1D3] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-[16px] font-bold text-[#132219] tabular-nums">
                          {req.orderId}
                        </span>
                        <span
                          className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-lg ${
                            req.status === 'approved'
                              ? 'bg-[#FEF3F2] text-[#B42318]'
                              : req.status === 'rejected'
                                ? 'bg-[#E9F4EE] text-[#0F5C33]'
                                : 'bg-[#FFF8EB] text-[#8A560E]'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <div className="text-[12.5px] text-[#526058]">
                        Partner:{' '}
                        <strong>
                          {req.requestedByPartnerName || req.requestedByPartnerId}{' '}
                          ({req.requestedByPartnerId})
                        </strong>{' '}
                        · Customer: {req.customerName} ·{' '}
                        {formatRupees(req.orderAmount)}
                      </div>
                    </div>
                    <span className="text-[11.5px] text-[#66736C] tabular-nums">
                      {formatISTDateTime(req.requestedAt)}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#F5F3EB]/70 border border-[#E6E1D3] p-3 text-[12.5px] space-y-1">
                    <div>
                      <strong>Reason:</strong> {req.reason}
                    </div>
                    {req.customerRemarks && (
                      <div>
                        <strong>Remarks:</strong> {req.customerRemarks}
                      </div>
                    )}
                    {req.adminRemark && req.status !== 'pending' && (
                      <div className="text-[#157A45]">
                        <strong>Admin Remark:</strong> {req.adminRemark}
                      </div>
                    )}
                  </div>

                  {req.status === 'pending' && (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        placeholder="Admin Remark (optional explanation)"
                        value={adminRemarkMap[req.id] ?? ''}
                        onChange={(e) =>
                          setAdminRemarkMap((prev) => ({
                            ...prev,
                            [req.id]: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-[#E6E1D3] px-3 py-2 text-[12.5px] focus:border-[#157A45] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideCancellation(req, 'approve')}
                          className="h-9 px-4 rounded-xl bg-[#B42318] text-white text-[12.5px] font-bold hover:bg-[#912018] disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="h-4 w-4" />
                          Approve Cancellation
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideCancellation(req, 'reject')}
                          className="h-9 px-4 rounded-xl bg-[#157A45] text-white text-[12.5px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Reject & Keep Order Active
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Timestamped Order History Modal */}
      {historyOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setHistoryOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl p-6 space-y-4 max-h-[85dvh] flex flex-col"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-[18px] font-bold text-[#132219]">
                  Order Delivery History · {historyOrder.id}
                </h3>
                <p className="text-[12.5px] text-[#526058]">
                  Current Status: <strong>{historyOrder.status}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOrder(null)}
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 pr-1">
              {!historyOrder.deliveryHistory ||
              historyOrder.deliveryHistory.length === 0 ? (
                <div className="text-[13px] text-[#526058] py-8 text-center">
                  No delivery history entries recorded yet.
                </div>
              ) : (
                <ol className="space-y-3 pl-4 border-l-2 border-[#CBE5D6]">
                  {[...historyOrder.deliveryHistory].reverse().map((ev, i) => (
                    <li key={`${ev.at}-${i}`} className="space-y-0.5 text-[12.5px]">
                      <div className="font-bold text-[#132219]">{ev.action}</div>
                      <div className="text-[#526058] tabular-nums">
                        {formatISTDateTime(ev.at)} · {ev.actor} ({ev.status})
                      </div>
                      {ev.note && (
                        <div className="text-[#66736C] italic">{ev.note}</div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setModalMode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[19px] font-bold text-[#132219]">
                {modalMode === 'create'
                  ? 'Add Delivery Partner'
                  : `Edit ${editingPartner?.partnerId}`}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] flex items-center justify-center text-[#526058] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePartner} className="space-y-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Partner ID *
                </label>
                <input
                  type="text"
                  required
                  readOnly={modalMode === 'edit'}
                  value={formPartnerId}
                  onChange={(e) => setFormPartnerId(e.target.value.toUpperCase())}
                  placeholder="DEL-101"
                  className={`w-full h-11 rounded-xl border px-3.5 text-[14px] font-mono ${
                    modalMode === 'edit'
                      ? 'bg-[#F5F3EB] border-[#EFECE2] text-[#526058]'
                      : 'bg-white border-[#E6E1D3] text-[#132219] focus:border-[#157A45] focus:outline-none'
                  }`}
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Partner full name"
                  className="w-full h-11 rounded-xl border border-[#E6E1D3] px-3.5 text-[14px] focus:border-[#157A45] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full h-11 rounded-xl border border-[#E6E1D3] px-3.5 text-[14px] tabular-nums focus:border-[#157A45] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Vehicle Info
                  </label>
                  <input
                    type="text"
                    value={formVehicle}
                    onChange={(e) => setFormVehicle(e.target.value)}
                    placeholder="e.g. Bike / E-Scooter"
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Delivery Zone
                  </label>
                  <input
                    type="text"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    placeholder="e.g. Civil Lines"
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
                  />
                </div>
              </div>

              {modalMode === 'create' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[12px] font-semibold text-[#526058]">
                      Initial Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setFormPassword(generateStrongTempPassword());
                        setShowFormPassword(true);
                      }}
                      className="text-[11px] font-semibold text-[#157A45] hover:underline cursor-pointer"
                    >
                      Generate password
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showFormPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] pl-3.5 pr-10 text-[14px] font-mono focus:border-[#157A45] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#526058] p-1 cursor-pointer"
                    >
                      {showFormPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {modalError && (
                <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2 text-[12px] font-medium text-[#B42318]">
                  {modalError}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="flex-1 h-11 rounded-xl bg-[#F5F3EB] text-[#435249] text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 h-11 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] disabled:opacity-60 cursor-pointer"
                >
                  {submitting
                    ? 'Saving…'
                    : modalMode === 'create'
                      ? 'Create Account'
                      : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[18px] font-bold text-[#132219]">
                Reset Password · {resetTarget.partnerId}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] flex items-center justify-center text-[#526058] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[12.5px] text-[#526058]">
              Setting a new password will immediately sign out{' '}
              <strong>{resetTarget.fullName}</strong> from all active sessions.
            </p>
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setResetPassword(generateStrongTempPassword());
                    setShowResetPassword(true);
                  }}
                  className="text-[11px] font-semibold text-[#157A45] hover:underline cursor-pointer"
                >
                  Generate password
                </button>
              </div>
              <div className="relative">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Enter new password (min 6 chars)"
                  className="w-full h-11 rounded-xl border border-[#E6E1D3] pl-3.5 pr-10 text-[14px] font-mono focus:border-[#157A45] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#526058] p-1 cursor-pointer"
                >
                  {showResetPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="flex-1 h-10 rounded-xl bg-[#F5F3EB] text-[#435249] text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="flex-1 h-10 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] disabled:opacity-60 cursor-pointer"
                >
                  {resetting ? 'Resetting…' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance History Modal */}
      {historyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setHistoryTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white border border-[#E6E1D3] shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E6E1D3] flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="font-display text-[17px] font-bold text-[#132219]">
                  Attendance History
                </h3>
                <p className="text-[12px] text-[#526058]">
                  {historyTarget.fullName} · {historyTarget.partnerId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] flex items-center justify-center text-[#526058] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {historyLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[13px] text-[#526058]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#157A45]" />
                  Loading attendance logs…
                </div>
              ) : historyRecords.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[#526058]">
                  No attendance entries recorded yet.
                </div>
              ) : (
                historyRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] p-3.5 text-[12.5px] space-y-1 tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#132219]">
                        {rec.dateKey}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                          rec.status === 'on_duty'
                            ? 'bg-[#E9F4EE] text-[#0F5C33]'
                            : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {rec.status === 'on_duty' ? 'On Duty' : 'Completed'}
                      </span>
                    </div>
                    <div className="text-[#435249]">
                      Check In: <strong>{formatISTDateTime(rec.checkInAt)}</strong>
                    </div>
                    <div className="text-[#435249]">
                      Check Out:{' '}
                      <strong>
                        {rec.checkOutAt
                          ? formatISTDateTime(rec.checkOutAt)
                          : 'Active shift'}
                      </strong>
                    </div>
                    <div className="text-[11.5px] text-[#66736C]">
                      Duration: {formatDuration(rec.durationMinutes)}
                      {rec.note ? ` · ${rec.note}` : ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <AssignPartnerModal
        open={Boolean(assignModalOrder)}
        order={assignModalOrder}
        partners={partners}
        adminToken={adminToken}
        onClose={() => setAssignModalOrder(null)}
        onAssigned={async ({ orderId, partner }) => {
          await Promise.all([
            loadPartners(true),
            refreshAdminOrders({ silent: true }),
          ]);
          showToast(
            partner
              ? `Order ${orderId} assigned to ${partner.fullName} (${partner.partnerId})`
              : `Order ${orderId} unassigned`,
            'success'
          );
        }}
      />
    </div>
  );
};
