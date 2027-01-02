import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = path.resolve(process.cwd());
const DATA_DIR = process.env.VEGIFY_DATA_DIR
  ? path.resolve(process.env.VEGIFY_DATA_DIR)
  : path.resolve(ROOT_DIR, '.data');
const AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');
const DELIVERY_AUTH_FILE = path.resolve(DATA_DIR, 'delivery-auth.json');
const DB_FILE = path.resolve(DATA_DIR, 'vegify-db.json');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PARTNER_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 min
const RATE_LIMIT_MAX_ATTEMPTS = 8;
const ATTENDANCE_REQUIRED_MESSAGE_HI = 'कृपया पहले अपनी Attendance लगाएँ।';
const MAX_DELIVERY_ATTENDANCE_RECORDS = 5000;
const IS_ISOLATED_STAGING =
  Boolean(process.env.VEGIFY_DATA_DIR) &&
  process.env.VEGIFY_STAGING_LOAD_TEST === '1';
const ORDER_RATE_LIMIT_MAX = IS_ISOLATED_STAGING ? 10000 : 30;
const CANCELLATION_LOCK_NOTICE_HI =
  'एक बार आपका ऑर्डर डिलीवरी के लिए निकल जाने के बाद उसे कैंसिल नहीं किया जा सकता।';
const CANCELLATION_LOCK_NOTICE_EN =
  'Your order is out for delivery and can no longer be cancelled.';
const CANCELLATION_REQUEST_RECEIVED_HI =
  'आपकी कैंसिलेशन रिक्वेस्ट प्राप्त हो गई है। Admin की मंजूरी का इंतजार करें।';
const CANCELLATION_REQUEST_APPROVED_HI =
  'आपकी ऑर्डर कैंसिलेशन रिक्वेस्ट स्वीकार कर ली गई है।';
const CANCELLATION_REQUEST_REJECTED_HI =
  'आपकी ऑर्डर कैंसिलेशन रिक्वेस्ट स्वीकार नहीं की गई है। आपका ऑर्डर अभी Active है।';

const MAIN_TO_PENDING_MS = 30 * 60 * 1000; // 30 minutes
const SERVER_RECONCILE_INTERVAL_MS = 60 * 1000; // Check overdue transitions every 60s

const BUSINESS_TIMEZONE_SERVER = 'Asia/Kolkata';
const DEFAULT_OPEN_HOUR_IST = 9;
const DEFAULT_CLOSE_HOUR_IST = 21;
const AFTER_HOURS_CONFIRMATION_NOTICE_HI =
  'आपका ऑर्डर प्राप्त हो गया है। आपके ऑर्डर की पुष्टि सुबह 9 बजे के बाद स्टॉक और आज के बाजार भाव की जाँच के बाद की जाएगी।';
const BUSINESS_HOURS_LOCK_MESSAGE =
  'Order confirmation is only permitted between 9:00 AM and 9:00 PM IST. Pending orders are preserved safely for 9:00 AM IST.';

const VALID_ORDER_STATUSES = new Set([
  'Order Received',
  'Awaiting Confirmation',
  'Pending Approval',
  'Awaiting Price Approval',
  'Confirmed',
  'Approved',
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
  'Cancellation Requested',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
]);

const APPROVED_FULFILLMENT_STATUSES = new Set([
  'Confirmed',
  'Approved',
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
  'Out for Delivery',
  'Delivered',
]);

const CANCELLABLE_STATUSES = new Set([
  'Order Received',
  'Awaiting Confirmation',
  'Pending Approval',
  'Awaiting Price Approval',
  'Confirmed',
  'Approved',
  'Order Accepted',
  'Preparing Order',
  'Accepted by Delivery Partner',
]);

const DISPATCHED_LOCK_STATUSES = new Set(['Out for Delivery', 'Delivered']);

const CAPACITOR_ALLOWED_ORIGINS = new Set([
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
]);

interface StoredAuthRecord {
  adminId: string;
  salt: string;
  hash: string;
  updatedAt: string;
  isTemporary: boolean;
}

interface AdminSession {
  adminId: string;
  createdAt: number;
  expiresAt: number;
}

