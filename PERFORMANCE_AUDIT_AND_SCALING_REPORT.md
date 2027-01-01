# VEGIFY Production-Readiness, Scalability & Performance Audit

**Audit Date:** 2026-12-31  
**Target Environment:** Single-node Node.js `v22.24.0` + Express + Vite SPA + Firebase (project `gen-lang-client-0985031868`)  
**Current Verdict:** **Significantly optimized and verified on isolated single-node staging; NOT yet declared full production-ready.** Final production sign-off requires executing live staging Firebase Emulator/Cloud Run/k6 tests, deploying `firestore.indexes.json`, migrating shared order/stock writes off the local JSON file before scaling beyond 1 instance, and testing the physical Android APK on mobile networks.

---

## Target Scenarios vs Verified Status

| Scenario | Business Target | Status |
| --- | --- | --- |
| Registered customers | 1,000 | **Architecture ready; live Firebase Auth/Firestore load untested** |
| Active users (busy periods) | 1,000 | **Tested for cached catalog HTTP on isolated single node (1,000/1,000 OK, P95 1.17s)** — live Firestore/Auth/3G **untested** |
| Simultaneous order submissions | 15–20 | **Tested on isolated single node (20 parallel orders, 0 oversold units, 69.58 ms P95)** — multi-instance/Firestore transaction **untested** |
| Future expansion | 2,000–3,000 concurrent | **Untested theoretical capacity** — requires multi-instance backend + CDN + shared DB |

---

## PART 1: Complete Performance Audit & Root Causes Fixed

### Root Causes Found for Blank Homepage & Slow Loading
1. **Heavy Admin libraries bundled into the storefront**: `src/App.tsx` eagerly imported `AdminApp`, and `src/context/StoreContext.tsx` imported `applyPriceChangeToProduct` from `src/services/bulkPriceEngine.ts` (which imported `xlsx`). This forced customers to download **`vendor-recharts` (~1.2 MB raw / 281 KB gz)**, **`vendor-xlsx` (~691 KB raw / 174 KB gz)**, and 14 admin modules before seeing vegetables.
2. **Blocking splash screen & empty HTML root**: `<AppBootScreen />` stalled mounting the storefront for up to 1.2s while `index.html` rendered an empty `<div id="root"></div>`, causing a perceived blank homepage on slower connections.
3. **Oversized unoptimized images**: 12 JPEGs in `src/assets/images/` totaled **7.3 MB** (`515–851 KB` each), and the PWA Workbox precache downloaded all of them on first visit (`13 MB` total `dist/`).
4. **Excessive guest Firestore reads & polling**: Every idle guest opened a persistent `onSnapshot(live_prices)` listener, triggered `testConnection()` (`getDocFromServer`) on module import, and polled `/api/store/version` every **12 seconds** even when the browser tab was hidden.

### Changes Applied & Measured Before/After

| Metric | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| `src/assets/images/` total size | 7.3 MB | 404 KB | **-94.5%** |
| Total `dist/` output size | 13.0 MB | 5.4 MB | **-58.5%** |
| Hero image (`hero_fresh_harvest_*.jpg`) | 851 KB | 53 KB (`800×447`) | **-93.8%** |
| Storefront `vendor-recharts` preload | 1.2 MB raw (281 KB gz) | **Removed (0 KB)** | **-100%** |
| Storefront `vendor-xlsx` preload | 691 KB raw (174 KB gz) | **Removed (0 KB)** | **-100%** |
| Initial guest `onSnapshot` listeners | 1 persistent (`limit 500`) | **0 (Cart/Admin only)** | **-100%** |
| Initial guest `testConnection()` read | 1 `getDocFromServer` | **0 (deferred)** | **-100%** |
| Public catalog payload (`/api/store/public`) | 41,843 B raw | **2,696 B gzip / 0 B (304)** | **-93.6% / -100%** |

