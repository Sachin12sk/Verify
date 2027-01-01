import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  DeliveryAttendanceRecord,
  DeliveryPartnerPublic,
} from '../types/deliveryPartner';
import { db, handleFirestoreError, OperationType } from './firebase';
import { isSignedInVerifiedAdmin } from './priceSyncService';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned || `dp_${Date.now()}`;
}

function sanitizePartnerDocId(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : `DP_${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Mirrors non-sensitive Delivery Partner metadata (ZERO passwords, salts, or hashes)
 * to Firestore when a verified Main Admin Google account is active.
 * Server-side auth API remains the authoritative credential source.
 */
export async function mirrorDeliveryPartnerToFirestore(
  partner: DeliveryPartnerPublic
): Promise<boolean> {
  if (!isSignedInVerifiedAdmin()) return false;
  const partnerId = sanitizePartnerDocId(partner.partnerId);
  const path = `delivery_partners/${partnerId}`;
  const ref = doc(db, 'delivery_partners', partnerId);
  const mutableFields = {
    fullName: partner.fullName.trim().slice(0, 120),
    phone: partner.phone.trim().slice(0, 20),
    vehicleInfo: (partner.vehicleInfo ?? '').trim().slice(0, 120),
    area: (partner.area ?? '').trim().slice(0, 120),
    isActive: Boolean(partner.isActive),
    dutyStatus: partner.dutyStatus === 'on_duty' ? 'on_duty' : 'off_duty',
    lastCheckInAt: (partner.lastCheckInAt ?? '').trim().slice(0, 64),
    lastCheckOutAt: (partner.lastCheckOutAt ?? '').trim().slice(0, 64),
    createdBy: (partner.createdBy || 'admin').trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        partnerId,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch {
      // Non-blocking mirror: server API remains authoritative
    }
    return false;
  }
}

export async function mirrorDeliveryAttendanceToFirestore(
  record: DeliveryAttendanceRecord
): Promise<boolean> {
  if (!isSignedInVerifiedAdmin()) return false;
  const id = sanitizeId(record.id);
  const partnerId = sanitizePartnerDocId(record.partnerId);
  const path = `delivery_attendance/${id}`;
  const ref = doc(db, 'delivery_attendance', id);
  const mutableFields = {
    partnerName: record.partnerName.trim().slice(0, 120),
    dateKey: record.dateKey.trim().slice(0, 16),
    checkInAt: record.checkInAt.trim().slice(0, 64),
    checkInAtMs: Number(record.checkInAtMs) || Date.now(),
    checkOutAt: (record.checkOutAt ?? '').trim().slice(0, 64),
    checkOutAtMs: typeof record.checkOutAtMs === 'number' ? record.checkOutAtMs : 0,
    durationMinutes:
      typeof record.durationMinutes === 'number' ? Math.max(0, record.durationMinutes) : 0,
    status: record.status === 'on_duty' ? 'on_duty' : 'completed',
    note: (record.note ?? '').trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        id,
        partnerId,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch {
      // Non-blocking mirror
    }
    return false;
  }
}
