# Remove Offline-First & Migrate to REST Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove WatermelonDB/sync/PWA/offline login and offline-first UI, and make every client data path use REST APIs with server-authoritative checkout and inventory reads.

**Architecture:** Reuse existing REST CRUD and inventory document APIs. Add thin read-model endpoints (`/api/pos/catalog`, `/api/inventory/stock`, `/api/inventory/summary`), a REST checkout (`POST /api/transactions`), and a device-scoped receipt endpoint (`GET /api/transactions/recent`). Move the sync transaction engine to an online service that rejects stale price/total and insufficient stock instead of creating anomaly/sync records, then delete WatermelonDB, sync, offline auth, PWA, and related tests/docs.

**Tech Stack:** Next.js 16 (App Router, `src/proxy.ts`), TypeScript, Prisma/PostgreSQL, Zod, Vitest, Playwright, Tailwind/Radix UI.

**Spec:** `docs/superpowers/specs/2026-12-16-remove-offline-first-rest-design.md`

## Global Constraints

- Work on branch `chore/remove-offline-first` (rebased onto `main` `9d28b7d`); do not merge `develop`.
- Keep `src/core/db/prisma.ts` and `src/core/db/index.ts`; every route reads tenant/branch/device/user/role from verified JWT/session via existing auth helpers, never from client body/query.
- Client dashboard requests use `apiFetch`; UI copy and routes stay Indonesian; preserve design tokens/components.
- No offline fallback/cache or new runtime dependency; no rewriting historical Prisma migrations.
- Next.js 16 has breaking changes: read relevant guides in `node_modules/next/dist/docs/` before editing routes/layout/config.
- DB destructive migration (`sync_failures`, `hasAnomalyFlag`, price-anomaly columns) requires backup before deploy; legacy anomaly batches remain untouched.
- Rollout decision is direct one-release removal: no production bridge for queued offline transactions; old service workers/caches/IndexedDB/localStorage offline artifacts are cleaned on client upgrade.
- Tests: `npx vitest run <file>`, `npm test`, `npm run test:db` (needs seeded DB/`RUN_DB_TESTS=1`), `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e` (needs running production server on :3100).

## Review Focus

- Two concurrent checkouts of the last unit must not oversell or drive stock negative: Task 1 tests concurrent POSTs with row lock and asserts one 201, one 409, stock 0.
- A retried checkout with the same `id` after a timeout must return the existing sale without double stock deduction: Task 1 idempotency test.
- A stale catalog price/group discount must not silently charge a different total: Task 1 tests `PRICE_CHANGED`/`TOTAL_MISMATCH`, Task 5 refetches/recalculates cart.
- Mixed expired/blocked and valid batches must sell only from valid FEFO batches; expired-only/insufficient valid stock returns 409: Task 1 test.
- Upgraded clients must unregister old service workers and clear legacy caches/localStorage/IndexedDB without deleting device/session tokens or held carts (except eject): Task 8 cleanup implementation + Task 9 E2E test.

---

### Task 1: Server-Authoritative Checkout & POS Transaction History

**Files:**
- Create: `src/features/transactions/processTransaction.ts`
- Create: `src/app/api/transactions/recent/route.ts`
- Create: `src/app/api/transactions/__tests__/checkout.integration.test.ts`
- Create: `prisma/migrations/20261216000000_add_transaction_cash_received/migration.sql`
- Modify: `prisma/schema.prisma` (add `Transaction.cashReceived Decimal? @db.Decimal(12,2)` only; keep old sync fields until Task 9)
- Modify: `src/app/api/transactions/route.ts` (add `POST`; keep existing `GET`)
- Modify: `package.json` (`test:db` includes `src/app/api/transactions/__tests__` and `src/app/api/pos/__tests__` once added)

**Interfaces:**
- `TransactionContext { tenantId: string; branchId: string; deviceId: string; cashierId: string | null }`
- `OnlineTransactionItemInput { productId: string; unitId?: string | null; quantity: number; sellingPrice: number }`
- `OnlineTransactionInput { id: string; customerId?: string | null; paymentMethod: string; paymentReference?: string | null; manualDiscountAmount?: number; roundingAmount?: number; discountApproval?: string | null; cashReceived?: number; expectedTotal: number; items: OnlineTransactionItemInput[] }`
- `OnlineTransactionResult { id: string; receiptNumber: string; totalAmount: number; discountAmount: number; roundingAmount: number; paymentMethod: string; cashReceived: number; change: number; transactionDate: Date; status: 'posted'; replayed: boolean }`
- `TransactionServiceError extends Error { status: number; code: string; details?: Record<string, unknown> }`
- `applyOnlineTransaction(prisma: PrismaClient, input: OnlineTransactionInput, context: TransactionContext): Promise<OnlineTransactionResult>`
- `POST /api/transactions` body as spec §6.2; `GET /api/transactions/recent` returns `{ data: RecentSale[], todayCount: number }` where only `status='posted'` rows are returned, scoped to JWT device/branch, `limit` default 20 max 100.
- Error mapping: `400` validation/`INSUFFICIENT_CASH`/invalid unit, `404` product/customer, `409` `PRICE_CHANGED`/`TOTAL_MISMATCH`/`INSUFFICIENT_STOCK`/idempotency conflict, `401/403` auth/role.

