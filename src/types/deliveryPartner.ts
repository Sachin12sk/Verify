import { CancellationRequestStatus, OrderStatus, PaymentMethod } from './store';

export const ATTENDANCE_REQUIRED_MESSAGE_HI =
  'कृपया पहले अपनी Attendance लगाएँ।';

export const PARTNER_ORDER_ACCEPTED_STATUS: OrderStatus =
  'Accepted by Delivery Partner';

export type DeliveryDutyStatus = 'on_duty' | 'off_duty';

export interface DeliveryOrderHistoryEntry {
  at: string;
  actor: string;
  actorRole: 'admin' | 'delivery_partner' | 'customer' | 'system';
  action: string;
  status: string;
  note?: string;
}

export interface DeliveryPartnerPublic {
  partnerId: string;
  fullName: string;
  phone: string;
  vehicleInfo?: string;
  area?: string;
  isActive: boolean;
  dutyStatus: DeliveryDutyStatus;
  activeAttendanceId?: string | null;
  lastCheckInAt?: string | null;
  lastCheckOutAt?: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  passwordUpdatedAt?: string;
  // Admin overview enrichments (optional)
  activeAssignedOrdersCount?: number;
  receivedOrdersCount?: number;
  deliveredTodayCount?: number;
  completedTotalCount?: number;
  cancelledCount?: number;
  pendingCancellationCount?: number;
}

export interface DeliveryAttendanceRecord {
  id: string;
  partnerId: string;
  partnerName: string;
  /** IST date key in YYYY-MM-DD */
  dateKey: string;
  checkInAt: string;
  checkInAtMs: number;
  checkOutAt?: string | null;
  checkOutAtMs?: number | null;
  durationMinutes?: number | null;
  status: 'on_duty' | 'completed';
  note?: string;
}

export interface DeliveryPartnerSession {
  token: string;
  expiresAt: number;
  partner: DeliveryPartnerPublic;
  dutyStatus: DeliveryDutyStatus;
  activeAttendance: DeliveryAttendanceRecord | null;
  serverTimeIso: string;
}

export interface DeliveryPartnerOrderItem {
  productId: string;
  name: string;
  hindiName?: string;
  variantLabel: string;
  quantity: number;
  lineTotal: number;
}

export interface DeliveryPartnerOrder {
  id: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  street: string;
  areaMohalla: string;
  city?: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  total: number;
  totalWeightKg: number;
  estimatedDeliveryText: string;
  items: DeliveryPartnerOrderItem[];
  gpsLat?: number;
  gpsLng?: number;
  googleMapsUrl?: string;
  assignedPartnerId: string;
  assignedPartnerName?: string;
  assignedPartnerDetails?: {
    partnerId: string;
    fullName: string;
    phone?: string;
    vehicleInfo?: string;
    area?: string;
    dutyStatus?: 'on_duty' | 'off_duty';
  };
  assignedAt?: string;
  partnerAcceptedAt?: string;
  partnerStartedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancellationRequestId?: string;
  cancellationRequestStatus?: CancellationRequestStatus;
  cancellationReason?: string;
  cancellationAdminRemark?: string;
  cancellationRequestedAt?: string;
  cancellationRequestedByRole?: 'customer' | 'delivery_partner';
  deliveryHistory?: DeliveryOrderHistoryEntry[];
  createdAt: string;
}

export interface DeliveryPartnerCancellationRequest {
  id: string;
  orderId: string;
  customerName: string;
  orderAmount: number;
  paymentMethod?: PaymentMethod;
  currentOrderStatus: OrderStatus;
  previousOrderStatus: OrderStatus;
  reason: string;
  customerRemarks?: string;
  status: CancellationRequestStatus;
  requestedAt: string;
  adminRemark?: string;
  decidedAt?: string;
  decidedBy?: string;
  requestedByRole?: 'customer' | 'delivery_partner';
  requestedByPartnerId?: string;
  requestedByPartnerName?: string;
  updatedAt: string;
}

export interface DeliveryAttendanceStatusResponse {
  dutyStatus: DeliveryDutyStatus;
  attendanceMarked: boolean;
  activeAttendance: DeliveryAttendanceRecord | null;
  todayRecords: DeliveryAttendanceRecord[];
  todayDateKey: string;
  serverTimeIso: string;
  noticeHi: string | null;
}

export interface DeliveryPartnerOrdersResponse {
  orders: DeliveryPartnerOrder[];
  cancellationRequests: DeliveryPartnerCancellationRequest[];
  dutyStatus: DeliveryDutyStatus;
  attendanceMarked: boolean;
  attendanceNoticeHi: string | null;
  serverTimeIso: string;
}

export interface AdminDeliveryOverviewResponse {
  partners: DeliveryPartnerPublic[];
  summary: {
    totalPartners: number;
    activePartners: number;
    onDutyPartners: number;
    inactivePartners: number;
    activeDeliveries: number;
    completedDeliveries: number;
    cancelledDeliveries: number;
    unassignedApprovedOrders: number;
    pendingPartnerCancellations: number;
  };
  approvedOrders: DeliveryPartnerOrder[];
  activeDeliveries: DeliveryPartnerOrder[];
  completedDeliveries: DeliveryPartnerOrder[];
  cancelledDeliveries: DeliveryPartnerOrder[];
  cancellationRequests: DeliveryPartnerCancellationRequest[];
  serverTimeIso: string;
}

export interface PartnerLiveLocation {
  orderId: string;
  partnerId: string;
  partnerName: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  heading?: number;
  speedKmh?: number;
  isTrackingActive: boolean;
  stopReason?: string;
  stoppedAt?: string;
  updatedAt: string;
  updatedAtMs: number;
}

export interface LiveDeliveryTrackingEntry {
  orderId: string;
  orderStatus: string;
  partnerId: string;
  partnerName: string;
  partnerPhone: string;
  customerName: string;
  customerAddress: string;
  customerLat?: number;
  customerLng?: number;
  partnerLat?: number;
  partnerLng?: number;
  accuracyMeters?: number;
  heading?: number;
  speedKmh?: number;
  isTrackingActive: boolean;
  stopReason?: string;
  stoppedAt?: string;
  lastLocationAt?: string;
  lastLocationAtMs?: number;
  googleMapsUrl?: string;
  partnerStartedAt?: string;
  deliveredAt?: string;
}

export interface LiveDeliveryTrackingResponse {
  active: LiveDeliveryTrackingEntry[];
  recentStopped: LiveDeliveryTrackingEntry[];
  serverTimeIso: string;
}