### Key Implementation Changes
- **`index.html`**: Added inline CSS-only cream header/hero/card skeleton inside `<div id="root">` for instant first paint before JavaScript executes.
- **`src/App.tsx`**: Removed blocking `<AppBootScreen />` gate; storefront renders immediately from bundled/cached catalog. Lazy-loaded `AdminApp` plus secondary views/modals (`CategoryListingPage`, `SearchResultsView`, `ProductDetailSheet`, `CartDrawer`, `LocationModal`, `OrdersDrawer`, `CustomerAccountModal`, `StoreSettingsModal`). Memoized selectors (`useMemo`) and callbacks (`useCallback`).
- **`src/components/admin/AdminDashboard.tsx`**: Lazy-loaded `AdminBulkPriceManager` (`xlsx`) and `AdminReportsSection` (`recharts`).
- **`src/services/priceUtils.ts`**: Extracted zero-dependency `applyPriceChangeToProduct()` out of `bulkPriceEngine.ts` so `StoreContext` no longer pulls `xlsx`.
- **`vite.config.ts`**: Excluded `vendor-recharts` and `vendor-xlsx` from `build.modulePreload.resolveDependencies` and Workbox precache `globIgnores`; moved product images to `CacheFirst` runtime caching (`maxEntries: 80`, 30 days) and `/api/store/public` to `StaleWhileRevalidate`.
- **`src/components/ProductCard.tsx` & `HeroSection.tsx`**: Wrapped `ProductCard` in `React.memo`; set `loading="eager"`, `decoding="async"`, `fetchPriority="high"` on the hero banner and `loading="lazy"` on secondary promo images.

**Remaining Storefront Bundle Preloads (`dist/index.html`)**:
- `vendor-firebase` (~1.4 MB raw / 316 KB gz) — largest remaining chunk; future optimization can lazy-load Auth/Firestore SDKs until checkout/account/admin interaction if needed.
- `vendor-react` (528 KB raw / 102 KB gz)
- `StoreContext` (229 KB raw / 57 KB gz)
- `index.js` (115 KB raw / 25 KB gz)
- `index.css` (79 KB raw / 12.5 KB gz)
- `vendor-icons` (48 KB raw / 9.5 KB gz)

---

## PART 2: Database Optimization, Caching & Pagination

- **No eager Firestore probe**: Disabled auto-execution of `testConnection()` in `src/services/firebase.ts` on import (kept exported for explicit diagnostics).
- **Scoped real-time listener**: `subscribeLivePrices()` in `src/context/StoreContext.tsx` now runs **only** when `isCartOpen || isAdminSessionActive`. Idle browsing guests maintain **0** open Firestore listeners.
- **Bounded & cached live prices**: `src/services/priceSyncService.ts` enforces `LIVE_PRICES_MAX_DOCS = 250` and provides a 60-second TTL-cached `fetchLivePricesCached()`.
- **Visibility-aware adaptive polling**: Replaced unconditional `12s` `/api/store/version` polling with:
  - `15s` when user has an active unfulfilled order, Orders drawer open, or Admin session active
  - `45s` during idle storefront browsing
  - **Paused** when `document.hidden === true`
  - Immediate sync on `visibilitychange`, `focus`, `online`, and `BroadcastChannel`
- **HTTP compression, ETag & cache headers (`server.ts`)**:
  - Pre-serialized JSON + `zlib.gzipSync` public snapshot cache (`publicSnapshotCache`), invalidated on `writeDb()`.
  - `ETag` / `If-None-Match` returns `304 Not Modified` (0 bytes).
  - `Cache-Control`: `/api/store/version` (`max-age=5, stale-while-revalidate=30`), `/api/store/public` (`max-age=15, stale-while-revalidate=60`), `/assets/*` (`public, max-age=31536000, immutable`), `.html` (`no-cache`).
- **Pagination**:
  - Frontend: `CategoryListingPage.tsx` and `SearchResultsView.tsx` paginate at `PAGE_SIZE = 20` with a `Load more` control that resets cleanly on filter/search/sort changes.
  - Backend: `GET /api/admin/orders` and `GET /api/admin/cancellation-requests` accept optional `?page=1&limit=50&stage=...` / `?status=...` (backward compatible when `limit` is omitted).