- [ ] **Step 1: Write failing DB integration tests** in `src/app/api/transactions/__tests__/checkout.integration.test.ts` using the fixture pattern from `src/app/api/inventory/__tests__/must-fix.integration.test.ts` (fresh tenant/branch/device/admin/kasir + product/batch + conversions/customer group). Cover exact test names:
  - `POST /api/transactions creates a posted sale, deducts FEFO batches, records a sale movement, and stores cashReceived` — assert 201, `replayed:false`, batch qty decreased, `transactionItemBatch` and `stockMovement(type='sale')`, `cashReceived`/total/change.
  - `same transaction id replays without deducting stock twice` — second POST returns 200 with `replayed:true`, stock unchanged, one transaction row.
  - `insufficient stock returns 409 and leaves batches and transactions unchanged` — `code === 'INSUFFICIENT_STOCK'`, no transaction row.
  - `expired and blocked batches are not sold; valid FEFO batch is used` — expired/blocked stock exists plus valid stock; sale succeeds from valid batch; expired-only product returns 409.
  - `concurrent checkouts of the last unit do not oversell` — `Promise.all` two POSTs quantity 1 against qty 1; one 201, one 409, final qty 0.
  - `stale sellingPrice or expectedTotal returns 409 without a transaction` — `PRICE_CHANGED` and `TOTAL_MISMATCH`.
  - `cash shortfall returns 400 INSUFFICIENT_CASH and unknown unit returns 400`; non-tunai without cashReceived succeeds and stores `cashReceived = totalAmount`.
  - `GET /api/transactions/recent returns only posted device sales with items and todayCount` — create posted + voided sale, assert void excluded, item fields present, todayCount excludes void, another device's sale excluded.
- [ ] **Step 2: Run tests to verify they fail**

Run: `RUN_DB_TESTS=1 npx --yes dotenv-cli -e .env -- vitest run src/app/api/transactions/__tests__/checkout.integration.test.ts`
Expected: FAIL (POST/recent missing or 405/404).

- [ ] **Step 3: Add the schema field and migration**

Add `Transaction.cashReceived Decimal? @db.Decimal(12,2)` to `prisma/schema.prisma`; create `prisma/migrations/20261216000000_add_transaction_cash_received/migration.sql` with `ALTER TABLE "transactions" ADD COLUMN "cashReceived" DECIMAL(12,2);`; run `npx prisma generate`.

- [ ] **Step 4: Implement `applyOnlineTransaction`** in `src/features/transactions/processTransaction.ts`

Adapt logic from `src/features/sync/processTransaction.ts`: UUID idempotency, product lookup (UUID; tenant active), unit conversion validation (reject unknown unit 400), `resolveSellingPrice` comparison (409 `PRICE_CHANGED`), `calculateDiscount` customer group discount, manual discount approval JWT validation (`role:'approval'`, `action:'manual_discount'`, tenant/device/user active admin/owner), rounding cap Rp100, `expectedTotal` comparison (>0.01 → 409 `TOTAL_MISMATCH`), `cashReceived` validation, FEFO raw lock excluding blocked/expired (`expiryDate::date >= WIB today`), insufficient stock rollback 409 (no anomaly batch), transaction/items/discount allocation/`TransactionItemBatch`/`StockMovement`, `cashReceived` stored (non-tunai = total), return result with `replayed` flag. Keep `TransactionServiceError` for mapped responses.

- [ ] **Step 5: Implement routes**

In `src/app/api/transactions/route.ts` add `POST` with `authenticateRole(request, ['kasir','admin','owner'])`, parse JSON/validate shape, `cashierId = auth.payload.userId ?? null`, call service, map `TransactionServiceError`, return 201 (or 200 when replayed). Add `src/app/api/transactions/recent/route.ts` with `authenticateRole(['kasir','admin','owner'])`, JWT tenant/branch/device scope, posted-only recent query with items + `todayCount` posted today WIB. Update `package.json` `test:db` to include new test dirs.

- [ ] **Step 6: Run tests to verify they pass**

Run: `RUN_DB_TESTS=1 npx --yes dotenv-cli -e .env -- vitest run src/app/api/transactions/__tests__/checkout.integration.test.ts`
Expected: PASS. Then `npm run typecheck`.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261216000000_add_transaction_cash_received src/features/transactions src/app/api/transactions package.json
git commit -m "feat(transactions): add server-authoritative REST checkout and recent sales"
```

---

### Task 2: Inventory Stock/Summary Read Models & POS Catalog

**Files:**
- Create: `src/features/inventory/stock.ts`
- Create: `src/features/inventory/stock.test.ts`
- Create: `src/app/api/inventory/stock/route.ts`
- Create: `src/app/api/inventory/summary/route.ts`
- Create: `src/app/api/inventory/__tests__/stock.integration.test.ts`
- Create: `src/app/api/pos/catalog/route.ts`
- Create: `src/app/api/pos/__tests__/catalog.integration.test.ts`

**Interfaces:**
- `computeInventorySummary(products: Array<{id:string;itemType:string;reorderPoint:number}>, batches: Array<{productId:string;currentQty:number;expiryDate:Date|null;isBlocked:boolean}>, now: Date): { lowStockCount: number; expiringCount: number }`
- `GET /api/inventory/stock` returns `{ products, batches, units, unitConversions, summary }` (fields per spec §6.2; branch JWT, `requireActiveDevice`).
- `GET /api/inventory/summary` returns `{ lowStockCount, expiringCount }`.
- `GET /api/pos/catalog` returns products (active, conversions, priceTiers), branch batches, units, active customers, customerGroups (spec §6.2).

- [ ] **Step 1: Write failing pure test** in `src/features/inventory/stock.test.ts`:
  - `counts low stock for stock item types only using non-blocked batch quantity` (service/non-inv excluded; qty from blocked batches ignored; qty <= reorderPoint counts).
  - `counts positive-quantity batches expiring within 30 days including blocked batches` (expiry exactly `now + 30d` included, null expiry/qty 0 excluded).
- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/features/inventory/stock.test.ts`
Expected: FAIL (module/function missing).

