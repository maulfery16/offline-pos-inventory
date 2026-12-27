# Laporan Pembelian Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an owner-only purchase report page/API (`/laporan-pembelian`, `/api/reports/purchase`) with summary KPIs, per-supplier/per-item tables, returns list, and CSV export.

**Architecture:** Pure helpers `purchaseSummary.ts` (aggregates receipts+credits) and `purchaseCsv.ts` (CSV) are unit-tested; a new owner-only route `/api/reports/purchase` loads receipts with batches/supplier and posted supplier credits for the WIB range and branch scope, then returns the helper output; a new client page renders KPIs, three client-paginated tables, and CSV export.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma, Tailwind CSS, Vitest (Node).

**Spec:** `docs/superpowers/specs/2026-12-27-laporan-pembelian-design.md`

## Global Constraints

- Reuse `parseProfitRange` / `wibDate` (`src/features/reports/profitRange.ts`, `reportRange.ts`) for API dates, and `defaultReportRange` / `applyDateChange` for page inputs.
- Owner-only: API `authenticateRole(request, ['owner'])`; page `useRequireAuth(['owner'])`.
- Branch scope: `branchId=all` → no branch filter; any other requested branch must be a non-deleted tenant branch UUID (400/404) — same as profit/cash routes.
- Line value = `initialQty * unitCost`; `totalQty` sums `initialQty` (not bonus). Returns only `SupplierCredit` with `status: 'posted'`.
- Keep Indonesian UI labels, DESIGN.md tokens, `tabular-nums` on money. No new dependencies, no schema changes.

## Review Focus

1. **Empty date range / invalid dates** — API 400; page inputs never submit empty (`applyDateChange`).
2. **Range with no purchases or returns** — zeroed summary, empty arrays, page shows empty states without crashing; CSV still exports summary/header.
3. **Bonus qty excluded** — `totalQty`/`perItem.qty` must equal `initialQty` sums, not `initialQty + bonusQty`.
4. **Void credits excluded** — only `status: 'posted'` supplier credits counted in summary and returns list.
5. **Cross-branch isolation** — branch scope filter applied to both receipts and credits; owner `all` shows combined totals; non-owner rejected.

---

### Task 1: `summarizePurchases` helper

**Files:**
- Create: `src/features/reports/purchaseSummary.ts`
- Test: `src/features/reports/__tests__/purchaseSummary.test.ts`

**Interfaces:**
- Produces:
  - `PurchaseReceiptLike { supplierId: string; supplier: { name: string }; batches: Array<{ productId: string; initialQty: number; unitCost: unknown; product: { sku: string; name: string } }> }`
  - `PurchaseCreditLike { id: string; documentNumber: string; supplierName: string; creditDate: Date | string; totalCost: unknown }`
  - `PurchaseSummaryResult { summary: { invoiceCount; totalQty; totalHpp; returnCount; totalReturns }; perSupplier: Array<{ supplierId; supplierName; invoiceCount; totalQty; totalHpp }>; perItem: Array<{ productId; sku; productName; qty; totalHpp }>; returns: Array<{ id; documentNumber; supplierName; creditDate; totalCost }> }`
  - `summarizePurchases(receipts: PurchaseReceiptLike[], credits: PurchaseCreditLike[]): PurchaseSummaryResult`

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/purchaseSummary.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { summarizePurchases } from '../purchaseSummary';