interface StoredPartnerAuthRecord {
  partnerId: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

interface PartnerSession {
  role: 'delivery_partner';
  partnerId: string;
  createdAt: number;
  expiresAt: number;
}

interface StoreDatabase {
  initialized: boolean;
  version: number;
  updatedAt: string;
  nextOrderSeq: number;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  banners: Array<Record<string, unknown>>;
  offers: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  cancellationRequests: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  priceHistory: Array<Record<string, unknown>>;
  deliveryPartners: Array<Record<string, unknown>>;
  deliveryAttendance: Array<Record<string, unknown>>;
  deliveryTracking: Record<string, Record<string, unknown>>;
  settings: Record<string, unknown> | null;
  appUpdateConfig: ServerAppUpdateConfig;
}

interface ServerAppUpdateConfig {
  latestVersionName: string;
  latestVersionCode: number;
  minimumSupportedVersionCode: number;
  apkDownloadUrl: string;
  updateNoticeTitle: string;
  updateNoticeMessage: string;
  forceUpdateEnabled: boolean;
  optionalUpdateEnabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

const DEFAULT_SERVER_APP_UPDATE_TITLE_HI = 'VEGIFY ऐप अपडेट करना जरूरी है';
const DEFAULT_SERVER_APP_UPDATE_MESSAGE_HI =
  'आप VEGIFY का पुराना वर्जन इस्तेमाल कर रहे हैं। बेहतर अनुभव, नए फीचर्स और सुरक्षित ऑर्डर के लिए कृपया अपना ऐप अपडेट करें। जब तक आप ऐप अपडेट नहीं करेंगे, आप नया ऑर्डर कन्फर्म नहीं कर पाएँगे।';

function defaultAppUpdateConfig(): ServerAppUpdateConfig {
  return {
    latestVersionName: '1.0.0',
    latestVersionCode: 1,
    minimumSupportedVersionCode: 1,
    apkDownloadUrl: '',
    updateNoticeTitle: DEFAULT_SERVER_APP_UPDATE_TITLE_HI,
    updateNoticeMessage: DEFAULT_SERVER_APP_UPDATE_MESSAGE_HI,
    forceUpdateEnabled: false,
    optionalUpdateEnabled: false,
  };
}

function isSafeHttpsApkUrlServer(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.length > 1000) return false;
  if (!/^https:\/\/[^\s<>"]+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

function sanitizeServerAppUpdateConfig(raw: unknown): ServerAppUpdateConfig {
  const def = defaultAppUpdateConfig();
  if (!isPlainObject(raw)) return def;
  const parsedLatest = Math.floor(Number(raw.latestVersionCode));
  const latestVersionCode =
    Number.isFinite(parsedLatest) && parsedLatest >= 1
      ? Math.min(1_000_000, parsedLatest)
      : def.latestVersionCode;
  const parsedMin = Math.floor(Number(raw.minimumSupportedVersionCode));
  const rawMin =
    Number.isFinite(parsedMin) && parsedMin >= 1
      ? Math.min(1_000_000, parsedMin)
      : def.minimumSupportedVersionCode;
  const minimumSupportedVersionCode = Math.min(rawMin, latestVersionCode);
  const rawUrl = String(raw.apkDownloadUrl ?? '').trim();
  const apkDownloadUrl = isSafeHttpsApkUrlServer(rawUrl) ? rawUrl : '';
  const updateNoticeTitle =
    String(raw.updateNoticeTitle ?? '').trim().slice(0, 140) ||
    def.updateNoticeTitle;
  const updateNoticeMessage =
    String(raw.updateNoticeMessage ?? '').trim().slice(0, 800) ||
    def.updateNoticeMessage;
  const latestVersionName =
    String(raw.latestVersionName ?? '').trim().slice(0, 40) ||
    def.latestVersionName;
  return {
    latestVersionName,
    latestVersionCode,
    minimumSupportedVersionCode,
    apkDownloadUrl,
    updateNoticeTitle,
    updateNoticeMessage,
    forceUpdateEnabled: Boolean(raw.forceUpdateEnabled),
    optionalUpdateEnabled: Boolean(raw.optionalUpdateEnabled),
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim().slice(0, 64)
        : undefined,
    updatedBy:
      typeof raw.updatedBy === 'string' && raw.updatedBy.trim()
        ? raw.updatedBy.trim().slice(0, 160)
        : undefined,
  };
}

const sessions = new Map<string, AdminSession>();
const partnerSessions = new Map<string, PartnerSession>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const partnerLoginAttempts = new Map<string, { count: number; resetAt: number }>();
const orderAttempts = new Map<string, { count: number; resetAt: number }>();

const adminEventClients = new Set<Response>();
const partnerEventClients = new Map<string, Set<Response>>();

function writeSseFrame(res: Response, event: string, payload: unknown): boolean {
  try {
    if (res.writableEnded || res.destroyed) return false;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function emitAdminEvent(event: string, payload: unknown): void {
  if (adminEventClients.size === 0) return;
  for (const client of Array.from(adminEventClients)) {
    if (!writeSseFrame(client, event, payload)) {
      adminEventClients.delete(client);
    }
  }
}

function emitPartnerEvent(partnerId: string, event: string, payload: unknown): void {
  const pid = normalizePartnerId(partnerId);
  if (!pid) return;
  const set = partnerEventClients.get(pid);
  if (!set || set.size === 0) return;
  for (const client of Array.from(set)) {
    if (!writeSseFrame(client, event, payload)) {
      set.delete(client);
    }
  }
  if (set.size === 0) {
    partnerEventClients.delete(pid);
  }
}

function closePartnerEventStreams(partnerId: string): void {
  const pid = normalizePartnerId(partnerId);
  const set = partnerEventClients.get(pid);
  if (!set) return;
  for (const client of Array.from(set)) {
    try {
      if (!client.writableEnded && !client.destroyed) {
        client.end();
      }
    } catch {
      // ignore socket teardown error
    }
  }
  partnerEventClients.delete(pid);
}

function buildPartnerDetailsSnapshot(
  partner: Record<string, unknown>
): Record<string, unknown> {
  const details: Record<string, unknown> = {
    partnerId: normalizePartnerId(partner.partnerId),
    fullName: String(partner.fullName ?? partner.partnerId ?? ''),
  };
  if (typeof partner.phone === 'string' && partner.phone.trim()) {
    details.phone = partner.phone.trim().slice(0, 20);
  }
  if (typeof partner.vehicleInfo === 'string' && partner.vehicleInfo.trim()) {
    details.vehicleInfo = partner.vehicleInfo.trim().slice(0, 120);
  }
  if (typeof partner.area === 'string' && partner.area.trim()) {
    details.area = partner.area.trim().slice(0, 120);
  }
  details.dutyStatus = partner.dutyStatus === 'on_duty' ? 'on_duty' : 'off_duty';
  return details;
}

const MAX_PRICE_HISTORY_RECORDS = 5000;
const MAX_ALLOWED_PRODUCT_PRICE = 500000;
const PRICE_TOLERANCE = 0.05;

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function defaultDatabase(): StoreDatabase {
  return {
    initialized: false,
    version: 1,
    updatedAt: new Date().toISOString(),
    nextOrderSeq: 1041,
    categories: [],
    products: [],
    banners: [],
    offers: [],
    orders: [],
    cancellationRequests: [],
    expenses: [],
    priceHistory: [],
    deliveryPartners: [],
    deliveryAttendance: [],
    deliveryTracking: {},
    settings: null,
    appUpdateConfig: defaultAppUpdateConfig(),
  };
}

let dbCache: StoreDatabase | null = null;
const idempotencyOrderIndex = new Map<string, Record<string, unknown>>();
let publicSnapshotCache: {
  version: number;
  etag: string;
  jsonBuf: Buffer;
  gzipBuf: Buffer;
} | null = null;

function rebuildIdempotencyIndex(orders: Array<Record<string, unknown>>): void {
  idempotencyOrderIndex.clear();
  for (const o of orders) {
    if (typeof o.idempotencyKey === 'string' && o.idempotencyKey.length > 0) {
      idempotencyOrderIndex.set(o.idempotencyKey, o);
    }
  }
}

function getPublicSnapshotCache(db: StoreDatabase) {
  if (publicSnapshotCache && publicSnapshotCache.version === db.version) {
    return publicSnapshotCache;
  }
  const payload = {
    initialized: db.initialized,
    version: db.version,
    updatedAt: db.updatedAt,
    categories: db.categories,
    products: db.products,
    banners: db.banners,
    offers: db.offers,
    settings: db.settings,
  };
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzipBuf = zlib.gzipSync(jsonBuf, { level: 6 });
  const etag = `W/"vegify-v${db.version}-${jsonBuf.length}"`;
  publicSnapshotCache = { version: db.version, etag, jsonBuf, gzipBuf };
  return publicSnapshotCache;
}

function sendPrecompressedJson(
  req: Request,
  res: Response,
  cache: { etag: string; jsonBuf: Buffer; gzipBuf: Buffer },
  cacheControl: string
): void {
  res.setHeader('ETag', cache.etag);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Vary', 'Accept-Encoding, Origin');
  if (req.headers['if-none-match'] === cache.etag) {
    res.status(304).end();
    return;
  }
  const acceptEnc = String(req.headers['accept-encoding'] ?? '');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (acceptEnc.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(cache.gzipBuf.length));
    res.end(cache.gzipBuf);
    return;
  }
  res.setHeader('Content-Length', String(cache.jsonBuf.length));
  res.end(cache.jsonBuf);
}

interface StockShortage {
  productId: string;
  productName: string;
  requested: number;
  available: number;
  unit: string;
  reason: string;
}

interface ReservedStockItem {
  productId: string;
  qtyBase: number;
  unit: string;
}

function roundQtyServer(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Validates and atomically reserves stock across all order items (accumulating
 * multiple variants/lines targeting the same product to prevent overselling).
 * Mutates db.products only if EVERY item passes stock checks.
 */
function reserveStockForOrderItems(
  rawItems: Array<Record<string, unknown>>,
  db: StoreDatabase,
  dryRun = false
): { ok: true; reservedItems: ReservedStockItem[] } | { ok: false; shortages: StockShortage[] } {
  const productIndexMap = new Map<string, number>();
  for (let i = 0; i < db.products.length; i += 1) {
    const p = db.products[i];
    if (typeof p.id === 'string' && p.id) {
      productIndexMap.set(p.id, i);
    }
  }

  const requiredByProduct = new Map<
    string,
    { qtyBase: number; fallbackName: string }
  >();
  for (const item of rawItems) {
    const productId = String(item.productId ?? '').trim();
    if (!productId) continue;
    const packCount = Math.max(1, Number(item.quantity) || 1);
    const selection = isPlainObject(item.selection) ? item.selection : {};
    const qtyInBaseRaw = Number(selection.quantityInBase);
    const qtyBase =
      Number.isFinite(qtyInBaseRaw) && qtyInBaseRaw > 0
        ? qtyInBaseRaw * packCount
        : packCount;
    const prev = requiredByProduct.get(productId);
    requiredByProduct.set(productId, {
      qtyBase: roundQtyServer((prev?.qtyBase ?? 0) + qtyBase),
      fallbackName: String(item.name ?? prev?.fallbackName ?? productId),
    });
  }

  const shortages: StockShortage[] = [];
  const reservations: Array<{ index: number; productId: string; nextStock: number; qtyBase: number; unit: string }> = [];

  for (const [productId, reqInfo] of requiredByProduct.entries()) {
    const idx = productIndexMap.get(productId);
    if (idx === undefined) {
      shortages.push({
        productId,
        productName: reqInfo.fallbackName,
        requested: reqInfo.qtyBase,
        available: 0,
        unit: 'unit',
        reason: 'Product is no longer available.',
      });
      continue;
    }
    const prod = db.products[idx];
    const cfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
    const unit = String(cfg.baseUnit ?? 'kg');
    const name = String(prod.name ?? reqInfo.fallbackName);

    if (prod.isActive === false || prod.inStock === false) {
      shortages.push({
        productId,
        productName: name,
        requested: reqInfo.qtyBase,
        available: 0,
        unit,
        reason: 'Currently out of stock.',
      });
      continue;
    }

    const rawAvailable = Number(cfg.availableStock);
    if (Number.isFinite(rawAvailable)) {
      if (rawAvailable + 1e-6 < reqInfo.qtyBase) {
        shortages.push({
          productId,
          productName: name,
          requested: reqInfo.qtyBase,
          available: Math.max(0, roundQtyServer(rawAvailable)),
          unit,
          reason:
            rawAvailable <= 0
              ? 'Sold out.'
              : `Only ${roundQtyServer(rawAvailable)} ${unit} left in stock.`,
        });
        continue;
      }
      reservations.push({
        index: idx,
        productId,
        qtyBase: reqInfo.qtyBase,
        nextStock: Math.max(0, roundQtyServer(rawAvailable - reqInfo.qtyBase)),
        unit,
      });
    }
  }

  if (shortages.length > 0) {
    return { ok: false, shortages };
  }

  if (dryRun) {
    return {
      ok: true,
      reservedItems: reservations.map((r) => ({
        productId: r.productId,
        qtyBase: r.qtyBase,
        unit: r.unit,
      })),
    };
  }

  // All checks passed — commit stock decrements atomically inside synchronous tick
  const reservedItems: ReservedStockItem[] = [];
  for (const r of reservations) {
    const prod = db.products[r.index];
    const cfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
    db.products[r.index] = {
      ...prod,
      inStock: r.nextStock > 0,
      buyingConfig: {
        ...cfg,
        availableStock: r.nextStock,
      },
    };
    reservedItems.push({
      productId: r.productId,
      qtyBase: r.qtyBase,
      unit: r.unit,
    });
  }

  return { ok: true, reservedItems };
}

/**
 * Restores previously reserved stock idempotently when an order is cancelled.
 */
function restoreStockForOrder(
  order: Record<string, unknown>,
  db: StoreDatabase
): boolean {
  if (!order.stockReserved || order.stockRestored) return false;
  const reservedItems = Array.isArray(order.reservedItems)
    ? order.reservedItems
    : [];
  if (reservedItems.length === 0) return false;

  const productIndexMap = new Map<string, number>();
  for (let i = 0; i < db.products.length; i += 1) {
    const p = db.products[i];
    if (typeof p.id === 'string' && p.id) {
      productIndexMap.set(p.id, i);
    }
  }

  let restored = false;
  for (const entry of reservedItems) {
    if (!isPlainObject(entry)) continue;
    const productId = String(entry.productId ?? '');
    const qtyBase = Number(entry.qtyBase);
    if (!productId || !Number.isFinite(qtyBase) || qtyBase <= 0) continue;
    const idx = productIndexMap.get(productId);
    if (idx === undefined) continue;
    const prod = db.products[idx];
    const cfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
    const curStock = Number(cfg.availableStock);
    if (!Number.isFinite(curStock)) continue;
    const nextStock = roundQtyServer(Math.max(0, curStock) + qtyBase);
    db.products[idx] = {
      ...prod,
      inStock: nextStock > 0,
      buyingConfig: {
        ...cfg,
        availableStock: nextStock,
      },
    };
    restored = true;
  }
  return restored;
}

function readDb(): StoreDatabase {
  if (dbCache) return dbCache;
  try {
    if (!fs.existsSync(DB_FILE)) {
      dbCache = defaultDatabase();
      rebuildIdempotencyIndex(dbCache.orders);
      return dbCache;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreDatabase>;
    dbCache = {
      initialized: Boolean(parsed.initialized),
      version:
        typeof parsed.version === 'number' && Number.isFinite(parsed.version)
          ? parsed.version
          : 1,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
      nextOrderSeq:
        typeof parsed.nextOrderSeq === 'number' &&
        Number.isFinite(parsed.nextOrderSeq) &&
        parsed.nextOrderSeq >= 1041
          ? Math.floor(parsed.nextOrderSeq)
          : 1041,
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      banners: Array.isArray(parsed.banners) ? parsed.banners : [],
      offers: Array.isArray(parsed.offers) ? parsed.offers : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      cancellationRequests: Array.isArray(parsed.cancellationRequests)
        ? parsed.cancellationRequests
        : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      priceHistory: Array.isArray(parsed.priceHistory) ? parsed.priceHistory : [],
      deliveryPartners: Array.isArray(parsed.deliveryPartners)
        ? parsed.deliveryPartners
        : [],
      deliveryAttendance: Array.isArray(parsed.deliveryAttendance)
        ? parsed.deliveryAttendance
        : [],
      deliveryTracking:
        parsed.deliveryTracking &&
        typeof parsed.deliveryTracking === 'object' &&
        !Array.isArray(parsed.deliveryTracking)
          ? (parsed.deliveryTracking as Record<string, Record<string, unknown>>)
          : {},
      settings:
        parsed.settings && typeof parsed.settings === 'object'
          ? parsed.settings
          : null,
      appUpdateConfig: sanitizeServerAppUpdateConfig(parsed.appUpdateConfig),
    };
    rebuildIdempotencyIndex(dbCache.orders);
    return dbCache;
  } catch {
    dbCache = defaultDatabase();
    rebuildIdempotencyIndex(dbCache.orders);
    return dbCache;
  }
}

function writeDb(db: StoreDatabase): StoreDatabase {
  ensureDir(DATA_DIR);
  db.version += 1;
  db.updatedAt = new Date().toISOString();
  const tmpFile = path.resolve(DATA_DIR, `.vegify-db.${crypto.randomUUID()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid database path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmpFile, DB_FILE);
  dbCache = db;
  publicSnapshotCache = null; // Invalidate pre-serialized public snapshot & gzip cache
  return db;
}

type ServerApprovalStage =
  | 'pending_confirmation'
  | 'main'
  | 'pending_approval'
  | 'approved'
  | 'cancelled';

function getISTPartsServer(nowMs: number = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE_SERVER,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nowMs));
  const pick = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  let hour = pick('hour');
  if (hour === 24) hour = 0;
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour,
    minute: pick('minute'),
    second: pick('second'),
  };
}

function istToUtcMsServer(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0
): number {
  return Date.UTC(year, month - 1, day, hour, minute, second) - (5 * 60 + 30) * 60 * 1000;
}

function getServerBusinessHoursStatus(
  nowMs: number = Date.now(),
  settings?: Record<string, unknown> | null
) {
  const rawOpen = Number(settings?.operatingOpenHour);
  const rawClose = Number(settings?.operatingCloseHour);
  const openHour =
    Number.isFinite(rawOpen) && rawOpen >= 0 && rawOpen <= 23
      ? Math.floor(rawOpen)
      : DEFAULT_OPEN_HOUR_IST;
  const closeHour =
    Number.isFinite(rawClose) && rawClose > openHour && rawClose <= 24
      ? Math.floor(rawClose)
      : DEFAULT_CLOSE_HOUR_IST;
  const ist = getISTPartsServer(nowMs);
  const isOpen = ist.hour >= openHour && ist.hour < closeHour;
  const fmtHour12 = (h24: number) => {
    const mod = ((h24 % 24) + 24) % 24;
    const suffix = mod >= 12 ? 'PM' : 'AM';
    const hr12 = mod % 12 === 0 ? 12 : mod % 12;
    return `${hr12}:00 ${suffix} IST`;
  };
  let nextChangeMs: number;
  let nextChangeLabel: string;
  if (isOpen) {
    nextChangeMs = istToUtcMsServer(ist.year, ist.month, ist.day, closeHour, 0, 0);
    nextChangeLabel = `Today at ${fmtHour12(closeHour)}`;
  } else {
    const dayOffset = ist.hour >= closeHour ? 1 : 0;
    nextChangeMs = istToUtcMsServer(ist.year, ist.month, ist.day + dayOffset, openHour, 0, 0);
    nextChangeLabel = `${dayOffset === 1 ? 'Tomorrow' : 'Today'} at ${fmtHour12(openHour)}`;
  }
  const formattedIST =
    new Intl.DateTimeFormat('en-IN', {
      timeZone: BUSINESS_TIMEZONE_SERVER,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(nowMs)) + ' IST';
  return {
    isOpen,
    openHour,
    closeHour,
    timezone: BUSINESS_TIMEZONE_SERVER,
    ist,
    formattedIST,
    nextChangeIso: new Date(nextChangeMs).toISOString(),
    nextChangeLabel,
    confirmationEligibleIso: isOpen
      ? new Date(nowMs).toISOString()
      : new Date(nextChangeMs).toISOString(),
    afterHoursNoticeHi: AFTER_HOURS_CONFIRMATION_NOTICE_HI,
  };
}

function recalculateServerOrder(
  order: Record<string, unknown>,
  db: StoreDatabase,
  nowMs: number
) {
  const productMap = new Map<string, Record<string, unknown>>();
  for (const p of db.products) {
    if (typeof p.id === 'string' && p.id) productMap.set(p.id, p);
  }
  const rawItems = Array.isArray(order.items) ? order.items : [];
  let originalSubtotal = 0;
  let revisedSubtotal = 0;
  let hasPriceChanges = false;
  let hasUnavailableItems = false;

  const items = rawItems.map((raw) => {
    const item = isPlainObject(raw) ? raw : {};
    const productId = String(item.productId ?? '');
    const prod = productMap.get(productId);
    const qty = Math.max(1, Number(item.quantity) || 1);
    const origUnitPrice = roundMoneyServer(
      typeof item.snapshotUnitPrice === 'number'
        ? item.snapshotUnitPrice
        : Number(item.unitPrice) || 0
    );
    const origLineTotal = roundMoneyServer(origUnitPrice * qty);
    originalSubtotal += origLineTotal;

    const sel = isPlainObject(item.selection) ? item.selection : {};
    const qtyInBase = Number(sel.quantityInBase);
    const neededBaseStock =
      Number.isFinite(qtyInBase) && qtyInBase > 0 ? qtyInBase * qty : qty;

    if (!prod || prod.isActive === false || prod.inStock === false) {
      hasUnavailableItems = true;
      return {
        productId,
        name: String(item.name ?? productId),
        hindiName: typeof item.hindiName === 'string' ? item.hindiName : undefined,
        variantLabel: String(item.variantLabel ?? ''),
        quantity: qty,
        originalUnitPrice: origUnitPrice,
        revisedUnitPrice: 0,
        originalLineTotal: origLineTotal,
        revisedLineTotal: 0,
        priceChanged: false,
        available: false,
        unavailableReason: !prod
          ? 'Removed from catalog'
          : prod.isActive === false
          ? 'Currently inactive'
          : 'Out of stock',
        delta: roundMoneyServer(-origLineTotal),
        deltaPercent: -100,
      };
    }

    const cfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
    const availableStock = Number(cfg.availableStock);
    const lowStock =
      Number.isFinite(availableStock) && availableStock + 1e-6 < neededBaseStock;
    if (lowStock) hasUnavailableItems = true;

    const authBasePrice = resolveAuthoritativePricePerUnit(prod, db.offers, nowMs);
    const factor = Number.isFinite(qtyInBase) && qtyInBase > 0 ? qtyInBase : 1;
    const revUnitPrice = Math.max(1, roundMoneyServer(authBasePrice * factor));
    const revLineTotal = roundMoneyServer(revUnitPrice * qty);
    const priceChanged = Math.abs(revUnitPrice - origUnitPrice) > PRICE_TOLERANCE;
    if (priceChanged) hasPriceChanges = true;

    revisedSubtotal += lowStock ? 0 : revLineTotal;
    return {
      productId,
      name: String(prod.name ?? item.name ?? productId),
      hindiName:
        typeof prod.hindiName === 'string'
          ? prod.hindiName
          : typeof item.hindiName === 'string'
          ? item.hindiName
          : undefined,
      variantLabel: String(item.variantLabel ?? ''),
      quantity: qty,
      originalUnitPrice: origUnitPrice,
      revisedUnitPrice: revUnitPrice,
      originalLineTotal: origLineTotal,
      revisedLineTotal: lowStock ? 0 : revLineTotal,
      priceChanged,
      available: !lowStock,
      unavailableReason: lowStock
        ? `Only ${availableStock} ${String(cfg.baseUnit ?? 'unit')} left in stock`
        : undefined,
      delta: lowStock
        ? roundMoneyServer(-origLineTotal)
        : roundMoneyServer(revLineTotal - origLineTotal),
      deltaPercent:
        origLineTotal > 0
          ? Math.round(
              (((lowStock ? 0 : revLineTotal) - origLineTotal) / origLineTotal) * 1000
            ) / 10
          : 0,
    };
  });

  originalSubtotal = roundMoneyServer(originalSubtotal);
  revisedSubtotal = roundMoneyServer(revisedSubtotal);
  const discount = roundMoneyServer(Math.max(0, Number(order.discount) || 0));
  const deliveryFee = roundMoneyServer(Math.max(0, Number(order.deliveryFee) || 0));
  const originalTotal = roundMoneyServer(
    Math.max(0, Number(order.total) || originalSubtotal - discount + deliveryFee)
  );
  const effectiveDiscount = Math.min(discount, revisedSubtotal);
  const revisedTotal = roundMoneyServer(
    Math.max(0, revisedSubtotal - effectiveDiscount + deliveryFee)
  );

  return {
    calculatedAtIso: new Date(nowMs).toISOString(),
    originalSubtotal,
    revisedSubtotal,
    originalTotal,
    revisedTotal,
    discount: effectiveDiscount,
    deliveryFee,
    hasPriceChanges,
    hasUnavailableItems,
    items,
  };
}

function roundMoneyServer(val: number): number {
  return Math.round(val * 100) / 100;
}

function isServerOfferLive(offer: Record<string, unknown>, nowMs: number): boolean {
  if (offer.isActive === false) return false;
  if (typeof offer.usageLimit === 'number' && offer.usageLimit > 0) {
    const used = typeof offer.usedCount === 'number' ? offer.usedCount : 0;
    if (used >= offer.usageLimit) return false;
  }
  if (typeof offer.startAt === 'string' && offer.startAt.trim()) {
    const startMs = Date.parse(offer.startAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (typeof offer.endAt === 'string' && offer.endAt.trim()) {
    const endMs = Date.parse(offer.endAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

function serverOfferAppliesToProduct(
  offer: Record<string, unknown>,
  product: Record<string, unknown>
): boolean {
  const productId = String(product.id ?? '');
  const overrides = Array.isArray(offer.productOverrides)
    ? offer.productOverrides
    : [];
  if (overrides.some((o) => isPlainObject(o) && o.productId === productId)) {
    return true;
  }
  const targetIds = Array.isArray(offer.targetProductIds)
    ? offer.targetProductIds
    : [];
  if (targetIds.length > 0 && targetIds.includes(productId)) {
    return true;
  }
  if (
    typeof offer.categoryId === 'string' &&
    offer.categoryId.trim() &&
    targetIds.length === 0
  ) {
    const catId = String(product.categoryId ?? '');
    const secondary = Array.isArray(product.secondaryCategoryIds)
      ? product.secondaryCategoryIds
      : [];
    return catId === offer.categoryId || secondary.includes(offer.categoryId);
  }
  return false;
}

function resolveAuthoritativePricePerUnit(
  product: Record<string, unknown>,
  offers: Array<Record<string, unknown>>,
  nowMs: number
): number {
  const buyingConfig = isPlainObject(product.buyingConfig)
    ? product.buyingConfig
    : {};
  const basePrice = Number(buyingConfig.pricePerUnit);
  if (!Number.isFinite(basePrice) || basePrice <= 0) return 0;
  let best = basePrice;

  for (const offer of offers) {
    if (!isServerOfferLive(offer, nowMs)) continue;
    if (!serverOfferAppliesToProduct(offer, product)) continue;

    const overrides = Array.isArray(offer.productOverrides)
      ? offer.productOverrides
      : [];
    const matchedOverride = overrides.find(
      (o) => isPlainObject(o) && o.productId === product.id
    ) as Record<string, unknown> | undefined;
    const dtype = String(matchedOverride?.discountType ?? offer.discountType ?? '');
    if (dtype === 'free-delivery') continue;
    const dval = Number(matchedOverride?.discountValue ?? offer.discountValue ?? 0);
    if (!Number.isFinite(dval) || dval <= 0) continue;

    let discounted = basePrice;
    if (dtype === 'percent') {
      const pct = Math.min(90, Math.max(0, dval));
      let off = (basePrice * pct) / 100;
      const maxDiscount = matchedOverride ? undefined : Number(offer.maxDiscount);
      if (typeof maxDiscount === 'number' && Number.isFinite(maxDiscount) && maxDiscount > 0) {
        off = Math.min(off, maxDiscount);
      }
      discounted = basePrice - off;
    } else if (dtype === 'flat') {
      discounted = basePrice - Math.max(0, dval);
    } else if (dtype === 'fixed-price') {
      if (dval > 0 && dval < basePrice) discounted = dval;
    }
    const candidate = Math.max(1, roundMoneyServer(Math.min(basePrice, discounted)));
    if (candidate < best - 0.01) {
      best = candidate;
    }
  }
  return roundMoneyServer(best);
}

interface ServerPriceChange {
  productId: string;
  productName: string;
  hindiName?: string;
  selectionLabel: string;
  quantity: number;
  oldUnitPrice: number;
  newUnitPrice: number;
  oldLineTotal: number;
  newLineTotal: number;
  unit: string;
  reason?: string;
}

function validateOrderItemsAgainstServerPrices(
  rawItems: Array<Record<string, unknown>>,
  db: StoreDatabase,
  nowMs: number
): { valid: boolean; changes: ServerPriceChange[] } {
  const productMap = new Map<string, Record<string, unknown>>();
  for (const p of db.products) {
    if (typeof p.id === 'string' && p.id) {
      productMap.set(p.id, p);
    }
  }

  const changes: ServerPriceChange[] = [];

  for (const item of rawItems) {
    const productId = String(item.productId ?? '').trim();
    const product = productMap.get(productId);
    const qty = Math.max(1, Number(item.quantity) || 1);
    const oldUnitPrice = roundMoneyServer(Math.max(0, Number(item.unitPrice) || 0));
    const oldLineTotal = roundMoneyServer(oldUnitPrice * qty);
    const selection = isPlainObject(item.selection) ? item.selection : {};
    const selectionLabel = String(item.variantLabel ?? selection.label ?? '');
    const productName = String(item.name ?? product?.name ?? productId);
    const hindiName =
      typeof item.hindiName === 'string'
        ? item.hindiName
        : typeof product?.hindiName === 'string'
        ? product.hindiName
        : undefined;

    if (!product) {
      changes.push({
        productId,
        productName,
        hindiName,
        selectionLabel,
        quantity: qty,
        oldUnitPrice,
        newUnitPrice: 0,
        oldLineTotal,
        newLineTotal: 0,
        unit: String(selection.unit ?? 'kg'),
        reason: 'This vegetable is no longer available in the catalog.',
      });
      continue;
    }

    const buyingConfig = isPlainObject(product.buyingConfig)
      ? product.buyingConfig
      : {};
    const baseUnit = String(buyingConfig.baseUnit ?? selection.unit ?? 'kg');
    const authBasePrice = resolveAuthoritativePricePerUnit(product, db.offers, nowMs);

    if (authBasePrice <= 0) {
      continue;
    }

    const qtyInBase = Number(selection.quantityInBase);
    let expectedUnitPrice = oldUnitPrice;
    if (Number.isFinite(qtyInBase) && qtyInBase > 0) {
      if (selection.mode === 'price') {
        // In price mode, verify the implied price-per-unit used when adding to cart matches current market rate
        const impliedPerUnit = oldUnitPrice / qtyInBase;
        const pctDiff = authBasePrice > 0 ? Math.abs(impliedPerUnit - authBasePrice) / authBasePrice : 0;
        const absDiff = Math.abs(impliedPerUnit - authBasePrice);
        if (absDiff > 0.5 && pctDiff > 0.01) {
          expectedUnitPrice = roundMoneyServer(authBasePrice * qtyInBase);
        }
      } else {
        expectedUnitPrice = roundMoneyServer(authBasePrice * qtyInBase);
      }
    } else {
      expectedUnitPrice = roundMoneyServer(authBasePrice);
    }

    if (Math.abs(expectedUnitPrice - oldUnitPrice) > PRICE_TOLERANCE) {
      changes.push({
        productId,
        productName: String(product.name ?? productName),
        hindiName,
        selectionLabel,
        quantity: qty,
        oldUnitPrice,
        newUnitPrice: expectedUnitPrice,
        oldLineTotal,
        newLineTotal: roundMoneyServer(expectedUnitPrice * qty),
        unit: baseUnit,
        reason:
          expectedUnitPrice > oldUnitPrice
            ? 'Market price increased while you were shopping.'
            : 'Market price dropped while you were shopping.',
      });
    }
  }

  return { valid: changes.length === 0, changes };
}

function applyPriceChangeToProductRecord(
  product: Record<string, unknown>,
  newPrice: number,
  newMrp: number | undefined,
  updatedAtIso: string
): Record<string, unknown> {
  const buyingConfig = isPlainObject(product.buyingConfig)
    ? { ...product.buyingConfig }
    : {};
  const prevPrice = roundMoneyServer(Number(buyingConfig.pricePerUnit) || 0);
  const safePrice = roundMoneyServer(newPrice);
  const currentMrp = Number(buyingConfig.mrpPerUnit) || prevPrice;
  const safeMrp = roundMoneyServer(
    Math.max(
      safePrice,
      typeof newMrp === 'number' && Number.isFinite(newMrp) ? newMrp : currentMrp
    )
  );
  const ratio = prevPrice > 0 ? safePrice / prevPrice : 1;

  const variants = Array.isArray(product.variants)
    ? product.variants.map((v) => {
        if (!isPlainObject(v)) return v;
        const vp = Number(v.price) || 0;
        const vm = Number(v.mrp) || vp;
        const nextVp =
          Math.abs(ratio - 1) > 0.0001
            ? Math.max(1, roundMoneyServer(vp * ratio))
            : vp;
        const nextVm = Math.max(nextVp, roundMoneyServer(vm * ratio));
        return { ...v, price: nextVp, mrp: nextVm };
      })
    : product.variants;

  return {
    ...product,
    previousPricePerUnit: prevPrice,
    priceUpdatedAt: updatedAtIso,
    variants,
    buyingConfig: {
      ...buyingConfig,
      pricePerUnit: safePrice,
      mrpPerUnit: safeMrp,
    },
  };
}

function buildPriceHistoryRecord(params: {
  product: Record<string, unknown>;
  previousPrice: number;
  newPrice: number;
  previousMrp?: number;
  newMrp?: number;
  changedBy: string;
  source: 'bulk-table' | 'excel-import' | 'quick-op' | 'restore' | 'product-edit';
  batchId?: string;
  note?: string;
  nowMs: number;
  nowIso: string;
}): Record<string, unknown> {
  const buyingConfig = isPlainObject(params.product.buyingConfig)
    ? params.product.buyingConfig
    : {};
  const id = `ph_${params.nowMs}_${crypto.randomBytes(4).toString('hex')}`;
  return {
    id,
    productId: String(params.product.id ?? ''),
    productName: String(params.product.name ?? ''),
    ...(typeof params.product.hindiName === 'string' && params.product.hindiName
      ? { hindiName: params.product.hindiName }
      : {}),
    unit: String(buyingConfig.baseUnit ?? 'kg'),
    previousPrice: roundMoneyServer(params.previousPrice),
    newPrice: roundMoneyServer(params.newPrice),
    ...(typeof params.previousMrp === 'number'
      ? { previousMrp: roundMoneyServer(params.previousMrp) }
      : {}),
    ...(typeof params.newMrp === 'number'
      ? { newMrp: roundMoneyServer(params.newMrp) }
      : {}),
    changedAtIso: params.nowIso,
    changedAtMs: params.nowMs,
    changedBy: params.changedBy.slice(0, 160),
    source: params.source,
    ...(params.batchId ? { batchId: params.batchId } : {}),
    ...(params.note ? { note: params.note.slice(0, 300) } : {}),
  };
}

function getOrderDueMs(order: Record<string, unknown>): number | null {
  if (typeof order.pendingApprovalDueAt === 'string') {
    const parsed = Date.parse(order.pendingApprovalDueAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof order.createdAt === 'string') {
    const created = Date.parse(order.createdAt);
    if (Number.isFinite(created)) return created + MAIN_TO_PENDING_MS;
  }
  return null;
}

function resolveServerApprovalStage(
  order: Record<string, unknown>,
  nowMs: number = Date.now()
): ServerApprovalStage {
  const rawStatus = String(order.status ?? '');
  const rawStage = String(order.approvalStage ?? '');
  if (rawStatus === 'Cancelled' || rawStage === 'cancelled') {
    return 'cancelled';
  }
  const status =
    rawStatus === 'Cancellation Requested' && typeof order.previousOrderStatus === 'string'
      ? order.previousOrderStatus
      : rawStatus;
  const storedStage =
    rawStatus === 'Cancellation Requested' && typeof order.previousApprovalStage === 'string'
      ? order.previousApprovalStage
      : rawStage;
  if (storedStage === 'approved' || APPROVED_FULFILLMENT_STATUSES.has(status)) {
    return 'approved';
  }
  if (
    storedStage === 'pending_confirmation' ||
    status === 'Awaiting Confirmation' ||
    status === 'Awaiting Price Approval'
  ) {
    return 'pending_confirmation';
  }
  if (storedStage === 'pending_approval' || status === 'Pending Approval') {
    return 'pending_approval';
  }
  const dueMs = getOrderDueMs(order);
  if (dueMs !== null && nowMs >= dueMs) {
    return 'pending_approval';
  }
  return 'main';
}

/**
 * Idempotently transitions any overdue Main Orders (>= 30 min since server createdAt)
 * to Pending Approval. NEVER auto-approves or changes already-pending/approved/cancelled orders.
 */
function reconcileOverdueOrders(db: StoreDatabase): {
  reconciledCount: number;
  changed: boolean;
  serverTimeIso: string;
} {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let reconciledCount = 0;
  let changed = false;

  const updatedOrders = db.orders.map((order) => {
    const status = String(order.status ?? 'Order Received');
    const storedStage = String(order.approvalStage ?? '');
    const dueMs = getOrderDueMs(order);
    const dueIso = dueMs !== null ? new Date(dueMs).toISOString() : undefined;

    if (status === 'Cancelled') {
      if (storedStage !== 'cancelled') {
        changed = true;
        return { ...order, approvalStage: 'cancelled' };
      }
      return order;
    }

    if (APPROVED_FULFILLMENT_STATUSES.has(status)) {
      if (storedStage !== 'approved') {
        changed = true;
        return { ...order, approvalStage: 'approved' };
      }
      return order;
    }

    // Never auto-confirm or prematurely move overnight / price-revision orders
    if (
      storedStage === 'pending_confirmation' ||
      status === 'Awaiting Confirmation' ||
      status === 'Awaiting Price Approval'
    ) {
      if (storedStage !== 'pending_confirmation') {
        changed = true;
        return { ...order, approvalStage: 'pending_confirmation' };
      }
      return order;
    }

    if (storedStage === 'pending_approval' || status === 'Pending Approval') {
      if (storedStage !== 'pending_approval' || status !== 'Pending Approval') {
        changed = true;
        return {
          ...order,
          status: 'Pending Approval',
          approvalStage: 'pending_approval',
          ...(dueIso ? { pendingApprovalDueAt: dueIso } : {}),
        };
      }
      return order;
    }

    // Main Order: check actual creation timestamp against 30-minute threshold
    if (dueMs !== null && nowMs >= dueMs) {
      reconciledCount += 1;
      changed = true;
      return {
        ...order,
        status: 'Pending Approval',
        approvalStage: 'pending_approval',
        pendingApprovalDueAt: dueIso,
        movedToPendingAt:
          typeof order.movedToPendingAt === 'string'
            ? order.movedToPendingAt
            : nowIso,
        statusUpdatedAt: nowIso,
      };
    }

    if (storedStage !== 'main' || (dueIso && !order.pendingApprovalDueAt)) {
      changed = true;
      return {
        ...order,
        approvalStage: 'main',
        ...(dueIso ? { pendingApprovalDueAt: dueIso } : {}),
      };
    }

    return order;
  });

  if (changed) {
    db.orders = updatedOrders;
    writeDb(db);
  }
  return { reconciledCount, changed, serverTimeIso: nowIso };
}

function computeOrderStageCounts(
  orders: Array<Record<string, unknown>>,
  nowMs: number = Date.now()
) {
  const counts = {
    pendingConfirmation: 0,
    main: 0,
    pending: 0,
    approved: 0,
    cancelled: 0,
    total: orders.length,
  };
  for (const order of orders) {
    const stage = resolveServerApprovalStage(order, nowMs);
    if (stage === 'pending_confirmation') counts.pendingConfirmation += 1;
    else if (stage === 'main') counts.main += 1;
    else if (stage === 'pending_approval') counts.pending += 1;
    else if (stage === 'approved') counts.approved += 1;
    else counts.cancelled += 1;
  }
  return counts;
}

function lastTenDigits(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\D/g, '')
    .slice(-10);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function stripDangerousKeys<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  if (isPlainObject(input)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      out[k] = stripDangerousKeys(v);
    }
    return out as T;
  }
  return input;
}

function normalizeAdminId(raw: string): string {
  return raw.trim().replace(/\s+/g, '');
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function safeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function readStoredAuth(): StoredAuthRecord | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAuthRecord>;
    if (
      typeof parsed.adminId === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string'
    ) {
      return {
        adminId: parsed.adminId,
        salt: parsed.salt,
        hash: parsed.hash,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
        isTemporary: Boolean(parsed.isTemporary),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredAuth(record: StoredAuthRecord): void {
  ensureDir(DATA_DIR);
  const tmpFile = path.resolve(DATA_DIR, `.admin-auth.${crypto.randomUUID()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid auth path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(record, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, AUTH_FILE);
}

type EnvCredentialsState =
  | { status: 'configured'; adminId: string; password: string }
  | { status: 'misconfigured'; missingVars: string[]; message: string }
  | { status: 'unset' };

function getEnvCredentialsState(): EnvCredentialsState {
  const rawId = process.env.ADMIN_ID?.trim() ?? '';
  const rawPass = process.env.ADMIN_PASSWORD?.trim() ?? '';
  if (!rawId && !rawPass) {
    return { status: 'unset' };
  }
  const missingVars: string[] = [];
  if (!rawId) missingVars.push('ADMIN_ID');
  if (!rawPass) missingVars.push('ADMIN_PASSWORD');
  if (missingVars.length > 0) {
    return {
      status: 'misconfigured',
      missingVars,
      message: `Incomplete server Admin configuration: missing ${missingVars.join(' and ')}. Set both ADMIN_ID and ADMIN_PASSWORD in your server environment Secrets and restart the app.`,
    };
  }
  return {
    status: 'configured',
    adminId: normalizeAdminId(rawId),
    password: rawPass,
  };
}

function createSession(adminId: string): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  sessions.set(token, { adminId, createdAt: now, expiresAt });
  return { token, expiresAt };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) {
      sessions.delete(token);
    }
  }
}

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

function checkOrderRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const entry = orderAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    orderAttempts.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= ORDER_RATE_LIMIT_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

function recordFailedAttempt(clientKey: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(clientKey: string): void {
  loginAttempts.delete(clientKey);
}

interface AuthenticatedRequest extends Request {
  adminSession?: AdminSession;
  adminToken?: string;
}

function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  pruneExpiredSessions();
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  req.adminSession = session;
  req.adminToken = token;
  next();
}

// =========================================================================
// ISOLATED DELIVERY PARTNER AUTH & ATTENDANCE HELPERS
// =========================================================================

function normalizePartnerId(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function isValidPartnerId(id: string): boolean {
  return /^[A-Z0-9_-]{3,32}$/.test(id);
}

function getISTDateKeyServer(nowMs: number = Date.now()): string {
  const ist = getISTPartsServer(nowMs);
  return `${String(ist.year).padStart(4, '0')}-${String(ist.month).padStart(2, '0')}-${String(ist.day).padStart(2, '0')}`;
}

function readDeliveryAuthMap(): Record<string, StoredPartnerAuthRecord> {
  try {
    if (!fs.existsSync(DELIVERY_AUTH_FILE)) return {};
    const raw = fs.readFileSync(DELIVERY_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return {};
    const out: Record<string, StoredPartnerAuthRecord> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        isPlainObject(v) &&
        typeof v.partnerId === 'string' &&
        typeof v.salt === 'string' &&
        typeof v.hash === 'string'
      ) {
        out[normalizePartnerId(k)] = {
          partnerId: normalizePartnerId(v.partnerId),
          salt: v.salt,
          hash: v.hash,
          updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString(),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeDeliveryAuthMap(map: Record<string, StoredPartnerAuthRecord>): void {
  ensureDir(DATA_DIR);
  const tmpFile = path.resolve(DATA_DIR, `.delivery-auth.${crypto.randomUUID()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid delivery auth path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(map, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, DELIVERY_AUTH_FILE);
}

function createPartnerSession(partnerId: string): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresAt = now + PARTNER_SESSION_TTL_MS;
  partnerSessions.set(token, {
    role: 'delivery_partner',
    partnerId,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

function pruneExpiredPartnerSessions(): void {
  const now = Date.now();
  for (const [token, sess] of partnerSessions.entries()) {
    if (sess.expiresAt <= now) {
      partnerSessions.delete(token);
    }
  }
}

function revokePartnerSessions(partnerId: string): number {
  const target = normalizePartnerId(partnerId);
  let revoked = 0;
  for (const [token, sess] of partnerSessions.entries()) {
    if (sess.partnerId === target) {
      partnerSessions.delete(token);
      revoked += 1;
    }
  }
  closePartnerEventStreams(target);
  return revoked;
}

function checkPartnerRateLimit(clientKey: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = partnerLoginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) return { allowed: true };
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

function recordPartnerFailedAttempt(clientKey: string): void {
  const now = Date.now();
  const entry = partnerLoginAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    partnerLoginAttempts.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearPartnerFailedAttempts(clientKey: string): void {
  partnerLoginAttempts.delete(clientKey);
}

interface PartnerAuthenticatedRequest extends Request {
  partnerSession?: PartnerSession;
  partnerToken?: string;
}

function requirePartnerAuth(
  req: PartnerAuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  pruneExpiredPartnerSessions();
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Delivery partner login required.' });
    return;
  }
  const session = partnerSessions.get(token);
  if (!session || session.role !== 'delivery_partner' || session.expiresAt <= Date.now()) {
    partnerSessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  const db = readDb();
  const partner = db.deliveryPartners.find(
    (p) => normalizePartnerId(p.partnerId) === session.partnerId
  );
  if (!partner || partner.isActive === false) {
    revokePartnerSessions(session.partnerId);
    res.status(403).json({
      error: 'Your delivery partner account is inactive. Please contact Main Admin.',
    });
    return;
  }
  req.partnerSession = session;
  req.partnerToken = token;
  next();
}

function getPartnerDutyState(partnerId: string, db: StoreDatabase) {
  const normalized = normalizePartnerId(partnerId);
  const activeAttendance =
    db.deliveryAttendance.find(
      (r) =>
        normalizePartnerId(r.partnerId) === normalized && r.status === 'on_duty'
    ) ?? null;
  const dutyStatus: 'on_duty' | 'off_duty' = activeAttendance
    ? 'on_duty'
    : 'off_duty';
  return {
    dutyStatus,
    attendanceMarked: Boolean(activeAttendance),
    activeAttendance,
  };
}

function sanitizePartnerPublic(
  raw: Record<string, unknown>,
  db: StoreDatabase,
  includeCounts = false
): Record<string, unknown> {
  const partnerId = normalizePartnerId(raw.partnerId);
  const duty = getPartnerDutyState(partnerId, db);
  const base: Record<string, unknown> = {
    partnerId,
    fullName: String(raw.fullName ?? ''),
    phone: String(raw.phone ?? ''),
    vehicleInfo: typeof raw.vehicleInfo === 'string' ? raw.vehicleInfo : '',
    area: typeof raw.area === 'string' ? raw.area : '',
    isActive: raw.isActive !== false,
    dutyStatus: duty.dutyStatus,
    activeAttendanceId: duty.activeAttendance ? String(duty.activeAttendance.id ?? '') : null,
    lastCheckInAt:
      typeof raw.lastCheckInAt === 'string' ? raw.lastCheckInAt : null,
    lastCheckOutAt:
      typeof raw.lastCheckOutAt === 'string' ? raw.lastCheckOutAt : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : 'admin',
    ...(typeof raw.passwordUpdatedAt === 'string'
      ? { passwordUpdatedAt: raw.passwordUpdatedAt }
      : {}),
  };
  if (includeCounts) {
    const todayKey = getISTDateKeyServer();
    let activeAssignedOrdersCount = 0;
    let receivedOrdersCount = 0;
    let deliveredTodayCount = 0;
    let completedTotalCount = 0;
    let cancelledCount = 0;
    for (const o of db.orders) {
      if (normalizePartnerId(o.assignedPartnerId) !== partnerId) continue;
      const st = String(o.status ?? '');
      if (st === 'Delivered') {
        completedTotalCount += 1;
        const delIso = typeof o.deliveredAt === 'string' ? o.deliveredAt : '';
        if (delIso && getISTDateKeyServer(Date.parse(delIso) || Date.now()) === todayKey) {
          deliveredTodayCount += 1;
        }
      } else if (st === 'Cancelled') {
        cancelledCount += 1;
      } else {
        activeAssignedOrdersCount += 1;
        if (
          st === 'Accepted by Delivery Partner' ||
          st === 'Out for Delivery' ||
          Boolean(o.partnerAcceptedAt)
        ) {
          receivedOrdersCount += 1;
        }
      }
    }
    const pendingCancellationCount = db.cancellationRequests.filter(
      (r) =>
        normalizePartnerId(r.requestedByPartnerId) === partnerId &&
        r.status === 'pending'
    ).length;
    base.activeAssignedOrdersCount = activeAssignedOrdersCount;
    base.receivedOrdersCount = receivedOrdersCount;
    base.deliveredTodayCount = deliveredTodayCount;
    base.completedTotalCount = completedTotalCount;
    base.cancelledCount = cancelledCount;
    base.pendingCancellationCount = pendingCancellationCount;
  }
  return base;
}

function appendOrderHistory(
  order: Record<string, unknown>,
  entry: {
    at: string;
    actor: string;
    actorRole: 'admin' | 'delivery_partner' | 'customer' | 'system';
    action: string;
    status: string;
    note?: string;
  }
): Array<Record<string, unknown>> {
  const prev = Array.isArray(order.deliveryHistory)
    ? order.deliveryHistory.filter((item) => isPlainObject(item))
    : [];
  const nextEntry: Record<string, unknown> = {
    at: entry.at,
    actor: entry.actor.slice(0, 120),
    actorRole: entry.actorRole,
    action: entry.action.slice(0, 120),
    status: entry.status.slice(0, 60),
    ...(entry.note ? { note: entry.note.trim().slice(0, 300) } : {}),
  };
  return [...prev, nextEntry].slice(-50);
}

function extractValidGps(order: Record<string, unknown>): {
  gpsLat?: number;
  gpsLng?: number;
} {
  const addr = isPlainObject(order.address) ? order.address : {};
  const rawLat = order.gpsLat ?? addr.gpsLat ?? addr.lat;
  const rawLng = order.gpsLng ?? addr.gpsLng ?? addr.lng;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  ) {
    return {
      gpsLat: Number(lat.toFixed(6)),
      gpsLng: Number(lng.toFixed(6)),
    };
  }
  return {};
}

function buildGoogleMapsNavUrl(
  gps: { gpsLat?: number; gpsLng?: number },
  addressText: string
): string | undefined {
  if (typeof gps.gpsLat === 'number' && typeof gps.gpsLng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      `${gps.gpsLat},${gps.gpsLng}`
    )}`;
  }
  const cleanAddr = addressText.trim();
  if (cleanAddr.length >= 4) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      cleanAddr
    )}`;
  }
  return undefined;
}

function formatPartnerOrderView(order: Record<string, unknown>): Record<string, unknown> {
  const addr = isPlainObject(order.address) ? order.address : {};
  const rawItems = Array.isArray(order.items) ? order.items : [];
  const street = String(addr.street ?? order.fullAddress ?? '');
  const areaMohalla = String(order.areaMohalla ?? addr.area ?? '');
  const city = typeof addr.city === 'string' ? addr.city : '';
  const gps = extractValidGps(order);
  const combinedAddress = [street, areaMohalla, city].filter(Boolean).join(', ');
  const googleMapsUrl = buildGoogleMapsNavUrl(gps, combinedAddress);
  const deliveryHistory = Array.isArray(order.deliveryHistory)
    ? order.deliveryHistory.filter((item) => isPlainObject(item))
    : [];
  return {
    id: String(order.id ?? ''),
    status: String(order.status ?? ''),
    customerName: String(order.customerName ?? ''),
    customerPhone: String(order.customerPhone ?? ''),
    street,
    areaMohalla,
    city,
    deliveryInstructions:
      typeof order.deliveryInstructions === 'string'
        ? order.deliveryInstructions
        : '',
    paymentMethod: String(order.paymentMethod ?? 'cod'),
    total: roundMoneyServer(Number(order.total) || 0),
    totalWeightKg: Number(order.totalWeightKg) || 0,
    estimatedDeliveryText: String(order.estimatedDeliveryText ?? ''),
    items: rawItems
      .filter((i) => isPlainObject(i))
      .map((i) => ({
        productId: String(i.productId ?? ''),
        name: String(i.name ?? ''),
        ...(typeof i.hindiName === 'string' ? { hindiName: i.hindiName } : {}),
        variantLabel: String(i.variantLabel ?? ''),
        quantity: Math.max(1, Number(i.quantity) || 1),
        lineTotal: roundMoneyServer(
          Number(i.lineTotal ?? i.snapshotLineTotal ?? 0)
        ),
      })),
    ...(typeof gps.gpsLat === 'number' ? { gpsLat: gps.gpsLat } : {}),
    ...(typeof gps.gpsLng === 'number' ? { gpsLng: gps.gpsLng } : {}),
    ...(googleMapsUrl ? { googleMapsUrl } : {}),
    assignedPartnerId: normalizePartnerId(order.assignedPartnerId),
    assignedPartnerName:
      typeof order.assignedPartnerName === 'string'
        ? order.assignedPartnerName
        : undefined,
    assignedPartnerDetails: isPlainObject(order.assignedPartnerDetails)
      ? order.assignedPartnerDetails
      : undefined,
    assignedAt: typeof order.assignedAt === 'string' ? order.assignedAt : undefined,
    partnerAcceptedAt:
      typeof order.partnerAcceptedAt === 'string'
        ? order.partnerAcceptedAt
        : undefined,
    partnerStartedAt:
      typeof order.partnerStartedAt === 'string'
        ? order.partnerStartedAt
        : undefined,
    deliveredAt:
      typeof order.deliveredAt === 'string' ? order.deliveredAt : undefined,
    cancelledAt:
      typeof order.cancelledAt === 'string' ? order.cancelledAt : undefined,
    cancellationRequestId:
      typeof order.cancellationRequestId === 'string'
        ? order.cancellationRequestId
        : undefined,
    cancellationRequestStatus:
      typeof order.cancellationRequestStatus === 'string'
        ? order.cancellationRequestStatus
        : undefined,
    cancellationReason:
      typeof order.cancellationReason === 'string'
        ? order.cancellationReason
        : undefined,
    cancellationAdminRemark:
      typeof order.cancellationAdminRemark === 'string'
        ? order.cancellationAdminRemark
        : undefined,
    cancellationRequestedAt:
      typeof order.cancellationRequestedAt === 'string'
        ? order.cancellationRequestedAt
        : undefined,
    cancellationRequestedByRole:
      typeof order.cancellationRequestedByRole === 'string'
        ? order.cancellationRequestedByRole
        : undefined,
    deliveryHistory,
    createdAt: typeof order.createdAt === 'string' ? order.createdAt : '',
  };
}

function verifyImageMagicBytes(buffer: Buffer, mime: string): boolean {
  if (buffer.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers & restricted Capacitor WebView CORS
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    const origin = req.headers.origin;
    if (origin && CAPACITOR_ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Lightweight health check
  app.get('/api/health', (_req, res) => {
    const db = readDb();
    res.json({
      ok: true,
      initialized: db.initialized,
      version: db.version,
      updatedAt: db.updatedAt,
    });
  });

  // ==========================================================
  // SHARED PUBLIC STOREFRONT DATABASE ENDPOINTS (ZERO PII)
  // ==========================================================
  app.get('/api/store/version', (req, res) => {
    const db = readDb();
    const etag = `W/"ver-${db.version}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=30');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.json({
      initialized: db.initialized,
      version: db.version,
      updatedAt: db.updatedAt,
    });
  });

  app.get('/api/store/app-update', (_req, res) => {
    const db = readDb();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      appUpdateConfig: sanitizeServerAppUpdateConfig(db.appUpdateConfig),
    });
  });

  app.get('/api/store/public', (req, res) => {
    const db = readDb();
    const cache = getPublicSnapshotCache(db);
    sendPrecompressedJson(
      req,
      res,
      cache,
      'public, max-age=15, stale-while-revalidate=60'
    );
  });

  // One-time initial seed when the server database has never been initialized
  app.post('/api/store/seed', (req, res) => {
    const db = readDb();
    if (db.initialized) {
      res.json({
        initialized: db.initialized,
        version: db.version,
        updatedAt: db.updatedAt,
        categories: db.categories,
        products: db.products,
        banners: db.banners,
        offers: db.offers,
        settings: db.settings,
      });
      return;
    }

    const categories = Array.isArray(req.body?.categories)
      ? stripDangerousKeys(req.body.categories)
      : [];
    const products = Array.isArray(req.body?.products)
      ? stripDangerousKeys(req.body.products)
      : [];
    const banners = Array.isArray(req.body?.banners)
      ? stripDangerousKeys(req.body.banners)
      : [];
    const offers = Array.isArray(req.body?.offers)
      ? stripDangerousKeys(req.body.offers)
      : [];
    const settings = isPlainObject(req.body?.settings)
      ? stripDangerousKeys(req.body.settings)
      : null;

    if (categories.length === 0 || products.length === 0) {
      res.status(400).json({ error: 'Seed payload must include categories and products.' });
      return;
    }

    db.categories = categories;
    db.products = products;
    db.banners = banners;
    db.offers = offers;
    db.settings = settings;
    db.initialized = true;
    const saved = writeDb(db);

    res.status(201).json({
      initialized: saved.initialized,
      version: saved.version,
      updatedAt: saved.updatedAt,
      categories: saved.categories,
      products: saved.products,
      banners: saved.banners,
      offers: saved.offers,
      settings: saved.settings,
    });
  });

  // Place a new customer order (validates inputs, generates unique ID, updates offer usage atomically)
  app.post('/api/orders', (req, res) => {
    const clientKey = getClientKey(req);
    if (!checkOrderRateLimit(clientKey)) {
      res.status(429).json({
        error: 'Too many orders submitted recently. Please wait a moment and try again.',
      });
      return;
    }

    const rawOrder = req.body?.order;
    if (!isPlainObject(rawOrder)) {
      res.status(400).json({ error: 'Order payload is required.' });
      return;
    }
    const customerName = String(rawOrder.customerName ?? '').trim();
    const customerPhone = lastTenDigits(rawOrder.customerPhone);
    const areaMohalla = String(rawOrder.areaMohalla ?? '').trim();
    const items = rawOrder.items;

    if (!customerName || customerPhone.length < 10 || !areaMohalla) {
      res.status(400).json({
        error: 'Customer name, valid 10-digit mobile number, and area are required.',
      });
      return;
    }
    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      items.length > 200 ||
      !items.every((item) => isPlainObject(item))
    ) {
      res.status(400).json({ error: 'Order must contain valid vegetable items.' });
      return;
    }

    const cleanOrder = stripDangerousKeys(rawOrder);
    const db = readDb();
    reconcileOverdueOrders(db);

    // Server-side Android App Force Update validation (cannot be bypassed by modified UI)
    const rawPlatform = String(
      req.body?.clientPlatform ?? req.headers['x-vegify-platform'] ?? ''
    )
      .trim()
      .toLowerCase();
    if (rawPlatform === 'android-capacitor') {
      const updateCfg = sanitizeServerAppUpdateConfig(db.appUpdateConfig);
      const rawVer =
        req.body?.clientVersionCode ?? req.headers['x-vegify-version-code'];
      const clientVersionCode = Math.floor(Number(rawVer));
      const invalidVer =
        !Number.isFinite(clientVersionCode) || clientVersionCode < 1;
      const belowMin = clientVersionCode < updateCfg.minimumSupportedVersionCode;
      const forceBlocked =
        updateCfg.forceUpdateEnabled &&
        clientVersionCode < updateCfg.latestVersionCode;
      if (invalidVer || belowMin || forceBlocked) {
        res.status(426).json({
          code: 'APP_UPDATE_REQUIRED',
          error: updateCfg.updateNoticeMessage,
          updateConfig: updateCfg,
        });
        return;
      }
    }

    // O(1) duplicate order prevention via client-supplied idempotencyKey
    const idempotencyKey =
      typeof cleanOrder.idempotencyKey === 'string' &&
      cleanOrder.idempotencyKey.trim().length >= 8 &&
      cleanOrder.idempotencyKey.trim().length <= 128
        ? cleanOrder.idempotencyKey.trim()
        : '';
    if (idempotencyKey) {
      const existing = idempotencyOrderIndex.get(idempotencyKey);
      if (existing) {
        res.status(200).json({
          order: existing,
          version: db.version,
          offers: db.offers,
          deduplicated: true,
        });
        return;
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Order Price Protection: validate latest server-side product prices before confirming
    const priceCheck = validateOrderItemsAgainstServerPrices(
      items as Array<Record<string, unknown>>,
      db,
      nowMs
    );
    if (!priceCheck.valid) {
      res.status(409).json({
        error:
          'Some vegetable prices updated while you were shopping. Please review and confirm the updated total.',
        code: 'PRICE_CHANGED',
        changes: priceCheck.changes,
        serverTimeIso: nowIso,
      });
      return;
    }

    // Atomic stock validation & reservation (prevents overselling under concurrent bursts)
    const stockResult = reserveStockForOrderItems(
      items as Array<Record<string, unknown>>,
      db
    );
    if (!stockResult.ok) {
      res.status(409).json({
        error:
          'One or more items do not have enough fresh stock left. Please update your cart and retry.',
        code: 'INSUFFICIENT_STOCK',
        shortages: stockResult.shortages,
        serverTimeIso: nowIso,
      });
      return;
    }

    // Assign guaranteed unique sequential order ID
    const orderId = `VGF-${db.nextOrderSeq}`;
    db.nextOrderSeq += 1;

    // Stamp immutable permanent price snapshot on every line item so later price updates never alter orders
    const lockedItems = (items as Array<Record<string, unknown>>).map((item) => {
      const unitPrice = roundMoneyServer(Math.max(0, Number(item.unitPrice) || 0));
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const lineTotal = roundMoneyServer(unitPrice * quantity);
      return {
        ...item,
        unitPrice,
        lineTotal,
        snapshotProductName: String(item.name ?? ''),
        snapshotUnitPrice: unitPrice,
        snapshotQuantity: quantity,
        snapshotLineTotal: lineTotal,
        snapshotAt: nowIso,
        priceLocked: true,
      };
    });

    // Server-authoritative order totals (never blindly trust client-supplied grand total)
    const subtotal = roundMoneyServer(
      lockedItems.reduce((sum, li) => sum + (Number(li.snapshotLineTotal) || 0), 0)
    );
    const rawDiscount = Number(cleanOrder.discount);
    const discount = Number.isFinite(rawDiscount)
      ? roundMoneyServer(Math.min(subtotal, Math.max(0, rawDiscount)))
      : 0;
    const rawDeliveryFee = Number(cleanOrder.deliveryFee);
    const deliveryFee = Number.isFinite(rawDeliveryFee)
      ? roundMoneyServer(Math.min(5000, Math.max(0, rawDeliveryFee)))
      : 0;
    const total = roundMoneyServer(Math.max(0, subtotal - discount + deliveryFee));
    const computedWeightKg = lockedItems.reduce(
      (sum, li) => sum + Math.max(0, Number((li as Record<string, unknown>).weightKg) || 0),
      0
    );
    const totalWeightKg = Math.max(
      0,
      Math.min(500, Number(cleanOrder.totalWeightKg) || computedWeightKg)
    );
    const bh = getServerBusinessHoursStatus(nowMs, db.settings);
    const placedOutsideHours = !bh.isOpen;
    const initialStatus = placedOutsideHours ? 'Awaiting Confirmation' : 'Order Received';
    const initialStage: ServerApprovalStage = placedOutsideHours
      ? 'pending_confirmation'
      : 'main';
    const pendingApprovalDueAt = new Date(nowMs + MAIN_TO_PENDING_MS).toISOString();

    const persistedOrder: Record<string, unknown> = {
      ...cleanOrder,
      id: orderId,
      items: lockedItems,
      customerName,
      customerPhone,
      areaMohalla,
      status: initialStatus,
      approvalStage: initialStage,
      placedOutsideHours,
      confirmationEligibleAt: bh.confirmationEligibleIso,
      customerPriceApprovalStatus: 'none',
      // Always stamp authoritative server timestamp so business hours & transitions cannot be spoofed
      createdAt: nowIso,
      pendingApprovalDueAt,
      statusUpdatedAt: nowIso,
      stockReserved: stockResult.reservedItems.length > 0,
      stockRestored: false,
      reservedItems: stockResult.reservedItems,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      subtotal: Math.round(subtotal * 100) / 100,
      discount: Math.round(discount * 100) / 100,
      deliveryFee: Math.round(deliveryFee * 100) / 100,
      total: Math.round(total * 100) / 100,
      totalWeightKg: Math.round(totalWeightKg * 1000) / 1000,
    };

    // Always rebuild WhatsApp URL strictly under https://wa.me/ with the authoritative order ID
    const rawMsg =
      typeof persistedOrder.whatsappMessage === 'string'
        ? persistedOrder.whatsappMessage
        : '';
    const updatedMsg =
      typeof cleanOrder.id === 'string' && cleanOrder.id !== orderId && rawMsg
        ? rawMsg.replace(cleanOrder.id, orderId)
        : rawMsg;
    persistedOrder.whatsappMessage = updatedMsg;
    const waNumber =
      String((db.settings?.whatsappNumber as string) ?? '918381892161').replace(
        /\D/g,
        ''
      ) || '918381892161';
    persistedOrder.whatsappUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(updatedMsg)}`;

    db.orders = [persistedOrder, ...db.orders].slice(0, 5000);
    if (idempotencyKey) {
      idempotencyOrderIndex.set(idempotencyKey, persistedOrder);
    }

    // Atomically increment offer usage counts
    const rawOfferIds = Array.isArray(req.body?.appliedOfferIds)
      ? req.body.appliedOfferIds
      : [];
    const uniqueOfferIds = new Set(
      rawOfferIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    );
    if (uniqueOfferIds.size > 0) {
      db.offers = db.offers.map((offer) => {
        if (typeof offer.id === 'string' && uniqueOfferIds.has(offer.id)) {
          const prevUsed = typeof offer.usedCount === 'number' ? offer.usedCount : 0;
          return { ...offer, usedCount: prevUsed + 1 };
        }
        return offer;
      });
    }

    const saved = writeDb(db);
    emitAdminEvent('order:created', {
      order: persistedOrder,
      version: saved.version,
      serverTimeIso: nowIso,
    });
    res.status(201).json({
      order: persistedOrder,
      version: saved.version,
      offers: saved.offers,
      serverTimeIso: nowIso,
    });
  });

  // Pre-checkout live price verification so customers always confirm updated prices before ordering
  app.post('/api/orders/validate-prices', (req, res) => {
    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 200) {
      res.status(400).json({ error: 'items must be a non-empty array.' });
      return;
    }
    if (!rawItems.every((item) => isPlainObject(item))) {
      res.status(400).json({ error: 'All cart items must be valid objects.' });
      return;
    }
    const db = readDb();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const check = validateOrderItemsAgainstServerPrices(
      rawItems as Array<Record<string, unknown>>,
      db,
      nowMs
    );
    const stockCheck = reserveStockForOrderItems(
      rawItems as Array<Record<string, unknown>>,
      db,
      true
    );
    res.json({
      valid: check.valid,
      changes: check.changes,
      stockValid: stockCheck.ok,
      shortages: stockCheck.ok ? [] : stockCheck.shortages,
      serverTimeIso: nowIso,
      version: db.version,
    });
  });

  // Lookup order statuses ONLY for order IDs held by the customer's device (no PII leaked)
  app.post('/api/orders/lookup', (req, res) => {
    const rawIds = req.body?.orderIds;
    if (!Array.isArray(rawIds)) {
      res.status(400).json({ error: 'orderIds must be an array.' });
      return;
    }
    const idSet = new Set(
      rawIds
        .slice(0, 50)
        .filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
    );
    const db = readDb();
    const { serverTimeIso } = reconcileOverdueOrders(db);
    const updates = db.orders
      .filter((o) => typeof o.id === 'string' && idSet.has(o.id))
      .map((o) => ({
        id: o.id,
        status: o.status,
        approvalStage: resolveServerApprovalStage(o),
        pendingApprovalDueAt: o.pendingApprovalDueAt,
        movedToPendingAt: o.movedToPendingAt,
        approvedAt: o.approvedAt,
        statusUpdatedAt: o.statusUpdatedAt,
        assignedPartnerId: normalizePartnerId(o.assignedPartnerId) || undefined,
        assignedPartnerName:
          typeof o.assignedPartnerName === 'string'
            ? o.assignedPartnerName
            : undefined,
        assignedAt: typeof o.assignedAt === 'string' ? o.assignedAt : undefined,
        partnerAcceptedAt:
          typeof o.partnerAcceptedAt === 'string' ? o.partnerAcceptedAt : undefined,
        partnerStartedAt:
          typeof o.partnerStartedAt === 'string' ? o.partnerStartedAt : undefined,
        deliveredAt: typeof o.deliveredAt === 'string' ? o.deliveredAt : undefined,
        deliverySlot: o.deliverySlot,
        estimatedDeliveryText: o.estimatedDeliveryText,
        cancellationRequestId: o.cancellationRequestId,
        cancellationRequestStatus: o.cancellationRequestStatus,
        cancellationRequested: o.cancellationRequested,
        cancellationRequestedAt: o.cancellationRequestedAt,
        cancellationReason: o.cancellationReason,
        cancellationCustomerRemarks: o.cancellationCustomerRemarks,
        cancellationAdminRemark: o.cancellationAdminRemark,
        cancellationDecidedAt: o.cancellationDecidedAt,
        cancellationDecidedBy: o.cancellationDecidedBy,
        cancellationNotificationHi: o.cancellationNotificationHi,
        cancellationNotificationAt: o.cancellationNotificationAt,
        previousOrderStatus: o.previousOrderStatus,
        previousApprovalStage: o.previousApprovalStage,
        cancelledAt: o.cancelledAt,
        cancelledBy: o.cancelledBy,
        customerNotifiedAt: o.customerNotifiedAt,
        whatsappOpenedAt: o.whatsappOpenedAt,
        placedOutsideHours: o.placedOutsideHours,
        confirmationEligibleAt: o.confirmationEligibleAt,
        confirmedAt: o.confirmedAt,
        priceRevision: o.priceRevision,
        priceRevisionRequestedAt: o.priceRevisionRequestedAt,
        customerPriceApprovalStatus: o.customerPriceApprovalStatus,
        customerPriceDecisionAt: o.customerPriceDecisionAt,
        subtotal: o.subtotal,
        total: o.total,
        discount: o.discount,
        items: o.items,
      }));
    res.json({
      orders: updates,
      serverTimeIso,
      businessHours: getServerBusinessHoursStatus(Date.now(), db.settings),
    });
  });

  // Public authoritative server IST business-hours status (9:00 AM - 9:00 PM IST)
  app.get('/api/store/business-hours', (_req, res) => {
    const db = readDb();
    res.json({
      ...getServerBusinessHoursStatus(Date.now(), db.settings),
      serverTimeIso: new Date().toISOString(),
    });
  });

  // Customer explicit approval or rejection of a revised market price
  app.post('/api/orders/:id/price-decision', (req, res) => {
    const orderId = String(req.params.id ?? '');
    const phone = lastTenDigits(req.body?.phone);
    const decision = String(req.body?.decision ?? '');
    const reason = String(req.body?.reason ?? '').trim().slice(0, 240);
    if (phone.length < 10) {
      res.status(400).json({ error: 'Valid 10-digit mobile number required.' });
      return;
    }
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }
    const db = readDb();
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = db.orders[idx];
    if (lastTenDigits(existing.customerPhone) !== phone) {
      res.status(403).json({ error: 'Phone number does not match this order.' });
      return;
    }
    if (String(existing.status ?? '') !== 'Awaiting Price Approval') {
      res.status(409).json({
        error: 'This order is not currently waiting for price approval.',
      });
      return;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const bh = getServerBusinessHoursStatus(nowMs, db.settings);
    const rev = isPlainObject(existing.priceRevision) ? existing.priceRevision : null;

    if (decision === 'reject') {
      const cancelled: Record<string, unknown> = {
        ...existing,
        status: 'Cancelled',
        approvalStage: 'cancelled',
        customerPriceApprovalStatus: 'rejected',
        customerPriceDecisionAt: nowIso,
        cancelledBy: 'customer',
        cancellationReason: reason || 'Customer rejected revised market prices',
        cancelledAt: nowIso,
        statusUpdatedAt: nowIso,
      };
      db.orders[idx] = cancelled;
      const saved = writeDb(db);
      res.json({ version: saved.version, order: cancelled, serverTimeIso: nowIso });
      return;
    }

    // Apply customer-approved revised totals & items; NEVER auto-confirm (Admin must still confirm!)
    const revItems = Array.isArray(rev?.items) ? rev.items : [];
    const oldItems = Array.isArray(existing.items) ? existing.items : [];
    const revMap = new Map<string, Record<string, unknown>>();
    for (const r of revItems) {
      if (isPlainObject(r) && typeof r.productId === 'string') {
        const key = `${r.productId}::${String(r.variantLabel ?? '')}`;
        revMap.set(key, r);
        if (!revMap.has(r.productId)) {
          revMap.set(r.productId, r);
        }
      }
    }
    const updatedItems = oldItems
      .map((raw) => {
        if (!isPlainObject(raw)) return null;
        const pid = String(raw.productId ?? '');
        const vkey = `${pid}::${String(raw.variantLabel ?? '')}`;
        const r = revMap.get(vkey) ?? revMap.get(pid);
        if (!r) return raw;
        if (r.available === false) return null; // drop unavailable items upon approval
        const unitPrice = roundMoneyServer(Number(r.revisedUnitPrice) || Number(raw.unitPrice) || 0);
        const qty = Math.max(1, Number(raw.quantity) || 1);
        const lineTotal = roundMoneyServer(unitPrice * qty);
        return {
          ...raw,
          unitPrice,
          lineTotal,
          snapshotUnitPrice: unitPrice,
          snapshotLineTotal: lineTotal,
          snapshotAt: nowIso,
          priceLocked: true,
        };
      })
      .filter((x): x is Record<string, unknown> => x !== null);

    const nextStatus = bh.isOpen ? 'Pending Approval' : 'Awaiting Confirmation';
    const nextStage: ServerApprovalStage = bh.isOpen
      ? 'pending_approval'
      : 'pending_confirmation';

    const approvedOrder: Record<string, unknown> = {
      ...existing,
      items: updatedItems,
      subtotal: rev ? roundMoneyServer(Number(rev.revisedSubtotal) || 0) : existing.subtotal,
      discount: rev ? roundMoneyServer(Number(rev.discount) || 0) : existing.discount,
      deliveryFee: rev ? roundMoneyServer(Number(rev.deliveryFee) || 0) : existing.deliveryFee,
      total: rev ? roundMoneyServer(Number(rev.revisedTotal) || 0) : existing.total,
      status: nextStatus,
      approvalStage: nextStage,
      customerPriceApprovalStatus: 'approved',
      customerPriceDecisionAt: nowIso,
      statusUpdatedAt: nowIso,
    };
    db.orders[idx] = approvedOrder;
    const saved = writeDb(db);
    res.json({ version: saved.version, order: approvedOrder, serverTimeIso: nowIso });
  });

  // Record when customer tapped WhatsApp button (phone verified)
  app.post('/api/orders/:id/whatsapp-opened', (req, res) => {
    const orderId = String(req.params.id ?? '');
    const phone = lastTenDigits(req.body?.phone);
    if (phone.length < 10) {
      res.status(400).json({ error: 'Valid phone number required.' });
      return;
    }
    const db = readDb();
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const order = db.orders[idx];
    if (lastTenDigits(order.customerPhone) !== phone) {
      res.status(403).json({ error: 'Phone number does not match order.' });
      return;
    }
    const ts =
      typeof order.whatsappOpenedAt === 'string'
        ? order.whatsappOpenedAt
        : new Date().toISOString();
    db.orders[idx] = { ...order, whatsappOpenedAt: ts };
    writeDb(db);
    res.json({ ok: true, whatsappOpenedAt: ts });
  });

  // Customer cancellation REQUEST handler (NEVER auto-cancels; requires Admin approval)
  const handleCustomerCancellationRequest = (req: Request, res: Response) => {
    const orderId = String(req.params.id ?? '');
    const phone = lastTenDigits(req.body?.phone);
    const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
    const customerRemarks = String(req.body?.customerRemarks ?? '').trim().slice(0, 500);
    const requestedIdRaw = String(req.body?.requestId ?? '').trim();
    const ownerUid =
      typeof req.body?.ownerUid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(req.body.ownerUid)
        ? req.body.ownerUid
        : undefined;

    if (phone.length < 10) {
      res.status(400).json({ error: 'Valid 10-digit phone number required.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ error: 'Cancellation reason is required.' });
      return;
    }

    const db = readDb();
    reconcileOverdueOrders(db);
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const order = db.orders[idx];
    if (lastTenDigits(order.customerPhone) !== phone) {
      res.status(403).json({ error: 'Phone number does not match this order.' });
      return;
    }
    const currentStatus = String(order.status ?? '');
    if (currentStatus === 'Cancelled') {
      res.status(409).json({ error: 'This order is already cancelled.' });
      return;
    }
    if (currentStatus === 'Delivered') {
      res.status(409).json({
        error: 'Delivered orders cannot be cancelled.',
      });
      return;
    }
    if (currentStatus === 'Out for Delivery') {
      res.status(409).json({
        error: CANCELLATION_LOCK_NOTICE_EN,
        noticeHi: CANCELLATION_LOCK_NOTICE_HI,
      });
      return;
    }
    const hasPendingRequest =
      currentStatus === 'Cancellation Requested' ||
      db.cancellationRequests.some(
        (r) => r.orderId === orderId && r.status === 'pending'
      );
    if (hasPendingRequest) {
      res.status(409).json({
        error: 'A cancellation request is already pending admin review for this order.',
        code: 'DUPLICATE_CANCELLATION_REQUEST',
        noticeHi: CANCELLATION_REQUEST_RECEIVED_HI,
      });
      return;
    }
    if (!CANCELLABLE_STATUSES.has(currentStatus)) {
      res.status(409).json({
        error: CANCELLATION_LOCK_NOTICE_EN,
        noticeHi: CANCELLATION_LOCK_NOTICE_HI,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const requestId =
      requestedIdRaw && /^[a-zA-Z0-9_-]{1,128}$/.test(requestedIdRaw)
        ? requestedIdRaw
        : `CR-${orderId.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now().toString(36)}`;
    const previousApprovalStage = resolveServerApprovalStage(order);

    const rawItems = Array.isArray(order.items) ? order.items : [];
    const itemsSnapshot = rawItems.slice(0, 50).map((raw) => {
      const it = raw as Record<string, unknown>;
      return {
        productId: String(it.productId ?? ''),
        name: String(it.snapshotProductName ?? it.name ?? 'Item'),
        hindiName: it.hindiName ? String(it.hindiName) : undefined,
        variantLabel: String(it.variantLabel ?? ''),
        quantity: Number(it.snapshotQuantity ?? it.quantity) || 1,
        unitPrice: Number(it.snapshotUnitPrice ?? it.unitPrice) || 0,
        lineTotal: Number(it.snapshotLineTotal ?? it.lineTotal) || 0,
      };
    });

    const cancellationRecord: Record<string, unknown> = {
      id: requestId,
      orderId,
      ownerUid: ownerUid || (typeof order.ownerUid === 'string' ? order.ownerUid : undefined),
      customerName: String(order.customerName ?? 'Customer'),
      customerPhone: String(order.customerPhone ?? ''),
      orderAmount: Number(order.total) || 0,
      paymentMethod: typeof order.paymentMethod === 'string' ? order.paymentMethod : 'cod',
      estimatedDeliveryText: String(order.estimatedDeliveryText ?? ''),
      previousOrderStatus: currentStatus,
      previousApprovalStage,
      currentOrderStatus: 'Cancellation Requested',
      items: itemsSnapshot,
      reason,
      customerRemarks: customerRemarks || undefined,
      status: 'pending',
      requestedAt: nowIso,
      customerNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
      updatedAt: nowIso,
    };

    const updatedOrder: Record<string, unknown> = {
      ...order,
      status: 'Cancellation Requested',
      previousOrderStatus: currentStatus,
      previousApprovalStage,
      cancellationRequestId: requestId,
      cancellationRequestStatus: 'pending',
      cancellationRequested: true,
      cancellationRequestedAt: nowIso,
      cancellationReason: reason,
      cancellationCustomerRemarks: customerRemarks || undefined,
      cancellationNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
      cancellationNotificationAt: nowIso,
      statusUpdatedAt: nowIso,
      customerNotifiedAt: nowIso,
    };

    db.cancellationRequests.unshift(cancellationRecord);
    db.orders[idx] = updatedOrder;
    const saved = writeDb(db);
    res.status(201).json({
      request: cancellationRecord,
      order: updatedOrder,
      version: saved.version,
      noticeHi: CANCELLATION_REQUEST_RECEIVED_HI,
      serverTimeIso: nowIso,
    });
  };

  app.post('/api/orders/:id/cancellation-request', handleCustomerCancellationRequest);
  // Route legacy /cancel calls through the same request-approval workflow so orders never auto-cancel
  app.post('/api/orders/:id/cancel', handleCustomerCancellationRequest);

  // ==========================================================
  // ADMIN AUTHENTICATION ENDPOINTS
  // ==========================================================
  // Check Admin auth configuration status (never exposes credentials or IDs)
  app.get('/api/admin/auth/status', (_req, res) => {
    const envState = getEnvCredentialsState();
    if (envState.status === 'configured') {
      res.json({
        configured: true,
        source: 'env',
        isTemporary: false,
      });
      return;
    }
    if (envState.status === 'misconfigured') {
      res.json({
        configured: false,
        source: 'env-error',
        isTemporary: false,
        configError: envState.message,
        missingEnvVars: envState.missingVars,
      });
      return;
    }
    const stored = readStoredAuth();
    if (stored) {
      res.json({
        configured: true,
        source: 'claimed',
        isTemporary: stored.isTemporary,
        updatedAt: stored.updatedAt,
      });
      return;
    }
    res.json({
      configured: false,
      source: 'unclaimed',
      isTemporary: false,
    });
  });

  // One-time first-run Admin setup (locks itself permanently once claimed or env-configured)
  app.post('/api/admin/auth/setup', (req, res) => {
    const envState = getEnvCredentialsState();
    if (envState.status === 'configured') {
      res.status(409).json({
        error: 'Admin credentials are already configured via environment secrets.',
      });
      return;
    }
    if (envState.status === 'misconfigured') {
      res.status(503).json({
        error: envState.message,
        missingEnvVars: envState.missingVars,
      });
      return;
    }
    const existing = readStoredAuth();
    if (existing) {
      res.status(409).json({
        error: 'Admin account is already claimed. Please sign in instead.',
      });
      return;
    }

    const adminId = normalizeAdminId(String(req.body?.adminId ?? ''));
    const password = String(req.body?.password ?? '');
    if (adminId.length < 4 || adminId.length > 64) {
      res.status(400).json({ error: 'Enter a valid Admin ID (phone or email).' });
      return;
    }
    if (password.length < 4 || password.length > 128) {
      res.status(400).json({
        error: 'Password must be between 4 and 128 characters.',
      });
      return;
    }

    const { salt, hash } = hashPassword(password);
    const isTemporary = password.length < 8;
    const record: StoredAuthRecord = {
      adminId,
      salt,
      hash,
      updatedAt: new Date().toISOString(),
      isTemporary,
    };
    writeStoredAuth(record);

    const { token, expiresAt } = createSession(adminId);
    res.status(201).json({
      token,
      expiresAt,
      adminId,
      source: 'claimed',
      isTemporary,
    });
  });

  // Admin Sign In
  app.post('/api/admin/auth/login', (req, res) => {
    const clientKey = getClientKey(req);
    const rate = checkRateLimit(clientKey);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${rate.retryAfterSec} seconds.`,
      });
      return;
    }

    const inputId = normalizeAdminId(String(req.body?.adminId ?? ''));
    const inputPassword = String(req.body?.password ?? '');

    if (!inputId || !inputPassword) {
      res.status(400).json({ error: 'Admin ID and password are required.' });
      return;
    }

    const envState = getEnvCredentialsState();
    if (envState.status === 'misconfigured') {
      res.status(503).json({
        error: envState.message,
        missingEnvVars: envState.missingVars,
      });
      return;
    }
    if (envState.status === 'configured') {
      const idMatches = safeEqualText(inputId, envState.adminId);
      const passMatches = safeEqualText(inputPassword, envState.password);
      if (!idMatches || !passMatches) {
        recordFailedAttempt(clientKey);
        res.status(401).json({ error: 'Invalid Admin ID or password.' });
        return;
      }
      clearFailedAttempts(clientKey);
      const { token, expiresAt } = createSession(envState.adminId);
      res.json({
        token,
        expiresAt,
        adminId: envState.adminId,
        source: 'env',
        isTemporary: false,
      });
      return;
    }

    const stored = readStoredAuth();
    if (!stored) {
      res.status(409).json({
        error: 'Admin account has not been set up yet. Complete initial setup first.',
      });
      return;
    }

    const idMatches = safeEqualText(inputId, stored.adminId);
    const { hash } = hashPassword(inputPassword, stored.salt);
    const passMatches = safeEqualHex(hash, stored.hash);

    if (!idMatches || !passMatches) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid Admin ID or password.' });
      return;
    }