- [ ] **Step 3: Implement `src/features/inventory/stock.ts`** with the signature above using current UI semantics: active stock products (`itemType !== 'SRV' && !== 'NON-INV'`), non-blocked batches, 30-day window `EXPIRY_WINDOW_DAYS = 30`.
- [ ] **Step 4: Write failing DB integration tests** for endpoints:
  - `src/app/api/inventory/__tests__/stock.integration.test.ts`: `stock returns tenant/branch scoped active data and matching summary` (create deleted product/batch, blocked batch, other-branch batch; assert excluded/included correctly); `summary endpoint matches stock summary`.
  - `src/app/api/pos/__tests__/catalog.integration.test.ts`: `catalog returns active products with conversions and price tiers, branch batches, units, customers, and groups` (soft-deleted product/customer hidden; other-branch batch hidden).
- [ ] **Step 5: Run integration tests to verify fail**

Run: `RUN_DB_TESTS=1 npx --yes dotenv-cli -e .env -- vitest run src/app/api/inventory/__tests__/stock.integration.test.ts src/app/api/pos/__tests__/catalog.integration.test.ts`
Expected: FAIL.

- [ ] **Step 6: Implement routes**

Use `requireActiveDevice` + JWT tenant/branch; query Prisma with `deletedAt: null` where applicable, map Decimal→Number, Date→ISO, deterministic order; implement both inventory endpoints and POS catalog with queries matching spec §6.2. Reuse `computeInventorySummary` for summary fields.

- [ ] **Step 7: Run tests to verify pass** (`npx vitest run src/features/inventory/stock.test.ts`, both integration tests) and `npm run typecheck`.
- [ ] **Step 8: Commit**

```bash
git add src/features/inventory/stock.ts src/features/inventory/stock.test.ts src/app/api/inventory/stock src/app/api/inventory/summary src/app/api/inventory/__tests__/stock.integration.test.ts src/app/api/pos
git commit -m "feat(inventory): add REST stock, summary, and POS catalog read models"
```

---

### Task 3: Preserve Device Last-Seen Tracking Without Sync

**Files:**
- Modify: `src/core/auth/requireRole.ts`
- Create: `src/app/api/auth/__tests__/last-seen.integration.test.ts`
- Modify: `package.json` (`test:db` includes `src/app/api/auth/__tests__`)

**Interfaces:**
- `touchDeviceLastSeen(deviceId: string, tenantId: string): void` (internal helper; throttled per device, fire-and-forget, swallows errors)
- Called after active-device verification in `authenticateRequest` and `authenticateSession`; routes using `authenticateRole`/`requireActiveDevice` inherit it.

- [ ] **Step 1: Write failing integration test** `src/app/api/auth/__tests__/last-seen.integration.test.ts`: create a fresh active device with `lastSeenAt: null`, call an authenticated route (`GET /api/products`) with a signed token/headers, poll/wait briefly, assert `device.lastSeenAt` is non-null; a second call within throttle keeps timestamp stable (optional assert).
- [ ] **Step 2: Run test to verify fail** (`RUN_DB_TESTS=1 npx --yes dotenv-cli -e .env -- vitest run src/app/api/auth/__tests__/last-seen.integration.test.ts`); expected non-null assertion fail.
- [ ] **Step 3: Implement throttled update** in `src/core/auth/requireRole.ts` after device active checks (`updateMany` where id/tenantId/isRevoked false and lastSeenAt older than 5 min or null, similar existing sync code; in-memory throttle map avoids write each request). Remove duplicate old sync-only updates only in Task 9.
- [ ] **Step 4: Run test to verify pass**, then `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add src/core/auth/requireRole.ts src/app/api/auth/__tests__/last-seen.integration.test.ts package.json
git commit -m "fix(auth): update device lastSeenAt from authenticated API requests"
```

---

### Task 4: Migrate Master Data & Customer Forms to REST

**Files:**
- Modify: `src/features/brands/hooks/useBrands.ts`
- Modify: `src/features/categories/hooks/useCategories.ts`
- Modify: `src/features/units/hooks/useUnits.ts`
- Modify: `src/features/customer-groups/hooks/useCustomerGroups.ts`
- Modify: `src/app/(dashboard)/merek/page.tsx`, `src/app/(dashboard)/jenis/page.tsx`, `src/app/(dashboard)/satuan/page.tsx`, `src/app/(dashboard)/grup-pelanggan/page.tsx`
- Modify: `src/features/customers/components/CustomerFormDialog.tsx`, `src/app/(dashboard)/pelanggan/tambah/page.tsx`, `src/app/(dashboard)/pelanggan/[id]/ubah/page.tsx`
- Modify: `src/features/produk/QuickAddOption.tsx`
- Delete if unused: `src/features/units/lib/dedupeUnits.ts` (+ its test if present)

**Interfaces:**
- `useBrands(): { brands: BrandRow[]; isLoading: boolean; error: string | null; refetch: () => Promise<void> }` where `BrandRow { id:string; name:string; note:string|null }`
- `useCategories(): { categories: CategoryRow[]; isLoading: boolean; error: string | null; refetch: () => Promise<void> }`
- `useUnits(): { units: UnitRow[]; isLoading: boolean; error: string | null; refetch: () => Promise<void> }` (API already returns sorted `{data}`; remove local dedupe)
- `useCustomerGroups(): { groups: CustomerGroupRow[]; isLoading: boolean; error: string | null; refetch: () => Promise<void> }` (convert `discount` to `number`)
- All hooks fetch via `apiFetch('/api/...')`, map server Decimal fields to numbers where UI expects numbers.