- **Composite indexes (`firestore.indexes.json`)**:
  - `cancellation_requests`: `(ownerUid ASC, requestedAt DESC)` and `(status ASC, requestedAt DESC)`
  - `price_history`: `(productId ASC, changedAtMs DESC)`
  - `orders` (collection group): `(ownerUid ASC, createdAt DESC)`
  - **Action required**: Deploy via `firebase deploy --only firestore:indexes` against the Firebase project.
- **Hotspotting & data separation**:
  - Public catalog (`products`, `categories`, `banners`, `live_prices`) is completely separated from private per-UID customer records (`customers/{uid}`, `orders`, `cancellation_requests`).
  - Document IDs use unique product IDs / Firebase UIDs / sequential non-hotspotting order references (`VGF-<seq>`) rather than shared counter documents on Firestore.
  - **Known scaling bottleneck**: `server.ts` currently stores orders, stock, and catalog in `.data/vegify-db.json` (`fs.writeFileSync` + `fs.renameSync`). While safe and fast on a **single Node instance**, synchronous JSON file writes block the event loop and **cannot be shared across multiple Cloud Run instances**. Before enabling auto-scaling (`min/max instances > 1`), migrate server-authoritative stock, order creation, and catalog writes to Firestore transactions (Admin SDK) or Cloud SQL.

---

## PART 3: Order System Atomicity & Validation

Implemented in `server.ts`:
- **Server-side validation & price snapshots**: Orders validate item existence, active status, variant rules, and lock server-verified unit prices at submission time. Pre-confirmation price checks ensure Admins review live rates between 9:00 AM and 9:00 PM IST before confirming overnight orders.
- **Authoritative totals**: `subtotal` is recomputed strictly from locked server-verified items; `discount` is clamped to `[0, subtotal]`; `deliveryFee` is clamped to `[0, 5000]`; `total = roundMoney(subtotal - discount + deliveryFee)`.
- **Atomic stock reservation (`reserveStockForOrderItems`)**: Aggregates requested `quantityInBase * packCount` **per `productId`** across all cart lines (preventing split-line bypasses). If **any** line exceeds `buyingConfig.availableStock` or is out of stock/inactive, the entire order is rejected with HTTP **`409 { code: 'INSUFFICIENT_STOCK', error, shortages }`**. Otherwise stock is decremented atomically, marking `inStock: false` at `0` and recording `stockReserved: true` + `reservedItems`.
- **Idempotent stock restoration (`restoreStockForOrder`)**: Guarded by `stockRestored: true` so repeated cancel/approve retries never double-credit stock. Wired into `POST /api/admin/orders/:id/cancel` and `POST /api/admin/cancellation-requests/:id/approve`.
- **Duplicate prevention (`O(1)` idempotency index)**: `idempotencyOrderIndex` (`Map<string, Order>`) is rebuilt on `readDb()` and updated on every insert so simultaneous duplicate submissions return the original order (`200`) instead of creating duplicates.
- **Isolated staging override**: Rate limiting remains locked at `ORDER_RATE_LIMIT_MAX = 30` in production; elevated limits activate only when both `VEGIFY_DATA_DIR` and `VEGIFY_STAGING_LOAD_TEST=1` are explicitly set.

---

## PART 4: Staging Load-Testing Plan

**Rule:** Never run aggressive load tests against the live production database or live port `3000`. Always use synthetic accounts, synthetic SKUs, and an isolated staging environment.

### A. Included Local Isolated Staging Harness (`scripts/load-test.mjs`)
Spawns an isolated server on port `3199` using a temporary `/tmp/vegify-staging-*` data directory, 100 synthetic vegetables (`syn-veg-001` capped at `5 kg`), and synthetic admin credentials — **zero live Firestore traffic**.
```bash
node scripts/load-test.mjs
```

