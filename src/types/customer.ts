import { Timestamp } from 'firebase/firestore';
import {
  DeliveryAddress,
  DeliverySlot,
  OrderApprovalStage,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
} from '../types/store';

export interface CustomerProfile {
  uid: string;
  fullName: string;
  email: string;
  mobileNumber: string;
  defaultAddressId?: string;
  defaultAddress: string;
  areaMohalla: string;
  city: string;
  gpsLat?: number;
  gpsLng?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomerProfileInput {
  fullName: string;
  mobileNumber: string;
  defaultAddressId?: string;
  defaultAddress: string;
  areaMohalla: string;
  city: string;
  gpsLat?: number;
  gpsLng?: number;
}

export interface SavedCustomerAddress {
  id: string;
  ownerUid: string;
  label: string;
  recipientName: string;
  mobileNumber: string;
  fullAddress: string;
  areaMohalla: string;
  city: string;
  postalCode: string;
  gpsLat?: number;
  gpsLng?: number;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SavedAddressInput {
  label: string;
  recipientName?: string;
  mobileNumber?: string;
  fullAddress: string;
  areaMohalla: string;
  city: string;
  postalCode?: string;
  gpsLat?: number;
  gpsLng?: number;
  isDefault?: boolean;
}

export interface FirestoreCustomerOrderDoc {
  id: string;
  ownerUid: string;
  status: OrderStatus;
  approvalStage: OrderApprovalStage;
  customerName: string;
  customerPhone: string;
  fullAddress: string;
  areaMohalla: string;
  city?: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  totalWeightKg: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  promoCode?: string;
  estimatedDeliveryText: string;
  deliverySlotJson?: string;
  whatsappUrl?: string;
  whatsappMessage?: string;
  whatsappOpenedAt?: string;
  items: Array<{
    productId: string;
    name: string;
    hindiName?: string;
    variantLabel: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    weightKg: number;
    imageSrc: string;
    imageAlt: string;
  }>;
  cancellationRequestId?: string;
  cancellationRequestStatus?: 'pending' | 'approved' | 'rejected';
  cancellationRequested?: boolean;
  cancellationRequestedAt?: string;
  cancellationCustomerRemarks?: string;
  cancellationAdminRemark?: string;
  cancellationDecidedAt?: string;
  cancellationDecidedBy?: string;
  cancellationNotificationHi?: string;
  cancellationNotificationAt?: string;
  previousOrderStatus?: OrderStatus;
  previousApprovalStage?: OrderApprovalStage;
  cancelledBy?: 'customer' | 'admin';
  cancellationReason?: string;
  cancelledAt?: string;
  approvedAt?: string;
  confirmedAt?: string;
  placedOutsideHours?: boolean;
  confirmationEligibleAt?: string;
  priceRevisionJson?: string;
  priceRevisionRequestedAt?: string;
  customerPriceApprovalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  customerPriceDecisionAt?: string;
  assignedPartnerId?: string;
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
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export function savedAddressToDeliveryAddress(
  addr: SavedCustomerAddress
): DeliveryAddress {
  return {
    id: addr.id,
    label: addr.label,
    area: addr.areaMohalla,
    street: addr.fullAddress,
    city: addr.city,
    postalCode: addr.postalCode || '',
    etaMinutes: 25,
    recipientName: addr.recipientName || undefined,
    phone: addr.mobileNumber || undefined,
  };
}

export function firestoreOrderToOrderRecord(
  docData: FirestoreCustomerOrderDoc
): OrderRecord {
  const createdIso =
    docData.createdAt && typeof docData.createdAt !== 'string'
      ? docData.createdAt.toDate().toISOString()
      : typeof docData.createdAt === 'string'
        ? docData.createdAt
        : new Date().toISOString();

  const updatedIso =
    docData.updatedAt && typeof docData.updatedAt !== 'string'
      ? docData.updatedAt.toDate().toISOString()
      : typeof docData.updatedAt === 'string'
        ? docData.updatedAt
        : createdIso;

  let slot: DeliverySlot = {
    id: `slot-${docData.id}`,
    kind: 'express',
    dateKey: createdIso.slice(0, 10),
    dayLabel: 'Today',
    timeLabel: docData.estimatedDeliveryText,
    shortLabel: docData.estimatedDeliveryText,
    estimatedIso: createdIso,
    available: true,
  };

  if (docData.deliverySlotJson) {
    try {
      const parsed = JSON.parse(docData.deliverySlotJson) as DeliverySlot;
      if (parsed && typeof parsed.shortLabel === 'string') {
        slot = parsed;
      }
    } catch {
      // Fall back to summary slot
    }
  }

  let priceRevision = undefined;
  if (docData.priceRevisionJson) {
    try {
      priceRevision = JSON.parse(docData.priceRevisionJson);
    } catch {
      priceRevision = undefined;
    }
  }

  return {
    id: docData.id,
    ownerUid: docData.ownerUid,
    createdAt: createdIso,
    status: docData.status,
    approvalStage: docData.approvalStage,
    statusUpdatedAt: updatedIso,
    whatsappOpenedAt: docData.whatsappOpenedAt,
    placedOutsideHours: docData.placedOutsideHours,
    confirmationEligibleAt: docData.confirmationEligibleAt,
    confirmedAt: docData.confirmedAt,
    priceRevision,
    priceRevisionRequestedAt: docData.priceRevisionRequestedAt,
    customerPriceApprovalStatus: docData.customerPriceApprovalStatus,
    customerPriceDecisionAt: docData.customerPriceDecisionAt,
    etaMinutes: slot.kind === 'express' ? 60 : 0,
    items: (docData.items || []).map((item) => ({
      productId: item.productId,
      name: item.name,
      hindiName: item.hindiName,
      variantLabel: item.variantLabel,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      weightKg: item.weightKg,
      image: {
        src: item.imageSrc,
        alt: item.imageAlt || item.name,
        x: 50,
        y: 50,
        zoom: 1,
      },
    })),
    address: {
      id: `ord-addr-${docData.id}`,
      label: 'Delivery',
      area: docData.areaMohalla,
      street: docData.fullAddress,
      city: docData.city || '',
      postalCode: '',
      etaMinutes: 60,
      recipientName: docData.customerName,
      phone: docData.customerPhone,
    },
    areaMohalla: docData.areaMohalla,
    deliveryInstructions: docData.deliveryInstructions,
    paymentMethod: docData.paymentMethod,
    totalWeightKg: docData.totalWeightKg,
    subtotal: docData.subtotal,
    discount: docData.discount,
    deliveryFee: docData.deliveryFee,
    deliveryBreakdown: {
      totalWeightKg: docData.totalWeightKg,
      extraWeightKg: 0,
      billableExtraKg: 0,
      baseWeightKg: 5,
      baseFee: 20,
      extraFeePerKg: 3,
      extraFeeTotal: 0,
      rawFee: docData.deliveryFee,
      finalFee: docData.deliveryFee,
      waivedByPromo: docData.deliveryFee === 0,
      explanation:
        docData.deliveryFee === 0
          ? 'Free delivery applied'
          : `Delivery charge ₹${docData.deliveryFee}`,
    },
    total: docData.total,
    promoCode: docData.promoCode,
    customerName: docData.customerName,
    customerPhone: docData.customerPhone,
    whatsappMessage: docData.whatsappMessage || '',
    whatsappUrl: docData.whatsappUrl || '',
    deliverySlot: slot,
    estimatedDeliveryText: docData.estimatedDeliveryText,
    approvedAt: docData.approvedAt,
    cancellationRequestId: docData.cancellationRequestId,
    cancellationRequestStatus: docData.cancellationRequestStatus,
    cancellationRequested: docData.cancellationRequested,
    cancellationRequestedAt: docData.cancellationRequestedAt,
    cancellationCustomerRemarks: docData.cancellationCustomerRemarks,
    cancellationAdminRemark: docData.cancellationAdminRemark,
    cancellationDecidedAt: docData.cancellationDecidedAt,
    cancellationDecidedBy: docData.cancellationDecidedBy,
    cancellationNotificationHi: docData.cancellationNotificationHi,
    cancellationNotificationAt: docData.cancellationNotificationAt,
    previousOrderStatus: docData.previousOrderStatus,
    previousApprovalStage: docData.previousApprovalStage,
    cancelledBy: docData.cancelledBy,
    cancellationReason: docData.cancellationReason,
    cancelledAt: docData.cancelledAt,
    assignedPartnerId: docData.assignedPartnerId,
    assignedPartnerName: docData.assignedPartnerName,
    assignedPartnerDetails: docData.assignedPartnerDetails,
    assignedAt: docData.assignedAt,
    partnerAcceptedAt: docData.partnerAcceptedAt,
    partnerStartedAt: docData.partnerStartedAt,
    deliveredAt: docData.deliveredAt,
  };
}