- [ ] **Step 1: Rewrite the four hooks** to REST GET with loading/error/refetch; remove `@nozbe/watermelondb`, `@/core/db/hooks`, and WDB model imports.
- [ ] **Step 2: Update pages to use plain rows + refetch**

In `merek/jenis/satuan/grup-pelanggan`: remove `useDatabase`, `syncDatabase`, model imports, `markAsDeleted` blocks, and sync calls; after successful `POST`/`PATCH`/`DELETE` call `await refetch()` (keep existing validation/toasts/error handling). Update prop types from WDB model to `BrandRow`/`CategoryRow`/`UnitRow`/`CustomerGroupRow`.

- [ ] **Step 3: Remove sync remnants from customer/quick-add forms**

Remove `useDatabase`/`syncDatabase`/`db`/`void syncDatabase(db)` and `markAsDeleted` from `CustomerFormDialog`, `pelanggan/tambah`, `pelanggan/[id]/ubah`, `QuickAddOption`; keep `apiFetch` mutations, `onSuccess`/`refresh`, and `CustomerFormDialog` record verification. `useCustomerGroups` stays REST for form selects.

- [ ] **Step 4: Verify and sweep**

Run: `npm run typecheck && npx vitest run src/features/units src/features/customer-groups src/features/customers`
Expected: PASS. Run `rg -n "useDatabase|syncDatabase|@nozbe/watermelondb|markAsDeleted" src/features/brands src/features/categories src/features/units src/features/customer-groups src/features/customers/components/CustomerFormDialog.tsx src/features/produk/QuickAddOption.tsx "src/app/(dashboard)/merek" "src/app/(dashboard)/jenis" "src/app/(dashboard)/satuan" "src/app/(dashboard)/grup-pelanggan" "src/app/(dashboard)/pelanggan"` → no matches.

- [ ] **Step 5: Commit**

```bash
git add src/features/brands/hooks/useBrands.ts src/features/categories/hooks/useCategories.ts src/features/units/hooks/useUnits.ts src/features/customer-groups/hooks/useCustomerGroups.ts "src/app/(dashboard)/merek/page.tsx" "src/app/(dashboard)/jenis/page.tsx" "src/app/(dashboard)/satuan/page.tsx" "src/app/(dashboard)/grup-pelanggan/page.tsx" src/features/customers/components/CustomerFormDialog.tsx "src/app/(dashboard)/pelanggan/tambah/page.tsx" "src/app/(dashboard)/pelanggan/[id]/ubah/page.tsx" src/features/produk/QuickAddOption.tsx
git commit -m "refactor(master-data): read and refresh lists through REST APIs"
```

---

### Task 5: Migrate POS Checkout/History to REST & Make Expiry Guard Pure

**Files:**
- Create: `src/features/pos/hooks/usePosCatalog.ts`
- Create: `src/features/pos/hooks/usePosTransactions.ts`
- Create: `src/features/pos/types.ts` (shared plain catalog/transaction row types; optional if hook exports types)
- Modify: `src/features/inventory/expiryGuard.ts`
- Modify: `src/features/inventory/expiryGuard.test.ts`
- Modify: `src/app/(dashboard)/kasir/page.tsx`
- Delete: `src/features/pos/checkout.ts`, `src/features/pos/checkout.test.ts`

**Interfaces:**
- `ExpiryBatch { productId: string; expiryDate: Date | string | null; isBlocked: boolean }`
- `checkProductExpiry(productId: string, batches: readonly ExpiryBatch[], itemType?: string, now?: Date): ExpiryCheckResult` (synchronous pure; non-stock and no batches = `ok`; all expired/blocked = `blocked`; mix = `warning`; invalid date fails safe; expiry today valid).
- `usePosCatalog(): { catalog: PosCatalog | null; isLoading: boolean; error: string | null; refetch: () => Promise<void> }` fetching `GET /api/pos/catalog`.
- `usePosTransactions(): { data: RecentSale[]; todayCount: number; isLoading: boolean; refetch: () => Promise<void> }` fetching `GET /api/transactions/recent`.
- `PosCatalog`/`RecentSale` shapes mirror spec §6.2 responses.

- [ ] **Step 1: Rewrite failing expiry guard tests** in `src/features/inventory/expiryGuard.test.ts` to call the pure function with batch arrays instead of mocking WatermelonDB/`Database`; keep property coverage (expired/blocked, mix, null expiry, empty, service/non-inv, invalid date, today boundary/max date).
- [ ] **Step 2: Run test to verify fail** (`npx vitest run src/features/inventory/expiryGuard.test.ts`); expected compile/signature failure.
- [ ] **Step 3: Implement pure `expiryGuard.ts`** using the signature/semantics above (use Jakarta/WIB date boundary for "expired" consistently with existing behavior and tests).
- [ ] **Step 4: Run expiry tests to verify pass.**
- [ ] **Step 5: Add REST hooks** `usePosCatalog`/`usePosTransactions` using `apiFetch`, loading/error/refetch, abort or cancellation guards.
- [ ] **Step 6: Refactor `/kasir`**

