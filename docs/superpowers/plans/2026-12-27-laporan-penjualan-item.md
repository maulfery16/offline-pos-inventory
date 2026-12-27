# Laporan Penjualan per Item Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an owner-only per-item sales report (`/laporan-penjualan-item`, `/api/reports/sales-by-item`) with search, sort, server pagination, KPIs, and CSV export.

**Architecture:** A tested CSV helper formats rows; a raw-SQL aggregate route (`$queryRaw` with a CTE over `transaction_items`, `transactions`, `transaction_item_batches`, `products`) computes qty (base-unit normalized), revenue, COGS, profit, margin, summary, and paginated/filtered/sorted rows; a client page renders filters, KPIs, table, pagination, and full CSV export.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma (`$queryRaw`), PostgreSQL, Tailwind CSS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-laporan-penjualan-item-design.md`

## Global Constraints

- Owner-only API `authenticateRole(request, ['owner'])`, page `useRequireAuth(['owner'])`.
- Date range WIB via `parseProfitRange`; branch scope validation same as other report routes.
- Exclude `status = 'void'` transactions. Qty = `SUM(ti.quantity * ti."unitFactor")`. Revenue = `SUM(ti.quantity * ti."sellingPrice" - ti."discountAmount")`. COGS = sum `qtyDeducted * costApplied` from `transaction_item_batches`. Margin % = grossProfit / revenue × 100, 0 if revenue = 0, 2 decimals.
- Reuse `parsePagination`/`buildPagination`, `escapeCsvCell`, `roundMoney`. Indonesian labels, DESIGN.md tokens, `tabular-nums`. No schema change, no new deps.

## Review Focus

1. **Void transactions excluded** — void tx rows must not count in rows nor summary/transactionCount.
2. **Empty range** — zero summary, empty rows, `totalPages: 1`; page shows empty state; CSV still exports header/summary.
3. **Branch isolation** — `branchId` filter applies to transactions; `branchId=all` combines only owner-allowed; other branch UUID must belong to tenant (400/404).
4. **Summary independent of `q`/pagination** — searching or paging must not change summary totals; summary covers whole range.
5. **Invalid sort/order/date** — invalid dates → 400; invalid `sort`/`order` falls back to `revenue desc` without SQL injection; search `q` parameterized.

---

### Task 1: `buildSalesByItemCsv` helper

**Files:**
- Create: `src/features/reports/salesByItemCsv.ts`
- Test: `src/features/reports/__tests__/salesByItemCsv.test.ts`

**Interfaces:**
- Produces:
  - `SalesByItemCsvRow { sku: string; productName: string; qty: number; transactionCount: number; revenue: number; cogs: number; grossProfit: number; marginPct: number }`
  - `buildSalesByItemCsv(from: string, to: string, summary: { totalQty: number; totalRevenue: number; totalCogs: number; totalGrossProfit: number }, rows: SalesByItemCsvRow[]): string`

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/salesByItemCsv.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildSalesByItemCsv } from '../salesByItemCsv';

describe('buildSalesByItemCsv', () => {
  it('escapes cells, neutralizes formulas, and rounds money', () => {
    const csv = buildSalesByItemCsv(
      '2026-12-01',
      '2026-12-31',
      { totalQty: 3, totalRevenue: 30000, totalCogs: 10000, totalGrossProfit: 20000 },
      [
        {
          sku: 'SKU-1',
          productName: '=SUM(1,2)',
          qty: 3,
          transactionCount: 2,
          revenue: 30000,
          cogs: 0.1,
          grossProfit: 29999.9,
          marginPct: 99.99,
        },
      ],
    );
    expect(csv).toContain('Tanggal,2026-12-01 s/d 2026-12-31');
    expect(csv).toContain('SKU,Produk,Qty,Transaksi,Penjualan,HPP,Laba Kotor,Margin (%)');
    expect(csv).toContain(`SKU-1,"'=SUM(1,2)",3,2,30000,0.1,29999.9,99.99`);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/salesByItemCsv.test.ts`
Expected: FAIL — cannot resolve `../salesByItemCsv`.

- [ ] **Step 3: Implement `buildSalesByItemCsv`**

