import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CustomerProfile,
  CustomerProfileInput,
  FirestoreCustomerOrderDoc,
  firestoreOrderToOrderRecord,
  SavedAddressInput,
  SavedCustomerAddress,
} from '../types/customer';
import {
  CancellationRequestRecord,
  OrderRecord,
} from '../types/store';
import {
  CANCELLATION_REQUEST_APPROVED_HI,
  CANCELLATION_REQUEST_RECEIVED_HI,
  CANCELLATION_REQUEST_REJECTED_HI,
} from './deliverySchedule';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

function assertMatchingUser(uid: string): void {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Authentication required for private customer data.');
  }
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function trimStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function normalizePhone(val: string | undefined): string {
  const cleaned = (val ?? '').replace(/[^0-9+\-\s()]/g, '').trim().slice(0, 20);
  if (!cleaned) return '';
  return cleaned.length >= 7 ? cleaned : '';
}

function isValidCoord(val: number | undefined, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

function tsToIso(val: unknown): string | undefined {
  if (!val) return undefined;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return undefined;
}

function mapProfileDoc(uid: string, data: Record<string, unknown>): CustomerProfile {
  return {
    uid,
    fullName: typeof data.fullName === 'string' ? data.fullName : '',
    email: typeof data.email === 'string' ? data.email : '',
    mobileNumber: typeof data.mobileNumber === 'string' ? data.mobileNumber : '',
    defaultAddressId:
      typeof data.defaultAddressId === 'string' ? data.defaultAddressId : undefined,
    defaultAddress:
      typeof data.defaultAddress === 'string' ? data.defaultAddress : '',
    areaMohalla: typeof data.areaMohalla === 'string' ? data.areaMohalla : '',
    city: typeof data.city === 'string' ? data.city : '',
    gpsLat: typeof data.gpsLat === 'number' ? data.gpsLat : undefined,
    gpsLng: typeof data.gpsLng === 'number' ? data.gpsLng : undefined,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapAddressDoc(
  uid: string,
  id: string,
  data: Record<string, unknown>
): SavedCustomerAddress {
  return {
    id,
    ownerUid: uid,
    label: typeof data.label === 'string' ? data.label : 'Home',
    recipientName:
      typeof data.recipientName === 'string' ? data.recipientName : '',
    mobileNumber:
      typeof data.mobileNumber === 'string' ? data.mobileNumber : '',
    fullAddress: typeof data.fullAddress === 'string' ? data.fullAddress : '',
    areaMohalla: typeof data.areaMohalla === 'string' ? data.areaMohalla : '',
    city: typeof data.city === 'string' ? data.city : '',
    postalCode: typeof data.postalCode === 'string' ? data.postalCode : '',
    gpsLat: typeof data.gpsLat === 'number' ? data.gpsLat : undefined,
    gpsLng: typeof data.gpsLng === 'number' ? data.gpsLng : undefined,
    isDefault: Boolean(data.isDefault),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function ensureCustomerProfile(user: User): Promise<CustomerProfile> {
  const uid = user.uid;
  const path = `customers/${uid}`;
  assertMatchingUser(uid);
  const ref = doc(db, 'customers', uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapProfileDoc(uid, snap.data() as Record<string, unknown>);
    }

    const email = trimStr(user.email ?? '', 254);
    const fullName = trimStr(user.displayName ?? '', 120);
    await setDoc(ref, {
      uid,
      fullName,
      email,
      mobileNumber: '',
      defaultAddress: '',
      areaMohalla: '',
      city: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const created = await getDoc(ref);
    if (created.exists()) {
      return mapProfileDoc(uid, created.data() as Record<string, unknown>);
    }
    return {
      uid,
      fullName,
      email,
      mobileNumber: '',
      defaultAddress: '',
      areaMohalla: '',
      city: '',
    };
  } catch (err) {
    return handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeCustomerProfile(
  uid: string,
  onData: (profile: CustomerProfile | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `customers/${uid}`;
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }
  const ref = doc(db, 'customers', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapProfileDoc(uid, snap.data() as Record<string, unknown>));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function updateCustomerProfile(
  uid: string,
  input: CustomerProfileInput,
  options?: { clearGps?: boolean }
): Promise<void> {
  const path = `customers/${uid}`;
  assertMatchingUser(uid);
  const ref = doc(db, 'customers', uid);

  const payload: Record<string, unknown> = {
    fullName: trimStr(input.fullName, 120),
    mobileNumber: normalizePhone(input.mobileNumber),
    defaultAddress: trimStr(input.defaultAddress, 400),
    areaMohalla: trimStr(input.areaMohalla, 120),
    city: trimStr(input.city, 100),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.defaultAddressId === 'string' && input.defaultAddressId.trim()) {
    payload.defaultAddressId = sanitizeId(input.defaultAddressId);
  }

  if (options?.clearGps) {
    payload.gpsLat = deleteField();
    payload.gpsLng = deleteField();
  } else if (
    isValidCoord(input.gpsLat, -90, 90) &&
    isValidCoord(input.gpsLng, -180, 180)
  ) {
    payload.gpsLat = input.gpsLat;
    payload.gpsLng = input.gpsLng;
  }

  try {
    await updateDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeCustomerAddresses(
  uid: string,
  onData: (addresses: SavedCustomerAddress[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `customers/${uid}/addresses`;
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }
  const q = query(
    collection(db, 'customers', uid, 'addresses'),
    orderBy('updatedAt', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapAddressDoc(uid, d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function saveCustomerAddress(
  uid: string,
  input: SavedAddressInput,
  existingId?: string
): Promise<string> {
  assertMatchingUser(uid);
  const addressId = existingId
    ? sanitizeId(existingId)
    : `addr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `customers/${uid}/addresses/${addressId}`;

  const makeDefault = Boolean(input.isDefault);
  const batch = writeBatch(db);

  try {
    // If setting this address as default, unset other addresses atomically
    if (makeDefault) {
      const existingSnap = await getDocs(
        query(collection(db, 'customers', uid, 'addresses'), limit(25))
      );
      for (const other of existingSnap.docs) {
        if (other.id !== addressId && other.data().isDefault) {
          batch.update(other.ref, {
            isDefault: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    const addrRef = doc(db, 'customers', uid, 'addresses', addressId);
    const baseFields: Record<string, unknown> = {
      label: trimStr(input.label, 40) || 'Home',
      recipientName: trimStr(input.recipientName, 120),
      mobileNumber: normalizePhone(input.mobileNumber),
      fullAddress: trimStr(input.fullAddress, 400),
      areaMohalla: trimStr(input.areaMohalla, 120),
      city: trimStr(input.city, 100) || 'City',
      postalCode: trimStr(input.postalCode, 16),
      isDefault: makeDefault,
      updatedAt: serverTimestamp(),
    };

    if (
      isValidCoord(input.gpsLat, -90, 90) &&
      isValidCoord(input.gpsLng, -180, 180)
    ) {
      baseFields.gpsLat = input.gpsLat;
      baseFields.gpsLng = input.gpsLng;
    }

    if (existingId) {
      batch.update(addrRef, baseFields);
    } else {
      batch.set(addrRef, {
        ...baseFields,
        id: addressId,
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    if (makeDefault) {
      const profileRef = doc(db, 'customers', uid);
      const profilePatch: Record<string, unknown> = {
        defaultAddressId: addressId,
        defaultAddress: trimStr(input.fullAddress, 400),
        areaMohalla: trimStr(input.areaMohalla, 120),
        city: trimStr(input.city, 100) || 'City',
        updatedAt: serverTimestamp(),
      };
      if (
        isValidCoord(input.gpsLat, -90, 90) &&
        isValidCoord(input.gpsLng, -180, 180)
      ) {
        profilePatch.gpsLat = input.gpsLat;
        profilePatch.gpsLng = input.gpsLng;
      }
      batch.update(profileRef, profilePatch);
    }

    await batch.commit();
    return addressId;
  } catch (err) {
    return handleFirestoreError(
      err,
      existingId ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function setDefaultCustomerAddress(
  uid: string,
  address: SavedCustomerAddress
): Promise<void> {
  await saveCustomerAddress(
    uid,
    {
      label: address.label,
      recipientName: address.recipientName,
      mobileNumber: address.mobileNumber,
      fullAddress: address.fullAddress,
      areaMohalla: address.areaMohalla,
      city: address.city,
      postalCode: address.postalCode,
      gpsLat: address.gpsLat,
      gpsLng: address.gpsLng,
      isDefault: true,
    },
    address.id
  );
}

export async function deleteCustomerAddress(
  uid: string,
  addressId: string
): Promise<void> {
  assertMatchingUser(uid);
  const safeId = sanitizeId(addressId);
  const path = `customers/${uid}/addresses/${safeId}`;
  try {
    await deleteDoc(doc(db, 'customers', uid, 'addresses', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeCustomerOrders(
  uid: string,
  onData: (orders: OrderRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `customers/${uid}/orders`;
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }
  const q = query(
    collection(db, 'customers', uid, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const orders = snap.docs.map((d) =>
        firestoreOrderToOrderRecord(d.data() as FirestoreCustomerOrderDoc)
      );
      onData(orders);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function saveCustomerOrder(
  uid: string,
  order: OrderRecord,
  clientInfo?: {
    clientPlatform?: 'web' | 'pwa' | 'pwa-standalone' | 'android-capacitor' | 'ios-capacitor';
    clientVersionCode?: number;
  }
): Promise<void> {
  assertMatchingUser(uid);
  const orderId = sanitizeId(order.id);
  const path = `customers/${uid}/orders/${orderId}`;
  const ref = doc(db, 'customers', uid, 'orders', orderId);

  const phone = normalizePhone(order.customerPhone);
  const safeItems = order.items.slice(0, 50).map((item) => ({
    productId: trimStr(item.productId, 120),
    name: trimStr(item.name, 140),
    hindiName: item.hindiName ? trimStr(item.hindiName, 140) : '',
    variantLabel: trimStr(item.variantLabel, 80),
    quantity: Math.max(1, Math.min(999, Number(item.quantity) || 1)),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    lineTotal: Math.max(0, Number(item.lineTotal) || 0),
    weightKg: Math.max(0, Number(item.weightKg) || 0),
    imageSrc: trimStr(item.image?.src, 500),
    imageAlt: trimStr(item.image?.alt || item.name, 140),
  }));

  const initialStatus =
    order.status === 'Awaiting Confirmation'
      ? 'Awaiting Confirmation'
      : 'Order Received';
  const initialStage =
    initialStatus === 'Awaiting Confirmation' ? 'pending_confirmation' : 'main';

  const payload: Record<string, unknown> = {
    id: orderId,
    ownerUid: uid,
    status: initialStatus,
    approvalStage: initialStage,
    customerName: trimStr(order.customerName, 120) || 'Customer',
    customerPhone: phone.length >= 7 ? phone : '0000000000',
    fullAddress: trimStr(order.address.street, 400) || 'Address provided',
    areaMohalla: trimStr(order.areaMohalla || order.address.area, 120) || 'Area',
    city: trimStr(order.address.city, 100),
    paymentMethod: order.paymentMethod,
    totalWeightKg: Math.max(0, Math.min(500, Number(order.totalWeightKg) || 0)),
    subtotal: Math.max(0, Math.min(500000, Number(order.subtotal) || 0)),
    discount: Math.max(0, Math.min(500000, Number(order.discount) || 0)),
    deliveryFee: Math.max(0, Math.min(50000, Number(order.deliveryFee) || 0)),
    total: Math.max(0, Math.min(500000, Number(order.total) || 0)),
    estimatedDeliveryText:
      trimStr(order.estimatedDeliveryText, 200) || 'Scheduled delivery',
    deliverySlotJson: JSON.stringify(order.deliverySlot).slice(0, 2000),
    whatsappMessage: trimStr(order.whatsappMessage, 6000),
    items: safeItems,
    placedOutsideHours: Boolean(order.placedOutsideHours),
    customerPriceApprovalStatus: order.customerPriceApprovalStatus || 'none',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (clientInfo?.clientPlatform) {
    const normalizedPlatform =
      clientInfo.clientPlatform === 'pwa-standalone'
        ? 'pwa'
        : clientInfo.clientPlatform === 'ios-capacitor'
          ? 'web'
          : clientInfo.clientPlatform;
    payload.clientPlatform = normalizedPlatform;
  }
  if (
    typeof clientInfo?.clientVersionCode === 'number' &&
    Number.isInteger(clientInfo.clientVersionCode) &&
    clientInfo.clientVersionCode >= 1 &&
    clientInfo.clientVersionCode <= 1_000_000
  ) {
    payload.clientVersionCode = clientInfo.clientVersionCode;
  }

  if (order.confirmationEligibleAt) {
    payload.confirmationEligibleAt = trimStr(order.confirmationEligibleAt, 64);
  }
  if (order.deliveryInstructions) {
    payload.deliveryInstructions = trimStr(order.deliveryInstructions, 400);
  }
  if (order.promoCode) {
    payload.promoCode = trimStr(order.promoCode, 40);
  }
  if (order.whatsappUrl && order.whatsappUrl.startsWith('https://wa.me/')) {
    payload.whatsappUrl = order.whatsappUrl.slice(0, 4000);
  }

  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markCustomerOrderWhatsAppOpened(
  uid: string,
  orderId: string
): Promise<void> {
  assertMatchingUser(uid);
  const safeId = sanitizeId(orderId);
  const path = `customers/${uid}/orders/${safeId}`;
  try {
    await updateDoc(doc(db, 'customers', uid, 'orders', safeId), {
      whatsappOpenedAt: new Date().toISOString().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function approveCustomerOrderPriceRevisionInFirestore(
  uid: string,
  orderId: string,
  nextStatus: 'Pending Approval' | 'Awaiting Confirmation'
): Promise<void> {
  assertMatchingUser(uid);
  const safeId = sanitizeId(orderId);
  const path = `customers/${uid}/orders/${safeId}`;
  const nextStage =
    nextStatus === 'Awaiting Confirmation'
      ? 'pending_confirmation'
      : 'pending_approval';
  try {
    await updateDoc(doc(db, 'customers', uid, 'orders', safeId), {
      status: nextStatus,
      approvalStage: nextStage,
      customerPriceApprovalStatus: 'approved',
      customerPriceDecisionAt: new Date().toISOString().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelCustomerOrderInFirestore(
  uid: string,
  orderId: string,
  reason?: string,
  rejectedPriceRevision = false
): Promise<void> {
  assertMatchingUser(uid);
  const safeId = sanitizeId(orderId);
  const path = `customers/${uid}/orders/${safeId}`;
  const patch: Record<string, unknown> = {
    status: 'Cancelled',
    approvalStage: 'cancelled',
    cancelledBy: 'customer',
    cancellationReason: trimStr(reason || 'Requested by customer', 300),
    cancelledAt: new Date().toISOString().slice(0, 64),
    updatedAt: serverTimestamp(),
  };
  if (rejectedPriceRevision) {
    patch.customerPriceApprovalStatus = 'rejected';
    patch.customerPriceDecisionAt = new Date().toISOString().slice(0, 64);
  }
  try {
    await updateDoc(doc(db, 'customers', uid, 'orders', safeId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitCustomerCancellationRequestInFirestore(
  uid: string,
  order: OrderRecord,
  payload: {
    requestId: string;
    reason: string;
    customerRemarks?: string;
    requestedAtIso?: string;
  }
): Promise<void> {
  assertMatchingUser(uid);
  const safeOrderId = sanitizeId(order.id);
  const safeReqId = sanitizeId(payload.requestId);
  const nowIso = (payload.requestedAtIso || new Date().toISOString()).slice(0, 64);
  const reason = trimStr(payload.reason, 300);
  const remarks = trimStr(payload.customerRemarks, 500);
  if (!reason) {
    throw new Error('Cancellation reason is required.');
  }

  const reqRef = doc(db, 'cancellation_requests', safeReqId);
  const orderRef = doc(db, 'customers', uid, 'orders', safeOrderId);

  const itemsSnapshot = (order.items || []).slice(0, 50).map((it) => ({
    productId: trimStr(it.productId, 120),
    name: trimStr(it.snapshotProductName || it.name, 140),
    hindiName: it.hindiName ? trimStr(it.hindiName, 140) : '',
    variantLabel: trimStr(it.variantLabel, 80),
    quantity: Math.max(1, Math.min(999, Number(it.snapshotQuantity ?? it.quantity) || 1)),
    unitPrice: Math.max(0, Number(it.snapshotUnitPrice ?? it.unitPrice) || 0),
    lineTotal: Math.max(0, Number(it.snapshotLineTotal ?? it.lineTotal) || 0),
  }));

  const prevStage = order.approvalStage || 'main';
  const reqDoc: Record<string, unknown> = {
    id: safeReqId,
    orderId: safeOrderId,
    ownerUid: uid,
    customerName: trimStr(order.customerName, 120) || 'Customer',
    customerPhone: normalizePhone(order.customerPhone) || '0000000000',
    orderAmount: Math.max(0, Math.min(500000, Number(order.total) || 0)),
    paymentMethod: order.paymentMethod || 'cod',
    estimatedDeliveryText: trimStr(order.estimatedDeliveryText, 200),
    previousOrderStatus: order.status,
    previousApprovalStage: prevStage,
    currentOrderStatus: 'Cancellation Requested',
    items: itemsSnapshot,
    reason,
    status: 'pending',
    requestedAt: nowIso,
    customerNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (remarks) {
    reqDoc.customerRemarks = remarks;
  }

  const orderPatch: Record<string, unknown> = {
    status: 'Cancellation Requested',
    cancellationRequestId: safeReqId,
    cancellationRequestStatus: 'pending',
    cancellationRequested: true,
    cancellationRequestedAt: nowIso,
    cancellationReason: reason,
    cancellationNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
    previousOrderStatus: order.status,
    previousApprovalStage: prevStage,
    updatedAt: serverTimestamp(),
  };
  if (remarks) {
    orderPatch.cancellationCustomerRemarks = remarks;
  }

  const batch = writeBatch(db);
  batch.set(reqRef, reqDoc);
  batch.update(orderRef, orderPatch);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cancellation_requests/${safeReqId}`);
  }
}

/**
 * Best-effort mirror to Firestore when a verified Firebase Admin Google account
 * is signed in alongside the Admin Console session.
 */
export async function mirrorCancellationDecisionToFirestore(
  request: CancellationRequestRecord,
  decision: 'approved' | 'rejected',
  adminRemark: string,
  decidedBy: string
): Promise<boolean> {
  if (!auth.currentUser || !request.ownerUid) return false;
  const safeReqId = sanitizeId(request.id);
  const safeOrderId = sanitizeId(request.orderId);
  const nowIso = new Date().toISOString().slice(0, 64);
  const trimmedRemark = trimStr(adminRemark, 500);
  const notificationHi =
    decision === 'approved'
      ? CANCELLATION_REQUEST_APPROVED_HI
      : CANCELLATION_REQUEST_REJECTED_HI;
  const nextOrderStatus =
    decision === 'approved' ? 'Cancelled' : request.previousOrderStatus;
  const nextStage =
    decision === 'approved' ? 'cancelled' : request.previousApprovalStage;

  const batch = writeBatch(db);
  batch.update(doc(db, 'cancellation_requests', safeReqId), {
    status: decision,
    currentOrderStatus: nextOrderStatus,
    adminRemark: trimmedRemark,
    decidedAt: nowIso,
    decidedBy: trimStr(decidedBy, 160),
    customerNotificationHi: notificationHi,
    updatedAt: serverTimestamp(),
  });
  const orderPatch: Record<string, unknown> = {
    status: nextOrderStatus,
    approvalStage: nextStage,
    cancellationRequestStatus: decision,
    cancellationAdminRemark: trimmedRemark,
    cancellationDecidedAt: nowIso,
    cancellationDecidedBy: trimStr(decidedBy, 160),
    cancellationNotificationHi: notificationHi,
    cancellationNotificationAt: nowIso,
    updatedAt: serverTimestamp(),
  };
  if (decision === 'approved') {
    orderPatch.cancelledAt = nowIso;
    orderPatch.cancelledBy = 'customer';
  }
  batch.update(doc(db, 'customers', request.ownerUid, 'orders', safeOrderId), orderPatch);

  try {
    await batch.commit();
    return true;
  } catch {
    // Gracefully skip if the browser is not signed in as a Firebase Admin Google user
    return false;
  }
}

/**
 * Best-effort mirror of Admin delivery partner assignment/reassignment directly
 * into the existing `/customers/{uid}/orders/{orderId}` document (no duplicate order doc).
 * Only succeeds when a verified Firebase Admin Google account is signed in.
 */
export async function mirrorOrderAssignmentToFirestore(
  order: Pick<OrderRecord, 'id' | 'ownerUid' | 'status' | 'approvalStage' | 'assignedAt'>,
  partnerDetails: {
    partnerId: string;
    fullName: string;
    phone?: string;
    vehicleInfo?: string;
    area?: string;
    dutyStatus?: 'on_duty' | 'off_duty';
  } | null
): Promise<boolean> {
  if (!auth.currentUser || !order.ownerUid) return false;
  const safeOrderId = sanitizeId(order.id);
  const safeOwnerUid = sanitizeId(order.ownerUid);
  const orderRef = doc(db, 'customers', safeOwnerUid, 'orders', safeOrderId);

  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (partnerDetails && partnerDetails.partnerId) {
    const cleanedPartnerId = partnerDetails.partnerId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32);
    const cleanedName = trimStr(partnerDetails.fullName, 120);
    if (!cleanedPartnerId || cleanedPartnerId.length < 3 || !cleanedName) {
      return false;
    }
    const safeDetails: Record<string, unknown> = {
      partnerId: cleanedPartnerId,
      fullName: cleanedName,
    };
    const phone = normalizePhone(partnerDetails.phone);
    if (phone) safeDetails.phone = phone;
    const vehicle = trimStr(partnerDetails.vehicleInfo, 120);
    if (vehicle) safeDetails.vehicleInfo = vehicle;
    const area = trimStr(partnerDetails.area, 120);
    if (area) safeDetails.area = area;
    if (partnerDetails.dutyStatus === 'on_duty' || partnerDetails.dutyStatus === 'off_duty') {
      safeDetails.dutyStatus = partnerDetails.dutyStatus;
    }

    patch.assignedPartnerId = cleanedPartnerId;
    patch.assignedPartnerName = cleanedName;
    patch.assignedPartnerDetails = safeDetails;
    patch.assignedAt = trimStr(order.assignedAt || new Date().toISOString(), 64);
  } else {
    patch.assignedPartnerId = deleteField();
    patch.assignedPartnerName = deleteField();
    patch.assignedPartnerDetails = deleteField();
    patch.assignedAt = deleteField();
  }

  try {
    await updateDoc(orderRef, patch);
    return true;
  } catch {
    // Gracefully skip if the browser is not signed in as a Firebase Admin Google user
    // or the order was placed as a guest order without a Firestore document.
    return false;
  }
}