Replace WDB/sync hooks and `persistSale`:
- Products mapped from `catalog.products` + `catalog.batches` (parse ISO dates to timestamps; pure expiry check receives catalog batches); units/conversions/tiers/customers/groups from catalog.
- Remove `useDatabase`, `useSyncContext`, `isSyncing`, `triggerSync`, `isOnline` simulator/banner/status, `Q`, `persistSale`, `syncedOnline`, offline copy, and WDB receipt history/today count.
- `processPayment`: build payload `{id: uuidv4(), customerId, paymentMethod: lower, paymentReference, manualDiscountAmount, roundingAmount, discountApproval, cashReceived: actualCash, expectedTotal: total, items: cartItems.map(...)}`, `apiFetch('/api/transactions', {method:'POST', headers Content-Type, body})`; guard `payingRef`. On 201/200 use response `receiptNumber/totalAmount/discountAmount/roundingAmount/cashReceived/change/transactionDate` for `lastTransaction`, receipt dialog/print, clear cart/reset fields, `void refreshTransactions()`; on non-OK parse `{error, code}` and toast; on `PRICE_CHANGED`/`TOTAL_MISMATCH`/`INSUFFICIENT_STOCK` refetch catalog, recompute cart line prices with `priceFor` based on current catalog, keep cart; do not print.
- Receipt dialog status: success label `Tersimpan`; remove sync/local labels.
- `openReceiptHistory` loads `data` from `usePosTransactions`/API and maps `items`; `todayTxCount` from `todayCount` (update after sale).
- Keep held carts (`pos.heldTransactions`), printer, shift/cash, discounts, approval PIN, barcode scanner, and keyboard shortcuts unchanged; only data source changes.
- Update comments/readme-facing copy that mentions offline/WDB in this page.

- [ ] **Step 7: Delete WDB client checkout** `src/features/pos/checkout.ts` and its test; remove imports.
- [ ] **Step 8: Verify** `npm run typecheck`, `npx vitest run src/features/inventory/expiryGuard.test.ts`, and sweep kasir for WDB/sync symbols.
- [ ] **Step 9: Commit**

```bash
git add src/features/pos/hooks src/features/pos/types.ts src/features/inventory/expiryGuard.ts src/features/inventory/expiryGuard.test.ts "src/app/(dashboard)/kasir/page.tsx"
git rm src/features/pos/checkout.ts src/features/pos/checkout.test.ts
git commit -m "feat(pos): checkout and receipt history via REST, pure expiry guard"
```

---

### Task 6: Migrate Inventory Read Pages & Expiry Page to REST

**Files:**
- Create: `src/features/inventory/hooks/useInventoryStock.ts`
- Modify: `src/app/(dashboard)/inventaris/page.tsx`
- Modify: `src/app/(dashboard)/kedaluwarsa/page.tsx`
- Modify: `src/app/(dashboard)/inventaris/kartu-stok/page.tsx`
- Modify: `src/app/(dashboard)/inventaris/laporan/page.tsx`

**Interfaces:**
- `useInventoryStock(): { stock: InventoryStock | null; isLoading: boolean; error: string | null; refetch: () => Promise<void> }` fetching `GET /api/inventory/stock` via `apiFetch`; types mirror spec §6.2 (`InventoryProduct`, `InventoryBatch`, `InventoryUnit`, `InventoryConversion`, `InventoryStock`).
- Existing `POST /api/inventory/batches/[id]/block` body `{ blocked: boolean, reason?: string }` for kedaluwarsa.

- [ ] **Step 1: Create `useInventoryStock`** with loading/error/refetch and plain fields (Decimal numbers, ISO dates).
- [ ] **Step 2: Refactor `/inventaris`**

Remove `useProducts`/`useInventoryBatches` WDB, `AnomalySection`, `role` state, `hasAnomalyFlag` filters; use `useInventoryStock` + `useCategories` (REST from Task 4); derive items/values/counts from REST data; show loading/error from hook; keep filters/search/links/UI.

- [ ] **Step 3: Refactor `/kedaluwarsa`**

Use `useInventoryStock`; remove `useDatabase`, WDB model type, `isOnline` guard/banner, WDB mirror update; block/unblock calls existing REST endpoint then updates local state or calls `refetch()`; keep toast/log/chart/return navigation/layout; parse ISO expiry dates.

- [ ] **Step 4: Refactor `/inventaris/kartu-stok` and `/inventaris/laporan`**

`kartu-stok`: use `useInventoryStock` products + `useCategories` REST; remove `useProducts`/`useOnlineStatus`; remove `isOnline` from effect deps and error copy (generic "Kartu stok tidak bisa dimuat. Coba lagi."). `inventaris/laporan`: remove `useOnlineStatus` state/banner/gating and fetch on mount/period change; keep API error state.

- [ ] **Step 5: Verify** `npm run typecheck` and sweep these four pages for WDB/sync/useOnlineStatus imports.
- [ ] **Step 6: Commit**

```bash
git add src/features/inventory/hooks/useInventoryStock.ts "src/app/(dashboard)/inventaris/page.tsx" "src/app/(dashboard)/kedaluwarsa/page.tsx" "src/app/(dashboard)/inventaris/kartu-stok/page.tsx" "src/app/(dashboard)/inventaris/laporan/page.tsx"
git commit -m "refactor(inventory): read stock and expiry data from REST"
```

---

### Task 7: Migrate Inventory Document Pages & Barang Masuk to REST

**Files:**
- Modify: `src/app/(dashboard)/inventaris/opname/page.tsx`
- Modify: `src/app/(dashboard)/inventaris/barang-keluar/page.tsx`
- Modify: `src/app/(dashboard)/inventaris/transfer/page.tsx`
- Modify: `src/app/(dashboard)/inventaris/saldo-awal/page.tsx`
- Modify: `src/app/(dashboard)/barang-masuk/page.tsx`

**Interfaces:**
- Consumes `useInventoryStock` (Task 6), `useCategories` REST (Task 4), existing REST POST/void/history endpoints; no new endpoint.
- All document pages after successful POST/void call `await refetch()` (stock) and their existing history reload; remove `triggerSync`, `pendingCount/isSyncing`, `isOnline` gates/banners, WDB models/hooks/snapshots.

- [ ] **Step 1: Refactor `/inventaris/opname`**

