/**
 * VEGIFY Isolated Staging Load Test & Concurrency Harness
 *
 * SAFETY:
 * - Spawns a COMPLETELY ISOLATED temporary Express server on port 3199
 * - Uses VEGIFY_DATA_DIR=/tmp/vegify-staging-<random> (NEVER touches .data/vegify-db.json)
 * - Uses synthetic test products, synthetic orders, and synthetic Admin credentials
 * - Makes ZERO reads/writes to live Firebase Firestore
 * - Cleans up its temporary directory and server process cleanly on exit
 *
 * Usage:
 *   node scripts/load-test.mjs
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const STAGING_PORT = 3199;
const BASE_URL = `http://127.0.0.1:${STAGING_PORT}`;
const STAGING_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vegify-staging-'));
const STAGING_ADMIN_ID = 'loadtest-admin@vegify.local';
const STAGING_ADMIN_PASS = `Staging_${crypto.randomBytes(8).toString('hex')}`;

// HTTP agent with keep-alive so load generator does not exhaust ephemeral ports
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 1024 });

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function httpRequest(method, urlPath, { headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const reqHeaders = {
      'Accept-Encoding': 'gzip',
      ...headers,
    };
    if (payload !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: STAGING_PORT,
        path: urlPath,
        method,
        headers: reqHeaders,
        agent: httpAgent,
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const end = process.hrtime.bigint();
          const latencyMs = Number(end - start) / 1e6;
          const rawBuf = Buffer.concat(chunks);
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 400,
            status: res.statusCode || 0,
            latencyMs,
            bytes: rawBuf.length,
            encoding: res.headers['content-encoding'] || 'identity',
            etag: res.headers.etag || '',
            body: rawBuf,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('TIMEOUT'));
    });
    req.on('error', (err) => {
      const end = process.hrtime.bigint();
      resolve({
        ok: false,
        status: 0,
        latencyMs: Number(end - start) / 1e6,
        bytes: 0,
        encoding: 'none',
        etag: '',
        error: err.message,
        body: Buffer.alloc(0),
      });
    });
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function summarize(name, results, durationMs) {
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const okCount = results.filter((r) => r.ok).length;
  const failCount = results.length - okCount;
  const totalBytes = results.reduce((s, r) => s + r.bytes, 0);
  const statusCounts = {};
  for (const r of results) {
    const key = r.status === 0 ? `ERR:${r.error || 'net'}` : String(r.status);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
  }
  const avg = latencies.length
    ? latencies.reduce((a, b) => a + b, 0) / latencies.length
    : 0;
  return {
    name,
    requests: results.length,
    succeeded: okCount,
    failed: failCount,
    durationMs: Number(durationMs.toFixed(1)),
    rps: durationMs > 0 ? Number(((results.length / durationMs) * 1000).toFixed(1)) : 0,
    avgMs: Number(avg.toFixed(2)),
    p95Ms: Number(percentile(latencies, 95).toFixed(2)),
    p99Ms: Number(percentile(latencies, 99).toFixed(2)),
    maxMs: Number((latencies[latencies.length - 1] || 0).toFixed(2)),
    totalKB: Number((totalBytes / 1024).toFixed(1)),
    statuses: statusCounts,
  };
}

async function runWave(name, concurrency, fn) {
  const t0 = performance.now();
  const tasks = [];
  for (let i = 0; i < concurrency; i += 1) {
    tasks.push(fn(i));
  }
  const results = await Promise.all(tasks);
  const durationMs = performance.now() - t0;
  return summarize(name, results, durationMs);
}

function buildSyntheticCatalog() {
  const categories = [
    { id: 'daily-essentials', slug: 'daily-essentials', label: 'Daily Essentials', isActive: true, sortOrder: 1 },
    { id: 'leafy-greens', slug: 'leafy-greens', label: 'Leafy Greens', isActive: true, sortOrder: 2 },
    { id: 'root-bulb', slug: 'root-bulb', label: 'Root & Bulb', isActive: true, sortOrder: 3 },
  ];
  const products = [];
  for (let i = 1; i <= 100; i += 1) {
    const isLimited = i === 1;
    products.push({
      id: `syn-veg-${String(i).padStart(3, '0')}`,
      slug: `synthetic-veg-${i}`,
      name: isLimited ? 'Synthetic Tomato (Limited Stock)' : `Synthetic Vegetable ${i}`,
      hindiName: `सब्ज़ी ${i}`,
      categoryId: categories[(i - 1) % categories.length].id,
      isActive: true,
      inStock: true,
      buyingConfig: {
        baseUnit: 'kg',
        pricePerUnit: 40 + (i % 30),
        mrpPerUnit: 55 + (i % 30),
        availableStock: isLimited ? 5 : 1000, // Only 5 kg on syn-veg-001 for oversell test!
        stepSize: 0.5,
        minQty: 0.5,
        maxQty: 10,
      },
      variants: [
        { id: `v-${i}-1`, label: '1 kg', price: 40 + (i % 30), mrp: 55 + (i % 30), quantityInBase: 1 },
      ],
      collections: ['popular'],
    });
  }
  return {
    categories,
    products,
    banners: [{ id: 'syn-hero', kind: 'hero', title: 'Staging Test Store', isActive: true, sortOrder: 1 }],
    offers: [],
    settings: {
      storeName: 'VEGIFY Staging',
      whatsappNumber: '910000000000',
      operatingOpenHour: 0,
      operatingCloseHour: 24,
    },
  };
}

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    const res = await httpRequest('GET', '/api/health');
    if (res.status === 200) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Staging server failed to become healthy within 10s');
}

function getServerRssMb(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = status.match(/VmRSS:\s+(\d+)\s+kB/);
    if (m) return Number((Number(m[1]) / 1024).toFixed(1));
  } catch {}
  return null;
}

async function main() {
  console.log(`Starting isolated staging server in ${STAGING_DIR} on port ${STAGING_PORT}...`);
  const child = spawn('npx', ['tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(STAGING_PORT),
      NODE_ENV: 'production',
      VEGIFY_DATA_DIR: STAGING_DIR,
      VEGIFY_STAGING_LOAD_TEST: '1',
      ADMIN_ID: STAGING_ADMIN_ID,
      ADMIN_PASSWORD: STAGING_ADMIN_PASS,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverErr = '';
  child.stderr.on('data', (d) => {
    serverErr += d.toString();
  });

  try {
    await waitForHealth();
    const initialRssMb = getServerRssMb(child.pid);
    let peakRssMb = initialRssMb || 0;
    const sampleMem = () => {
      const m = getServerRssMb(child.pid);
      if (m && m > peakRssMb) peakRssMb = m;
    };

    // 1. Seed 100 synthetic vegetables
    const seedRes = await httpRequest('POST', '/api/store/seed', {
      body: buildSyntheticCatalog(),
    });
    if (seedRes.status !== 201 && seedRes.status !== 200) {
      throw new Error(`Seed failed: ${seedRes.status} ${seedRes.body.toString()}`);
    }

    // 2. Authenticate synthetic Admin
    const loginRes = await httpRequest('POST', '/api/admin/auth/login', {
      body: { adminId: STAGING_ADMIN_ID, password: STAGING_ADMIN_PASS },
    });
    if (loginRes.status !== 200) {
      throw new Error(`Admin login failed: ${loginRes.status} ${loginRes.body.toString()}`);
    }
    const adminToken = JSON.parse(loginRes.body.toString()).token;
    const authHeaders = { Authorization: `Bearer ${adminToken}` };

    // 3. Measure public snapshot raw vs gzip & ETag 304
    const pubRaw = await httpRequest('GET', '/api/store/public', { headers: { 'Accept-Encoding': 'identity' } });
    const pubGz = await httpRequest('GET', '/api/store/public', { headers: { 'Accept-Encoding': 'gzip' } });
    const pub304 = await httpRequest('GET', '/api/store/public', {
      headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': pubGz.etag },
    });

    // 4. Read-heavy concurrency waves (20, 50, 100, 500, 1000 VUs)
    const waves = [];
    for (const vus of [20, 50, 100, 500, 1000]) {
      const w = await runWave(`Catalog Browse (${vus} VUs, gzip)`, vus, () =>
        httpRequest('GET', '/api/store/public')
      );
      sampleMem();
      waves.push(w);
    }

    const wave304 = await runWave('Catalog ETag 304 Revalidate (500 VUs)', 500, () =>
      httpRequest('GET', '/api/store/public', { headers: { 'If-None-Match': pubGz.etag } })
    );
    sampleMem();

    const waveHomepage = await runWave('Homepage HTML Shell (500 VUs)', 500, () =>
      httpRequest('GET', '/')
    );
    sampleMem();

    // 5. Simultaneous order burst test (20 orders competing for ONLY 5 kg of syn-veg-001!)
    const oversellWave = await runWave(
      'Simultaneous Order Burst: 20 orders vs 5 kg stock',
      20,
      (i) =>
        httpRequest('POST', '/api/orders', {
          body: {
            order: {
              id: `TMP-${i}`,
              idempotencyKey: `idem_oversell_${i}_${Date.now()}`,
              customerName: `Synth Customer ${i}`,
              customerPhone: `900000${String(i).padStart(4, '0')}`,
              areaMohalla: 'Staging Sector',
              subtotal: 41,
              discount: 0,
              deliveryFee: 0,
              total: 41,
              totalWeightKg: 1,
              items: [
                {
                  productId: 'syn-veg-001',
                  name: 'Synthetic Tomato (Limited Stock)',
                  variantLabel: '1 kg',
                  quantity: 1,
                  unitPrice: 41,
                  lineTotal: 41,
                  weightKg: 1,
                  selection: { mode: 'weight', quantityInBase: 1, unit: 'kg' },
                },
              ],
            },
            appliedOfferIds: [],
          },
        })
    );
    sampleMem();

    // Verify exact remaining stock after burst
    const afterBurstSnap = JSON.parse(
      (await httpRequest('GET', '/api/store/public', { headers: { 'Accept-Encoding': 'identity' } })).body.toString()
    );
    const limitedProdAfter = afterBurstSnap.products.find((p) => p.id === 'syn-veg-001');

    // 6. Duplicate idempotency key test (10 identical parallel submissions)
    const sharedKey = `idem_dup_test_${Date.now()}`;
    const dupWave = await runWave('Idempotency Duplicate Burst (10 identical)', 10, () =>
      httpRequest('POST', '/api/orders', {
        body: {
          order: {
            idempotencyKey: sharedKey,
            customerName: 'Dup Tester',
            customerPhone: '9888888888',
            areaMohalla: 'Staging Sector',
            subtotal: 42,
            discount: 0,
            deliveryFee: 0,
            total: 42,
            totalWeightKg: 1,
            items: [
              {
                productId: 'syn-veg-002',
                name: 'Synthetic Vegetable 2',
                variantLabel: '1 kg',
                quantity: 1,
                unitPrice: 42,
                lineTotal: 42,
                weightKg: 1,
                selection: { mode: 'weight', quantityInBase: 1, unit: 'kg' },
              },
            ],
          },
          appliedOfferIds: [],
        },
      })
    );
    const dupOrderIds = new Set(
      dupWave.statuses['200'] || dupWave.statuses['201']
        ? []
        : []
    );
    void dupOrderIds;
    const dupIdsCheck = await httpRequest('GET', '/api/admin/orders?limit=50', { headers: authHeaders });
    const dupOrdersJson = JSON.parse(dupIdsCheck.body.toString());
    const matchingDupOrders = dupOrdersJson.orders.filter((o) => o.idempotencyKey === sharedKey);

    // 7. Cancel one limited-stock order & verify stock restored atomically (+1 kg)
    const limitedOrder = dupOrdersJson.orders.find((o) =>
      o.items.some((it) => it.productId === 'syn-veg-001')
    );
    const cancelRes = await httpRequest(
      'POST',
      `/api/admin/orders/${encodeURIComponent(limitedOrder.id)}/cancel`,
      { headers: authHeaders, body: { reason: 'Staging stock restore test' } }
    );
    const cancelJson = JSON.parse(cancelRes.body.toString());
    const afterCancelSnap = JSON.parse(
      (await httpRequest('GET', '/api/store/public', { headers: { 'Accept-Encoding': 'identity' } })).body.toString()
    );
    const limitedProdRestored = afterCancelSnap.products.find((p) => p.id === 'syn-veg-001');

    // 8. Admin order management + Bulk price update (100 products)
    const bulkUpdates = afterCancelSnap.products.map((p) => ({
      productId: p.id,
      newPrice: p.buyingConfig.pricePerUnit + 2,
      newMrp: p.buyingConfig.mrpPerUnit + 2,
    }));
    const bulkWave = await runWave('Admin Bulk Price Publish (100 SKUs)', 1, () =>
      httpRequest('POST', '/api/admin/prices/bulk-publish', {
        headers: authHeaders,
        body: { updates: bulkUpdates, source: 'bulk-table', adminLabel: 'Staging LoadTest' },
      })
    );
    const adminOrdersWave = await runWave('Admin Orders Paginated (20 concurrent)', 20, () =>
      httpRequest('GET', '/api/admin/orders?page=1&limit=25', { headers: authHeaders })
    );
    sampleMem();

    const report = {
      timestampIso: new Date().toISOString(),
      environment: 'Isolated local staging (Node/Express, temp dir, ZERO live Firestore traffic)',
      nodeVersion: process.version,
      compressionCheck: {
        publicJsonRawBytes: pubRaw.bytes,
        publicJsonGzipBytes: pubGz.bytes,
        gzipSavingsPct: Number((((pubRaw.bytes - pubGz.bytes) / pubRaw.bytes) * 100).toFixed(1)),
        etag304Status: pub304.status,
      },
      memoryMb: {
        initialRssMb,
        peakRssMb,
      },
      catalogWaves: waves,
      revalidate304Wave: wave304,
      homepageHtmlWave: waveHomepage,
      orderBurst: {
        wave: oversellWave,
        remainingStockAfterBurst: limitedProdAfter?.buyingConfig?.availableStock,
        inStockAfterBurst: limitedProdAfter?.inStock,
        ordersAccepted: oversellWave.statuses['201'] || 0,
        ordersRejectedOutOfStock: oversellWave.statuses['409'] || 0,
        oversoldUnits: Math.max(0, (oversellWave.statuses['201'] || 0) - 5),
      },
      idempotencyTest: {
        wave: dupWave,
        persistedOrdersWithSharedKey: matchingDupOrders.length,
      },
      stockRestoreTest: {
        cancelStatus: cancelRes.status,
        stockRestoredFlag: cancelJson.stockRestored,
        stockAfterCancel: limitedProdRestored?.buyingConfig?.availableStock,
        inStockAfterCancel: limitedProdRestored?.inStock,
      },
      adminOperations: {
        bulkPricePublish100Skus: bulkWave,
        adminOrdersPaginated: adminOrdersWave,
      },
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
    } catch {
      try { child.kill('SIGKILL'); } catch {}
    }
    httpAgent.destroy();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(STAGING_DIR, { recursive: true, force: true });
    if (serverErr.trim()) {
      console.error('STAGING_STDERR:', serverErr.slice(0, 500));
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LOAD_TEST_FAILED:', err);
    fs.rmSync(STAGING_DIR, { recursive: true, force: true });
    process.exit(1);
  });
