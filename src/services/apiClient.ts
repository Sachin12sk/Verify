import { AppUpdateConfig } from '../types/appUpdate';
import {
  BannerItem,
  BulkPriceUpdateItem,
  BusinessExpense,
  CancellationRequestRecord,
  CartPriceChange,
  Category,
  DeliverySlot,
  LivePriceDoc,
  OrderApprovalStage,
  OrderPriceRevision,
  OrderRecord,
  OrderStatus,
  PriceHistoryEntry,
  PriceHistorySource,
  Product,
  PromoOffer,
  StoreSettings,
} from '../types/store';

export class AppUpdateRequiredError extends Error {
  code = 'APP_UPDATE_REQUIRED' as const;
  updateConfig?: AppUpdateConfig;

  constructor(message: string, updateConfig?: AppUpdateConfig) {
    super(message);
    this.name = 'AppUpdateRequiredError';
    this.updateConfig = updateConfig;
  }
}

export class PriceChangedError extends Error {
  code = 'PRICE_CHANGED' as const;
  changes: CartPriceChange[];
  serverTimeIso?: string;

  constructor(message: string, changes: CartPriceChange[], serverTimeIso?: string) {
    super(message);
    this.name = 'PriceChangedError';
    this.changes = changes;
    this.serverTimeIso = serverTimeIso;
  }
}

function resolveConfiguredApiBase(): string {
  const raw = String(import.meta.env?.VITE_API_BASE_URL ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return raw.replace(/\/+$/, '');
    }
  } catch {
    // Fall back to same-origin relative API requests when unset or invalid
  }
  console.warn(
    'Ignoring invalid VITE_API_BASE_URL; falling back to same-origin /api requests.'
  );
  return '';
}

export const API_BASE_URL = resolveConfiguredApiBase();

// Held strictly in JS/React memory (never persisted to localStorage/sessionStorage)
let activeAdminToken: string | null = null;

export function setActiveAdminToken(token: string | null): void {
  activeAdminToken = token;
}