Remove WDB `Product`/`InventoryBatch` imports, `useProducts`/`useInventoryBatches`/`usePosMasterData`, `useSyncContext`, `useOnlineStatus`, sync/offline banners and validation branches, and `liveData` WDB comments; build rows from `useInventoryStock` products/batches + categories/units/conversions; keep `requestId` idempotency, conflict 409 UI, POST `/api/inventory/opname`, void endpoint, print/CSV, scan; after post/void `await refetch()` and reload history; remove `hasAnomalyFlag` filter.

- [ ] **Step 2: Refactor `/inventaris/barang-keluar`, `/transfer`, `/saldo-awal`**

Same data-source migration: use `useInventoryStock` for products/batches/units; remove `blockedBySync`/`pendingCount`/`isSyncing`/`isOnline`/`triggerSync` and banners; "Muat ulang" calls `refetch()` + history reload; after POST/void refetch stock + history; preserve idempotent `requestId`, conflict handling, supplier/credit loading, print/detail/void UI. In `transfer/barang-keluar` remove unused WDB model imports and duplicate/typo lines encountered while editing only if unrelated build noise (do not change behavior).

- [ ] **Step 3: Refactor `/barang-masuk`**

Remove `useDatabase`, `useSyncContext`, `triggerSync`, local `isOnline` state/listeners and offline validation toast; keep product lookup only via `/api/products?search=...&limit=10` then `/api/products/[id]`; after POST inbound success reset form/requestId and toast; keep owners/branch/supplier/receiving calculations/UI. Remove sync calls after save.

