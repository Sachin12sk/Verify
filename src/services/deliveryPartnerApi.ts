import {
  AdminDeliveryOverviewResponse,
  DeliveryAttendanceRecord,
  DeliveryAttendanceStatusResponse,
  DeliveryPartnerCancellationRequest,
  DeliveryPartnerOrder,
  DeliveryPartnerOrdersResponse,
  DeliveryPartnerPublic,
  DeliveryPartnerSession,
  LiveDeliveryTrackingResponse,
  PartnerLiveLocation,
} from '../types/deliveryPartner';
import { resolveApiUrl } from './apiClient';

// Strictly held in JS/React memory (never persisted to localStorage/sessionStorage)
let activePartnerToken: string | null = null;

export function setActivePartnerToken(token: string | null): void {
  activePartnerToken = token;
}

export function getActivePartnerToken(): string | null {
  return activePartnerToken;
}

export class DeliveryApiError extends Error {
  status: number;
  code?: string;
  noticeHi?: string;

  constructor(message: string, status: number, code?: string, noticeHi?: string) {
    super(message);
    this.name = 'DeliveryApiError';
    this.status = status;
    this.code = code;
    this.noticeHi = noticeHi;
  }
}

async function partnerRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
    const contentType = res.headers.get('content-type') ?? '';
    const data = contentType.includes('application/json')
      ? await res.json().catch(() => null)
      : null;

    if (!res.ok) {
      const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      const msg =
        (typeof obj?.error === 'string' && obj.error) ||
        (res.status === 401
          ? 'Invalid Partner ID/password or session expired.'
          : `Request failed (${res.status}).`);
      const code = typeof obj?.code === 'string' ? obj.code : undefined;
      const noticeHi = typeof obj?.noticeHi === 'string' ? obj.noticeHi : undefined;
      throw new DeliveryApiError(msg, res.status, code, noticeHi);
    }

    if (data === null) {
      throw new DeliveryApiError('Unexpected response from server.', res.status);
    }
    return data as T;
  } catch (err) {
    if (err instanceof DeliveryApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new DeliveryApiError('Request timed out. Please try again.', 408);
    }
    if (err instanceof TypeError) {
      throw new DeliveryApiError(
        'Unable to reach the VEGIFY server. Check your internet connection.',
        0
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const deliveryPartnerApi = {
  // Partner authentication (strictly separate from Admin & Customer)
  login: (partnerId: string, password: string) =>
    partnerRequest<DeliveryPartnerSession>('/api/delivery/auth/login', {
      method: 'POST',
      body: JSON.stringify({ partnerId, password }),
    }),

  me: (token: string) =>
    partnerRequest<{
      partner: DeliveryPartnerPublic;
      dutyStatus: 'on_duty' | 'off_duty';
      activeAttendance: DeliveryAttendanceRecord | null;
      expiresAt: number;
      serverTimeIso: string;
    }>('/api/delivery/auth/me', {}, token),

  logout: (token: string) =>
    partnerRequest<{ ok: boolean }>(
      '/api/delivery/auth/logout',
      { method: 'POST' },
      token
    ),

  // Partner attendance
  getAttendanceStatus: (token: string) =>
    partnerRequest<DeliveryAttendanceStatusResponse>(
      '/api/delivery/attendance/status',
      {},
      token
    ),

  checkIn: (token: string, note?: string) =>
    partnerRequest<{
      attendance: DeliveryAttendanceRecord;
      dutyStatus: 'on_duty';
      alreadyCheckedIn?: boolean;
      serverTimeIso: string;
    }>(
      '/api/delivery/attendance/check-in',
      { method: 'POST', body: JSON.stringify({ note }) },
      token
    ),

  checkOut: (token: string, note?: string) =>
    partnerRequest<{
      attendance: DeliveryAttendanceRecord;
      dutyStatus: 'off_duty';
      serverTimeIso: string;
    }>(
      '/api/delivery/attendance/check-out',
      { method: 'POST', body: JSON.stringify({ note }) },
      token
    ),

  getAttendanceHistory: (token: string, limit = 60) =>
    partnerRequest<{
      records: DeliveryAttendanceRecord[];
      serverTimeIso: string;
    }>(`/api/delivery/attendance/history?limit=${limit}`, {}, token),

  // Partner assigned deliveries (server enforces On Duty attendance)
  getAssignedOrders: (token: string) =>
    partnerRequest<DeliveryPartnerOrdersResponse>(
      '/api/delivery/orders',
      {},
      token
    ),

  acceptOrder: (token: string, orderId: string) =>
    partnerRequest<{
      order: DeliveryPartnerOrder;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/accept`,
      { method: 'POST' },
      token
    ),

  receiveOrder: (token: string, orderId: string) =>
    partnerRequest<{
      order: DeliveryPartnerOrder;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/receive`,
      { method: 'POST' },
      token
    ),

  startOrder: (token: string, orderId: string) =>
    partnerRequest<{
      order: DeliveryPartnerOrder;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/start`,
      { method: 'POST' },
      token
    ),

  deliverOrder: (token: string, orderId: string) =>
    partnerRequest<{
      order: DeliveryPartnerOrder;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/deliver`,
      { method: 'POST' },
      token
    ),

  requestOrderCancellation: (
    token: string,
    orderId: string,
    reason: string,
    remarks?: string
  ) =>
    partnerRequest<{
      request: DeliveryPartnerCancellationRequest;
      order: DeliveryPartnerOrder;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/request-cancellation`,
      {
        method: 'POST',
        body: JSON.stringify({ reason, remarks }),
      },
      token
    ),

  updateOrderLocation: (
    token: string,
    orderId: string,
    payload: {
      lat: number;
      lng: number;
      accuracyMeters?: number;
      heading?: number;
      speedKmh?: number;
    }
  ) =>
    partnerRequest<{
      location: PartnerLiveLocation;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/location`,
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  stopOrderLocation: (
    token: string,
    orderId: string,
    reason?: string
  ) =>
    partnerRequest<{
      ok: boolean;
      stopped: boolean;
      location: PartnerLiveLocation | null;
      serverTimeIso: string;
    }>(
      `/api/delivery/orders/${encodeURIComponent(orderId)}/location/stop`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token
    ),

  // Main Admin management APIs (require Admin Bearer token)
  adminListPartners: (adminToken: string) =>
    partnerRequest<{
      partners: DeliveryPartnerPublic[];
      summary: {
        total: number;
        active: number;
        onDuty: number;
        inactive: number;
      };
      serverTimeIso: string;
    }>('/api/admin/delivery-partners', {}, adminToken),

  adminGetDeliveryOverview: (adminToken: string) =>
    partnerRequest<AdminDeliveryOverviewResponse>(
      '/api/admin/delivery-partners/overview',
      {},
      adminToken
    ),

  adminGetLiveTracking: (adminToken: string) =>
    partnerRequest<LiveDeliveryTrackingResponse>(
      '/api/admin/delivery-tracking/live',
      {},
      adminToken
    ),

  adminDecideCancellationRequest: (
    adminToken: string,
    requestId: string,
    decision: 'approve' | 'reject',
    adminRemark: string
  ) =>
    partnerRequest<{
      request: DeliveryPartnerCancellationRequest;
      order: Record<string, unknown>;
      version: number;
      serverTimeIso: string;
    }>(
      `/api/admin/cancellation-requests/${encodeURIComponent(requestId)}/${decision}`,
      {
        method: 'POST',
        body: JSON.stringify({ adminRemark }),
      },
      adminToken
    ),

  adminGetPartnerAttendance: (
    adminToken: string,
    partnerId: string,
    limit = 100
  ) =>
    partnerRequest<{
      partner: DeliveryPartnerPublic;
      records: DeliveryAttendanceRecord[];
      serverTimeIso: string;
    }>(
      `/api/admin/delivery-partners/${encodeURIComponent(partnerId)}/attendance?limit=${limit}`,
      {},
      adminToken
    ),

  adminCreatePartner: (
    adminToken: string,
    payload: {
      partnerId: string;
      fullName: string;
      phone: string;
      vehicleInfo?: string;
      area?: string;
      password: string;
    }
  ) =>
    partnerRequest<{
      partner: DeliveryPartnerPublic;
      serverTimeIso: string;
    }>(
      '/api/admin/delivery-partners',
      { method: 'POST', body: JSON.stringify(payload) },
      adminToken
    ),

  adminUpdatePartner: (
    adminToken: string,
    partnerId: string,
    payload: {
      fullName?: string;
      phone?: string;
      vehicleInfo?: string;
      area?: string;
      isActive?: boolean;
    }
  ) =>
    partnerRequest<{
      partner: DeliveryPartnerPublic;
      revokedSessions?: number;
      serverTimeIso: string;
    }>(
      `/api/admin/delivery-partners/${encodeURIComponent(partnerId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      adminToken
    ),

  adminResetPartnerPassword: (
    adminToken: string,
    partnerId: string,
    newPassword: string
  ) =>
    partnerRequest<{
      ok: boolean;
      partner: DeliveryPartnerPublic;
      revokedSessions: number;
      serverTimeIso: string;
    }>(
      `/api/admin/delivery-partners/${encodeURIComponent(partnerId)}/reset-password`,
      { method: 'POST', body: JSON.stringify({ newPassword }) },
      adminToken
    ),

  adminAssignOrderPartner: (
    adminToken: string,
    orderId: string,
    partnerId: string | null
  ) =>
    partnerRequest<{
      order: Record<string, unknown>;
      version: number;
      serverTimeIso: string;
    }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/assign-partner`,
      { method: 'POST', body: JSON.stringify({ partnerId }) },
      adminToken
    ),
};