### B. Full Staging Environment (Required Before Production Sign-Off)
1. **Separate Staging Project**: Create a dedicated Firebase staging project (e.g., `vegify-staging`) or run the **Firebase Emulator Suite** (`auth`, `firestore`, `hosting`, `functions`). Never point load tests at `gen-lang-client-0985031868`.
2. **Synthetic Seed Data**: Seed 100–200 synthetic products (mix of low-stock `5 kg` and normal-stock `500 kg`), 1,000 synthetic test customer accounts, and 200 historical orders.
3. **k6 / Artillery Virtual User Scenarios** at **20, 50, 100, 500, and 1,000 VUs**:
   - **Homepage & cold boot** (30%): `GET /`, JS/CSS/hero asset fetch, verify first paint < 2.5s on simulated 4G / < 4s on slow 3G.
   - **Catalog & category browse** (30%): `GET /api/store/public` (cold gzip + ETag `304`), paginated category switches.
   - **Search & product detail** (15%): Multi-term English/Hindi search queries, product detail open.
   - **Cart & checkout prep** (15%): Google Sign-In token exchange (Emulator), profile read/write, address load, live price snapshot fetch.
   - **Simultaneous order burst** (5%): 15–20 concurrent `POST /api/orders` targeting the same low-stock SKU + duplicate idempotency retries.
   - **Admin concurrent workflow** (5%): Overnight order list pagination (`?page=1&limit=25`), bulk price publish (100 SKUs), cancellation approval with stock restore.
4. **Exit Criteria to Declare Production-Ready**:
   - Error rate `< 0.5%` (excluding intentional `409 INSUFFICIENT_STOCK` rejections)
   - Oversold units = `0`, duplicate orders = `0`
   - P95 API latency `< 500 ms` at target peak load (`1,000 VUs`) on deployed staging Cloud Run instance
   - No memory leak over a 30-minute soak test
   - Firestore Security Rules tests passing via Emulator (`@firebase/rules-unit-testing`)

---

## PART 5: Measured Performance Report

### A. Executed Benchmark Results (`scripts/load-test.mjs`)
- **Date:** `2026-12-31T10:28:09.564Z`
- **Runtime:** Node `v22.24.0`, isolated single-node Express staging server (temp dir `/tmp/vegify-staging-*`, port `3199`, 100 synthetic SKUs, **zero live Firestore calls**)
- **Memory:** Initial RSS **173.3 MB** · Peak RSS **173.3 MB**
- **Compression:** `/api/store/public` raw **41,843 B** → gzip **2,696 B** (**93.6% smaller**) · ETag `If-None-Match` → **`304` (0 B)**

| Scenario | VUs | OK / Total | Throughput | Avg | P95 | P99 | Transfer |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Catalog `GET /api/store/public` (gzip) | 20 | 20 / 20 | 975.3 RPS | 14.15 ms | 16.85 ms | 18.03 ms | 52.7 KB |
| Catalog `GET /api/store/public` (gzip) | 50 | 50 / 50 | 1,171.7 RPS | 27.50 ms | 37.80 ms | 37.98 ms | 131.6 KB |
| Catalog `GET /api/store/public` (gzip) | 100 | 100 / 100 | 1,512.6 RPS | 38.72 ms | 58.60 ms | 59.96 ms | 263.3 KB |
| Catalog `GET /api/store/public` (gzip) | 500 | 500 / 500 | 949.1 RPS | 297.43 ms | 421.86 ms | 439.29 ms | 1,316.4 KB |
| Catalog `GET /api/store/public` (gzip) | 1,000 | 1,000 / 1,000 | 766.3 RPS | 486.42 ms | 1,166.82 ms | 1,191.17 ms | 2,632.8 KB |
| Catalog ETag `304` revalidate | 500 | 500 / 500 | 1,181.1 RPS | 228.19 ms | 338.70 ms | 360.17 ms | **0 KB** |
| Homepage HTML shell (`GET /`) | 500 | 500 / 500 | 875.3 RPS | 302.08 ms | 518.81 ms | 531.88 ms | 1,788.1 KB |
| Admin orders (`?page=1&limit=25`) | 20 | 20 / 20 | 1,310.2 RPS | 8.05 ms | 13.93 ms | 14.09 ms | — |
| Admin bulk price publish (100 SKUs) | 1 | 1 / 1 | — | 10.90 ms | 10.90 ms | 10.90 ms | — |