export function getActiveAdminToken(): string | null {
  return activeAdminToken;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${clean}`;
}

export function resolveAssetUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (/^(?:https?:|data:|blob:)/i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith('/api/uploads/')) {
    return API_BASE_URL ? `${API_BASE_URL}${pathOrUrl}` : pathOrUrl;
  }
  const base = String(import.meta.env?.BASE_URL ?? '/');
  if (pathOrUrl.startsWith('/') && base !== '/') {
    if (pathOrUrl.startsWith(base)) return pathOrUrl;
    const cleanBase = base.endsWith('/') ? base : `${base}/`;
    return `${cleanBase}${pathOrUrl.slice(1)}`;
  }
  return pathOrUrl;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  const authToken = token !== undefined ? token : undefined;
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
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
      if (
        res.status === 426 &&
        data &&
        typeof data === 'object' &&
        (data as { code?: unknown }).code === 'APP_UPDATE_REQUIRED'
      ) {
        const payload = data as {
          error?: string;
          updateConfig?: AppUpdateConfig;
        };
        throw new AppUpdateRequiredError(
          payload.error ||
            'Please update the VEGIFY app to confirm new orders.',
          payload.updateConfig
        );
      }
      if (
        res.status === 409 &&
        data &&
        typeof data === 'object' &&
        (data as { code?: unknown }).code === 'PRICE_CHANGED'
      ) {
        const payload = data as {
          error?: string;
          changes?: CartPriceChange[];
          serverTimeIso?: string;
        };
        throw new PriceChangedError(
          payload.error || 'Product prices updated while you were shopping.',
          Array.isArray(payload.changes) ? payload.changes : [],
          payload.serverTimeIso
        );
      }
      const serverMsg =
        data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : '';
      if (serverMsg) throw new Error(serverMsg);
      if (res.status === 401) throw new Error('Session expired. Please sign in again.');
      if (res.status === 404) throw new Error('Requested API endpoint was not found.');
      if (res.status >= 500) {
        throw new Error('Server error while processing request. Please try again.');
      }
      throw new Error(`Request failed (${res.status}).`);
    }

    if (data === null) {
      throw new Error(
        'Unexpected non-JSON response from server. Ensure the backend API is running.'
      );
    }

    return data as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Unable to reach the VEGIFY server. Check your internet connection and retry.'
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface StoreVersionResponse {
  initialized: boolean;
  version: number;
  updatedAt: string;
}

export interface PublicStoreSnapshot {
  initialized: boolean;
  version: number;
  updatedAt: string;
  categories: Category[];
  products: Product[];
  banners: BannerItem[];
  offers: PromoOffer[];
  settings: StoreSettings | null;
}

export interface AdminStoreSnapshot extends PublicStoreSnapshot {
  serverTimeIso?: string;
  orders: OrderRecord[];
  cancellationRequests?: CancellationRequestRecord[];
  expenses: BusinessExpense[];
  priceHistory?: PriceHistoryEntry[];
}

export interface CancellationRequestCounts {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
}

export interface AdminCancellationRequestsResponse {
  requests: CancellationRequestRecord[];
  counts: CancellationRequestCounts;
  version: number;
  serverTimeIso: string;
}

export interface BulkPublishResponse {
  version: number;
  products: Product[];
  updatedCount: number;
  unchangedCount: number;
  historyEntries: PriceHistoryEntry[];
  livePrices: LivePriceDoc[];
  batchId: string;
  serverTimeIso: string;
}

export interface RestorePriceResponse {
  version: number;
  product: Product;
  products: Product[];
  historyEntry: PriceHistoryEntry;
  livePrice: LivePriceDoc;
  serverTimeIso: string;
}

export interface ValidateOrderPricesResponse {
  valid: boolean;
  changes: CartPriceChange[];
  stockValid?: boolean;
  shortages?: Array<{
    productId: string;
    productName: string;
    requested: number;
    available: number;
    unit: string;
    reason: string;
  }>;
  serverTimeIso: string;
  version: number;
}

export interface OrderStageCounts {
  pendingConfirmation?: number;
  main: number;
  pending: number;
  approved: number;
  cancelled: number;
  total: number;
}

export interface ServerBusinessHoursResponse {
  isOpen: boolean;
  openHour: number;
  closeHour: number;
  timezone: string;
  formattedIST: string;
  nextChangeIso: string;
  nextChangeLabel: string;
  confirmationEligibleIso: string;
  afterHoursNoticeHi: string;
  serverTimeIso?: string;
}

export interface AdminOrdersResponse {
  orders: OrderRecord[];
  counts: OrderStageCounts;
  version: number;
  serverTimeIso: string;
  reconciledCount: number;
}

export interface LookupOrderUpdate {
  id: string;
  status: OrderStatus;
  approvalStage?: OrderApprovalStage;
  pendingApprovalDueAt?: string;
  movedToPendingAt?: string;
  approvedAt?: string;
  confirmedAt?: string;
  statusUpdatedAt?: string;
  deliverySlot?: DeliverySlot;
  estimatedDeliveryText?: string;
  cancellationRequestId?: string;
  cancellationRequestStatus?: 'pending' | 'approved' | 'rejected';
  cancellationRequested?: boolean;
  cancellationRequestedAt?: string;
  cancellationReason?: string;
  cancellationCustomerRemarks?: string;
  cancellationAdminRemark?: string;
  cancellationDecidedAt?: string;
  cancellationDecidedBy?: string;
  cancellationNotificationHi?: string;
  cancellationNotificationAt?: string;
  previousOrderStatus?: OrderStatus;
  previousApprovalStage?: OrderApprovalStage;
  cancelledAt?: string;
  cancelledBy?: 'customer' | 'admin';
  customerNotifiedAt?: string;
  whatsappOpenedAt?: string;
  placedOutsideHours?: boolean;
  confirmationEligibleAt?: string;
  priceRevision?: OrderPriceRevision;
  priceRevisionRequestedAt?: string;
  customerPriceApprovalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  customerPriceDecisionAt?: string;
  subtotal?: number;
  discount?: number;
  total?: number;
  items?: OrderRecord['items'];
}

export const storeApi = {
  getVersion: () => apiRequest<StoreVersionResponse>('/api/store/version'),

  getPublicSnapshot: () =>
    apiRequest<PublicStoreSnapshot>('/api/store/public'),

  seedOnce: (payload: {
    categories: Category[];
    products: Product[];
    banners: BannerItem[];
    offers: PromoOffer[];
    settings: StoreSettings;
  }) =>
    apiRequest<PublicStoreSnapshot>('/api/store/seed', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createOrder: (
    order: OrderRecord,
    appliedOfferIds: string[],
    clientInfo?: {
      clientPlatform?: string;
      clientVersionCode?: number;
      clientVersionName?: string;
    }
  ) =>
    apiRequest<{
      order: OrderRecord;
      version: number;
      offers: PromoOffer[];
      serverTimeIso?: string;
      deduplicated?: boolean;
    }>('/api/orders', {
      method: 'POST',
      headers: clientInfo?.clientPlatform
        ? {
            'x-vegify-platform': clientInfo.clientPlatform,
            ...(clientInfo.clientVersionCode
              ? { 'x-vegify-version-code': String(clientInfo.clientVersionCode) }
              : {}),
            ...(clientInfo.clientVersionName
              ? { 'x-vegify-version-name': clientInfo.clientVersionName }
              : {}),
          }
        : undefined,
      body: JSON.stringify({
        order,
        appliedOfferIds,
        clientPlatform: clientInfo?.clientPlatform,
        clientVersionCode: clientInfo?.clientVersionCode,
        clientVersionName: clientInfo?.clientVersionName,
      }),
    }),

  getAppUpdateConfig: () =>
    apiRequest<{ appUpdateConfig: AppUpdateConfig }>('/api/store/app-update'),

  saveAppUpdateConfig: (token: string, config: AppUpdateConfig) =>
    apiRequest<{ version: number; appUpdateConfig: AppUpdateConfig }>(
      '/api/admin/app-update',
      {
        method: 'PUT',
        body: JSON.stringify({ appUpdateConfig: config }),
      },
      token
    ),

  lookupOrders: (orderIds: string[]) =>
    apiRequest<{ orders: LookupOrderUpdate[]; serverTimeIso?: string }>(
      '/api/orders/lookup',
      {
        method: 'POST',
        body: JSON.stringify({ orderIds }),
      }
    ),

  markOrderWhatsAppOpened: (orderId: string, phone: string) =>
    apiRequest<{ ok: boolean; whatsappOpenedAt: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/whatsapp-opened`,
      {
        method: 'POST',
        body: JSON.stringify({ phone }),
      }
    ),

  submitCancellationRequest: (
    orderId: string,
    payload: {
      phone: string;
      reason: string;
      customerRemarks?: string;
      requestId?: string;
      ownerUid?: string;
    }
  ) =>
    apiRequest<{
      request: CancellationRequestRecord;
      order: OrderRecord;
      version: number;
      noticeHi: string;
      serverTimeIso: string;
    }>(`/api/orders/${encodeURIComponent(orderId)}/cancellation-request`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelOrderByCustomer: (orderId: string, phone: string, reason?: string) =>
    apiRequest<{
      request?: CancellationRequestRecord;
      order: OrderRecord;
      version: number;
      noticeHi?: string;
    }>(`/api/orders/${encodeURIComponent(orderId)}/cancellation-request`, {
      method: 'POST',
      body: JSON.stringify({ phone, reason }),
    }),

  // Protected Admin persistence routes
  getAdminSnapshot: (token: string) =>
    apiRequest<AdminStoreSnapshot>('/api/admin/store/snapshot', {}, token),

  getAdminOrders: (token: string) =>
    apiRequest<AdminOrdersResponse>('/api/admin/orders', {}, token),

  reconcileAdminOrders: (token: string) =>
    apiRequest<AdminOrdersResponse>(
      '/api/admin/orders/reconcile',
      { method: 'POST' },
      token
    ),

  approveOrder: (token: string, orderId: string) =>
    apiRequest<{
      version: number;
      order: OrderRecord;
      serverTimeIso: string;
      deduplicated?: boolean;
    }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/approve`,
      { method: 'POST' },
      token
    ),

  cancelOrderByAdmin: (token: string, orderId: string, reason?: string) =>
    apiRequest<{
      version: number;
      order: OrderRecord;
      cancellationRequests?: CancellationRequestRecord[];
      serverTimeIso: string;
      deduplicated?: boolean;
    }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token
    ),

  getAdminCancellationRequests: (token: string) =>
    apiRequest<AdminCancellationRequestsResponse>(
      '/api/admin/cancellation-requests',
      {},
      token
    ),

  approveCancellationRequest: (
    token: string,
    requestId: string,
    adminRemark?: string
  ) =>
    apiRequest<{
      request: CancellationRequestRecord;
      order: OrderRecord;
      version: number;
      noticeHi: string;
      serverTimeIso: string;
    }>(
      `/api/admin/cancellation-requests/${encodeURIComponent(requestId)}/approve`,
      { method: 'POST', body: JSON.stringify({ adminRemark }) },
      token
    ),

  rejectCancellationRequest: (
    token: string,
    requestId: string,
    adminRemark?: string
  ) =>
    apiRequest<{
      request: CancellationRequestRecord;
      order: OrderRecord;
      version: number;
      noticeHi: string;
      serverTimeIso: string;
    }>(
      `/api/admin/cancellation-requests/${encodeURIComponent(requestId)}/reject`,
      { method: 'POST', body: JSON.stringify({ adminRemark }) },
      token
    ),

  saveCategories: (token: string, categories: Category[]) =>
    apiRequest<{ version: number; categories: Category[] }>(
      '/api/admin/store/categories',
      { method: 'PUT', body: JSON.stringify({ categories }) },
      token
    ),

  saveProducts: (token: string, products: Product[]) =>
    apiRequest<{ version: number; products: Product[] }>(
      '/api/admin/store/products',
      { method: 'PUT', body: JSON.stringify({ products }) },
      token
    ),

  saveBanners: (token: string, banners: BannerItem[]) =>
    apiRequest<{ version: number; banners: BannerItem[] }>(
      '/api/admin/store/banners',
      { method: 'PUT', body: JSON.stringify({ banners }) },
      token
    ),

  saveOffers: (token: string, offers: PromoOffer[]) =>
    apiRequest<{ version: number; offers: PromoOffer[] }>(
      '/api/admin/store/offers',
      { method: 'PUT', body: JSON.stringify({ offers }) },
      token
    ),

  saveSettings: (token: string, settings: StoreSettings) =>
    apiRequest<{ version: number; settings: StoreSettings }>(
      '/api/admin/store/settings',
      { method: 'PUT', body: JSON.stringify({ settings }) },
      token
    ),

  saveExpenses: (token: string, expenses: BusinessExpense[]) =>
    apiRequest<{ version: number; expenses: BusinessExpense[] }>(
      '/api/admin/store/expenses',
      { method: 'PUT', body: JSON.stringify({ expenses }) },
      token
    ),

  updateOrderStatus: (token: string, orderId: string, status: OrderStatus) =>
    apiRequest<{ version: number; order: OrderRecord; serverTimeIso?: string }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      token
    ),

  rescheduleOrderSlot: (
    token: string,
    orderId: string,
    deliverySlot: DeliverySlot
  ) =>
    apiRequest<{ version: number; order: OrderRecord }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/slot`,
      { method: 'PATCH', body: JSON.stringify({ deliverySlot }) },
      token
    ),

  validateOrderPrices: (
    items: Array<{
      productId: string;
      name: string;
      hindiName?: string;
      variantLabel: string;
      quantity: number;
      unitPrice: number;
      selection?: unknown;
    }>
  ) =>
    apiRequest<ValidateOrderPricesResponse>('/api/orders/validate-prices', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  getPriceHistory: (token: string, productId?: string, limit = 500) => {
    const qs = new URLSearchParams();
    if (productId) qs.set('productId', productId);
    qs.set('limit', String(limit));
    return apiRequest<{
      history: PriceHistoryEntry[];
      total: number;
      serverTimeIso: string;
    }>(`/api/admin/prices/history?${qs.toString()}`, {}, token);
  },

  publishBulkPrices: (
    token: string,
    updates: BulkPriceUpdateItem[],
    source: PriceHistorySource,
    adminLabel?: string
  ) =>
    apiRequest<BulkPublishResponse>(
      '/api/admin/prices/bulk-publish',
      {
        method: 'POST',
        body: JSON.stringify({ updates, source, adminLabel }),
      },
      token
    ),

  restoreProductPrice: (
    token: string,
    historyId: string,
    adminLabel?: string,
    note?: string
  ) =>
    apiRequest<RestorePriceResponse>(
      '/api/admin/prices/restore',
      {
        method: 'POST',
        body: JSON.stringify({ historyId, adminLabel, note }),
      },
      token
    ),

  getBusinessHours: () =>
    apiRequest<ServerBusinessHoursResponse>('/api/store/business-hours'),

  recalculateOrder: (token: string, orderId: string) =>
    apiRequest<{
      orderId: string;
      revision: OrderPriceRevision;
      businessHours: ServerBusinessHoursResponse;
      serverTimeIso: string;
    }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/recalculate`,
      { method: 'POST' },
      token
    ),

  requestPriceApproval: (token: string, orderId: string, note?: string) =>
    apiRequest<{
      version: number;
      order: OrderRecord;
      revision: OrderPriceRevision;
      serverTimeIso: string;
    }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/request-price-approval`,
      { method: 'POST', body: JSON.stringify({ note }) },
      token
    ),

  submitOrderPriceDecision: (
    orderId: string,
    phone: string,
    decision: 'approve' | 'reject',
    reason?: string
  ) =>
    apiRequest<{
      version: number;
      order: OrderRecord;
      serverTimeIso: string;
    }>(`/api/orders/${encodeURIComponent(orderId)}/price-decision`, {
      method: 'POST',
      body: JSON.stringify({ phone, decision, reason }),
    }),
};