- [ ] **Step 4: Verify** `npm run typecheck && npx vitest run src/features/inventory src/app/api/inventory/__tests__/idempotency.integration.test.ts` (skipped if DB unavailable; run typecheck at minimum) and sweep these pages for WDB/sync/useOnlineStatus.
- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/inventaris/opname/page.tsx" "src/app/(dashboard)/inventaris/barang-keluar/page.tsx" "src/app/(dashboard)/inventaris/transfer/page.tsx" "src/app/(dashboard)/inventaris/saldo-awal/page.tsx" "src/app/(dashboard)/barang-masuk/page.tsx"
git commit -m "refactor(inventory,inbound): use REST stock data and remove sync gates"
```

---

### Task 8: Remove Offline Client Infrastructure, PWA, Offline Auth & Shell Sync UI

**Files:**
- Create: `src/core/storage/legacyCleanup.ts`
- Create: `src/shared/components/LegacyServiceWorkerCleanup.tsx`
- Create: `src/features/inventory/hooks/useInventoryBadges.ts`
- Modify: `src/app/layout.tsx`
- Modify: `src/app/(dashboard)/layout.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx`
- Modify: `src/shared/layouts/navPaths.ts`, `src/shared/layouts/__tests__/navPaths.test.ts`
- Modify: `src/app/masuk/page.tsx`
- Modify: `src/app/(dashboard)/laporan/page.tsx`
- Modify: `src/shared/components/Badge.tsx`, `src/shared/components/ui/badge.tsx`
- Modify: `src/shared/hooks/index.ts`, `src/shared/utils/env.ts`, `.env.example`
- Modify: `next.config.js`, `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`
- Delete: `babel.config.js`, `src/core/auth/offlineCache.ts`, `src/core/db/{DatabaseProvider.tsx,hooks.ts,migrations.ts,models,schema.ts,watermelon.ts,reset.ts,README.md}` (keep `prisma.ts`, `index.ts`, recreate Prisma README if desired), `src/core/sync/**`, `src/features/inventory/hooks/{useLowStockBadge.ts,useExpiryBadge.ts,deviceBranch.ts}`, `src/features/inventory/hooks/__tests__/useExpiryBadge.test.ts`, `src/features/inventory/notifications.ts`, `src/shared/hooks/useOnlineStatus.ts`, `src/shared/components/PwaRegister.tsx`, `worker/index.js`, `public/{sw.js,workbox-*.js,worker-*.js,fallback-*.js,offline.html,manifest.json}`, `public/icons/*` (if manifest-only)

**Interfaces:**
- `clearLegacyOfflineState(options?: { clearHeldCart?: boolean }): Promise<void>` — browser-only best-effort: unregister all service workers, delete all Cache Storage entries, remove localStorage keys `offlineCredentials`, `offlineBranches`, `lastSyncAt`, `pendingSyncCount`, `syncBackfillVersion` (and `pos.heldTransactions` only when `clearHeldCart` true), delete IndexedDB `offline-pos-db`; swallow errors; never touch `deviceToken`, `sessionToken`, `sessionInfo`, `tenantInfo`, `nav.expanded` (or printer profiles).
- `LegacyServiceWorkerCleanup` client component calls `clearLegacyOfflineState()` once on mount and renders null.
- `useInventoryBadges(): { lowStockCount: number; expiringCount: number }` fetches `GET /api/inventory/summary` via `apiFetch` on mount; fires low-stock toast once per mount (`${lowStockCount} produk stok rendah — periksa halaman Inventaris`) when >0; no WDB.

- [ ] **Step 1: Implement legacy cleanup + mounted component**

Create `src/core/storage/legacyCleanup.ts` and `LegacyServiceWorkerCleanup.tsx`; mount component in root layout. Keep comments explaining it is a one-release migration shim. Add `LegacyServiceWorkerCleanup` after children/Toaster, outside `DatabaseProvider`.

- [ ] **Step 2: Update root/dashboard layouts and RetailShell**

Root layout: remove `DatabaseProvider`, `PwaRegister`, manifest metadata, offline title/description; add cleanup component; title `POS Inventory` (or equivalent non-offline display). Dashboard layout: remove `isOffline` state/listeners/prop. RetailShell: replace `useDatabase`/sync manager/SyncContext/sync status/pending/error/offline badge/formatSyncLabel/imports; remove nav `Sinkronisasi` child; remove `/api/sync/failures` alert fetch/toast; use `useInventoryBadges`; store card only branch + badge counts; eject device calls `clearLegacyOfflineState({ clearHeldCart: true })`; dialog copy no pending-transaction warning; remove `isOffline` prop and `WifiOff` usage; keep branch switch/logout/nav/a11y logic.

- [ ] **Step 3: Remove offline login cache/fallback**

In `src/app/masuk/page.tsx`: remove offlineCache imports/calls, `resetLocalDeviceState`, `usePendingSyncCount`, `isOffline`/`lastSyncDisplay` state, connectivity banner, simulator, CloudOff offline note, cached kasir/branch fallbacks; use API fetch only; on registration success call `clearLegacyOfflineState()`; update tests if they assert inline helper behavior (preserve error-state property tests). Delete `offlineCache.ts` and `reset.ts`.

- [ ] **Step 4: Remove offline UI in laporan and Badge**

In `src/app/(dashboard)/laporan/page.tsx`: remove online/offline state/listeners, offline banner, connectivity gates for reports/shift close; keep error states/toasts. Remove `offline` variant from `Badge.tsx`/`ui/badge.tsx` and any `formatSyncLabel` from `navPaths.ts`; update `navPaths.test.ts` (remove formatSyncLabel describe/import only).

- [ ] **Step 5: Delete legacy client files/PWA config/assets and dependencies**

Delete WDB files, `src/core/sync`, old badge hooks/notifs/test, `useOnlineStatus`, `PwaRegister`, `worker/index.js`, PWA public assets/manifest/icons, `babel.config.js`. Update `next.config.js` to plain config exporting `nextConfig` (preserve headers/CSP, remove next-pwa import/fallback/runtimeCaching and manifest/worker CSP directives if unused). Update `package.json`: remove `@nozbe/watermelondb`, `@nozbe/with-observables`, `next-pwa`, Babel decorator/class-properties devDeps; update lockfile with `npm install --package-lock-only` (or npm install) and ensure no unrelated package changes. Remove decorator options from `tsconfig.json` if no decorator remains. Update `src/shared/utils/env.ts`/`.env.example`: default app name non-offline, remove `NEXT_PUBLIC_SYNC_INTERVAL_MS`; update `.gitignore` PWA section. Preserve `src/core/db/prisma.ts`/`index.ts`; update `src/core/db/README.md` to Prisma-only.

- [ ] **Step 6: Verify**

Run `npm run typecheck`, `npx vitest run src/shared/layouts`, and sweep:
`rg -n "@nozbe/watermelondb|core/sync|offlineCache|resetLocalDeviceState|useOnlineStatus|SyncContext|useSyncManager|PwaRegister|triggerSync|usePendingSyncCount|DatabaseProvider" src next.config.js package.json worker public`
Expected: no matches (ignore design/plan docs; `src/core/db/prisma.ts` kept). Run `npm run lint` if practical.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor(client): remove WatermelonDB, offline auth, sync UI, and PWA shell"
```

---

### Task 9: Remove Sync/Anomaly Backend, Drop Schema Artifacts, Update Tests/Docs/Load Test

**Files:**
- Delete: `src/app/api/sync/**`, `src/features/sync/**`, `src/features/inventory/AnomalySection.tsx`, `src/app/api/inventory/anomalies/**`, `src/app/(dashboard)/pengaturan/sinkronisasi/page.tsx`
- Create: `prisma/migrations/20261216010000_remove_offline_sync/migration.sql`
- Modify: `prisma/schema.prisma` (remove `SyncFailure`, `InventoryBatch.hasAnomalyFlag`, `Transaction.hasPriceAnomaly`/`priceAnomalyResolvedAt`/`priceAnomalyResolvedBy`/`priceAnomalyNote`; update sync comments)
- Modify: `src/app/api/inventory/__tests__/must-fix.integration.test.ts`
- Modify: `e2e/must-fix.spec.ts`
- Modify: `scripts/load-test.mjs`
- Modify: docs listed in Task 9 Step 5 (`AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, `docs/production-runbook.md`, `docs/ipos4-reference.md`, `overview.txt`, `principles.txt`, `patterns.txt`, `components.txt`, READMEs)
- Delete docs: offline-only plan/spec files (at minimum `docs/superpowers/plans/2026-10-19-phase-2-watermelondb.md`; audit phase-3/offline specs and strip/remove offline-only content)

**Interfaces:**
- New migration SQL:
```sql
DROP TABLE IF EXISTS "sync_failures";
ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "hasAnomalyFlag";
ALTER TABLE "transactions"
  DROP COLUMN IF EXISTS "hasPriceAnomaly",
  DROP COLUMN IF EXISTS "priceAnomalyResolvedAt",
  DROP COLUMN IF EXISTS "priceAnomalyResolvedBy",
  DROP COLUMN IF EXISTS "priceAnomalyNote";
```
- Existing `POST /api/transactions` from Task 1 replaces sync POST for all sale creation.
- `scripts/load-test.mjs` read endpoints: `/api/health`, `/api/products?limit=50`, `/api/pos/catalog` (or `/api/inventory/stock`); push mode POST `/api/transactions` concurrent per request with `{id: randomUUID(), paymentMethod:'tunai', cashReceived: sellingPrice, expectedTotal: sellingPrice, items:[{productId, quantity:1, sellingPrice}]}`, success status 201/200.

- [ ] **Step 1: Update DB integration tests to REST + new schema**

Rewrite `src/app/api/inventory/__tests__/must-fix.integration.test.ts`:
- remove imports of sync route/failures/replay/anomaly resolve/price-anomaly; import `POST as transactionsPost` from `../../transactions/route` and `GET as recentGet` from `../../transactions/recent/route`.
- remove quarantine/replay test, anomaly lock test, price anomaly resolve test; remove `prisma.syncFailure` cleanup.
- rewrite customer discount test to POST `/api/transactions` with `expectedTotal`, assert 201, saved transaction total/discount/customer/cashier, no price anomaly fields; add mismatched expectedTotal/price 409 case if not already covered in Task 1.
- rewrite manual discount approval test to POST `/api/transactions` with approval token/rounding/reference, assert 201 and stored fields; denied request status/error.
- rewrite void sale test to POST `/api/transactions` then void endpoint; assert stock deduction/restoration, movement `sale_void`, profit exclusion, replay true.
- ensure `lastSeenAt` test still uses refresh-device (or updated auth test from Task 3); keep shift/cash, auth, owner branch tests.

- [ ] **Step 2: Update E2E tests**

In `e2e/must-fix.spec.ts`:
- test 1 rename e.g. `kasir sale via REST, shift closes, and held cart survives reload`: wait for response URL `/api/transactions` method POST status 201; assert JSON has `receiptNumber`/`totalAmount`; remove all service worker/offline reload/offline login steps; keep held cart reload + restore; after sale/shift close verify online reload still shows POS heading.
- test 2 (admin): remove `/pengaturan/sinkronisasi` block; keep reports/riwayat/opname/audit/health; opname data now loads from REST.
- test 3/4 (discount): wait for POST `/api/transactions`, assert 201 and returned totals (group discount 3150; manual/rounding/QRIS total 3000 + reference persisted via subsequent recent/void? assert response/dialog); remove `processedCount`/`priceAnomalies` assertions.
- test 5 hardware: unchanged behavior, waits product visible from REST catalog.
- add upgrade-cleanup assertions: seed legacy localStorage keys/cache in `addInitScript` (e.g. `offlineCredentials`, create cache `legacy-cache-v1`) before visiting `/masuk`; after load assert keys removed, cache deleted, `navigator.serviceWorker.getRegistrations()` empty, and `deviceToken`/`sessionInfo`/held cart behavior preserved when seeded.

- [ ] **Step 3: Delete sync/offline backend and drop schema artifacts**

Delete `src/app/api/sync/**`, `src/features/sync/**`, `src/features/inventory/AnomalySection.tsx`, `src/app/api/inventory/anomalies/**`, `src/app/(dashboard)/pengaturan/sinkronisasi/page.tsx`. Update `prisma/schema.prisma` fields/comments as above; create migration `20261216010000_remove_offline_sync/migration.sql` with exact SQL; run `npx prisma generate`; sweep remaining `hasAnomalyFlag|hasPriceAnomaly|SyncFailure|syncFailure|/api/sync` references in `src` and remove/adapt. Keep historical `StockMovement` `anomaly` label readable for old rows; do not delete legacy batch rows.

- [ ] **Step 4: Update load test** `scripts/load-test.mjs` per interface; update env comments/README; run `node --check scripts/load-test.mjs`.

- [ ] **Step 5: Documentation sweep**

Update active docs listed above to remove offline-first/WatermelonDB/sync/offline login/PWA/status-banner/anomaly/negative-stock claims and describe REST endpoints, online-only model, auth lastSeenAt from auth helper/refresh, and REST load test. Update `src/core/db/README.md`, `src/core/auth/README.md`, `src/features/{pos,inventory,tenants}/README.md`, `src/shared/components/README.md`. Delete offline-only docs/plans (`phase-2-watermelondb` at minimum; remove/rewrite offline-only sections in historical specs/plans so no active doc instructs using `core/sync`/WatermelonDB). Keep this design + plan docs (they intentionally describe removal).

- [ ] **Step 6: Verify tests and sweep**

Run:
- `npm test`
- `npm run test:db` (with DB env)
- `npx prisma validate`
- `rg -n "watermelondb|@nozbe|core/sync|syncDatabase|/api/sync|offlineCache|next-pwa|offline\\.html|pendingSyncCount|lastSyncAt|hasAnomalyFlag|hasPriceAnomaly|SyncFailure|useOnlineStatus|SyncContext|triggerSync|usePendingSyncCount" src e2e scripts package.json next.config.js worker public` → no matches in code/config (design/plan docs excluded; `public` gone).
Expected: unit/integration tests pass, no stale references.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor: remove sync backend, legacy anomaly schema, and update REST tests/docs"
```

---

### Task 10: Final Build & Browser Verification

**Files:** none expected; fix any failures found and commit a fix if needed.

- [ ] **Step 1: Run static/unit verification**

Run: `npm run lint && npm run typecheck && npm test && npx prisma validate`
Expected: all PASS/valid.

- [ ] **Step 2: Run build**

Run: `npm run build`
Expected: build succeeds; verify `public/sw.js` is not regenerated and `src/proxy.ts`/Next 16 compilation works.

- [ ] **Step 3: Run DB integration + browser E2E if environment available**

Run: `npm run test:db`
Then run production server on :3100 and `npm run test:e2e`.
Expected: all non-skipped tests PASS, including checkout, cleanup, discounts, shift, and hardware tests. If local DB/env isn't available, record as unverified (do not claim passing).

- [ ] **Step 4: Final sweep & status**

Run: `git status --short --branch` and the offline/sync rg sweep from Task 9. Confirm branch only contains intended design/plan + code changes. Report material changes, verification output, unverified items, and risks (destructive migration/backup, legacy anomaly batches).

- [ ] **Step 5: Commit any final fixes** (if needed)

```bash
git add -A
git commit -m "chore: finalize offline-first removal verification"
```