#### Order Atomicity & Concurrency Tests (Measured)
- **20 Simultaneous Orders competing for `5 kg` of `syn-veg-001`**:
  - Accepted (`201`): **5**
  - Rejected (`409 INSUFFICIENT_STOCK`): **15**
  - Final stock: **0 kg** (`inStock: false`)
  - **Oversold units: 0**
  - Duration: **71.8 ms** · Avg **64.25 ms** · P95 **69.58 ms** · P99 **69.93 ms** · 278.4 RPS
- **10 Simultaneous Duplicate Submissions (same idempotency key)**:
  - Created (`201`): **1** · Deduplicated (`200`): **9**
  - Persisted orders with shared key: **1**
  - Duration: **10.0 ms** · P95 **9.24 ms**
- **Stock Restore on Cancellation**: HTTP `200`, `stockRestored: true`, stock `0 kg → 1 kg`, `inStock: true`.

### B. Tested Capacity vs Untested Theoretical Capacity
- **Measured / Tested:**
  - Single-node cached HTTP catalog delivery up to `1,000` concurrent burst requests (0 failures, P95 `1,166.82 ms` on 1 local Node event loop without CDN).
  - Single-node atomic stock reservation for `20` parallel orders (`0` oversold) and `10` parallel duplicate retries (`1` persisted).
  - Single-node bulk 100-SKU price publish (`10.9 ms`) and paginated admin orders (`13.93 ms` P95).
- **Untested / Theoretical (DO NOT assume as proven):**
  - Live **Firebase Auth** sign-in bursts (Google token verification quotas & latency).
  - Live **Cloud Firestore** read/write throughput, transaction contention across multiple Cloud Run instances, and cold-start latency.
  - Sustained **30-minute soak tests** under mixed read/write load.
  - **2,000–3,000 concurrent users** (requires horizontal scaling + CDN + shared DB).
  - Real-device **Android WebView / Capacitor APK** performance on 3G/4G networks.

### C. Key Bottlenecks Identified
1. **Single-node JSON file persistence (`.data/vegify-db.json`)**: Fastest for single-instance staging, but blocks event loop on large writes and prevents multi-instance horizontal scaling.
2. **1,000 VU P95 latency (`1.17s`) without CDN**: Expected on one local Node process without edge caching; placing Cloudflare / Firebase Hosting CDN in front of `/assets/*` and `/api/store/public` (respecting `Cache-Control` + `ETag`) will offload ~90%+ of catalog reads.
3. **`vendor-firebase` bundle size (316 KB gz)**: Acceptable on 4G, worth lazy-loading Auth/Firestore modules later if slow-3G first-load audits require further trimming.
4. **Hero image resolution (`800×447`)**: Great for mobile-first speed (53 KB); optionally add a `1280px` desktop `srcset` variant for crispness on wide monitors.

### D. Estimated Monthly Infrastructure Costs (Planning Ranges)
*Assumes India region (`asia-south1`/`asia-southeast1`), Firestore free tier subtracted where applicable, excludes domain/SMS/payment fees. Verify live pricing in GCP Pricing Calculator.*

| Scale Tier | Active Users | Monthly Orders (est.) | Firebase Firestore + Auth | Cloud Run / Hosting | Est. Total / Month |
| --- | ---: | ---: | ---: | ---: | ---: |
| Free / Early Launch (Spark/low Blaze) | 100–300 | 500–1,500 | $0 (within daily free quota) | $0–$5 | **~$0–$5** (₹0–₹420) |
| Target Stage (1,000 users) | 1,000 | 3,000–8,000 | ~$2–$12 | ~$10–$35 | **~$12–$47** (₹1,000–₹4,000) |
| Growth Stage (2,000–3,000 concurrent peaks) | 2,000–3,000 | 10,000–25,000 | ~$15–$60 | ~$40–$120 + CDN | **~$55–$180** (₹4,600–₹15,000) |

