import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { LiveDeliveryTrackingEntry } from '../types/deliveryPartner';
import { db, handleFirestoreError, OperationType } from './firebase';
import { isValidCoordinatePair } from './geolocationService';
import { isSignedInVerifiedAdmin } from './priceSyncService';

// Track last mirrored payload signature to avoid redundant Firestore writes
const lastMirroredSignatures = new Map<string, string>();

function sanitizeOrderDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function sanitizePartnerDocId(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : '';
}

/**
 * Mirrors active/stopped delivery tracking snapshots to Firestore (/delivery_tracking/{orderId})
 * ONLY when a verified Main Admin Google session is active AND the coordinates/status changed.
 * Never writes continuously when idle or when no coordinates exist.
 */
export async function mirrorDeliveryTrackingToFirestore(
  entry: LiveDeliveryTrackingEntry
): Promise<boolean> {
  if (!isSignedInVerifiedAdmin()) return false;
  const orderId = sanitizeOrderDocId(entry.orderId);
  const partnerId = sanitizePartnerDocId(entry.partnerId);
  if (!orderId || !partnerId) return false;
  if (!isValidCoordinatePair(entry.partnerLat, entry.partnerLng)) return false;

  const signature = `${entry.partnerLat}|${entry.partnerLng}|${entry.orderStatus}|${entry.isTrackingActive}|${entry.lastLocationAtMs ?? 0}`;
  if (lastMirroredSignatures.get(orderId) === signature) {
    return false;
  }

  const path = `delivery_tracking/${orderId}`;
  const ref = doc(db, 'delivery_tracking', orderId);
  const payload: Record<string, unknown> = {
    orderId,
    partnerId,
    partnerName: entry.partnerName.trim().slice(0, 120),
    orderStatus: entry.orderStatus.trim().slice(0, 64),
    partnerLat: Number(entry.partnerLat!.toFixed(6)),
    partnerLng: Number(entry.partnerLng!.toFixed(6)),
    isTrackingActive: Boolean(entry.isTrackingActive),
    lastLocationAt: (entry.lastLocationAt || new Date().toISOString()).slice(0, 64),
    lastLocationAtMs: Math.max(1, Number(entry.lastLocationAtMs) || Date.now()),
    updatedAt: serverTimestamp(),
  };
  if (typeof entry.accuracyMeters === 'number' && entry.accuracyMeters >= 0 && entry.accuracyMeters <= 50000) {
    payload.accuracyMeters = Math.round(entry.accuracyMeters);
  }
  if (typeof entry.heading === 'number' && entry.heading >= 0 && entry.heading <= 360) {
    payload.heading = Math.round(entry.heading);
  }
  if (typeof entry.speedKmh === 'number' && entry.speedKmh >= 0 && entry.speedKmh <= 300) {
    payload.speedKmh = Number(entry.speedKmh.toFixed(1));
  }
  if (isValidCoordinatePair(entry.customerLat, entry.customerLng)) {
    payload.customerLat = Number(entry.customerLat!.toFixed(6));
    payload.customerLng = Number(entry.customerLng!.toFixed(6));
  }
  if (entry.customerAddress) {
    payload.customerAddress = entry.customerAddress.trim().slice(0, 400);
  }
  if (entry.stopReason) {
    payload.stopReason = entry.stopReason.trim().slice(0, 120);
  }
  if (entry.stoppedAt) {
    payload.stoppedAt = entry.stoppedAt.trim().slice(0, 64);
  }

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    lastMirroredSignatures.set(orderId, signature);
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
