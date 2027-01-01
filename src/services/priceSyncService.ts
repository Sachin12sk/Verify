import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { LivePriceDoc, PriceHistoryEntry, UnitType } from '../types/store';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const LIVE_PRICES_COLLECTION = 'live_prices';
const PRICE_HISTORY_COLLECTION = 'price_history';
const VERIFIED_ADMIN_EMAIL = 'ashuofficial2093@gmail.com';
const MAX_BATCH_OPS = 400; // safely below Firestore 500-op batch ceiling
const LIVE_PRICES_MAX_DOCS = 250;
const LIVE_PRICES_CACHE_TTL_MS = 60 * 1000;

let cachedLivePrices: { fetchedAtMs: number; items: LivePriceDoc[] } | null = null;

function parseLivePriceSnap(d: Record<string, unknown>): LivePriceDoc | null {
  if (
    typeof d.productId === 'string' &&
    typeof d.pricePerUnit === 'number' &&
    d.pricePerUnit > 0 &&
    typeof d.mrpPerUnit === 'number' &&
    typeof d.updatedAtMs === 'number'
  ) {
    return {
      productId: d.productId,
      pricePerUnit: d.pricePerUnit,
      mrpPerUnit: d.mrpPerUnit,
      unit: (typeof d.unit === 'string' ? d.unit : 'kg') as UnitType,
      updatedAtMs: d.updatedAtMs,
      updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : undefined,
    };
  }
  return null;
}

export interface FirestorePriceSyncResult {
  synced: boolean;
  livePricesWritten: number;
  historyEntriesWritten: number;
  reason?: string;
}

export function isSignedInVerifiedAdmin(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return (
    user.emailVerified === true &&
    user.email?.toLowerCase() === VERIFIED_ADMIN_EMAIL
  );
}

/**
 * Publishes updated live prices (and immutable price history audit entries) to Firebase Firestore
 * in safe <=400-operation chunks so open web tabs and Android APKs refresh instantly without rebuilds.
 */
export async function publishLivePricesToFirestore(
  liveUpdates: LivePriceDoc[],
  historyEntries: PriceHistoryEntry[],
  adminLabel: string
): Promise<FirestorePriceSyncResult> {
  if (!auth.currentUser) {
    return {
      synced: false,
      livePricesWritten: 0,
      historyEntriesWritten: 0,
      reason: 'Not signed in with Google Admin account for Firestore live sync.',
    };
  }
  if (!isSignedInVerifiedAdmin()) {
    return {
      synced: false,
      livePricesWritten: 0,
      historyEntriesWritten: 0,
      reason: `Signed in as ${auth.currentUser.email ?? 'unknown'}, which does not match verified Admin cloud sync.`,
    };
  }

  const sanitizedBy = adminLabel.slice(0, 128);
  const ops: Array<{
    kind: 'live' | 'history';
    id: string;
    payload: Record<string, unknown>;
  }> = [];

  for (const item of liveUpdates) {
    if (!/^[a-zA-Z0-9_-]+$/.test(item.productId)) continue;
    const pricePerUnit = Math.round(item.pricePerUnit * 100) / 100;
    const mrpPerUnit = Math.max(
      pricePerUnit,
      Math.round(item.mrpPerUnit * 100) / 100
    );
    ops.push({
      kind: 'live',
      id: item.productId,
      payload: {
        productId: item.productId,
        pricePerUnit,
        mrpPerUnit,
        unit: String(item.unit).slice(0, 20),
        updatedAtMs: item.updatedAtMs,
        updatedAt: serverTimestamp(),
        updatedBy: sanitizedBy,
      },
    });
  }

  for (const entry of historyEntries) {
    if (!/^[a-zA-Z0-9_-]+$/.test(entry.id)) continue;
    if (!/^[a-zA-Z0-9_-]+$/.test(entry.productId)) continue;
    ops.push({
      kind: 'history',
      id: entry.id,
      payload: {
        id: entry.id,
        productId: entry.productId,
        productName: entry.productName.slice(0, 200),
        ...(entry.hindiName ? { hindiName: entry.hindiName.slice(0, 200) } : {}),
        unit: entry.unit.slice(0, 20),
        previousPrice: Math.round(entry.previousPrice * 100) / 100,
        newPrice: Math.round(entry.newPrice * 100) / 100,
        ...(typeof entry.previousMrp === 'number'
          ? { previousMrp: Math.round(entry.previousMrp * 100) / 100 }
          : {}),
        ...(typeof entry.newMrp === 'number'
          ? { newMrp: Math.round(entry.newMrp * 100) / 100 }
          : {}),
        changedAtIso: entry.changedAtIso,
        changedAtMs: entry.changedAtMs,
        changedAt: serverTimestamp(),
        changedBy: entry.changedBy.slice(0, 160),
        source: entry.source,
        ...(entry.batchId ? { batchId: entry.batchId.slice(0, 128) } : {}),
        ...(entry.note ? { note: entry.note.slice(0, 300) } : {}),
      },
    });
  }

  if (ops.length === 0) {
    return { synced: true, livePricesWritten: 0, historyEntriesWritten: 0 };
  }

  let livePricesWritten = 0;
  let historyEntriesWritten = 0;

  try {
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      const chunk = ops.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.kind === 'live') {
          batch.set(doc(db, LIVE_PRICES_COLLECTION, op.id), op.payload);
          livePricesWritten += 1;
        } else {
          batch.set(doc(db, PRICE_HISTORY_COLLECTION, op.id), op.payload);
          historyEntriesWritten += 1;
        }
      }
      await batch.commit();
    }
    cachedLivePrices = null;
    return { synced: true, livePricesWritten, historyEntriesWritten };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, LIVE_PRICES_COLLECTION);
  }
}

/**
 * One-time TTL-cached read of live_prices for non-streaming clients (minimizes Firestore read units).
 */
export async function fetchLivePricesCached(
  ttlMs = LIVE_PRICES_CACHE_TTL_MS
): Promise<LivePriceDoc[]> {
  const now = Date.now();
  if (cachedLivePrices && now - cachedLivePrices.fetchedAtMs < ttlMs) {
    return cachedLivePrices.items;
  }
  const q = query(collection(db, LIVE_PRICES_COLLECTION), limit(LIVE_PRICES_MAX_DOCS));
  const snapshot = await getDocs(q);
  const items: LivePriceDoc[] = [];
  snapshot.forEach((snap) => {
    const parsed = parseLivePriceSnap(snap.data() as Record<string, unknown>);
    if (parsed) items.push(parsed);
  });
  cachedLivePrices = { fetchedAtMs: now, items };
  return items;
}

/**
 * Scoped real-time Firestore live price listener.
 * Attach only during active checkout (CartDrawer open) or Admin Console sessions
 * so idle storefront browsing does not consume persistent Firestore listener quota.
 */
export function subscribeLivePrices(
  onUpdate: (docs: LivePriceDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, LIVE_PRICES_COLLECTION), limit(LIVE_PRICES_MAX_DOCS));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: LivePriceDoc[] = [];
      snapshot.forEach((snap) => {
        const parsed = parseLivePriceSnap(snap.data() as Record<string, unknown>);
        if (parsed) items.push(parsed);
      });
      cachedLivePrices = { fetchedAtMs: Date.now(), items };
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, LIVE_PRICES_COLLECTION);
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
