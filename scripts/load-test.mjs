#!/usr/bin/env node
/**
 * Simple HTTP load test for production readiness checks.
 *
 * Modes:
 *   read (default) — hit health, products catalog, and sync pull concurrently.
 *   push           — push N offline transactions to POST /api/sync in batches.
 *
 * Env:
 *   LOAD_TEST_BASE_URL=https://staging.example.com
 *   LOAD_TEST_TOKEN=<device JWT>
 *   LOAD_TEST_MODE=read|push
 *   LOAD_TEST_REQUESTS=200
 *   LOAD_TEST_CONCURRENCY=20
 *   LOAD_TEST_FULL_PULL=1        (read mode: lastPulledAt=0, pulls full catalog)
 *   LOAD_TEST_PRODUCT_ID=<uuid>  (push mode: use a service/non-stock test product)
 *   LOAD_TEST_SELLING_PRICE=1000 (push mode: must match product basePrice)
 *   LOAD_TEST_BATCH_SIZE=50
 */
import { randomUUID } from 'node:crypto';

const baseUrl = (process.env.LOAD_TEST_BASE_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const token = process.env.LOAD_TEST_TOKEN ?? '';
const mode = process.env.LOAD_TEST_MODE ?? 'read';
const total = Number(process.env.LOAD_TEST_REQUESTS ?? 200);
const concurrency = Math.max(1, Number(process.env.LOAD_TEST_CONCURRENCY ?? 20));
const batchSize = Math.max(1, Number(process.env.LOAD_TEST_BATCH_SIZE ?? 50));
const sellingPrice = Number(process.env.LOAD_TEST_SELLING_PRICE ?? 1000);

function authHeaders(extra = {}) {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function timed(fn) {
  const start = performance.now();
  try {
    const ok = await fn();
    return { ok, ms: performance.now() - start };
  } catch {
    return { ok: false, ms: performance.now() - start };
  }
}

async function runRead() {
  const endpoints = [
    () => fetch(`${baseUrl}/api/health`),
    () => fetch(`${baseUrl}/api/products?limit=50`, { headers: authHeaders() }),
    () =>
      fetch(`${baseUrl}/api/sync?lastPulledAt=${process.env.LOAD_TEST_FULL_PULL === '1' ? 0 : Date.now()}`, {
        headers: authHeaders(),
      }),
  ];
  let next = 0;
  const latencies = [];
  let failures = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (true) {
        const i = next++;
        if (i >= total) break;
        const endpoint = endpoints[i % endpoints.length];
        const { ok, ms } = await timed(async () => {
          const res = await endpoint();
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await res.arrayBuffer();
          return true;
        });
        latencies.push(ms);
        if (!ok) failures++;
      }
    }),
  );
  return { requests: total, failures, latencies };
}

async function runPush() {
  if (!token) throw new Error('LOAD_TEST_TOKEN wajib diisi untuk mode push');
  if (!process.env.LOAD_TEST_PRODUCT_ID) {
    throw new Error('LOAD_TEST_PRODUCT_ID wajib diisi untuk mode push');
  }
  const productId = process.env.LOAD_TEST_PRODUCT_ID;
  const batches = Math.ceil(total / batchSize);
  let nextBatch = 0;
  let failures = 0;
  const latencies = [];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, batches) }, async () => {
      while (true) {
        const batchIndex = nextBatch++;
        if (batchIndex >= batches) break;
        const count = Math.min(batchSize, total - batchIndex * batchSize);
        const now = Date.now();
        const transactions = [];
        const items = [];
        for (let i = 0; i < count; i++) {
          const txId = randomUUID();
          transactions.push({
            id: txId,
            branch_id: 'local',
            payment_method: 'tunai',
            total_amount: sellingPrice,
            discount_amount: 0,
            created_at: now,
          });
          items.push({
            id: randomUUID(),
            transaction_id: txId,
            product_id: productId,
            product_name: 'Load test product',
            quantity: 1,
            selling_price: sellingPrice,
          });
        }
        const { ok, ms } = await timed(async () => {
          const res = await fetch(`${baseUrl}/api/sync`, {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              changes: {
                transactions: { created: transactions },
                transaction_items: { created: items },
              },
            }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          if (json.failedCount > 0 || json.processedCount !== count) {
            throw new Error(`processed=${json.processedCount} failed=${json.failedCount}`);
          }
          return true;
        });
        latencies.push(ms);
        if (!ok) failures++;
      }
    }),
  );
  return { requests: total, batches, failures, latencies };
}

const started = performance.now();
const result = mode === 'push' ? await runPush() : await runRead();
const durationMs = performance.now() - started;
const sorted = [...result.latencies].sort((a, b) => a - b);
const summary = {
  mode,
  requests: result.requests,
  failures: result.failures,
  durationMs: Math.round(durationMs),
  requestsPerSecond: Number((result.requests / (durationMs / 1000)).toFixed(2)),
  p50Ms: Number(percentile(sorted, 50).toFixed(1)),
  p95Ms: Number(percentile(sorted, 95).toFixed(1)),
  p99Ms: Number(percentile(sorted, 99).toFixed(1)),
};
console.log(JSON.stringify(summary, null, 2));
process.exit(result.failures > 0 ? 1 : 0);