Use `escapeCsvCell` for every cell and `roundMoney` for numeric cells (`revenue`, `cogs`, `grossProfit`, `marginPct`). Lines: `['Tanggal', `${from} s/d ${to}`]`, `['Total qty', summary.totalQty]`, `['Total penjualan', summary.totalRevenue]`, `['Total HPP', summary.totalCogs]`, `['Total laba kotor', summary.totalGrossProfit]`, blank line, header row, then data rows.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/salesByItemCsv.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/salesByItemCsv.ts src/features/reports/__tests__/salesByItemCsv.test.ts
git commit -m "add sales by item CSV helper with tests"
```

---

### Task 2: `GET /api/reports/sales-by-item` + integration test

**Files:**
- Create: `src/app/api/reports/sales-by-item/route.ts`
- Test: `src/app/api/inventory/__tests__/sales-by-item.integration.test.ts`

**Interfaces:**
- Consumes: `parseProfitRange`, `wibDate`, `parsePagination` / `buildPagination`, `roundMoney`.
- Produces: `GET /api/reports/sales-by-item?from&to&branchId&q&sort&order&page&limit` returning the spec JSON.

- [ ] **Step 1: Implement the route**

- `authenticateRole(request, ['owner'])`; tenant + jwt branch check; `parseProfitRange` → 400 on invalid; branch validation copied from purchase/cash routes (`all` → null; else UUID + tenant branch → 400/404).
- Parse `q` trimmed; `sortRaw = searchParams.get('sort')`; sort map only `revenue | qty | profit` (default `revenue`); `order` only `asc | desc` (default `desc`). Sort expression map (never interpolate raw input):
  `revenue` → `s.revenue`, `qty` → `s.qty`, `profit` → `(s.revenue - s.cogs)`.
  Use Prisma.sql fragments: `const orderSql = order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`; const sortSql = Prisma.raw(sortMap[sort]);` (safe whitelist).
- CTE fragment (parameterized):
  ```sql
  WITH item_sales AS (
    SELECT ti."productId" AS product_id,
      SUM(ti.quantity * ti."unitFactor")::int AS qty,
      COUNT(DISTINCT t.id)::int AS transaction_count,
      COALESCE(SUM(ti.quantity * ti."sellingPrice" - ti."discountAmount"), 0) AS revenue,
      COALESCE(SUM((
        SELECT COALESCE(SUM(b."qtyDeducted" * b."costApplied"), 0)
        FROM transaction_item_batches b
        WHERE b."transactionItemId" = ti.id
      )), 0) AS cogs
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti."transactionId"
    WHERE t."tenantId" = ${tenantId}::uuid
      AND t.status <> 'void'
      AND t."transactionDate" >= ${fromDate}::timestamptz
      AND t."transactionDate" <= ${toDate}::timestamptz
      ${branchFilter}
    GROUP BY ti."productId"
  ),
  filtered AS (
    SELECT s.*, p.sku, p.name AS product_name
    FROM item_sales s
    JOIN products p ON p.id = s.product_id
    ${qFilter}
  )
  ```
  where `branchFilter = branchIdParam ? Prisma.sql`AND t."branchId" = ${branchIdParam}::uuid` : Prisma.empty` and `qFilter = q ? Prisma.sql`WHERE (p.name ILIKE ${'%' + q + '%'} OR p.sku ILIKE ${'%' + q + '%'})` : Prisma.empty`.
- Queries in parallel:
  - rows: `SELECT product_id, sku, product_name, qty, transaction_count, revenue, cogs FROM filtered ORDER BY ${sortSql} ${orderSql}, product_name ASC, product_id ASC LIMIT ${limit} OFFSET ${skip}`.
  - count: `SELECT COUNT(*)::int AS total FROM filtered`.
  - summary: `SELECT COUNT(*)::int AS "productCount", COALESCE(SUM(qty),0)::int AS "totalQty", COALESCE(SUM(revenue),0) AS "totalRevenue", COALESCE(SUM(cogs),0) AS "totalCogs" FROM item_sales` (unfiltered CTE, ignores `q`).
  - transactionCount: `prisma.transaction.count({ where: { tenantId, ...(branchIdParam ? { branchId: branchIdParam } : {}), status: { not: 'void' }, transactionDate: { gte: fromDate, lte: toDate } } })`.
- Map rows: `revenue: roundMoney(Number(r.revenue))`, `cogs: roundMoney(Number(r.cogs))`, `grossProfit: roundMoney(revenue - cogs)`, `marginPct: revenue > 0 ? roundMoney((grossProfit / revenue) * 100) : 0`.
- Summary: `totalRevenue/totalCogs/totalGrossProfit` rounded; `transactionCount` from count.
- Return `{ from: wibDate(fromDate.getTime()), to: wibDate(toDate.getTime()), branchId: branchIdParam, summary, data, pagination: buildPagination(page, limit, total) }`.

- [ ] **Step 2: Add integration test (opt-in)**

