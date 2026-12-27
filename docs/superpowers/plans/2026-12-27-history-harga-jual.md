# History Harga Jual Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record every branch selling-price change in `price_histories` and expose an owner-only `/laporan-harga-jual` audit page/API.

**Architecture:** New Prisma model + SQL migration; a small tested helper records changes inside the existing product/inbound transactions; `GET /api/reports/price-history` queries the table with date/branch/product filters; a client page renders filters, table, and full CSV export using tested helpers.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma + PostgreSQL, Tailwind CSS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-history-harga-jual-design.md`

## Global Constraints

- Record only when `roundMoney(oldPrice) !== roundMoney(newPrice)`; insert inside the existing DB transaction.
- Owner-only report: API `authenticateRole(request, ['owner'])`; page `useRequireAuth(['owner'])`.
- Branch scope logic matches existing reports (`branchId=all` or validated tenant branch).
- Reuse `parseProfitRange` / `wibDate`, `defaultReportRange` / `applyDateChange`, `parsePagination` / `buildPagination`, `escapeCsvCell`, `roundMoney`.
- Keep Indonesian labels, DESIGN.md tokens, `tabular-nums` on money/percent. No new dependencies.

## Review Focus

1. **No-op price edits** — saving a product with the same rounded price must not create a history row.
2. **Initial create with price 0** — create with `basePrice = 0` records nothing; create with positive price records `oldPrice 0 → newPrice`, source `create`.
3. **Inbound auto-update off** — inbound where `autoUpdatePrice` is false writes no price history and leaves branch price untouched.
4. **Failed transaction rollback** — history insert is in the same `$transaction`; if the price write fails, no orphan history row (and vice versa).
5. **Soft-deleted products in history** — report still shows history rows for products later soft-deleted, but `q` search filters by product name/sku; branch name null shows "Global".

---

### Task 1: Prisma model + SQL migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261227010000_add_price_history/migration.sql`

- [ ] **Step 1: Add `PriceHistory` model to `prisma/schema.prisma`**

Add exactly the model from the spec (`price_histories`, Decimal(12,2) oldPrice/newPrice, source VarChar(20), referenceId Uuid?, referenceLabel VarChar(100), changedBy VarChar(255), changedAt default now, indexes on `[tenantId, productId, changedAt(sort: Desc)]`, `[tenantId, branchId, changedAt(sort: Desc)]`, `[tenantId, changedAt(sort: Desc)]`). Relations: Tenant `onDelete: Cascade`, Branch `onDelete: Restrict`, Product `onDelete: Cascade`.
Add `priceHistories PriceHistory[]` to `Tenant`, `Branch`, and `Product`.

- [ ] **Step 2: Create the migration SQL**

`prisma/migrations/20261227010000_add_price_history/migration.sql`:

```sql
-- Selling-price change history per product/branch.
CREATE TABLE "price_histories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "branchId" UUID,
    "productId" UUID NOT NULL,
    "oldPrice" DECIMAL(12,2) NOT NULL,
    "newPrice" DECIMAL(12,2) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "referenceId" UUID,
    "referenceLabel" VARCHAR(100),
    "changedBy" VARCHAR(255),
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "price_histories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "price_histories_tenantId_productId_changedAt_idx"
  ON "price_histories"("tenantId", "productId", "changedAt" DESC);
CREATE INDEX "price_histories_tenantId_branchId_changedAt_idx"
  ON "price_histories"("tenantId", "branchId", "changedAt" DESC);
CREATE INDEX "price_histories_tenantId_changedAt_idx"
  ON "price_histories"("tenantId", "changedAt" DESC);

ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_histories"
  ADD CONSTRAINT "price_histories_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [ ] **Step 3: Validate + generate**

Run: `npx prisma validate && npx prisma generate && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20261227010000_add_price_history/migration.sql
git commit -m "add price_histories model and migration"
```

---

### Task 2: `priceHistory` helper

**Files:**
- Create: `src/features/produk/priceHistory.ts`
- Test: `src/features/produk/__tests__/priceHistory.test.ts`

**Interfaces:**
- Produces:
  - `PriceHistorySource = 'create' | 'edit' | 'inbound'`
  - `shouldRecordPriceChange(oldPrice: number, newPrice: number): boolean`
  - `recordPriceChange(tx: { priceHistory: { create: (args: unknown) => Promise<unknown> } }, input: { tenantId: string; branchId: string | null; productId: string; oldPrice: number; newPrice: number; source: PriceHistorySource; referenceId?: string | null; referenceLabel?: string | null; changedBy?: string | null }): Promise<boolean>`

- [ ] **Step 1: Write the failing test**

Create `src/features/produk/__tests__/priceHistory.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { recordPriceChange, shouldRecordPriceChange } from '../priceHistory';