describe('summarizePurchases', () => {
  it('aggregates receipts per supplier and per item, sums posted credits', () => {
    const result = summarizePurchases(
      [
        {
          supplierId: 's1',
          supplier: { name: 'PT A' },
          batches: [
            { productId: 'p1', initialQty: 10, unitCost: '1000', product: { sku: 'A1', name: 'Item A' } },
            { productId: 'p2', initialQty: 5, unitCost: 2000, product: { sku: 'B1', name: 'Item B' } },
          ],
        },
        {
          supplierId: 's2',
          supplier: { name: 'PT B' },
          batches: [
            { productId: 'p1', initialQty: 4, unitCost: 1500, product: { sku: 'A1', name: 'Item A' } },
          ],
        },
      ],
      [
        { id: 'c1', documentNumber: 'RET-1', supplierName: 'PT A', creditDate: '2026-12-20T00:00:00.000Z', totalCost: '3000' },
        { id: 'c2', documentNumber: 'RET-2', supplierName: 'PT B', creditDate: '2026-12-22T00:00:00.000Z', totalCost: 500 },
      ],
    );

    expect(result.summary).toEqual({
      invoiceCount: 2,
      totalQty: 19,
      totalHpp: 26000,
      returnCount: 2,
      totalReturns: 3500,
    });
    expect(result.perSupplier).toEqual([
      { supplierId: 's1', supplierName: 'PT A', invoiceCount: 1, totalQty: 15, totalHpp: 20000 },
      { supplierId: 's2', supplierName: 'PT B', invoiceCount: 1, totalQty: 4, totalHpp: 6000 },
    ]);
    expect(result.perItem).toEqual([
      { productId: 'p1', sku: 'A1', productName: 'Item A', qty: 14, totalHpp: 16000 },
      { productId: 'p2', sku: 'B1', productName: 'Item B', qty: 5, totalHpp: 10000 },
    ]);
    expect(result.returns.map((r) => r.id)).toEqual(['c2', 'c1']);
  });

  it('returns zeros for empty inputs', () => {
    const result = summarizePurchases([], []);
    expect(result.summary).toEqual({
      invoiceCount: 0,
      totalQty: 0,
      totalHpp: 0,
      returnCount: 0,
      totalReturns: 0,
    });
    expect(result.perSupplier).toEqual([]);
    expect(result.perItem).toEqual([]);
    expect(result.returns).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/purchaseSummary.test.ts`
Expected: FAIL — cannot resolve `../purchaseSummary`.

- [ ] **Step 3: Implement `summarizePurchases` in `src/features/reports/purchaseSummary.ts`**

Per receipt: `invoiceCount += 1`; per batch: `qty = Number(initialQty) || 0`, `value = qty * (Number(unitCost) || 0)`; accumulate totalQty/totalHpp, supplier map, product map. Credits: `returnCount = credits.length`, `totalReturns += Number(totalCost) || 0`, map `creditDate` to ISO string, sort returns by `creditDate` desc; supplier and item arrays sorted `totalHpp` desc.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/purchaseSummary.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/purchaseSummary.ts src/features/reports/__tests__/purchaseSummary.test.ts
git commit -m "add purchase report summary helper with tests"
```

---

### Task 2: `buildPurchaseCsv` helper

**Files:**
- Create: `src/features/reports/purchaseCsv.ts`
- Test: `src/features/reports/__tests__/purchaseCsv.test.ts`

**Interfaces:**
- Consumes: `PurchaseSummaryResult` from Task 1.
- Produces: `buildPurchaseCsv(input: { from: string; to: string; summary: PurchaseSummaryResult['summary']; perItem: PurchaseSummaryResult['perItem'] }): string`.

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/purchaseCsv.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildPurchaseCsv } from '../purchaseCsv';

describe('buildPurchaseCsv', () => {
  it('escapes commas and neutralizes formulas in item rows', () => {
    const csv = buildPurchaseCsv({
      from: '2026-12-01',
      to: '2026-12-31',
      summary: { invoiceCount: 1, totalQty: 5, totalHpp: 5000, returnCount: 0, totalReturns: 0 },
      perItem: [{ productId: 'p1', sku: 'A1', productName: '=SUM(1,2)', qty: 5, totalHpp: 5000 }],
    });
    expect(csv).toContain('Total pembelian,5000');
    expect(csv).toContain('SKU,Nama Item,Qty,Total HPP');
    expect(csv).toContain(`A1,"'=SUM(1,2)",5,5000`);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/purchaseCsv.test.ts`
Expected: FAIL — cannot resolve `../purchaseCsv`.

- [ ] **Step 3: Implement `buildPurchaseCsv`**

Use `escapeCsvCell` from `@/shared/utils/csv` for every cell. Lines: `['Tanggal', `${from} s/d ${to}`]`, `['Total pembelian', summary.totalHpp]`, `['Jumlah faktur', summary.invoiceCount]`, `['Total qty', summary.totalQty]`, `['Retur pembelian', summary.totalReturns]`, blank line, header `['SKU', 'Nama Item', 'Qty', 'Total HPP']`, then one line per `perItem` row.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/purchaseCsv.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/purchaseCsv.ts src/features/reports/__tests__/purchaseCsv.test.ts
git commit -m "add purchase report CSV helper with tests"
```

---

### Task 3: `GET /api/reports/purchase`

**Files:**
- Create: `src/app/api/reports/purchase/route.ts`

**Interfaces:**
- Consumes: `summarizePurchases` (Task 1), `parseProfitRange`, `wibDate`.
- Produces: `GET /api/reports/purchase?from&to&branchId` returning `{ from, to, branchId, summary, perSupplier, perItem, returns }`.

- [ ] **Step 1: Implement the route**

Mirror the branch/auth/date validation from `src/app/api/reports/cash/route.ts` (`authenticateRole(request, ['owner'])`, `x-tenant-id`, `x-branch-id`, `parseProfitRange`, UUID branch checks → 400/403/404). Then:

- Receipts: `prisma.goodsReceipt.findMany({ where: { tenantId, ...(branchIdParam ? { branchId: branchIdParam } : {}), receivedDate: { gte: fromDate, lte: toDate } }, include: { supplier: { select: { name: true } }, batches: { select: { productId: true, initialQty: true, unitCost: true, product: { select: { sku: true, name: true } } } } } })`.
- Credits: `prisma.supplierCredit.findMany({ where: { tenantId, ...(branchIdParam ? { branchId: branchIdParam } : {}), status: 'posted', creditDate: { gte: fromDate, lte: toDate } }, select: { id: true, documentNumber: true, supplierName: true, creditDate: true, totalCost: true } })`.
- Return `{ from: wibDate(fromDate.getTime()), to: wibDate(toDate.getTime()), branchId: branchIdParam, ...summarizePurchases(receipts, credits) }`.

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/reports/purchase/route.ts
git commit -m "add purchase report API"
```

---

### Task 4: `/laporan-pembelian` page + sidebar item

**Files:**
- Create: `src/app/(dashboard)/laporan-pembelian/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (import `ShoppingCart`; add nav item)

**Interfaces:**
- Consumes: `GET /api/reports/purchase` (Task 3), `buildPurchaseCsv` (Task 2), `defaultReportRange`/`applyDateChange`, `TablePagination`, `formatIDR`.
- Produces: owner-only page `/laporan-pembelian`; nav item `Laporan Pembelian` → `/laporan-pembelian`, group `'Laporan'`, roles `['owner']`.

- [ ] **Step 1: Create the page**

Client component modeled on `/laporan-kas`:

- `useRequireAuth(['owner'])`; `const sessionInfo = getSessionInfo(); if (sessionInfo?.role !== 'owner') return null;`.
- State: `initialRange`/`from`/`to`, `branchScope`, `data`, `isLoading`, `isError`, `tick`; client pagination states for supplier (10), item (10), returns (10) using `PageSize`.
- Fetch `apiFetch('/api/reports/purchase?...')` with `from`, `to`, and `branchId=all` when scope all; abort on cleanup; clear `data` on filter change and on error.
- Header actions: branch toggle, Dari/Sampai date inputs (`applyDateChange`), Ekspor CSV (disabled while loading/error/!data). CSV uses `buildPurchaseCsv({ from: data.from, to: data.to, summary: data.summary, perItem: data.perItem })` + Blob download `laporan-pembelian-${from}-${to}.csv`.
- KPI cards: Total pembelian (`totalHpp`), Jumlah faktur (`invoiceCount`), Total qty (`totalQty`), Retur pembelian (`totalReturns`, sub: `${returnCount} retur`).
- Tables (each with own page state + `TablePagination`, empty state):
  1. Pembelian per supplier — columns Supplier, Faktur, Qty, Total HPP.
  2. Pembelian per item — columns Produk (name + mono SKU), Qty, Total HPP.
  3. Retur pembelian — columns Tanggal (`creditDate` formatted id-ID with `timeZone: 'Asia/Jakarta'`), No. Dokumen, Supplier, Nilai (`totalCost`).
- Error banner with retry (increment `tick`).

- [ ] **Step 2: Add sidebar item**

`RetailShell.tsx`: import `ShoppingCart` from `lucide-react`; add
`{ label: 'Laporan Pembelian', href: '/laporan-pembelian', icon: <ShoppingCart className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] }`
in the Laporan group.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS (only pre-existing `gen-icons.js` warning).

- [ ] **Step 4: Commit**

```bash
git add "src/app/(dashboard)/laporan-pembelian/page.tsx" src/shared/layouts/RetailShell.tsx
git commit -m "add laporan pembelian page and sidebar item"
```

---

### Final verification

- [ ] `npm run test` — full suite plus new `purchaseSummary` / `purchaseCsv` tests pass.
- [ ] `npx prisma generate && npx next build --webpack` — clean build (skip `prisma migrate deploy`, no schema changes).
- [ ] Manual smoke: owner sees "Laporan Pembelian" in sidebar group LAPORAN; page loads KPIs + three tables + CSV; date/branch filters refetch.