Create `src/app/api/inventory/__tests__/sales-by-item.integration.test.ts` (gated `RUN_DB_TESTS === '1' && JWT_SECRET`) with a fresh tenant/branches/device/owner+admin users, unit, product A/B, transactions in branch1 (posted, two items with known qty/unitFactor/price/discount), a void transaction in branch1, a posted transaction in branch2, and `transaction_item_batches` rows for COGS. Assert:
- branch1 default: rows only branch1 non-void, qty normalized (`qty * unitFactor`), revenue after discount, cogs/grossProfit/margin correct; void excluded from rows and summary;
- `branchId=all` sums both branches;
- `q` filters rows while summary stays whole-range; `page=99` returns empty;
- `sort=qty&order=asc` orders by qty asc; invalid `sort`/`order` falls back without error;
- invalid range 400; admin token 403.
Cleanup all created rows in `afterAll` (batches applied → transaction items → transactions → products → unit → users → device → branches → tenant).

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npx vitest run src/app/api/inventory/__tests__/sales-by-item.integration.test.ts`
Expected: typecheck PASS; integration test skipped (not opt-in) cleanly.

- [ ] **Step 4: Commit**

```bash
git add src/app/api/reports/sales-by-item/route.ts src/app/api/inventory/__tests__/sales-by-item.integration.test.ts
git commit -m "add sales by item report API with integration test"
```

---

### Task 3: `/laporan-penjualan-item` page + sidebar item

**Files:**
- Create: `src/app/(dashboard)/laporan-penjualan-item/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (import `BarChart3`; add nav item)

**Interfaces:**
- Consumes: `GET /api/reports/sales-by-item`, `buildSalesByItemCsv`, `defaultReportRange`/`applyDateChange`, `TablePagination`, `formatIDR`.
- Produces: owner-only page `/laporan-penjualan-item`; nav item `Laporan Penjualan Item` → `/laporan-penjualan-item`, group `'Laporan'`, roles `['owner']`.

- [ ] **Step 1: Create the page**

Follow `/laporan-kas` + master fixes:
- `useRequireAuth(['owner'])`; role guard.
- State: `initialRange`/`from`/`to`, `branchScope`, `search`/`debouncedSearch` (350 ms, resets page/data/loading in debounce callback), `sort` (`'revenue' | 'qty' | 'profit'`, default revenue), `page`, `pageSize`, `data`, `isLoading` (true), `isError`, `isExporting`, `tick`, `latestKeyRef`.
- Branch toggles no-op guard when already active; date changes reset page/data/loading.
- Fetch `/api/reports/sales-by-item?from&to&page&limit&sort&order=desc[&q][&branchId=all]`; abort signal checks; clear data on error.
- KPIs: Qty terjual (`summary.totalQty`), Penjualan (`summary.totalRevenue`), HPP (`summary.totalCogs`), Laba kotor (`summary.totalGrossProfit`), Item terjual (`productCount`, sub `${transactionCount} transaksi`). Skeleton while first load.
- Table: SKU (mono), Produk, Qty (right), Transaksi (right), Penjualan (right), HPP (right), Laba Kotor (right), Margin (right, `%` with `toFixed(1).replace('.', ',')`). `TablePagination` inside section; error banner `role="alert"` + retry; sr-only status; caption; `aria-busy`.
- Sort select (accessible label): options `revenue` → "Penjualan tertinggi", `qty` → "Qty terbanyak", `profit` → "Laba tertinggi"; reset page/data/loading on change.
- CSV async full loop (`limit=100`, snapshot `from/to/branchScope/debouncedSearch/sort`, stale guard via `latestKeyRef`, `isExporting`, try/catch toast, filename `laporan-penjualan-item-${data.from}-${data.to}.csv`).

- [ ] **Step 2: Add sidebar item**

`RetailShell.tsx`: import `BarChart3`; add
`{ label: 'Laporan Penjualan Item', href: '/laporan-penjualan-item', icon: <BarChart3 className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] }`.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS (only pre-existing `gen-icons.js` warning).

- [ ] **Step 4: Commit**

```bash
git add "src/app/(dashboard)/laporan-penjualan-item/page.tsx" src/shared/layouts/RetailShell.tsx
git commit -m "add laporan penjualan item page and sidebar item"
```

---

### Final verification

- [ ] `npm run test` — full suite plus new CSV helper tests pass.
- [ ] `npx prisma generate && npx next build --webpack` — clean build (skip `prisma migrate deploy`, no schema change).
- [ ] Manual smoke: owner sees "Laporan Penjualan Item"; search/sort/pagination/CSV work; void tx excluded.