---

## PART 6: Cost Control & Monitoring Setup

Configure in Google Cloud Console / Firebase Console (project `gen-lang-client-0985031868`):

1. **Billing Budgets & Alerts**:
   - Create monthly budgets with email/PubSub alerts at **50%**, **80%**, and **100%** (plus a forecasted 100% alert).
   - Recommended starter cap: **₹2,500 / month** (~$30) during initial launch, raising only after measured growth.
2. **Firebase Usage & Firestore Monitoring**:
   - Track **Document Reads / Writes / Deletes** daily (alert if reads exceed 80% of expected baseline, which catches accidental uncached listeners or loops).
   - Verify `live_prices` listener count stays proportional to active carts/admins, NOT total site visitors.
3. **Cloud Run / Hosting Metrics**:
   - Alert on: **HTTP 5xx rate > 1%**, **P95 latency > 1,000 ms** over 5 min, **Memory > 80%**, **CPU > 80%**, and **Hosting Bandwidth spikes**.
   - Set `max-instances` cap on Cloud Run to protect against runaway billing during bot attacks or traffic spikes.
4. **Error Reporting & Logging**:
   - Monitor Node.js `unhandledRejection`, `5xx` API responses, and `INSUFFICIENT_STOCK` frequency (spawning high `409` counts indicates hot SKUs needing restock alerts).
   - Optionally connect Sentry (free tier) or Google Cloud Error Reporting for real-time frontend stack traces.
5. **Security & Abuse Protection**:
   - Keep `ORDER_RATE_LIMIT_MAX` enforced in production and consider Firebase **App Check** (reCAPTCHA Enterprise / Play Integrity for APK) before opening to large public traffic.

---

## PART 7: Website + Android APK (Shared Backend) Checklist

Both Website and Android APK connect to the **same** Firebase project (`gen-lang-client-0985031868`) and backend API, with independent client optimizations:

- **Shared Security & Data**:
  - Use identical Firebase Auth UIDs (`customers/{uid}`), Firestore Security Rules, and server-side atomic order endpoints so customer profiles, addresses, and orders sync seamlessly across browsers and APK installs.
  - Ensure `VEGIFY_DATA_DIR` / `VEGIFY_STAGING_LOAD_TEST` are never enabled in production.
- **Website-Specific Optimizations**:
  - Served through CDN with `immutable` `/assets/*` caching and `gzip`/`brotli` compression.
  - Optionally add `1280px` desktop `srcset` for the hero banner.
- **Android APK (Capacitor/WebView) Optimizations**:
  - Bundle compressed static images locally in the APK assets or retain `CacheFirst` runtime caching to eliminate repeated mobile data downloads.
  - Ensure app lifecycle listeners (`pause`/`resume`) trigger `document.hidden` behavior so backgrounded APKs pause `/api/store/version` polling and close Cart `onSnapshot` listeners to save battery and Firestore reads.
  - Verify Google Sign-In native plugin / SHA-1 & SHA-256 fingerprints in Firebase Console so login restores profiles reliably across installs.
  - Test cold start, scrolling FPS, image decoding, and checkout on a mid-range Android phone over throttled 3G/4G before releasing to customers.
  - Set `android:usesCleartextTraffic="false"` and verify CORS/origin rules for the Capacitor origin (`https://localhost` or `capacitor://localhost`).

---

## Recommended Next Action Sequence Before Production Launch
1. Deploy `firestore.indexes.json` to Firebase (`firebase deploy --only firestore:indexes`).
2. Add GCP billing budget alerts (50% / 80% / 100%) and Cloud Run error/latency alerts.
3. Migrate server-side stock, order, and catalog storage from `.data/vegify-db.json` to Firestore transactions (Admin SDK) or Cloud SQL before enabling >1 Cloud Run instance.
4. Put CDN caching in front of `/assets/*` and `/api/store/public` (preserving `ETag` and `Cache-Control`).
5. Run the k6/Emulator staging suite (`PART 4B`) + real-device Android APK test on 3G/4G, then re-evaluate production sign-off.