    clearFailedAttempts(clientKey);
    const { token, expiresAt } = createSession(stored.adminId);
    res.json({
      token,
      expiresAt,
      adminId: stored.adminId,
      source: 'claimed',
      isTemporary: stored.isTemporary,
    });
  });

  // Verify active Admin session
  app.get('/api/admin/auth/me', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const envState = getEnvCredentialsState();
    const stored = readStoredAuth();
    res.json({
      adminId: req.adminSession?.adminId,
      expiresAt: req.adminSession?.expiresAt,
      source: envState.status === 'configured' ? 'env' : 'claimed',
      isTemporary: envState.status === 'configured' ? false : Boolean(stored?.isTemporary),
    });
  });

  // Sign out (revokes bearer token)
  app.post('/api/admin/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  // Protected: Change Admin Password & revoke other sessions
  app.post(
    '/api/admin/auth/change-password',
    requireAdminAuth,
    (req: AuthenticatedRequest, res) => {
      const envState = getEnvCredentialsState();
      if (envState.status === 'configured') {
        res.status(400).json({
          error:
            'Admin credentials are managed via server environment secrets (ADMIN_ID and ADMIN_PASSWORD). Update them in deployment Secrets.',
        });
        return;
      }
      if (envState.status === 'misconfigured') {
        res.status(503).json({
          error: envState.message,
          missingEnvVars: envState.missingVars,
        });
        return;
      }

      const stored = readStoredAuth();
      if (!stored) {
        res.status(400).json({ error: 'No stored admin account found.' });
        return;
      }

      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      const newAdminIdRaw = String(req.body?.newAdminId ?? '');
      const nextAdminId = newAdminIdRaw.trim()
        ? normalizeAdminId(newAdminIdRaw)
        : stored.adminId;

      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({
          error: 'New password must be at least 6 characters long.',
        });
        return;
      }
      if (nextAdminId.length < 4 || nextAdminId.length > 64) {
        res.status(400).json({ error: 'Enter a valid Admin ID.' });
        return;
      }

      const { hash: currentHash } = hashPassword(currentPassword, stored.salt);
      if (!safeEqualHex(currentHash, stored.hash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      const { salt, hash } = hashPassword(newPassword);
      const isTemporary = newPassword.length < 8;
      writeStoredAuth({
        adminId: nextAdminId,
        salt,
        hash,
        updatedAt: new Date().toISOString(),
        isTemporary,
      });

      sessions.clear();
      const fresh = createSession(nextAdminId);
      res.json({
        ok: true,
        token: fresh.token,
        expiresAt: fresh.expiresAt,
        adminId: nextAdminId,
        isTemporary,
      });
    }
  );

  // ==========================================================
  // PROTECTED ADMIN DATABASE ENDPOINTS
  // ==========================================================
  app.get('/api/admin/store/snapshot', requireAdminAuth, (_req, res) => {
    const db = readDb();
    const { serverTimeIso } = reconcileOverdueOrders(db);
    res.json({
      initialized: db.initialized,
      version: db.version,
      updatedAt: db.updatedAt,
      serverTimeIso,
      categories: db.categories,
      products: db.products,
      banners: db.banners,
      offers: db.offers,
      settings: db.settings,
      orders: db.orders,
      cancellationRequests: db.cancellationRequests,
      expenses: db.expenses,
      priceHistory: db.priceHistory,
    });
  });

  app.put('/api/admin/store/categories', requireAdminAuth, (req, res) => {
    const raw = req.body?.categories;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'categories must be an array.' });
      return;
    }
    const db = readDb();
    db.categories = stripDangerousKeys(raw);
    db.initialized = true;
    const saved = writeDb(db);
    res.json({ version: saved.version, categories: saved.categories });
  });

  app.put('/api/admin/store/products', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const raw = req.body?.products;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'products must be an array.' });
      return;
    }
    const db = readDb();
    const prevById = new Map<string, Record<string, unknown>>();
    for (const prev of db.products) {
      if (typeof prev.id === 'string') prevById.set(prev.id, prev);
    }

    const cleaned = stripDangerousKeys(raw) as Array<Record<string, unknown>>;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const adminId = req.adminSession?.adminId ?? 'admin';
    const newEntries: Array<Record<string, unknown>> = [];

    const nextProducts = cleaned.map((prod) => {
      if (typeof prod.id !== 'string') return prod;
      const prev = prevById.get(prod.id);
      if (!prev) return prod;
      const prevCfg = isPlainObject(prev.buyingConfig) ? prev.buyingConfig : {};
      const nextCfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
      const prevPrice = Number(prevCfg.pricePerUnit);
      const nextPrice = Number(nextCfg.pricePerUnit);
      if (
        Number.isFinite(prevPrice) &&
        Number.isFinite(nextPrice) &&
        nextPrice > 0 &&
        Math.abs(nextPrice - prevPrice) >= 0.005
      ) {
        newEntries.push(
          buildPriceHistoryRecord({
            product: prod,
            previousPrice: prevPrice,
            newPrice: nextPrice,
            previousMrp: Number(prevCfg.mrpPerUnit) || prevPrice,
            newMrp: Number(nextCfg.mrpPerUnit) || nextPrice,
            changedBy: adminId,
            source: 'product-edit',
            nowMs,
            nowIso,
          })
        );
        return {
          ...prod,
          previousPricePerUnit: roundMoneyServer(prevPrice),
          priceUpdatedAt: nowIso,
        };
      }
      return prod;
    });

    db.products = nextProducts;
    if (newEntries.length > 0) {
      db.priceHistory = [...newEntries, ...db.priceHistory].slice(0, MAX_PRICE_HISTORY_RECORDS);
    }
    db.initialized = true;
    const saved = writeDb(db);
    res.json({
      version: saved.version,
      products: saved.products,
      priceHistoryAdded: newEntries.length,
    });
  });

  // ==========================================================
  // BULK PRICE MANAGEMENT ENDPOINTS (Protected Admin Only)
  // ==========================================================
  app.get('/api/admin/prices/history', requireAdminAuth, (req, res) => {
    const db = readDb();
    const productId = String(req.query.productId ?? '').trim();
    const limitParam = Math.min(2000, Math.max(1, Number(req.query.limit) || 500));
    const filtered = productId
      ? db.priceHistory.filter((entry) => entry.productId === productId)
      : db.priceHistory;
    res.json({
      history: filtered.slice(0, limitParam),
      total: filtered.length,
      serverTimeIso: new Date().toISOString(),
    });
  });

  app.post('/api/admin/prices/bulk-publish', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const rawUpdates = req.body?.updates;
    const defaultSourceRaw = String(req.body?.source ?? 'bulk-table');
    const validSources = new Set([
      'bulk-table',
      'excel-import',
      'quick-op',
      'restore',
      'product-edit',
    ]);
    const defaultSource = (
      validSources.has(defaultSourceRaw) ? defaultSourceRaw : 'bulk-table'
    ) as 'bulk-table' | 'excel-import' | 'quick-op' | 'restore' | 'product-edit';

    if (!Array.isArray(rawUpdates) || rawUpdates.length === 0) {
      res.status(400).json({ error: 'No price updates were supplied.' });
      return;
    }
    if (rawUpdates.length > 1000) {
      res.status(400).json({ error: 'A single bulk publish batch cannot exceed 1,000 products.' });
      return;
    }

    const db = readDb();
    const productMap = new Map<string, Record<string, unknown>>();
    for (const prod of db.products) {
      if (typeof prod.id === 'string' && prod.id) {
        productMap.set(prod.id, prod);
      }
    }

    const seenIds = new Set<string>();
    const invalidRows: Array<{ productId: string; reason: string }> = [];
    const accepted: Array<{
      productId: string;
      newPrice: number;
      newMrp?: number;
      source: 'bulk-table' | 'excel-import' | 'quick-op' | 'restore' | 'product-edit';
      note?: string;
    }> = [];

    for (const item of rawUpdates) {
      if (!isPlainObject(item)) {
        invalidRows.push({ productId: '(invalid)', reason: 'Malformed update row.' });
        continue;
      }
      const productId = String(item.productId ?? '').trim();
      if (!productId) {
        invalidRows.push({ productId: '(blank)', reason: 'Product ID is required.' });
        continue;
      }
      if (seenIds.has(productId)) {
        invalidRows.push({ productId, reason: 'Duplicate Product ID in publish batch.' });
        continue;
      }
      seenIds.add(productId);

      const existing = productMap.get(productId);
      if (!existing) {
        invalidRows.push({ productId, reason: 'Product ID not found in catalog.' });
        continue;
      }

      const newPrice = Number(item.newPrice);
      if (!Number.isFinite(newPrice) || newPrice <= 0) {
        invalidRows.push({
          productId,
          reason: 'New price must be a positive number greater than ₹0.',
        });
        continue;
      }
      if (newPrice > MAX_ALLOWED_PRODUCT_PRICE) {
        invalidRows.push({
          productId,
          reason: `New price cannot exceed ₹${MAX_ALLOWED_PRODUCT_PRICE.toLocaleString('en-IN')}.`,
        });
        continue;
      }

      let newMrp: number | undefined;
      if (item.newMrp !== undefined && item.newMrp !== null && String(item.newMrp) !== '') {
        const parsedMrp = Number(item.newMrp);
        if (!Number.isFinite(parsedMrp) || parsedMrp < newPrice || parsedMrp > MAX_ALLOWED_PRODUCT_PRICE) {
          invalidRows.push({
            productId,
            reason: 'MRP must be numeric, at least equal to New Price, and within range.',
          });
          continue;
        }
        newMrp = roundMoneyServer(parsedMrp);
      }

      const rowSourceRaw = String(item.source ?? defaultSource);
      const rowSource = (
        validSources.has(rowSourceRaw) ? rowSourceRaw : defaultSource
      ) as 'bulk-table' | 'excel-import' | 'quick-op' | 'restore' | 'product-edit';

      accepted.push({
        productId,
        newPrice: roundMoneyServer(newPrice),
        newMrp,
        source: rowSource,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : undefined,
      });
    }

    if (invalidRows.length > 0) {
      res.status(400).json({
        error: `Validation failed for ${invalidRows.length} product row(s). No prices were modified.`,
        invalidRows,
      });
      return;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const batchId = `batch_${nowMs}_${crypto.randomBytes(3).toString('hex')}`;
    const adminId =
      typeof req.body?.adminLabel === 'string' && req.body.adminLabel.trim()
        ? req.body.adminLabel.trim().slice(0, 128)
        : req.adminSession?.adminId ?? 'admin';

    const updateById = new Map(accepted.map((u) => [u.productId, u]));
    const historyEntries: Array<Record<string, unknown>> = [];
    const livePrices: Array<Record<string, unknown>> = [];
    let unchangedCount = 0;

    // Preserve IDs, images, categories, stock, cost, and existing orders untouched
    db.products = db.products.map((prod) => {
      const pid = typeof prod.id === 'string' ? prod.id : '';
      const upd = updateById.get(pid);
      if (!upd) return prod;

      const cfg = isPlainObject(prod.buyingConfig) ? prod.buyingConfig : {};
      const prevPrice = roundMoneyServer(Number(cfg.pricePerUnit) || 0);
      const prevMrp = roundMoneyServer(Math.max(prevPrice, Number(cfg.mrpPerUnit) || prevPrice));
      const targetMrp =
        upd.newMrp !== undefined ? Math.max(upd.newPrice, upd.newMrp) : Math.max(prevMrp, upd.newPrice);

      if (Math.abs(upd.newPrice - prevPrice) < 0.005 && Math.abs(targetMrp - prevMrp) < 0.005) {
        unchangedCount += 1;
        return prod;
      }

      const updatedProd = applyPriceChangeToProductRecord(
        prod,
        upd.newPrice,
        targetMrp,
        nowIso
      );
      const updatedCfg = isPlainObject(updatedProd.buyingConfig)
        ? updatedProd.buyingConfig
        : {};

      historyEntries.push(
        buildPriceHistoryRecord({
          product: updatedProd,
          previousPrice: prevPrice,
          newPrice: upd.newPrice,
          previousMrp: prevMrp,
          newMrp: targetMrp,
          changedBy: adminId,
          source: upd.source,
          batchId,
          note: upd.note,
          nowMs,
          nowIso,
        })
      );

      livePrices.push({
        productId: pid,
        pricePerUnit: Number(updatedCfg.pricePerUnit) || upd.newPrice,
        mrpPerUnit: Number(updatedCfg.mrpPerUnit) || targetMrp,
        unit: String(updatedCfg.baseUnit ?? 'kg'),
        updatedAtMs: nowMs,
        updatedBy: adminId,
      });

      return updatedProd;
    });

    if (historyEntries.length > 0) {
      db.priceHistory = [...historyEntries, ...db.priceHistory].slice(
        0,
        MAX_PRICE_HISTORY_RECORDS
      );
    }

    const saved = writeDb(db);
    res.json({
      version: saved.version,
      products: saved.products,
      updatedCount: historyEntries.length,
      unchangedCount,
      historyEntries,
      livePrices,
      batchId,
      serverTimeIso: nowIso,
    });
  });

  app.post('/api/admin/prices/restore', requireAdminAuth, (req: AuthenticatedRequest, res) => {
    const historyId = String(req.body?.historyId ?? '').trim();
    if (!historyId) {
      res.status(400).json({ error: 'historyId is required.' });
      return;
    }

    const db = readDb();
    const record = db.priceHistory.find((entry) => entry.id === historyId);
    if (!record) {
      res.status(404).json({ error: 'Price history entry not found.' });
      return;
    }

    const productId = String(record.productId ?? '');
    const restorePrice = roundMoneyServer(Number(record.previousPrice) || 0);
    if (!productId || restorePrice <= 0) {
      res.status(400).json({ error: 'This history entry does not contain a valid previous price to restore.' });
      return;
    }

    const targetIndex = db.products.findIndex((p) => p.id === productId);
    if (targetIndex === -1) {
      res.status(404).json({ error: 'Product no longer exists in catalog.' });
      return;
    }

    const currentProd = db.products[targetIndex];
    const currentCfg = isPlainObject(currentProd.buyingConfig)
      ? currentProd.buyingConfig
      : {};
    const currentPrice = roundMoneyServer(Number(currentCfg.pricePerUnit) || 0);
    const currentMrp = roundMoneyServer(Math.max(currentPrice, Number(currentCfg.mrpPerUnit) || currentPrice));
    const restoreMrp =
      typeof record.previousMrp === 'number' && record.previousMrp >= restorePrice
        ? roundMoneyServer(record.previousMrp)
        : Math.max(currentMrp, restorePrice);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const adminId =
      typeof req.body?.adminLabel === 'string' && req.body.adminLabel.trim()
        ? req.body.adminLabel.trim().slice(0, 128)
        : req.adminSession?.adminId ?? 'admin';

    const updatedProd = applyPriceChangeToProductRecord(
      currentProd,
      restorePrice,
      restoreMrp,
      nowIso
    );
    db.products = db.products.map((p, idx) => (idx === targetIndex ? updatedProd : p));

    const historyEntry = buildPriceHistoryRecord({
      product: updatedProd,
      previousPrice: currentPrice,
      newPrice: restorePrice,
      previousMrp: currentMrp,
      newMrp: restoreMrp,
      changedBy: adminId,
      source: 'restore',
      note:
        typeof req.body?.note === 'string' && req.body.note.trim()
          ? req.body.note.trim()
          : `Restored earlier price from ${String(record.changedAtIso ?? historyId)}`,
      nowMs,
      nowIso,
    });
    db.priceHistory = [historyEntry, ...db.priceHistory].slice(0, MAX_PRICE_HISTORY_RECORDS);

    const saved = writeDb(db);
    res.json({
      version: saved.version,
      product: updatedProd,
      products: saved.products,
      historyEntry,
      livePrice: {
        productId,
        pricePerUnit: restorePrice,
        mrpPerUnit: restoreMrp,
        unit: String(currentCfg.baseUnit ?? 'kg'),
        updatedAtMs: nowMs,
        updatedBy: adminId,
      },
      serverTimeIso: nowIso,
    });
  });

  app.put('/api/admin/store/banners', requireAdminAuth, (req, res) => {
    const raw = req.body?.banners;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'banners must be an array.' });
      return;
    }
    const db = readDb();
    db.banners = stripDangerousKeys(raw);
    const saved = writeDb(db);
    res.json({ version: saved.version, banners: saved.banners });
  });

  app.put('/api/admin/store/offers', requireAdminAuth, (req, res) => {
    const raw = req.body?.offers;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'offers must be an array.' });
      return;
    }
    const db = readDb();
    db.offers = stripDangerousKeys(raw);
    const saved = writeDb(db);
    res.json({ version: saved.version, offers: saved.offers });
  });

  app.put('/api/admin/store/settings', requireAdminAuth, (req, res) => {
    const raw = req.body?.settings;
    if (!isPlainObject(raw)) {
      res.status(400).json({ error: 'settings must be an object.' });
      return;
    }
    const db = readDb();
    db.settings = stripDangerousKeys(raw);
    const saved = writeDb(db);
    res.json({ version: saved.version, settings: saved.settings });
  });

  app.put('/api/admin/app-update', requireAdminAuth, (req, res) => {
    const raw = req.body?.appUpdateConfig;
    if (!isPlainObject(raw)) {
      res.status(400).json({ error: 'appUpdateConfig must be an object.' });
      return;
    }
    const rawLatestCode = Number(raw.latestVersionCode);
    const rawMinCode = Number(raw.minimumSupportedVersionCode);
    if (
      !Number.isInteger(rawLatestCode) ||
      rawLatestCode < 1 ||
      rawLatestCode > 1_000_000
    ) {
      res.status(400).json({
        error: 'Latest Version Code must be a whole number between 1 and 1000000.',
      });
      return;
    }
    if (
      !Number.isInteger(rawMinCode) ||
      rawMinCode < 1 ||
      rawMinCode > 1_000_000
    ) {
      res.status(400).json({
        error:
          'Minimum Supported Version Code must be a whole number between 1 and 1000000.',
      });
      return;
    }
    if (rawMinCode > rawLatestCode) {
      res.status(400).json({
        error:
          'Minimum Supported Version Code cannot be greater than Latest Version Code.',
      });
      return;
    }
    const rawUrl = String(raw.apkDownloadUrl ?? '').trim();
    if (rawUrl && !isSafeHttpsApkUrlServer(rawUrl)) {
      res.status(400).json({
        error:
          'APK Download URL must be a valid https:// link (no http:, javascript:, or data: links).',
      });
      return;
    }
    const session = (req as Request & { adminSession?: AdminSession }).adminSession;
    const sanitized = sanitizeServerAppUpdateConfig({
      ...raw,
      latestVersionCode: rawLatestCode,
      minimumSupportedVersionCode: rawMinCode,
      apkDownloadUrl: rawUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: session?.adminId || 'admin',
    });
    const db = readDb();
    db.appUpdateConfig = sanitized;
    const saved = writeDb(db);
    res.json({ version: saved.version, appUpdateConfig: saved.appUpdateConfig });
  });

  app.put('/api/admin/store/expenses', requireAdminAuth, (req, res) => {
    const raw = req.body?.expenses;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'expenses must be an array.' });
      return;
    }
    const db = readDb();
    db.expenses = stripDangerousKeys(raw);
    const saved = writeDb(db);
    res.json({ version: saved.version, expenses: saved.expenses });
  });

  // Protected: List orders with live server reconciliation, 4-tab counts & optional pagination
  app.get('/api/admin/orders', requireAdminAuth, (req, res) => {
    const db = readDb();
    const { reconciledCount, serverTimeIso } = reconcileOverdueOrders(db);
    const counts = computeOrderStageCounts(db.orders, Date.parse(serverTimeIso));
    const stageFilter = String(req.query.stage ?? '').trim();
    const rawLimit = Number(req.query.limit);
    const rawPage = Number(req.query.page);
    const filtered = stageFilter
      ? db.orders.filter((o) => String(o.approvalStage ?? '') === stageFilter)
      : db.orders;
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const pageSize = Math.min(200, Math.max(1, Math.floor(rawLimit)));
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const offset = (page - 1) * pageSize;
      res.json({
        orders: filtered.slice(offset, offset + pageSize),
        counts,
        pagination: {
          page,
          limit: pageSize,
          totalItems: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
        },
        version: db.version,
        serverTimeIso,
        reconciledCount,
      });
      return;
    }
    res.json({
      orders: filtered,
      counts,
      version: db.version,
      serverTimeIso,
      reconciledCount,
    });
  });

  // Protected: Reconcile overdue Main Orders (>=30 min) to Pending Approval (NEVER auto-approves)
  app.post('/api/admin/orders/reconcile', requireAdminAuth, (_req, res) => {
    const db = readDb();
    const { reconciledCount, serverTimeIso } = reconcileOverdueOrders(db);
    res.json({
      orders: db.orders,
      counts: computeOrderStageCounts(db.orders, Date.parse(serverTimeIso)),
      version: db.version,
      serverTimeIso,
      reconciledCount,
    });
  });

  // Protected: Recalculate pending order against current catalog prices & stock (morning workflow)
  app.post(
    '/api/admin/orders/:id/recalculate',
    requireAdminAuth,
    (req, res) => {
      const orderId = String(req.params.id ?? '');
      const db = readDb();
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const nowMs = Date.now();
      const revision = recalculateServerOrder(order, db, nowMs);
      res.json({
        orderId,
        revision,
        businessHours: getServerBusinessHoursStatus(nowMs, db.settings),
        serverTimeIso: new Date(nowMs).toISOString(),
      });
    }
  );

  // Protected: Request explicit customer approval when prices/availability changed from original order
  app.post(
    '/api/admin/orders/:id/request-price-approval',
    requireAdminAuth,
    (req, res) => {
      const orderId = String(req.params.id ?? '');
      const note = String(req.body?.note ?? '').trim().slice(0, 300);
      const db = readDb();
      const idx = db.orders.findIndex((o) => o.id === orderId);
      if (idx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[idx];
      const stage = resolveServerApprovalStage(existing);
      if (stage === 'cancelled' || stage === 'approved') {
        res.status(409).json({
          error: 'Price revision can only be sent for unconfirmed pending orders.',
        });
        return;
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const revision = recalculateServerOrder(existing, db, nowMs);
      const updated: Record<string, unknown> = {
        ...existing,
        status: 'Awaiting Price Approval',
        approvalStage: 'pending_confirmation',
        priceRevision: { ...revision, ...(note ? { note } : {}) },
        priceRevisionRequestedAt: nowIso,
        customerPriceApprovalStatus: 'pending',
        customerNotifiedAt: nowIso,
        statusUpdatedAt: nowIso,
      };
      db.orders[idx] = updated;
      const saved = writeDb(db);
      res.json({
        version: saved.version,
        order: updated,
        revision: updated.priceRevision,
        serverTimeIso: nowIso,
      });
    }
  );

  // Protected: Manually CONFIRM an order — STRICTLY enforced 9:00 AM to 9:00 PM IST on server!
  app.post(
    '/api/admin/orders/:id/approve',
    requireAdminAuth,
    (req: AuthenticatedRequest, res) => {
      const orderId = String(req.params.id ?? '');
      const db = readDb();
      reconcileOverdueOrders(db);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const bh = getServerBusinessHoursStatus(nowMs, db.settings);

      // STRICT SERVER-SIDE BUSINESS HOURS ENFORCEMENT (9:00 AM – 9:00 PM IST)
      if (!bh.isOpen) {
        res.status(403).json({
          error: BUSINESS_HOURS_LOCK_MESSAGE,
          code: 'OUTSIDE_BUSINESS_HOURS',
          businessHours: bh,
          serverTimeIso: nowIso,
        });
        return;
      }

      const idx = db.orders.findIndex((o) => o.id === orderId);
      if (idx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[idx];
      const stage = resolveServerApprovalStage(existing);
      if (stage === 'cancelled') {
        res.status(409).json({
          error: 'Cancelled orders cannot be confirmed.',
        });
        return;
      }
      // Idempotent guard: prevent duplicate approval transition / timestamp overwrite
      if (stage === 'approved') {
        res.json({
          version: db.version,
          order: existing,
          serverTimeIso: nowIso,
          deduplicated: true,
        });
        return;
      }
      if (
        String(existing.status ?? '') === 'Awaiting Price Approval' ||
        existing.customerPriceApprovalStatus === 'pending'
      ) {
        res.status(409).json({
          error:
            'Waiting for explicit customer approval of the revised price before this order can be confirmed.',
          code: 'PRICE_APPROVAL_REQUIRED',
        });
        return;
      }
      if (stage === 'main') {
        res.status(409).json({
          error:
            'This order is still in its 30-minute Main Orders window. It can be confirmed after moving to Pending Approval.',
        });
        return;
      }

      const rawItems = Array.isArray(existing.items) ? existing.items : [];
      const confirmedPriceSnapshot = {
        confirmedAtIso: nowIso,
        confirmedBy: req.adminSession?.adminId ?? 'admin',
        subtotal: roundMoneyServer(Number(existing.subtotal) || 0),
        discount: roundMoneyServer(Number(existing.discount) || 0),
        deliveryFee: roundMoneyServer(Number(existing.deliveryFee) || 0),
        total: roundMoneyServer(Number(existing.total) || 0),
        items: rawItems
          .filter((i): i is Record<string, unknown> => isPlainObject(i))
          .map((i) => ({
            productId: String(i.productId ?? ''),
            name: String(i.name ?? ''),
            quantity: Math.max(1, Number(i.quantity) || 1),
            unitPrice: roundMoneyServer(Number(i.unitPrice) || 0),
            lineTotal: roundMoneyServer(Number(i.lineTotal) || 0),
          })),
      };

      const updated: Record<string, unknown> = {
        ...existing,
        status: 'Confirmed',
        approvalStage: 'approved',
        approvedAt: nowIso,
        confirmedAt: nowIso,
        confirmedPriceSnapshot,
        approvedBy: req.adminSession?.adminId ?? 'admin',
        customerNotifiedAt: nowIso,
        statusUpdatedAt: nowIso,
      };
      db.orders[idx] = updated;
      const saved = writeDb(db);
      emitAdminEvent('order:updated', {
        order: updated,
        version: saved.version,
        serverTimeIso: nowIso,
      });
      const apidApprove = normalizePartnerId(updated.assignedPartnerId);
      if (apidApprove) {
        emitPartnerEvent(apidApprove, 'order:updated', {
          order: formatPartnerOrderView(updated),
          serverTimeIso: nowIso,
        });
      }
      res.json({ version: saved.version, order: updated, serverTimeIso: nowIso });
    }
  );

  // Protected: Manually CANCEL an order (preserves full record permanently; blocked once Out for Delivery)
  app.post('/api/admin/orders/:id/cancel', requireAdminAuth, (req, res) => {
    const orderId = String(req.params.id ?? '');
    const reason = String(req.body?.reason ?? '').trim().slice(0, 240);
    const db = readDb();
    reconcileOverdueOrders(db);
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = db.orders[idx];
    const currentStatus = String(existing.status ?? '');
    if (currentStatus === 'Cancelled') {
      res.json({
        version: db.version,
        order: existing,
        serverTimeIso: new Date().toISOString(),
        deduplicated: true,
      });
      return;
    }
    if (DISPATCHED_LOCK_STATUSES.has(currentStatus)) {
      res.status(409).json({
        error: CANCELLATION_LOCK_NOTICE_EN,
        noticeHi: CANCELLATION_LOCK_NOTICE_HI,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated: Record<string, unknown> = {
      ...existing,
      status: 'Cancelled',
      approvalStage: 'cancelled',
      cancelledAt: nowIso,
      cancelledBy: 'admin',
      cancellationReason: reason || String(existing.cancellationReason || 'Cancelled by store admin'),
      cancellationAdminRemark: reason || 'Cancelled by store admin',
      cancellationDecidedAt: nowIso,
      cancellationDecidedBy: String(
        (req as AuthenticatedRequest).adminSession?.adminId ?? 'admin'
      ),
      customerNotifiedAt: nowIso,
      statusUpdatedAt: nowIso,
    };
    // Keep any matching pending cancellation request synchronized cleanly
    const pendingReqIdx = db.cancellationRequests.findIndex(
      (r) => r.orderId === orderId && r.status === 'pending'
    );
    if (pendingReqIdx >= 0) {
      db.cancellationRequests[pendingReqIdx] = {
        ...db.cancellationRequests[pendingReqIdx],
        status: 'approved',
        currentOrderStatus: 'Cancelled',
        adminRemark: reason || 'Approved & cancelled by store admin',
        decidedAt: nowIso,
        decidedBy: String(
          (req as AuthenticatedRequest).adminSession?.adminId ?? 'admin'
        ),
        customerNotificationHi: CANCELLATION_REQUEST_APPROVED_HI,
        updatedAt: nowIso,
      };
      updated.cancellationRequestStatus = 'approved';
      updated.cancellationNotificationHi = CANCELLATION_REQUEST_APPROVED_HI;
      updated.cancellationNotificationAt = nowIso;
    }
    // Restore reserved vegetable stock idempotently on cancellation
    const didRestoreStock = restoreStockForOrder(existing, db);
    if (didRestoreStock) {
      updated.stockRestored = true;
      updated.stockRestoredAt = nowIso;
    }
    if (db.deliveryTracking[orderId]?.isTrackingActive) {
      db.deliveryTracking[orderId] = {
        ...db.deliveryTracking[orderId],
        isTrackingActive: false,
        stopReason: 'Order cancelled by Admin',
        stoppedAt: nowIso,
      };
    }
    db.orders[idx] = updated;
    const saved = writeDb(db);
    emitAdminEvent('order:updated', {
      order: updated,
      version: saved.version,
      serverTimeIso: nowIso,
    });
    const apidCancel = normalizePartnerId(updated.assignedPartnerId);
    if (apidCancel) {
      emitPartnerEvent(apidCancel, 'order:updated', {
        order: formatPartnerOrderView(updated),
        serverTimeIso: nowIso,
      });
    }
    res.json({
      version: saved.version,
      order: updated,
      cancellationRequests: saved.cancellationRequests,
      stockRestored: didRestoreStock,
      serverTimeIso: nowIso,
    });
  });

  // Protected: List permanent customer cancellation requests with tab counts & optional pagination
  app.get('/api/admin/cancellation-requests', requireAdminAuth, (req, res) => {
    const db = readDb();
    const counts = {
      pending: 0,
      approved: 0,
      rejected: 0,
      total: db.cancellationRequests.length,
    };
    for (const r of db.cancellationRequests) {
      if (r.status === 'approved') counts.approved += 1;
      else if (r.status === 'rejected') counts.rejected += 1;
      else counts.pending += 1;
    }
    const statusFilter = String(req.query.status ?? '').trim();
    const filtered = statusFilter
      ? db.cancellationRequests.filter((r) => String(r.status ?? '') === statusFilter)
      : db.cancellationRequests;
    const rawLimit = Number(req.query.limit);
    const rawPage = Number(req.query.page);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      const pageSize = Math.min(200, Math.max(1, Math.floor(rawLimit)));
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const offset = (page - 1) * pageSize;
      res.json({
        requests: filtered.slice(offset, offset + pageSize),
        counts,
        pagination: {
          page,
          limit: pageSize,
          totalItems: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
        },
        version: db.version,
        serverTimeIso: new Date().toISOString(),
      });
      return;
    }
    res.json({
      requests: filtered,
      counts,
      version: db.version,
      serverTimeIso: new Date().toISOString(),
    });
  });

  // Protected: APPROVE a customer cancellation request (moves order to Cancelled permanently)
  app.post(
    '/api/admin/cancellation-requests/:id/approve',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const requestId = String(req.params.id ?? '');
      const adminRemark = String(req.body?.adminRemark ?? '').trim().slice(0, 500);
      const adminId = String(req.adminSession?.adminId ?? 'admin');

      const db = readDb();
      reconcileOverdueOrders(db);
      const rIdx = db.cancellationRequests.findIndex((r) => r.id === requestId);
      if (rIdx < 0) {
        res.status(404).json({ error: 'Cancellation request not found.' });
        return;
      }
      const existingReq = db.cancellationRequests[rIdx];
      if (existingReq.status !== 'pending') {
        res.status(409).json({
          error: `This request has already been ${String(existingReq.status)}.`,
        });
        return;
      }
      const orderId = String(existingReq.orderId ?? '');
      const oIdx = db.orders.findIndex((o) => o.id === orderId);
      if (oIdx < 0) {
        res.status(404).json({ error: 'Linked order not found.' });
        return;
      }
      const existingOrder = db.orders[oIdx];
      const currentStatus = String(existingOrder.status ?? '');
      if (DISPATCHED_LOCK_STATUSES.has(currentStatus)) {
        res.status(409).json({
          error: CANCELLATION_LOCK_NOTICE_EN,
          noticeHi: CANCELLATION_LOCK_NOTICE_HI,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const updatedReq: Record<string, unknown> = {
        ...existingReq,
        status: 'approved',
        currentOrderStatus: 'Cancelled',
        adminRemark: adminRemark || undefined,
        decidedAt: nowIso,
        decidedBy: adminId,
        customerNotificationHi: CANCELLATION_REQUEST_APPROVED_HI,
        updatedAt: nowIso,
      };
      const updatedOrder: Record<string, unknown> = {
        ...existingOrder,
        status: 'Cancelled',
        approvalStage: 'cancelled',
        cancellationRequestId: requestId,
        cancellationRequestStatus: 'approved',
        cancellationRequested: true,
        cancellationAdminRemark: adminRemark || undefined,
        cancellationDecidedAt: nowIso,
        cancellationDecidedBy: adminId,
        cancellationNotificationHi: CANCELLATION_REQUEST_APPROVED_HI,
        cancellationNotificationAt: nowIso,
        cancelledAt: nowIso,
        cancelledBy: 'customer',
        cancellationReason: String(
          existingReq.reason ?? existingOrder.cancellationReason ?? 'Requested by customer'
        ),
        customerNotifiedAt: nowIso,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existingOrder, {
          at: nowIso,
          actor: adminId,
          actorRole: 'admin',
          action: 'Cancellation Request Approved',
          status: 'Cancelled',
          note: adminRemark || String(existingReq.reason ?? ''),
        }),
      };

      const didRestoreStock = restoreStockForOrder(existingOrder, db);
      if (didRestoreStock) {
        updatedOrder.stockRestored = true;
        updatedOrder.stockRestoredAt = nowIso;
      }

      if (db.deliveryTracking[orderId]?.isTrackingActive) {
        db.deliveryTracking[orderId] = {
          ...db.deliveryTracking[orderId],
          isTrackingActive: false,
          stopReason: 'Cancellation request approved by Admin',
          stoppedAt: nowIso,
        };
      }
      db.cancellationRequests[rIdx] = updatedReq;
      db.orders[oIdx] = updatedOrder;
      const saved = writeDb(db);
      emitAdminEvent('cancellation:updated', {
        request: updatedReq,
        order: updatedOrder,
        version: saved.version,
        serverTimeIso: nowIso,
      });
      const apidCancelApp = normalizePartnerId(updatedOrder.assignedPartnerId);
      const rpidCancelApp = normalizePartnerId(updatedReq.requestedByPartnerId);
      for (const pid of new Set([apidCancelApp, rpidCancelApp].filter(Boolean))) {
        emitPartnerEvent(pid, 'cancellation:updated', {
          request: updatedReq,
          order: formatPartnerOrderView(updatedOrder),
          serverTimeIso: nowIso,
        });
      }
      res.json({
        request: updatedReq,
        order: updatedOrder,
        version: saved.version,
        stockRestored: didRestoreStock,
        noticeHi: CANCELLATION_REQUEST_APPROVED_HI,
        serverTimeIso: nowIso,
      });
    }
  );

  // Protected: REJECT a customer cancellation request (restores previous active status & keeps order Active)
  app.post(
    '/api/admin/cancellation-requests/:id/reject',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const requestId = String(req.params.id ?? '');
      const adminRemark = String(req.body?.adminRemark ?? '').trim().slice(0, 500);
      const adminId = String(req.adminSession?.adminId ?? 'admin');

      const db = readDb();
      reconcileOverdueOrders(db);
      const rIdx = db.cancellationRequests.findIndex((r) => r.id === requestId);
      if (rIdx < 0) {
        res.status(404).json({ error: 'Cancellation request not found.' });
        return;
      }
      const existingReq = db.cancellationRequests[rIdx];
      if (existingReq.status !== 'pending') {
        res.status(409).json({
          error: `This request has already been ${String(existingReq.status)}.`,
        });
        return;
      }
      const orderId = String(existingReq.orderId ?? '');
      const oIdx = db.orders.findIndex((o) => o.id === orderId);
      if (oIdx < 0) {
        res.status(404).json({ error: 'Linked order not found.' });
        return;
      }
      const existingOrder = db.orders[oIdx];
      const prevStatusCandidate = String(
        existingReq.previousOrderStatus ?? existingOrder.previousOrderStatus ?? 'Order Received'
      );
      const restoredStatus =
        VALID_ORDER_STATUSES.has(prevStatusCandidate) &&
        prevStatusCandidate !== 'Cancelled' &&
        prevStatusCandidate !== 'Cancellation Requested'
          ? prevStatusCandidate
          : 'Order Received';
      const restoredStage = String(
        existingReq.previousApprovalStage ??
          existingOrder.previousApprovalStage ??
          resolveServerApprovalStage({ ...existingOrder, status: restoredStatus })
      );

      const nowIso = new Date().toISOString();
      const updatedReq: Record<string, unknown> = {
        ...existingReq,
        status: 'rejected',
        currentOrderStatus: restoredStatus,
        adminRemark: adminRemark || undefined,
        decidedAt: nowIso,
        decidedBy: adminId,
        customerNotificationHi: CANCELLATION_REQUEST_REJECTED_HI,
        updatedAt: nowIso,
      };
      const updatedOrder: Record<string, unknown> = {
        ...existingOrder,
        status: restoredStatus,
        approvalStage: restoredStage === 'cancelled' ? 'main' : restoredStage,
        cancellationRequestId: requestId,
        cancellationRequestStatus: 'rejected',
        cancellationRequested: true,
        cancellationAdminRemark: adminRemark || undefined,
        cancellationDecidedAt: nowIso,
        cancellationDecidedBy: adminId,
        cancellationNotificationHi: CANCELLATION_REQUEST_REJECTED_HI,
        cancellationNotificationAt: nowIso,
        customerNotifiedAt: nowIso,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existingOrder, {
          at: nowIso,
          actor: adminId,
          actorRole: 'admin',
          action: 'Cancellation Request Rejected',
          status: restoredStatus,
          note: adminRemark || 'Order kept active by Admin',
        }),
      };

      db.cancellationRequests[rIdx] = updatedReq;
      db.orders[oIdx] = updatedOrder;
      const saved = writeDb(db);
      emitAdminEvent('cancellation:updated', {
        request: updatedReq,
        order: updatedOrder,
        version: saved.version,
        serverTimeIso: nowIso,
      });
      const apidCancelRej = normalizePartnerId(updatedOrder.assignedPartnerId);
      const rpidCancelRej = normalizePartnerId(updatedReq.requestedByPartnerId);
      for (const pid of new Set([apidCancelRej, rpidCancelRej].filter(Boolean))) {
        emitPartnerEvent(pid, 'cancellation:updated', {
          request: updatedReq,
          order: formatPartnerOrderView(updatedOrder),
          serverTimeIso: nowIso,
        });
      }
      res.json({
        request: updatedReq,
        order: updatedOrder,
        version: saved.version,
        noticeHi: CANCELLATION_REQUEST_REJECTED_HI,
        serverTimeIso: nowIso,
      });
    }
  );

  app.patch('/api/admin/orders/:id/status', requireAdminAuth, (req, res) => {
    const orderId = String(req.params.id ?? '');
    const status = String(req.body?.status ?? '');
    const reason = String(req.body?.reason ?? '').trim().slice(0, 240);
    if (!VALID_ORDER_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    const db = readDb();
    reconcileOverdueOrders(db);
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = db.orders[idx];
    const currentStatus = String(existing.status ?? '');
    const stage = resolveServerApprovalStage(existing);

    // Enforce cancellation lock after Out for Delivery / Delivered
    if (status === 'Cancelled' && DISPATCHED_LOCK_STATUSES.has(currentStatus)) {
      res.status(409).json({
        error: CANCELLATION_LOCK_NOTICE_EN,
        noticeHi: CANCELLATION_LOCK_NOTICE_HI,
      });
      return;
    }

    // Never allow bypassing manual approval directly to fulfillment stages
    if (
      (status === 'Order Accepted' ||
        status === 'Preparing Order' ||
        status === 'Accepted by Delivery Partner' ||
        status === 'Out for Delivery' ||
        status === 'Delivered') &&
      stage !== 'approved'
    ) {
      res.status(409).json({
        error: 'Order must be manually approved in Pending Approval first.',
      });
      return;
    }

    // Never allow reviving a cancelled order via status patch
    if (stage === 'cancelled' && status !== 'Cancelled') {
      res.status(409).json({
        error: 'Cancelled order records are permanent and cannot be reopened.',
      });
      return;
    }

    // Enforce strict server business hours when confirming/approving any unconfirmed order
    if ((status === 'Approved' || status === 'Confirmed') && stage !== 'approved') {
      const bh = getServerBusinessHoursStatus(Date.now(), db.settings);
      if (!bh.isOpen) {
        res.status(403).json({
          error: BUSINESS_HOURS_LOCK_MESSAGE,
          code: 'OUTSIDE_BUSINESS_HOURS',
          businessHours: bh,
        });
        return;
      }
      if (
        String(existing.status ?? '') === 'Awaiting Price Approval' ||
        existing.customerPriceApprovalStatus === 'pending'
      ) {
        res.status(409).json({
          error: 'Customer must approve the revised price before confirmation.',
          code: 'PRICE_APPROVAL_REQUIRED',
        });
        return;
      }
    }

    // Never allow normal approval shortcut from Main Orders window
    if ((status === 'Approved' || status === 'Confirmed') && stage === 'main') {
      res.status(409).json({
        error:
          'This order is still in its 30-minute Main Orders window. Confirm it from Pending Approval.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStage: ServerApprovalStage =
      status === 'Cancelled'
        ? 'cancelled'
        : APPROVED_FULFILLMENT_STATUSES.has(status)
          ? 'approved'
          : status === 'Awaiting Confirmation' || status === 'Awaiting Price Approval'
            ? 'pending_confirmation'
            : status === 'Pending Approval'
              ? 'pending_approval'
              : 'main';

    const updated: Record<string, unknown> = {
      ...existing,
      status,
      approvalStage: nextStage,
      statusUpdatedAt: nowIso,
      ...((status === 'Approved' || status === 'Confirmed') &&
      typeof existing.approvedAt !== 'string'
        ? { approvedAt: nowIso, confirmedAt: nowIso, customerNotifiedAt: nowIso }
        : {}),
      ...(status === 'Cancelled'
        ? {
            cancelledAt:
              typeof existing.cancelledAt === 'string' ? existing.cancelledAt : nowIso,
            cancelledBy: existing.cancelledBy ?? 'admin',
            cancellationReason:
              reason ||
              (typeof existing.cancellationReason === 'string'
                ? existing.cancellationReason
                : 'Cancelled by store admin'),
            customerNotifiedAt: nowIso,
          }
        : {}),
    };
    db.orders[idx] = updated;
    const saved = writeDb(db);
    emitAdminEvent('order:updated', {
      order: updated,
      version: saved.version,
      serverTimeIso: nowIso,
    });
    const apidStatus = normalizePartnerId(updated.assignedPartnerId);
    if (apidStatus) {
      emitPartnerEvent(apidStatus, 'order:updated', {
        order: formatPartnerOrderView(updated),
        serverTimeIso: nowIso,
      });
    }
    res.json({ version: saved.version, order: updated, serverTimeIso: nowIso });
  });

  app.patch('/api/admin/orders/:id/slot', requireAdminAuth, (req, res) => {
    const orderId = String(req.params.id ?? '');
    const deliverySlot = req.body?.deliverySlot;
    if (!isPlainObject(deliverySlot) || typeof deliverySlot.shortLabel !== 'string') {
      res.status(400).json({ error: 'Valid delivery slot is required.' });
      return;
    }
    const db = readDb();
    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const cleanSlot = stripDangerousKeys(deliverySlot);
    const updated: Record<string, unknown> = {
      ...db.orders[idx],
      deliverySlot: cleanSlot,
      estimatedDeliveryText: cleanSlot.shortLabel,
      statusUpdatedAt: nowIso,
    };
    db.orders[idx] = updated;
    const saved = writeDb(db);
    emitAdminEvent('order:updated', {
      order: updated,
      version: saved.version,
      serverTimeIso: nowIso,
    });
    const apidSlot = normalizePartnerId(updated.assignedPartnerId);
    if (apidSlot) {
      emitPartnerEvent(apidSlot, 'order:updated', {
        order: formatPartnerOrderView(updated),
        serverTimeIso: nowIso,
      });
    }
    res.json({ version: saved.version, order: updated });
  });

  // =========================================================================
  // REAL-TIME AUTHENTICATED SSE STREAMS (ADMIN & DELIVERY PARTNER ISOLATED)
  // =========================================================================

  app.get(
    '/api/admin/events',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      adminEventClients.add(res);
      writeSseFrame(res, 'connected', {
        role: 'admin',
        adminId: req.adminSession?.adminId ?? 'admin',
        serverTimeIso: new Date().toISOString(),
      });

      const keepAlive = setInterval(() => {
        try {
          if (res.writableEnded || res.destroyed) {
            clearInterval(keepAlive);
            adminEventClients.delete(res);
            return;
          }
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(keepAlive);
          adminEventClients.delete(res);
        }
      }, 25000);

      req.on('close', () => {
        clearInterval(keepAlive);
        adminEventClients.delete(res);
      });
    }
  );

  app.get(
    '/api/delivery/events',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const partnerId = req.partnerSession!.partnerId;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let set = partnerEventClients.get(partnerId);
      if (!set) {
        set = new Set<Response>();
        partnerEventClients.set(partnerId, set);
      }
      set.add(res);

      writeSseFrame(res, 'connected', {
        role: 'delivery_partner',
        partnerId,
        serverTimeIso: new Date().toISOString(),
      });

      const keepAlive = setInterval(() => {
        try {
          if (res.writableEnded || res.destroyed) {
            clearInterval(keepAlive);
            const cur = partnerEventClients.get(partnerId);
            cur?.delete(res);
            if (cur && cur.size === 0) partnerEventClients.delete(partnerId);
            return;
          }
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(keepAlive);
          const cur = partnerEventClients.get(partnerId);
          cur?.delete(res);
          if (cur && cur.size === 0) partnerEventClients.delete(partnerId);
        }
      }, 25000);

      req.on('close', () => {
        clearInterval(keepAlive);
        const cur = partnerEventClients.get(partnerId);
        cur?.delete(res);
        if (cur && cur.size === 0) partnerEventClients.delete(partnerId);
      });
    }
  );

  // =========================================================================
  // SEPARATE DELIVERY PARTNER AUTHENTICATION, ATTENDANCE & DELIVERY ROUTES
  // Completely isolated from Main Admin sessions and Customer Google Sign-In
  // =========================================================================

  app.post('/api/delivery/auth/login', (req, res) => {
    const clientKey = getClientKey(req);
    const limit = checkPartnerRateLimit(clientKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many login attempts. Please wait ${Math.ceil((limit.retryAfterSec ?? 60) / 60)} min and try again.`,
      });
      return;
    }

    const partnerId = normalizePartnerId(req.body?.partnerId);
    const password = String(req.body?.password ?? '');
    if (!partnerId || !password) {
      res.status(400).json({ error: 'Partner ID and password are required.' });
      return;
    }
    if (!isValidPartnerId(partnerId)) {
      recordPartnerFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid Partner ID or password.' });
      return;
    }

    const authMap = readDeliveryAuthMap();
    const cred = authMap[partnerId];
    if (!cred) {
      recordPartnerFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid Partner ID or password.' });
      return;
    }

    const computed = hashPassword(password, cred.salt);
    if (!safeEqualHex(computed.hash, cred.hash)) {
      recordPartnerFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid Partner ID or password.' });
      return;
    }

    const db = readDb();
    const partner = db.deliveryPartners.find(
      (p) => normalizePartnerId(p.partnerId) === partnerId
    );
    if (!partner) {
      recordPartnerFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid Partner ID or password.' });
      return;
    }
    if (partner.isActive === false) {
      res.status(403).json({
        error:
          'This Delivery Partner account has been deactivated by Main Admin.',
      });
      return;
    }

    clearPartnerFailedAttempts(clientKey);
    const session = createPartnerSession(partnerId);
    const duty = getPartnerDutyState(partnerId, db);

    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      partner: sanitizePartnerPublic(partner, db),
      dutyStatus: duty.dutyStatus,
      activeAttendance: duty.activeAttendance,
      serverTimeIso: new Date().toISOString(),
    });
  });

  app.get(
    '/api/delivery/auth/me',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const partner = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      )!;
      const duty = getPartnerDutyState(partnerId, db);
      res.json({
        partner: sanitizePartnerPublic(partner, db),
        dutyStatus: duty.dutyStatus,
        activeAttendance: duty.activeAttendance,
        expiresAt: req.partnerSession!.expiresAt,
        serverTimeIso: new Date().toISOString(),
      });
    }
  );

  app.post('/api/delivery/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      partnerSessions.delete(token);
    }
    res.json({ ok: true });
  });

  // Partner Attendance Status
  app.get(
    '/api/delivery/attendance/status',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const duty = getPartnerDutyState(partnerId, db);
      const nowMs = Date.now();
      const todayDateKey = getISTDateKeyServer(nowMs);
      const todayRecords = db.deliveryAttendance
        .filter(
          (r) =>
            normalizePartnerId(r.partnerId) === partnerId &&
            String(r.dateKey ?? '') === todayDateKey
        )
        .sort((a, b) => (Number(b.checkInAtMs) || 0) - (Number(a.checkInAtMs) || 0));

      res.json({
        dutyStatus: duty.dutyStatus,
        attendanceMarked: duty.attendanceMarked,
        activeAttendance: duty.activeAttendance,
        todayRecords,
        todayDateKey,
        serverTimeIso: new Date(nowMs).toISOString(),
        noticeHi: duty.attendanceMarked ? null : ATTENDANCE_REQUIRED_MESSAGE_HI,
      });
    }
  );

  // Partner Mark Attendance / Check In
  app.post(
    '/api/delivery/attendance/check-in',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const pIdx = db.deliveryPartners.findIndex(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (pIdx < 0) {
        res.status(404).json({ error: 'Delivery partner account not found.' });
        return;
      }
      const existingDuty = getPartnerDutyState(partnerId, db);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (existingDuty.activeAttendance) {
        res.json({
          attendance: existingDuty.activeAttendance,
          dutyStatus: 'on_duty',
          alreadyCheckedIn: true,
          serverTimeIso: nowIso,
        });
        return;
      }

      const partner = db.deliveryPartners[pIdx];
      const note = String(req.body?.note ?? '').trim().slice(0, 300);
      const record: Record<string, unknown> = {
        id: `att_${partnerId}_${nowMs}_${crypto.randomBytes(3).toString('hex')}`,
        partnerId,
        partnerName: String(partner.fullName ?? partnerId),
        dateKey: getISTDateKeyServer(nowMs),
        checkInAt: nowIso,
        checkInAtMs: nowMs,
        checkOutAt: null,
        checkOutAtMs: null,
        durationMinutes: null,
        status: 'on_duty',
        ...(note ? { note } : {}),
      };

      db.deliveryAttendance = [record, ...db.deliveryAttendance].slice(
        0,
        MAX_DELIVERY_ATTENDANCE_RECORDS
      );
      db.deliveryPartners[pIdx] = {
        ...partner,
        dutyStatus: 'on_duty',
        activeAttendanceId: String(record.id),
        lastCheckInAt: nowIso,
        updatedAt: nowIso,
      };
      writeDb(db);

      const publicPartner = sanitizePartnerPublic(db.deliveryPartners[pIdx], db, true);
      emitAdminEvent('attendance:updated', {
        partner: publicPartner,
        attendance: record,
        dutyStatus: 'on_duty',
        serverTimeIso: nowIso,
      });
      emitPartnerEvent(partnerId, 'attendance:updated', {
        attendance: record,
        dutyStatus: 'on_duty',
        attendanceMarked: true,
        serverTimeIso: nowIso,
      });

      res.status(201).json({
        attendance: record,
        dutyStatus: 'on_duty',
        serverTimeIso: nowIso,
      });
    }
  );

  // Partner Check Out
  app.post(
    '/api/delivery/attendance/check-out',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const pIdx = db.deliveryPartners.findIndex(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (pIdx < 0) {
        res.status(404).json({ error: 'Delivery partner account not found.' });
        return;
      }
      const attIdx = db.deliveryAttendance.findIndex(
        (r) =>
          normalizePartnerId(r.partnerId) === partnerId && r.status === 'on_duty'
      );
      if (attIdx < 0) {
        res.status(409).json({
          error: 'You are currently Off Duty. Please Check In first.',
        });
        return;
      }

      // Prevent checking out while an order is actively in transit
      const inTransitOrder = db.orders.find(
        (o) =>
          normalizePartnerId(o.assignedPartnerId) === partnerId &&
          String(o.status ?? '') === 'Out for Delivery'
      );
      if (inTransitOrder) {
        res.status(409).json({
          error: `Please mark order ${String(inTransitOrder.id)} as Delivered before checking out.`,
          code: 'ACTIVE_DELIVERY_IN_PROGRESS',
        });
        return;
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const currentAtt = db.deliveryAttendance[attIdx];
      const startMs = Number(currentAtt.checkInAtMs) || nowMs;
      const durationMinutes = Math.max(0, Math.round((nowMs - startMs) / 60000));
      const note = String(req.body?.note ?? '').trim().slice(0, 300);

      const updatedAtt: Record<string, unknown> = {
        ...currentAtt,
        checkOutAt: nowIso,
        checkOutAtMs: nowMs,
        durationMinutes,
        status: 'completed',
        ...(note ? { note } : {}),
      };
      db.deliveryAttendance[attIdx] = updatedAtt;
      db.deliveryPartners[pIdx] = {
        ...db.deliveryPartners[pIdx],
        dutyStatus: 'off_duty',
        activeAttendanceId: null,
        lastCheckOutAt: nowIso,
        updatedAt: nowIso,
      };
      writeDb(db);

      const publicPartnerOut = sanitizePartnerPublic(db.deliveryPartners[pIdx], db, true);
      emitAdminEvent('attendance:updated', {
        partner: publicPartnerOut,
        attendance: updatedAtt,
        dutyStatus: 'off_duty',
        serverTimeIso: nowIso,
      });
      emitPartnerEvent(partnerId, 'attendance:updated', {
        attendance: updatedAtt,
        dutyStatus: 'off_duty',
        attendanceMarked: false,
        serverTimeIso: nowIso,
      });

      res.json({
        attendance: updatedAtt,
        dutyStatus: 'off_duty',
        serverTimeIso: nowIso,
      });
    }
  );

  // Partner Attendance History (strictly scoped to authenticated partner)
  app.get(
    '/api/delivery/attendance/history',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
        : 60;
      const records = db.deliveryAttendance
        .filter((r) => normalizePartnerId(r.partnerId) === partnerId)
        .sort((a, b) => (Number(b.checkInAtMs) || 0) - (Number(a.checkInAtMs) || 0))
        .slice(0, limit);
      res.json({
        records,
        serverTimeIso: new Date().toISOString(),
      });
    }
  );

  // Partner Assigned Orders (strictly scoped to partnerId; exposes attendance status & partner's own cancellation requests)
  app.get(
    '/api/delivery/orders',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const db = readDb();
      const partnerId = req.partnerSession!.partnerId;
      const duty = getPartnerDutyState(partnerId, db);
      const orders = db.orders
        .filter((o) => normalizePartnerId(o.assignedPartnerId) === partnerId)
        .sort(
          (a, b) =>
            (Date.parse(String(b.assignedAt ?? b.createdAt ?? '')) || 0) -
            (Date.parse(String(a.assignedAt ?? a.createdAt ?? '')) || 0)
        )
        .map((o) => formatPartnerOrderView(o));

      const cancellationRequests = db.cancellationRequests
        .filter((r) => normalizePartnerId(r.requestedByPartnerId) === partnerId)
        .sort(
          (a, b) =>
            (Date.parse(String(b.requestedAt ?? '')) || 0) -
            (Date.parse(String(a.requestedAt ?? '')) || 0)
        )
        .map((r) => ({
          id: String(r.id ?? ''),
          orderId: String(r.orderId ?? ''),
          customerName: String(r.customerName ?? ''),
          orderAmount: roundMoneyServer(Number(r.orderAmount) || 0),
          paymentMethod: String(r.paymentMethod ?? 'cod'),
          currentOrderStatus: String(r.currentOrderStatus ?? ''),
          previousOrderStatus: String(r.previousOrderStatus ?? ''),
          reason: String(r.reason ?? ''),
          customerRemarks:
            typeof r.customerRemarks === 'string' ? r.customerRemarks : '',
          status: String(r.status ?? 'pending'),
          requestedAt: String(r.requestedAt ?? ''),
          adminRemark: typeof r.adminRemark === 'string' ? r.adminRemark : '',
          decidedAt: typeof r.decidedAt === 'string' ? r.decidedAt : undefined,
          decidedBy: typeof r.decidedBy === 'string' ? r.decidedBy : undefined,
          requestedByRole: String(r.requestedByRole ?? 'delivery_partner'),
          requestedByPartnerId: normalizePartnerId(r.requestedByPartnerId),
          requestedByPartnerName:
            typeof r.requestedByPartnerName === 'string'
              ? r.requestedByPartnerName
              : undefined,
          updatedAt: String(r.updatedAt ?? ''),
        }));

      res.json({
        orders,
        cancellationRequests,
        dutyStatus: duty.dutyStatus,
        attendanceMarked: duty.attendanceMarked,
        attendanceNoticeHi: duty.attendanceMarked
          ? null
          : ATTENDANCE_REQUIRED_MESSAGE_HI,
        serverTimeIso: new Date().toISOString(),
      });
    }
  );

  // Shared handler: Partner Receive / Accept Assigned Order (STRICT ATTENDANCE GATE)
  const handlePartnerReceiveOrder = (
    req: PartnerAuthenticatedRequest,
    res: Response
  ) => {
    const orderId = String(req.params.id ?? '');
    const partnerId = req.partnerSession!.partnerId;
    const db = readDb();
    const duty = getPartnerDutyState(partnerId, db);
    if (!duty.attendanceMarked) {
      res.status(403).json({
        code: 'ATTENDANCE_REQUIRED',
        error: ATTENDANCE_REQUIRED_MESSAGE_HI,
        noticeHi: ATTENDANCE_REQUIRED_MESSAGE_HI,
      });
      return;
    }

    const idx = db.orders.findIndex((o) => o.id === orderId);
    if (idx < 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = db.orders[idx];
    if (normalizePartnerId(existing.assignedPartnerId) !== partnerId) {
      res.status(403).json({ error: 'This order is not assigned to you.' });
      return;
    }
    const st = String(existing.status ?? '');
    if (st === 'Cancelled' || st === 'Delivered') {
      res.status(409).json({
        error: `Order cannot be received in status "${st}".`,
      });
      return;
    }

    const partnerRecord = db.deliveryPartners.find(
      (p) => normalizePartnerId(p.partnerId) === partnerId
    );
    const partnerName = String(
      partnerRecord?.fullName ?? existing.assignedPartnerName ?? partnerId
    );
    const nowIso = new Date().toISOString();
    const nextStatus =
      st === 'Out for Delivery' ? 'Out for Delivery' : 'Accepted by Delivery Partner';
    const updated: Record<string, unknown> = {
      ...existing,
      status: nextStatus,
      approvalStage: 'approved',
      partnerAcceptedAt:
        typeof existing.partnerAcceptedAt === 'string'
          ? existing.partnerAcceptedAt
          : nowIso,
      statusUpdatedAt: nowIso,
      deliveryHistory: appendOrderHistory(existing, {
        at: nowIso,
        actor: `${partnerName} (${partnerId})`,
        actorRole: 'delivery_partner',
        action: 'Order Received by Delivery Partner',
        status: nextStatus,
      }),
    };
    db.orders[idx] = updated;
    writeDb(db);
    const partnerOrderView = formatPartnerOrderView(updated);
    emitAdminEvent('order:updated', {
      order: updated,
      serverTimeIso: nowIso,
    });
    emitPartnerEvent(partnerId, 'order:updated', {
      order: partnerOrderView,
      serverTimeIso: nowIso,
    });
    res.json({
      order: partnerOrderView,
      serverTimeIso: nowIso,
    });
  };

  app.post('/api/delivery/orders/:id/accept', requirePartnerAuth, handlePartnerReceiveOrder);
  app.post('/api/delivery/orders/:id/receive', requirePartnerAuth, handlePartnerReceiveOrder);

  // Partner Start Delivery -> Out for Delivery (STRICT ATTENDANCE GATE)
  app.post(
    '/api/delivery/orders/:id/start',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const partnerId = req.partnerSession!.partnerId;
      const db = readDb();
      const duty = getPartnerDutyState(partnerId, db);
      if (!duty.attendanceMarked) {
        res.status(403).json({
          code: 'ATTENDANCE_REQUIRED',
          error: ATTENDANCE_REQUIRED_MESSAGE_HI,
          noticeHi: ATTENDANCE_REQUIRED_MESSAGE_HI,
        });
        return;
      }

      const idx = db.orders.findIndex((o) => o.id === orderId);
      if (idx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[idx];
      if (normalizePartnerId(existing.assignedPartnerId) !== partnerId) {
        res.status(403).json({ error: 'This order is not assigned to you.' });
        return;
      }
      const stage = resolveServerApprovalStage(existing);
      const st = String(existing.status ?? '');
      if (stage !== 'approved' || st === 'Cancelled' || st === 'Delivered') {
        res.status(409).json({
          error: 'Only approved active orders can be started for delivery.',
        });
        return;
      }

      const partnerRecord = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      const partnerName = String(
        partnerRecord?.fullName ?? existing.assignedPartnerName ?? partnerId
      );
      const nowIso = new Date().toISOString();
      const updated: Record<string, unknown> = {
        ...existing,
        status: 'Out for Delivery',
        approvalStage: 'approved',
        partnerAcceptedAt:
          typeof existing.partnerAcceptedAt === 'string'
            ? existing.partnerAcceptedAt
            : nowIso,
        partnerStartedAt:
          typeof existing.partnerStartedAt === 'string'
            ? existing.partnerStartedAt
            : nowIso,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existing, {
          at: nowIso,
          actor: `${partnerName} (${partnerId})`,
          actorRole: 'delivery_partner',
          action: 'Delivery Started',
          status: 'Out for Delivery',
        }),
      };
      db.orders[idx] = updated;
      writeDb(db);
      const startedOrderView = formatPartnerOrderView(updated);
      emitAdminEvent('order:updated', {
        order: updated,
        serverTimeIso: nowIso,
      });
      emitPartnerEvent(partnerId, 'order:updated', {
        order: startedOrderView,
        serverTimeIso: nowIso,
      });
      res.json({
        order: startedOrderView,
        serverTimeIso: nowIso,
      });
    }
  );

  // Partner Mark Delivered -> Delivered (STRICT ATTENDANCE GATE)
  app.post(
    '/api/delivery/orders/:id/deliver',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const partnerId = req.partnerSession!.partnerId;
      const db = readDb();
      const duty = getPartnerDutyState(partnerId, db);
      if (!duty.attendanceMarked) {
        res.status(403).json({
          code: 'ATTENDANCE_REQUIRED',
          error: ATTENDANCE_REQUIRED_MESSAGE_HI,
          noticeHi: ATTENDANCE_REQUIRED_MESSAGE_HI,
        });
        return;
      }

      const idx = db.orders.findIndex((o) => o.id === orderId);
      if (idx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[idx];
      if (normalizePartnerId(existing.assignedPartnerId) !== partnerId) {
        res.status(403).json({ error: 'This order is not assigned to you.' });
        return;
      }
      const st = String(existing.status ?? '');
      if (st === 'Cancelled') {
        res.status(409).json({ error: 'Cancelled order cannot be delivered.' });
        return;
      }
      if (st === 'Delivered') {
        res.json({
          order: formatPartnerOrderView(existing),
          deduplicated: true,
          serverTimeIso: new Date().toISOString(),
        });
        return;
      }

      const partnerRecord = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      const partnerName = String(
        partnerRecord?.fullName ?? existing.assignedPartnerName ?? partnerId
      );
      const nowIso = new Date().toISOString();
      const updated: Record<string, unknown> = {
        ...existing,
        status: 'Delivered',
        approvalStage: 'approved',
        deliveredAt: nowIso,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existing, {
          at: nowIso,
          actor: `${partnerName} (${partnerId})`,
          actorRole: 'delivery_partner',
          action: 'Order Delivered',
          status: 'Delivered',
        }),
      };
      if (db.deliveryTracking[orderId]?.isTrackingActive) {
        db.deliveryTracking[orderId] = {
          ...db.deliveryTracking[orderId],
          isTrackingActive: false,
          stopReason: 'Order delivered',
          stoppedAt: nowIso,
        };
      }
      db.orders[idx] = updated;
      writeDb(db);
      const deliveredOrderView = formatPartnerOrderView(updated);
      emitAdminEvent('order:updated', {
        order: updated,
        serverTimeIso: nowIso,
      });
      emitPartnerEvent(partnerId, 'order:updated', {
        order: deliveredOrderView,
        serverTimeIso: nowIso,
      });
      res.json({
        order: deliveredOrderView,
        serverTimeIso: nowIso,
      });
    }
  );

  // Partner Live GPS Location Update (strictly active delivery + On Duty + assigned partner only)
  app.post(
    '/api/delivery/orders/:id/location',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const partnerId = req.partnerSession!.partnerId;
      const db = readDb();
      const duty = getPartnerDutyState(partnerId, db);
      if (!duty.attendanceMarked) {
        res.status(403).json({
          code: 'ATTENDANCE_REQUIRED',
          error: ATTENDANCE_REQUIRED_MESSAGE_HI,
          noticeHi: ATTENDANCE_REQUIRED_MESSAGE_HI,
        });
        return;
      }

      const existingOrder = db.orders.find((o) => o.id === orderId);
      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (normalizePartnerId(existingOrder.assignedPartnerId) !== partnerId) {
        res.status(403).json({ error: 'This order is not assigned to you.' });
        return;
      }
      if (String(existingOrder.status ?? '') !== 'Out for Delivery') {
        res.status(409).json({
          code: 'TRACKING_INACTIVE',
          error: 'Live location sharing is only allowed while the order is Out for Delivery.',
        });
        return;
      }

      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180 ||
        (lat === 0 && lng === 0)
      ) {
        res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
        return;
      }

      const rawAcc = req.body?.accuracyMeters;
      const accuracyMeters =
        rawAcc !== undefined && Number.isFinite(Number(rawAcc))
          ? Math.max(0, Math.min(50000, Math.round(Number(rawAcc))))
          : undefined;
      const rawHeading = req.body?.heading;
      const heading =
        rawHeading !== undefined &&
        Number.isFinite(Number(rawHeading)) &&
        Number(rawHeading) >= 0 &&
        Number(rawHeading) <= 360
          ? Math.round(Number(rawHeading))
          : undefined;
      const rawSpeed = req.body?.speedKmh;
      const speedKmh =
        rawSpeed !== undefined &&
        Number.isFinite(Number(rawSpeed)) &&
        Number(rawSpeed) >= 0 &&
        Number(rawSpeed) <= 300
          ? Number(Number(rawSpeed).toFixed(1))
          : undefined;

      const partnerRecord = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      const partnerName = String(
        partnerRecord?.fullName ?? existingOrder.assignedPartnerName ?? partnerId
      );
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const locationRecord: Record<string, unknown> = {
        orderId,
        partnerId,
        partnerName,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        ...(accuracyMeters !== undefined ? { accuracyMeters } : {}),
        ...(heading !== undefined ? { heading } : {}),
        ...(speedKmh !== undefined ? { speedKmh } : {}),
        isTrackingActive: true,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
      };
      db.deliveryTracking[orderId] = locationRecord;
      writeDb(db);
      res.json({ location: locationRecord, serverTimeIso: nowIso });
    }
  );

  // Partner Stop Live GPS Location Sharing (explicit stop)
  app.post(
    '/api/delivery/orders/:id/location/stop',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const partnerId = req.partnerSession!.partnerId;
      const db = readDb();
      const existingOrder = db.orders.find((o) => o.id === orderId);
      if (!existingOrder) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (normalizePartnerId(existingOrder.assignedPartnerId) !== partnerId) {
        res.status(403).json({ error: 'This order is not assigned to you.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const existingLoc = db.deliveryTracking[orderId];
      if (!existingLoc) {
        res.json({ ok: true, stopped: false, location: null, serverTimeIso: nowIso });
        return;
      }
      const reason =
        String(req.body?.reason ?? 'Stopped by delivery partner').trim().slice(0, 120) ||
        'Stopped by delivery partner';
      const updatedLoc: Record<string, unknown> = {
        ...existingLoc,
        isTrackingActive: false,
        stopReason: reason,
        stoppedAt: nowIso,
      };
      db.deliveryTracking[orderId] = updatedLoc;
      writeDb(db);
      res.json({ ok: true, stopped: true, location: updatedLoc, serverTimeIso: nowIso });
    }
  );

  // Partner Request Cancellation (NEVER cancels order directly; requires Admin approval/rejection)
  app.post(
    '/api/delivery/orders/:id/request-cancellation',
    requirePartnerAuth,
    (req: PartnerAuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const partnerId = req.partnerSession!.partnerId;
      const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
      const remarks = String(req.body?.remarks ?? '').trim().slice(0, 500);

      const db = readDb();
      const duty = getPartnerDutyState(partnerId, db);
      if (!duty.attendanceMarked) {
        res.status(403).json({
          code: 'ATTENDANCE_REQUIRED',
          error: ATTENDANCE_REQUIRED_MESSAGE_HI,
          noticeHi: ATTENDANCE_REQUIRED_MESSAGE_HI,
        });
        return;
      }

      if (reason.length < 3) {
        res.status(400).json({
          error: 'Please enter a cancellation reason (at least 3 characters).',
        });
        return;
      }

      const idx = db.orders.findIndex((o) => o.id === orderId);
      if (idx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[idx];
      if (normalizePartnerId(existing.assignedPartnerId) !== partnerId) {
        res.status(403).json({ error: 'This order is not assigned to you.' });
        return;
      }
      const currentStatus = String(existing.status ?? '');
      if (currentStatus === 'Cancelled' || currentStatus === 'Delivered') {
        res.status(409).json({
          error: `Cannot request cancellation for a "${currentStatus}" order.`,
        });
        return;
      }
      const alreadyPending = db.cancellationRequests.some(
        (r) => String(r.orderId ?? '') === orderId && r.status === 'pending'
      );
      if (alreadyPending) {
        res.status(409).json({
          error: 'A cancellation request is already pending Admin approval for this order.',
        });
        return;
      }

      const partnerRecord = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      const partnerName = String(
        partnerRecord?.fullName ?? existing.assignedPartnerName ?? partnerId
      );
      const nowIso = new Date().toISOString();
      const requestId = `CXL-DP-${Date.now().toString(36).toUpperCase()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;
      const prevStage = resolveServerApprovalStage(existing);
      const rawItems = Array.isArray(existing.items) ? existing.items : [];

      const requestRecord: Record<string, unknown> = {
        id: requestId,
        orderId,
        ownerUid: typeof existing.ownerUid === 'string' ? existing.ownerUid : undefined,
        customerName: String(existing.customerName ?? ''),
        customerPhone: String(existing.customerPhone ?? ''),
        orderAmount: roundMoneyServer(Number(existing.total) || 0),
        paymentMethod: String(existing.paymentMethod ?? 'cod'),
        estimatedDeliveryText: String(existing.estimatedDeliveryText ?? ''),
        previousOrderStatus: currentStatus,
        previousApprovalStage: prevStage,
        currentOrderStatus: 'Cancellation Requested',
        items: rawItems
          .filter((i) => isPlainObject(i))
          .map((i) => ({
            productId: String(i.productId ?? ''),
            name: String(i.name ?? ''),
            ...(typeof i.hindiName === 'string' ? { hindiName: i.hindiName } : {}),
            variantLabel: String(i.variantLabel ?? ''),
            quantity: Math.max(1, Number(i.quantity) || 1),
            unitPrice: roundMoneyServer(Number(i.unitPrice ?? i.snapshotUnitPrice ?? 0)),
            lineTotal: roundMoneyServer(Number(i.lineTotal ?? i.snapshotLineTotal ?? 0)),
          })),
        reason,
        customerRemarks: remarks,
        status: 'pending',
        requestedAt: nowIso,
        requestedByRole: 'delivery_partner',
        requestedByPartnerId: partnerId,
        requestedByPartnerName: partnerName,
        customerNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
        updatedAt: nowIso,
      };

      const updatedOrder: Record<string, unknown> = {
        ...existing,
        status: 'Cancellation Requested',
        previousOrderStatus: currentStatus,
        previousApprovalStage: prevStage,
        cancellationRequestId: requestId,
        cancellationRequestStatus: 'pending',
        cancellationRequested: true,
        cancellationRequestedAt: nowIso,
        cancellationReason: reason,
        cancellationCustomerRemarks: remarks,
        cancellationRequestedByRole: 'delivery_partner',
        cancellationNotificationHi: CANCELLATION_REQUEST_RECEIVED_HI,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existing, {
          at: nowIso,
          actor: `${partnerName} (${partnerId})`,
          actorRole: 'delivery_partner',
          action: 'Cancellation Requested (Pending Admin)',
          status: 'Cancellation Requested',
          note: remarks ? `${reason} — ${remarks}` : reason,
        }),
      };

      db.cancellationRequests = [requestRecord, ...db.cancellationRequests];
      db.orders[idx] = updatedOrder;
      writeDb(db);

      const cancelPartnerOrderView = formatPartnerOrderView(updatedOrder);
      emitAdminEvent('cancellation:updated', {
        request: requestRecord,
        order: updatedOrder,
        serverTimeIso: nowIso,
      });
      emitPartnerEvent(partnerId, 'cancellation:updated', {
        request: requestRecord,
        order: cancelPartnerOrderView,
        serverTimeIso: nowIso,
      });

      res.status(201).json({
        request: requestRecord,
        order: cancelPartnerOrderView,
        serverTimeIso: nowIso,
      });
    }
  );

  // =========================================================================
  // MAIN ADMIN: DELIVERY PARTNER ACCOUNT MANAGEMENT (requireAdminAuth ONLY)
  // =========================================================================

  app.get('/api/admin/delivery-partners', requireAdminAuth, (_req, res) => {
    const db = readDb();
    const partners = db.deliveryPartners.map((p) =>
      sanitizePartnerPublic(p, db, true)
    );
    const summary = {
      total: partners.length,
      active: partners.filter((p) => p.isActive !== false).length,
      onDuty: partners.filter(
        (p) => p.isActive !== false && p.dutyStatus === 'on_duty'
      ).length,
      inactive: partners.filter((p) => p.isActive === false).length,
    };
    res.json({
      partners,
      summary,
      serverTimeIso: new Date().toISOString(),
    });
  });

  // Main Admin: complete Delivery Partner Management overview (partners, approved orders, active/completed/cancelled deliveries, partner cancellation requests)
  app.get(
    '/api/admin/delivery-partners/overview',
    requireAdminAuth,
    (_req, res) => {
      const db = readDb();
      const partners = db.deliveryPartners.map((p) =>
        sanitizePartnerPublic(p, db, true)
      );
      const approvedOrders: Array<Record<string, unknown>> = [];
      const activeDeliveries: Array<Record<string, unknown>> = [];
      const completedDeliveries: Array<Record<string, unknown>> = [];
      const cancelledDeliveries: Array<Record<string, unknown>> = [];
      let unassignedApprovedOrders = 0;

      for (const o of db.orders) {
        const st = String(o.status ?? '');
        const stage = resolveServerApprovalStage(o);
        const formatted = formatPartnerOrderView(o);
        const hasPartner = Boolean(normalizePartnerId(o.assignedPartnerId));

        if (st === 'Delivered') {
          if (hasPartner) completedDeliveries.push(formatted);
        } else if (st === 'Cancelled') {
          if (hasPartner) cancelledDeliveries.push(formatted);
        } else if (stage === 'approved') {
          approvedOrders.push(formatted);
          if (hasPartner) {
            activeDeliveries.push(formatted);
          } else {
            unassignedApprovedOrders += 1;
          }
        } else if (hasPartner) {
          activeDeliveries.push(formatted);
        }
      }

      const sortByRecent = (a: Record<string, unknown>, b: Record<string, unknown>) =>
        (Date.parse(String(b.assignedAt ?? b.createdAt ?? '')) || 0) -
        (Date.parse(String(a.assignedAt ?? a.createdAt ?? '')) || 0);

      approvedOrders.sort(sortByRecent);
      activeDeliveries.sort(sortByRecent);
      completedDeliveries.sort(sortByRecent);
      cancelledDeliveries.sort(sortByRecent);

      const cancellationRequests = db.cancellationRequests
        .filter((r) => String(r.requestedByRole ?? '') === 'delivery_partner')
        .sort(
          (a, b) =>
            (Date.parse(String(b.requestedAt ?? '')) || 0) -
            (Date.parse(String(a.requestedAt ?? '')) || 0)
        )
        .map((r) => ({
          id: String(r.id ?? ''),
          orderId: String(r.orderId ?? ''),
          customerName: String(r.customerName ?? ''),
          orderAmount: roundMoneyServer(Number(r.orderAmount) || 0),
          paymentMethod: String(r.paymentMethod ?? 'cod'),
          currentOrderStatus: String(r.currentOrderStatus ?? ''),
          previousOrderStatus: String(r.previousOrderStatus ?? ''),
          reason: String(r.reason ?? ''),
          customerRemarks:
            typeof r.customerRemarks === 'string' ? r.customerRemarks : '',
          status: String(r.status ?? 'pending'),
          requestedAt: String(r.requestedAt ?? ''),
          adminRemark: typeof r.adminRemark === 'string' ? r.adminRemark : '',
          decidedAt: typeof r.decidedAt === 'string' ? r.decidedAt : undefined,
          decidedBy: typeof r.decidedBy === 'string' ? r.decidedBy : undefined,
          requestedByRole: String(r.requestedByRole ?? 'delivery_partner'),
          requestedByPartnerId: normalizePartnerId(r.requestedByPartnerId),
          requestedByPartnerName:
            typeof r.requestedByPartnerName === 'string'
              ? r.requestedByPartnerName
              : undefined,
          updatedAt: String(r.updatedAt ?? ''),
        }));

      res.json({
        partners,
        summary: {
          totalPartners: partners.length,
          activePartners: partners.filter((p) => p.isActive !== false).length,
          onDutyPartners: partners.filter(
            (p) => p.isActive !== false && p.dutyStatus === 'on_duty'
          ).length,
          inactivePartners: partners.filter((p) => p.isActive === false).length,
          activeDeliveries: activeDeliveries.length,
          completedDeliveries: completedDeliveries.length,
          cancelledDeliveries: cancelledDeliveries.length,
          unassignedApprovedOrders,
          pendingPartnerCancellations: cancellationRequests.filter(
            (r) => r.status === 'pending'
          ).length,
        },
        approvedOrders,
        activeDeliveries,
        completedDeliveries,
        cancelledDeliveries,
        cancellationRequests,
        serverTimeIso: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/admin/delivery-partners/:partnerId/attendance',
    requireAdminAuth,
    (req, res) => {
      const partnerId = normalizePartnerId(req.params.partnerId);
      const db = readDb();
      const partner = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (!partner) {
        res.status(404).json({ error: 'Delivery partner not found.' });
        return;
      }
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(300, Math.max(1, Math.floor(rawLimit)))
        : 100;
      const records = db.deliveryAttendance
        .filter((r) => normalizePartnerId(r.partnerId) === partnerId)
        .sort((a, b) => (Number(b.checkInAtMs) || 0) - (Number(a.checkInAtMs) || 0))
        .slice(0, limit);
      res.json({
        partner: sanitizePartnerPublic(partner, db, true),
        records,
        serverTimeIso: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/admin/delivery-partners',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const partnerId = normalizePartnerId(req.body?.partnerId);
      const fullName = String(req.body?.fullName ?? '').trim().slice(0, 120);
      const phone = lastTenDigits(req.body?.phone);
      const vehicleInfo = String(req.body?.vehicleInfo ?? '').trim().slice(0, 120);
      const area = String(req.body?.area ?? '').trim().slice(0, 120);
      const password = String(req.body?.password ?? '');

      if (!isValidPartnerId(partnerId)) {
        res.status(400).json({
          error:
            'Partner ID must be 3–32 characters using only letters, numbers, hyphens, or underscores (e.g. DEL-101).',
        });
        return;
      }
      if (!fullName) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (phone.length < 10) {
        res.status(400).json({
          error: 'A valid 10-digit mobile number is required.',
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({
          error: 'Password must be between 6 and 128 characters.',
        });
        return;
      }

      const db = readDb();
      if (
        db.deliveryPartners.some(
          (p) => normalizePartnerId(p.partnerId) === partnerId
        )
      ) {
        res.status(409).json({
          error: `Partner ID "${partnerId}" already exists. Choose a unique Partner ID.`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const authMap = readDeliveryAuthMap();
      const { salt, hash } = hashPassword(password);
      authMap[partnerId] = { partnerId, salt, hash, updatedAt: nowIso };
      writeDeliveryAuthMap(authMap);

      const newPartner: Record<string, unknown> = {
        partnerId,
        fullName,
        phone,
        vehicleInfo,
        area,
        isActive: true,
        dutyStatus: 'off_duty',
        activeAttendanceId: null,
        lastCheckInAt: null,
        lastCheckOutAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        passwordUpdatedAt: nowIso,
        createdBy: String(req.adminSession?.adminId ?? 'admin'),
      };
      db.deliveryPartners = [newPartner, ...db.deliveryPartners];
      writeDb(db);

      const createdPublic = sanitizePartnerPublic(newPartner, db, true);
      emitAdminEvent('partner:updated', {
        partner: createdPublic,
        action: 'created',
        serverTimeIso: nowIso,
      });

      res.status(201).json({
        partner: createdPublic,
        serverTimeIso: nowIso,
      });
    }
  );

  app.patch(
    '/api/admin/delivery-partners/:partnerId',
    requireAdminAuth,
    (req, res) => {
      const partnerId = normalizePartnerId(req.params.partnerId);
      const db = readDb();
      const idx = db.deliveryPartners.findIndex(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (idx < 0) {
        res.status(404).json({ error: 'Delivery partner not found.' });
        return;
      }

      const existing = db.deliveryPartners[idx];
      const next: Record<string, unknown> = { ...existing };
      let revokedSessions = 0;

      if (typeof req.body?.fullName === 'string') {
        const clean = req.body.fullName.trim().slice(0, 120);
        if (!clean) {
          res.status(400).json({ error: 'Full name cannot be empty.' });
          return;
        }
        next.fullName = clean;
      }
      if (req.body?.phone !== undefined) {
        const phone = lastTenDigits(req.body.phone);
        if (phone.length < 10) {
          res.status(400).json({ error: 'Valid 10-digit mobile number is required.' });
          return;
        }
        next.phone = phone;
      }
      if (typeof req.body?.vehicleInfo === 'string') {
        next.vehicleInfo = req.body.vehicleInfo.trim().slice(0, 120);
      }
      if (typeof req.body?.area === 'string') {
        next.area = req.body.area.trim().slice(0, 120);
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (typeof req.body?.isActive === 'boolean') {
        next.isActive = req.body.isActive;
        if (req.body.isActive === false) {
          revokedSessions = revokePartnerSessions(partnerId);
          // Close any open on-duty shift cleanly on deactivation
          const openAttIdx = db.deliveryAttendance.findIndex(
            (r) =>
              normalizePartnerId(r.partnerId) === partnerId &&
              r.status === 'on_duty'
          );
          if (openAttIdx >= 0) {
            const att = db.deliveryAttendance[openAttIdx];
            const startMs = Number(att.checkInAtMs) || nowMs;
            db.deliveryAttendance[openAttIdx] = {
              ...att,
              checkOutAt: nowIso,
              checkOutAtMs: nowMs,
              durationMinutes: Math.max(0, Math.round((nowMs - startMs) / 60000)),
              status: 'completed',
              note: 'Shift closed on account deactivation by Admin',
            };
            next.lastCheckOutAt = nowIso;
          }
          next.dutyStatus = 'off_duty';
          next.activeAttendanceId = null;
        }
      }

      next.updatedAt = nowIso;
      db.deliveryPartners[idx] = next;
      writeDb(db);

      const updatedPublic = sanitizePartnerPublic(next, db, true);
      emitAdminEvent('partner:updated', {
        partner: updatedPublic,
        action: 'updated',
        serverTimeIso: nowIso,
      });

      res.json({
        partner: updatedPublic,
        revokedSessions,
        serverTimeIso: nowIso,
      });
    }
  );

  app.post(
    '/api/admin/delivery-partners/:partnerId/reset-password',
    requireAdminAuth,
    (req, res) => {
      const partnerId = normalizePartnerId(req.params.partnerId);
      const newPassword = String(req.body?.newPassword ?? '');
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({
          error: 'New password must be between 6 and 128 characters.',
        });
        return;
      }

      const db = readDb();
      const idx = db.deliveryPartners.findIndex(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (idx < 0) {
        res.status(404).json({ error: 'Delivery partner not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const authMap = readDeliveryAuthMap();
      const { salt, hash } = hashPassword(newPassword);
      authMap[partnerId] = { partnerId, salt, hash, updatedAt: nowIso };
      writeDeliveryAuthMap(authMap);

      const revokedSessions = revokePartnerSessions(partnerId);
      db.deliveryPartners[idx] = {
        ...db.deliveryPartners[idx],
        passwordUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      writeDb(db);

      res.json({
        ok: true,
        partner: sanitizePartnerPublic(db.deliveryPartners[idx], db, true),
        revokedSessions,
        serverTimeIso: nowIso,
      });
    }
  );

  // Main Admin: assign, reassign, or unassign a delivery partner on any active (non-cancelled, non-delivered) order
  // Preserves existing order approvalStage, status, pricing, and payment details strictly.
  app.post(
    '/api/admin/orders/:id/assign-partner',
    requireAdminAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const orderId = String(req.params.id ?? '');
      const rawPartnerId = req.body?.partnerId;
      const adminActor = String(req.adminSession?.adminId ?? 'admin');
      const db = readDb();
      const oIdx = db.orders.findIndex((o) => o.id === orderId);
      if (oIdx < 0) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const existing = db.orders[oIdx];
      const st = String(existing.status ?? '');
      if (st === 'Cancelled' || st === 'Delivered') {
        res.status(409).json({
          error: `Cannot assign partner to a "${st}" order.`,
        });
        return;
      }

      const prevPartnerId = normalizePartnerId(existing.assignedPartnerId);
      const prevPartnerName = String(existing.assignedPartnerName ?? prevPartnerId);
      const nowIso = new Date().toISOString();
      if (!rawPartnerId || String(rawPartnerId).trim() === '') {
        const updated: Record<string, unknown> = {
          ...existing,
          statusUpdatedAt: nowIso,
          deliveryHistory: appendOrderHistory(existing, {
            at: nowIso,
            actor: adminActor,
            actorRole: 'admin',
            action: prevPartnerId
              ? `Unassigned from ${prevPartnerName} (${prevPartnerId})`
              : 'Delivery Partner Unassigned',
            status: st,
          }),
        };
        delete updated.assignedPartnerId;
        delete updated.assignedPartnerName;
        delete updated.assignedPartnerDetails;
        delete updated.assignedAt;
        delete updated.partnerAcceptedAt;
        if (db.deliveryTracking[orderId]?.isTrackingActive) {
          db.deliveryTracking[orderId] = {
            ...db.deliveryTracking[orderId],
            isTrackingActive: false,
            stopReason: 'Order unassigned by Admin',
            stoppedAt: nowIso,
          };
        }
        db.orders[oIdx] = updated;
        const saved = writeDb(db);
        emitAdminEvent('order:assigned', {
          order: updated,
          previousPartnerId: prevPartnerId || null,
          partnerId: null,
          isReassign: false,
          isUnassign: true,
          version: saved.version,
          serverTimeIso: nowIso,
        });
        if (prevPartnerId) {
          emitPartnerEvent(prevPartnerId, 'order:reassigned_out', {
            orderId,
            reason: 'unassigned',
            serverTimeIso: nowIso,
          });
        }
        res.json({ order: updated, version: saved.version, serverTimeIso: nowIso });
        return;
      }

      const partnerId = normalizePartnerId(rawPartnerId);
      const partner = db.deliveryPartners.find(
        (p) => normalizePartnerId(p.partnerId) === partnerId
      );
      if (!partner) {
        res.status(404).json({ error: 'Selected delivery partner not found.' });
        return;
      }
      if (partner.isActive === false) {
        res.status(409).json({
          error: 'Cannot assign orders to an inactive delivery partner.',
        });
        return;
      }

      if (prevPartnerId && prevPartnerId === partnerId) {
        res.json({
          order: existing,
          version: db.version,
          serverTimeIso: nowIso,
          deduplicated: true,
        });
        return;
      }

      const isReassign = Boolean(prevPartnerId && prevPartnerId !== partnerId);
      const nextPartnerName = String(partner.fullName ?? partnerId);
      const assignedPartnerDetails = buildPartnerDetailsSnapshot(partner);
      const nextStatus =
        isReassign && st === 'Accepted by Delivery Partner'
          ? 'Order Accepted'
          : st;
      const updated: Record<string, unknown> = {
        ...existing,
        status: nextStatus,
        assignedPartnerId: partnerId,
        assignedPartnerName: nextPartnerName,
        assignedPartnerDetails,
        assignedAt: nowIso,
        statusUpdatedAt: nowIso,
        deliveryHistory: appendOrderHistory(existing, {
          at: nowIso,
          actor: adminActor,
          actorRole: 'admin',
          action: isReassign
            ? `Reassigned from ${prevPartnerName} (${prevPartnerId}) to ${nextPartnerName} (${partnerId})`
            : `Assigned to ${nextPartnerName} (${partnerId})`,
          status: nextStatus,
        }),
      };
      if (isReassign) {
        delete updated.partnerAcceptedAt;
        delete updated.partnerStartedAt;
        if (db.deliveryTracking[orderId]?.isTrackingActive) {
          db.deliveryTracking[orderId] = {
            ...db.deliveryTracking[orderId],
            isTrackingActive: false,
            stopReason: `Reassigned to ${partnerId}`,
            stoppedAt: nowIso,
          };
        }
      }
      db.orders[oIdx] = updated;
      const saved = writeDb(db);
      const partnerOrderPayload = formatPartnerOrderView(updated);

      emitAdminEvent('order:assigned', {
        order: updated,
        previousPartnerId: prevPartnerId || null,
        partnerId,
        partnerName: nextPartnerName,
        assignedPartnerDetails,
        isReassign,
        isUnassign: false,
        version: saved.version,
        serverTimeIso: nowIso,
      });
      if (isReassign && prevPartnerId) {
        emitPartnerEvent(prevPartnerId, 'order:reassigned_out', {
          orderId,
          reason: 'reassigned',
          serverTimeIso: nowIso,
        });
      }
      emitPartnerEvent(partnerId, 'order:assigned', {
        order: partnerOrderPayload,
        isReassign,
        serverTimeIso: nowIso,
      });

      res.json({ order: updated, version: saved.version, serverTimeIso: nowIso });
    }
  );

  // Main Admin: Live Delivery Tracking overview (strictly Admin-only, never public)
  app.get(
    '/api/admin/delivery-tracking/live',
    requireAdminAuth,
    (_req: AuthenticatedRequest, res: Response) => {
      const db = readDb();
      const nowIso = new Date().toISOString();
      const partnerMap = new Map<string, Record<string, unknown>>();
      for (const p of db.deliveryPartners) {
        partnerMap.set(normalizePartnerId(p.partnerId), p);
      }

      const active: Array<Record<string, unknown>> = [];
      const recentStopped: Array<Record<string, unknown>> = [];

      for (const order of db.orders) {
        const orderId = String(order.id ?? '');
        const assignedPartnerId = normalizePartnerId(order.assignedPartnerId);
        if (!assignedPartnerId) continue;
        const status = String(order.status ?? '');
        const loc = db.deliveryTracking[orderId];
        const isOutForDelivery = status === 'Out for Delivery';

        if (!isOutForDelivery && !loc) continue;

        const partner = partnerMap.get(assignedPartnerId);
        const addr = isPlainObject(order.address) ? order.address : {};
        const gps = extractValidGps(order);
        const addrParts = [
          String(addr.houseFlat ?? '').trim(),
          String(addr.streetColony ?? '').trim(),
          String(addr.landmark ?? '').trim(),
          String(addr.areaMohalla ?? addr.area ?? '').trim(),
          String(addr.city ?? '').trim(),
          String(addr.pincode ?? '').trim(),
        ].filter(Boolean);
        const customerAddress = String(addr.fullAddress ?? addrParts.join(', ')).trim();
        const custObj = isPlainObject(order.customer) ? order.customer : {};
        const partnerLat =
          loc && typeof loc.lat === 'number' && Number.isFinite(loc.lat)
            ? loc.lat
            : undefined;
        const partnerLng =
          loc && typeof loc.lng === 'number' && Number.isFinite(loc.lng)
            ? loc.lng
            : undefined;

        let googleMapsUrl: string | undefined;
        if (
          typeof partnerLat === 'number' &&
          typeof partnerLng === 'number' &&
          typeof gps.gpsLat === 'number' &&
          typeof gps.gpsLng === 'number'
        ) {
          googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
            `${partnerLat},${partnerLng}`
          )}&destination=${encodeURIComponent(`${gps.gpsLat},${gps.gpsLng}`)}&travelmode=driving`;
        } else {
          googleMapsUrl = buildGoogleMapsNavUrl(gps, customerAddress);
        }

        const entry: Record<string, unknown> = {
          orderId,
          orderStatus: status,
          partnerId: assignedPartnerId,
          partnerName: String(
            partner?.fullName ?? order.assignedPartnerName ?? assignedPartnerId
          ),
          partnerPhone: String(partner?.phone ?? ''),
          customerName: String(custObj.name ?? order.customerName ?? 'Customer'),
          customerAddress,
          ...(typeof gps.gpsLat === 'number' ? { customerLat: gps.gpsLat } : {}),
          ...(typeof gps.gpsLng === 'number' ? { customerLng: gps.gpsLng } : {}),
          ...(partnerLat !== undefined ? { partnerLat } : {}),
          ...(partnerLng !== undefined ? { partnerLng } : {}),
          ...(loc && typeof loc.accuracyMeters === 'number'
            ? { accuracyMeters: loc.accuracyMeters }
            : {}),
          ...(loc && typeof loc.heading === 'number' ? { heading: loc.heading } : {}),
          ...(loc && typeof loc.speedKmh === 'number' ? { speedKmh: loc.speedKmh } : {}),
          isTrackingActive: Boolean(isOutForDelivery && loc?.isTrackingActive),
          ...(loc && typeof loc.stopReason === 'string'
            ? { stopReason: loc.stopReason }
            : {}),
          ...(loc && typeof loc.stoppedAt === 'string'
            ? { stoppedAt: loc.stoppedAt }
            : {}),
          ...(loc && typeof loc.updatedAt === 'string'
            ? { lastLocationAt: loc.updatedAt }
            : {}),
          ...(loc && typeof loc.updatedAtMs === 'number'
            ? { lastLocationAtMs: loc.updatedAtMs }
            : {}),
          ...(googleMapsUrl ? { googleMapsUrl } : {}),
          ...(typeof order.partnerStartedAt === 'string'
            ? { partnerStartedAt: order.partnerStartedAt }
            : {}),
          ...(typeof order.deliveredAt === 'string'
            ? { deliveredAt: order.deliveredAt }
            : {}),
        };

        if (isOutForDelivery) {
          active.push(entry);
        } else if (loc) {
          recentStopped.push(entry);
        }
      }

      active.sort(
        (a, b) => Number(b.lastLocationAtMs ?? 0) - Number(a.lastLocationAtMs ?? 0)
      );
      recentStopped.sort(
        (a, b) => Number(b.lastLocationAtMs ?? 0) - Number(a.lastLocationAtMs ?? 0)
      );

      res.json({
        active,
        recentStopped: recentStopped.slice(0, 20),
        serverTimeIso: nowIso,
      });
    }
  );

  // Protected: Upload validated product / category / banner image
  app.post(
    '/api/admin/upload-image',
    requireAdminAuth,
    (req: AuthenticatedRequest, res) => {
      const dataUrl = String(req.body?.dataUrl ?? '');
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
        dataUrl
      );
      if (!match) {
        res.status(400).json({
          error: 'Only JPG, PNG, or WebP images are allowed.',
        });
        return;
      }
      const mime = match[1];
      const base64Payload = match[2];
      const buffer = Buffer.from(base64Payload, 'base64');

      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({
          error: 'Image size must be under 3 MB.',
        });
        return;
      }
      if (!verifyImageMagicBytes(buffer, mime)) {
        res.status(400).json({
          error: 'Uploaded file does not match a valid image format.',
        });
        return;
      }

      ensureDir(UPLOADS_DIR);
      const ext =
        mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const filename = `${crypto.randomUUID()}.${ext}`;
      const targetPath = path.resolve(UPLOADS_DIR, filename);

      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(targetPath, buffer);
      res.status(201).json({ url: `/api/uploads/${filename}` });
    }
  );

  // Serve validated uploaded images safely
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename ?? '');
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(filename)) {
      res.status(404).end();
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).end();
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).end();
      return;
    }
    const ext = filename.split('.').pop()?.toLowerCase();
    const contentType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(targetPath);
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev or serve static dist with immutable asset caching in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(
      express.static(distDir, {
        etag: true,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            filePath.endsWith('.html') ||
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith('.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    // Serve a valid Web App Manifest in dev mode (VitePWA generates dist/manifest.webmanifest on build)
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        id: '/',
        name: 'VEGIFY',
        short_name: 'VEGIFY',
        description:
          'Farm-fresh vegetables, leafy greens, herbs, and seasonal produce delivered fast in IST with WhatsApp checkout.',
        theme_color: '#157A45',
        background_color: '#FCFCFA',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        lang: 'en-IN',
        categories: ['shopping', 'food', 'lifestyle'],
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'Not found' });
    });
    const allowedHosts: string[] = [];
    if (process.env.APP_URL) {
      try {
        const parsedAppUrl = new URL(process.env.APP_URL);
        if (parsedAppUrl.hostname) {
          allowedHosts.push(parsedAppUrl.hostname);
        }
      } catch {
        // Ignore malformed APP_URL values
      }
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Reconcile any overdue orders immediately on server startup and every 60 seconds
  const initialReconcile = reconcileOverdueOrders(readDb());
  if (initialReconcile.reconciledCount > 0) {
    console.log(
      `Reconciled ${initialReconcile.reconciledCount} overdue order(s) to Pending Approval on startup.`
    );
  }
  const reconcileTimer = setInterval(() => {
    try {
      const res = reconcileOverdueOrders(readDb());
      if (res.reconciledCount > 0) {
        console.log(
          `Moved ${res.reconciledCount} overdue order(s) from Main Orders to Pending Approval.`
        );
      }
    } catch (err) {
      console.error('Order reconciliation error:', err);
    }
  }, SERVER_RECONCILE_INTERVAL_MS);
  if (typeof reconcileTimer.unref === 'function') {
    reconcileTimer.unref();
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VEGIFY server running on http://localhost:${PORT}`);
    const envState = getEnvCredentialsState();
    if (envState.status === 'misconfigured') {
      console.warn(`Configuration notice: ${envState.message}`);
    } else if (envState.status === 'unset' && !readStoredAuth()) {
      console.log(
        'Admin auth note: ADMIN_ID and ADMIN_PASSWORD are not set in environment secrets. Set both in Secrets or complete one-time Initial Admin Setup from the Admin login screen.'
      );
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start VEGIFY server:', err);
  process.exit(1);
});