describe('shouldRecordPriceChange', () => {
  it('ignores identical prices after rounding', () => {
    expect(shouldRecordPriceChange(10000, 10000)).toBe(false);
    expect(shouldRecordPriceChange(10000, 10000.004)).toBe(false);
  });

  it('detects a real price change', () => {
    expect(shouldRecordPriceChange(10000, 10001)).toBe(true);
    expect(shouldRecordPriceChange(0, 5000)).toBe(true);
    expect(shouldRecordPriceChange(5000, 0)).toBe(true);
  });
});

describe('recordPriceChange', () => {
  it('skips the insert when the price is unchanged', async () => {
    let called = 0;
    const tx = { priceHistory: { create: async () => { called += 1; } } };
    const wrote = await recordPriceChange(tx, {
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 10000,
      source: 'edit',
    });
    expect(wrote).toBe(false);
    expect(called).toBe(0);
  });

  it('inserts rounded prices when changed', async () => {
    let inserted: Record<string, unknown> | null = null;
    const tx = { priceHistory: { create: async (args: unknown) => { inserted = (args as { data: Record<string, unknown> }).data; } } };
    const wrote = await recordPriceChange(tx, {
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 12500.555,
      source: 'inbound',
      referenceId: 'r1',
      referenceLabel: 'INV-1',
      changedBy: 'Admin',
    });
    expect(wrote).toBe(true);
    expect(inserted).toMatchObject({
      tenantId: 't1',
      branchId: 'b1',
      productId: 'p1',
      oldPrice: 10000,
      newPrice: 12500.56,
      source: 'inbound',
      referenceId: 'r1',
      referenceLabel: 'INV-1',
      changedBy: 'Admin',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/produk/__tests__/priceHistory.test.ts`
Expected: FAIL — cannot resolve `../priceHistory`.

- [ ] **Step 3: Implement `src/features/produk/priceHistory.ts`**

`shouldRecordPriceChange` compares `roundMoney(oldPrice) !== roundMoney(newPrice)`. `recordPriceChange` returns `false` without calling `tx.priceHistory.create` when unchanged; otherwise creates with `oldPrice`/`newPrice` rounded, defaults `referenceId/referenceLabel/changedBy` to `null`, returns `true`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/produk/__tests__/priceHistory.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/features/produk/priceHistory.ts src/features/produk/__tests__/priceHistory.test.ts
git commit -m "add price history recording helper with tests"
```

---

### Task 3: Wire recording into product + inbound routes

**Files:**
- Modify: `src/app/api/products/route.ts` (POST)
- Modify: `src/app/api/products/[id]/route.ts` (PATCH)
- Modify: `src/app/api/inbound/route.ts` (POST)

**Interfaces:**
- Consumes: `recordPriceChange` (Task 2).

- [ ] **Step 1: `POST /api/products`**

Inside the create transaction, after the `productBranch.upsert`, call:

```ts
await recordPriceChange(tx, {
  tenantId,
  branchId,
  productId: created.id,
  oldPrice: 0,
  newPrice: basePrice,
  source: 'create',
  changedBy: auth.payload.userName ?? null,
});
```

(`auth` is the result of `authenticateRole` — keep username available before the transaction.)

- [ ] **Step 2: `PATCH /api/products/[id]`**

Before the transaction, read the existing branch row:
`const existingBranch = await prisma.productBranch.findUnique({ where: { tenantId_branchId_productId: { tenantId, branchId, productId: id } }, select: { basePrice: true } });`
`const oldPrice = existingBranch ? Number(existingBranch.basePrice) : Number(existing.basePrice ?? existing.defaultPrice ?? 0);`
Inside the transaction after the upsert, call `recordPriceChange(tx, { tenantId, branchId, productId: id, oldPrice, newPrice: data.basePrice, source: 'edit', changedBy: auth.payload.userName ?? null })`.

- [ ] **Step 3: `POST /api/inbound`**

Inside the batch loop where `productBranch.upsert` happens, when `updatedPrice !== undefined`:
- Before the upsert (inside the same tx), read existing branch price:
  `const currentBranch = await prismaTx.productBranch.findUnique({ where: { tenantId_branchId_productId: { tenantId, branchId: receiptBranchId, productId: line.productId } }, select: { basePrice: true } });`
  `const oldPrice = currentBranch ? Number(currentBranch.basePrice) : Number(line.fallbackPrice);`
- After the upsert, call `recordPriceChange(prismaTx, { tenantId, branchId: receiptBranchId, productId: line.productId, oldPrice, newPrice: updatedPrice, source: 'inbound', referenceId: receiptId, referenceLabel: invoiceNumber, changedBy: auth.payload.userName ?? null })`.

- [ ] **Step 4: Verify**

Run: `npm run typecheck && npm run test`
Expected: PASS (existing suite + new helper tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/products/route.ts "src/app/api/products/[id]/route.ts" src/app/api/inbound/route.ts
git commit -m "record selling price history on product create/edit and inbound"
```

---

### Task 4: `buildPriceHistoryCsv` helper

**Files:**
- Create: `src/features/reports/priceHistoryCsv.ts`
- Test: `src/features/reports/__tests__/priceHistoryCsv.test.ts`

**Interfaces:**
- Produces:
  - `PriceHistoryCsvRow { changedAt: string; productSku: string; productName: string; branchName: string | null; oldPrice: number; newPrice: number; source: string; referenceLabel: string | null; changedBy: string | null }`
  - `buildPriceHistoryCsv(from: string, to: string, rows: PriceHistoryCsvRow[]): string`

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/priceHistoryCsv.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildPriceHistoryCsv } from '../priceHistoryCsv';

describe('buildPriceHistoryCsv', () => {
  it('escapes cells and neutralizes formulas', () => {
    const csv = buildPriceHistoryCsv('2026-12-01', '2026-12-31', [
      {
        changedAt: '2026-12-27T07:30:00.000Z',
        productSku: 'SKU-1',
        productName: '=SUM(1,2)',
        branchName: 'Cabang, A',
        oldPrice: 10000,
        newPrice: 12500,
        source: 'edit',
        referenceLabel: null,
        changedBy: 'Budi',
      },
    ]);
    expect(csv).toContain('Tanggal,2026-12-01 s/d 2026-12-31');
    expect(csv).toContain('Tanggal,SKU,Produk,Cabang,Harga Lama,Harga Baru,Perubahan,Sumber,Oleh,Referensi');
    expect(csv).toContain(`"'=SUM(1,2)"`);
    expect(csv).toContain('"Cabang, A"');
    expect(csv).toContain('12500');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/priceHistoryCsv.test.ts`
Expected: FAIL — cannot resolve `../priceHistoryCsv`.

- [ ] **Step 3: Implement `buildPriceHistoryCsv`**

Use `escapeCsvCell` on every cell. Format date with `toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })`. Source labels: `create → Awal`, `edit → Edit`, `inbound → Inbound`. Perubahan = `newPrice - oldPrice`. Header line as asserted above.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/priceHistoryCsv.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/priceHistoryCsv.ts src/features/reports/__tests__/priceHistoryCsv.test.ts
git commit -m "add price history CSV helper with tests"
```

---

### Task 5: `GET /api/reports/price-history` + integration test

**Files:**
- Create: `src/app/api/reports/price-history/route.ts`
- Test: `src/app/api/inventory/__tests__/price-history.integration.test.ts`

**Interfaces:**
- Consumes: `parseProfitRange`, `wibDate`, `parsePagination` / `buildPagination`.
- Produces: `GET /api/reports/price-history?from&to&branchId&q&page&limit`.

- [ ] **Step 1: Implement the route**

- `authenticateRole(request, ['owner'])`; tenant/jwt branch check; `parseProfitRange` 400 on invalid; branch validation copied from `/api/reports/purchase` (owner only, `all` → null, UUID + tenant branch check → 400/404).
- `{ page, limit, skip } = parsePagination(searchParams, 10, 100)`.
- Where: `{ tenantId, ...(branchIdParam ? { branchId: branchIdParam } : {}), changedAt: { gte: fromDate, lte: toDate }, ...(q ? { product: { OR: [{ name: contains insensitive }, { sku: contains insensitive }] } } : {}) }`.
- `prisma.priceHistory.findMany` include `product { select: { sku, name } }`, `branch { select: { name } }`, orderBy `[{ changedAt: 'desc' }, { id: 'desc' }]`, skip/take; count same where.
- Map rows: `{ id, changedAt ISO, productId, productName: row.product?.name ?? '—', productSku: row.product?.sku ?? '', branchName: row.branch?.name ?? null, oldPrice: Number, newPrice: Number, source, referenceLabel, changedBy }`.
- Return `{ from: wibDate(fromDate.getTime()), to: wibDate(toDate.getTime()), branchId: branchIdParam, data, pagination }`.

- [ ] **Step 2: Add integration test (opt-in)**

Create `src/app/api/inventory/__tests__/price-history.integration.test.ts` (gated `RUN_DB_TESTS === '1' && JWT_SECRET`) with fixtures: tenant, 2 branches, device, owner+admin users/tokens, active product, soft-deleted product, history rows in branch1/branch2 and outside date range. Assert:
- branch1 default returns only branch1 rows in range; `branchId=all` returns both;
- `q` filters by product name/sku; soft-deleted product's history still appears in list;
- invalid range 400; admin 403; out-of-range page returns empty data.
Cleanup all created rows in `afterAll`.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npx vitest run src/app/api/inventory/__tests__/price-history.integration.test.ts`
Expected: typecheck PASS; integration test skipped (not opt-in) without error.

- [ ] **Step 4: Commit**

```bash
git add src/app/api/reports/price-history/route.ts src/app/api/inventory/__tests__/price-history.integration.test.ts
git commit -m "add price history report API with integration test"
```

---

### Task 6: `/laporan-harga-jual` page + sidebar item

**Files:**
- Create: `src/app/(dashboard)/laporan-harga-jual/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (import `History`; add nav item)

**Interfaces:**
- Consumes: `GET /api/reports/price-history`, `buildPriceHistoryCsv` (Task 4), `defaultReportRange`/`applyDateChange`, `TablePagination`, `formatIDR`.
- Produces: owner-only page `/laporan-harga-jual`; nav item `History Harga Jual` → `/laporan-harga-jual`, group `'Laporan'`, roles `['owner']`.

- [ ] **Step 1: Create the page**

Model on `/laporan-kas` + `/laporan-master` fixes:
- `useRequireAuth(['owner'])`; role guard.
- State: `initialRange`/`from`/`to`, `branchScope`, `search`/`debouncedSearch` (350 ms, resets page+data+loading in debounce callback), `page`, `pageSize`, `data`, `isLoading` (initial true), `isError`, `isExporting`, `tick`, `latestKeyRef`. Tab/filter handler pattern updates page/data/loading together (no reset-effect race).
- Fetch `/api/reports/price-history?from&to&page&limit[&q][&branchId=all]`; abort checks on `controller.signal`; clear data + error flag on failure.
- Header actions: branch toggle, Dari/Sampai inputs (`applyDateChange`), search product input, Ekspor CSV (async full export loop `limit=100`; `isExporting` guard; stale snapshot via `latestKeyRef`; try/catch + `toast.error`).
- Table columns: Tanggal (WIB), Produk (name + mono SKU), Cabang (`branchName ?? 'Global'`), Harga Lama, Harga Baru, Selisih (signed Rp + `%` when oldPrice > 0), Sumber badge (`Awal`/`Edit`/`Inbound`), Oleh (`changedBy ?? '—'`), Referensi (`referenceLabel ?? '—'`).
- `TablePagination` inside table section; loading skeleton; empty state; error banner `role="alert"` + retry; `aria-busy`; table caption `sr-only`; sr-only status.

- [ ] **Step 2: Add sidebar item**

`RetailShell.tsx`: import `History` from `lucide-react`; add
`{ label: 'History Harga Jual', href: '/laporan-harga-jual', icon: <History className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] }`.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS (only pre-existing `gen-icons.js` warning).

- [ ] **Step 4: Commit**

```bash
git add "src/app/(dashboard)/laporan-harga-jual/page.tsx" src/shared/layouts/RetailShell.tsx
git commit -m "add history harga jual page and sidebar item"
```

---

### Final verification

- [ ] `npm run test` — full suite plus new helper tests pass.
- [ ] `npx prisma generate && npx next build --webpack` — clean build (skip `prisma migrate deploy`, does not touch local DB).
- [ ] Manual smoke: owner sees "History Harga Jual" in sidebar group LAPORAN; editing a product price in `/produk/[id]/edit` adds a row; inbound auto-price adds an `inbound` row; filters/CSV work.
