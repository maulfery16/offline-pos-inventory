# Laporan Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an owner-only master-data report page/API (`/laporan-master`, `/api/reports/master`) with Produk/Supplier/Pelanggan tabs, search, server pagination, summary counts, and CSV export.

**Architecture:** A pure `masterCsv.ts` helper builds per-type CSV (tested); `/api/reports/master` switches on `type`, validates owner role, filters `deletedAt: null`, returns tenant-wide counts + product stock summary + paginated rows; `/laporan-master` renders tabs, debounced search, KPIs, tables, and CSV export that loops all pages.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma, Tailwind CSS, Vitest (Node).

**Spec:** `docs/superpowers/specs/2026-12-27-laporan-master-design.md`

## Global Constraints

- Owner-only: API `authenticateRole(request, ['owner'])`; page `useRequireAuth(['owner'])`.
- Active rows only: `deletedAt: null` for products, suppliers, customers (and batches for stock).
- Product stock = sum `currentQty` / `currentQty * unitCost` over non-deleted batches across all branches of the tenant.
- CSV cells use `escapeCsvCell` (`src/shared/utils/csv.ts`). Keep Indonesian labels, DESIGN.md tokens, `tabular-nums` on money/numbers. No new dependencies, no schema changes.

## Review Focus

1. **Unknown/missing `type`** — API returns 400, not a crash; page only sends the three valid values.
2. **Search with `%`/`_` or quotes** — Prisma `contains` parameterizes the value; no SQL error; empty result returns empty rows with `totalPages: 1`.
3. **Deleted rows** — soft-deleted products/suppliers/customers and deleted batches excluded from lists, counts, and stock summary.
4. **Pagination page out of range** — page past the last page returns empty `data` (not a 500); client resets page to 1 on tab/search change.
5. **CSV full export** — loops all pages for active tab + `q` (not only current page) and neutralizes formulas; download filename uses resolved date.

---

### Task 1: `buildMasterCsv` helper

**Files:**
- Create: `src/features/reports/masterCsv.ts`
- Test: `src/features/reports/__tests__/masterCsv.test.ts`

**Interfaces:**
- Produces:
  - `MasterType = 'products' | 'suppliers' | 'customers'`
  - `MasterProductRow { sku: string; name: string; itemType: string; categoryName: string | null; brandName: string | null; unitName: string | null; basePrice: number; stockQty: number; stockValue: number }`
  - `MasterSupplierRow { code: string; name: string; phone: string | null; email: string | null }`
  - `MasterCustomerRow { code: string; name: string; phone: string | null; email: string | null; groupName: string; groupDiscount: number }`
  - `buildMasterCsv(type: MasterType, rows: Array<MasterProductRow | MasterSupplierRow | MasterCustomerRow>): string` — uses `(rows as ...[])` per branch; header row + data rows, `escapeCsvCell` on every cell.

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/masterCsv.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildMasterCsv } from '../masterCsv';

describe('buildMasterCsv', () => {
  it('builds product CSV with escaped names', () => {
    const csv = buildMasterCsv('products', [
      {
        sku: 'SKU-1',
        name: '=SUM(1,2)',
        itemType: 'INV',
        categoryName: 'Kategori, A',
        brandName: null,
        unitName: 'PCS',
        basePrice: 15000,
        stockQty: 4,
        stockValue: 60000,
      },
    ]);
    expect(csv.split('\n')[0]).toBe(
      'SKU,Nama,Jenis,Kategori,Merek,Satuan,Harga Jual,Stok,Nilai Stok',
    );
    expect(csv).toContain(`SKU-1,"'=SUM(1,2)",INV,"Kategori, A",,PCS,15000,4,60000`);
  });

  it('builds supplier and customer CSVs with their headers', () => {
    const suppliers = buildMasterCsv('suppliers', [
      { code: 'S1', name: 'Supplier', phone: '0812', email: null },
    ]);
    expect(suppliers.split('\n')[0]).toBe('Kode,Nama,Telepon,Email');
    expect(suppliers).toContain('S1,Supplier,0812,');

    const customers = buildMasterCsv('customers', [
      { code: 'C1', name: 'Pelanggan', phone: null, email: 'a@b.c', groupName: 'Grup A', groupDiscount: 5 },
    ]);
    expect(customers.split('\n')[0]).toBe('Kode,Nama,Grup,Diskon Grup (%),Telepon,Email');
    expect(customers).toContain('C1,Pelanggan,Grup A,5,,a@b.c');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/masterCsv.test.ts`
Expected: FAIL — cannot resolve `../masterCsv`.

- [ ] **Step 3: Implement `buildMasterCsv`**

Switch on `type`; each branch builds header + rows via `escapeCsvCell` (`null` → empty). Join lines with `\n`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/masterCsv.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/masterCsv.ts src/features/reports/__tests__/masterCsv.test.ts
git commit -m "add master report CSV helper with tests"
```

---

### Task 2: `GET /api/reports/master`

**Files:**
- Create: `src/app/api/reports/master/route.ts`

**Interfaces:**
- Consumes: `MasterType` from `src/features/reports/masterCsv.ts`.
- Produces: `GET /api/reports/master?type=products|suppliers|customers&q=&page=&limit=` returning `{ type, counts, summary, data, pagination }`.

- [ ] **Step 1: Implement the route**

- `authenticateRole(request, ['owner'])`; require `x-tenant-id` else 401.
- `type = searchParams.get('type')`; if not one of `products|suppliers|customers` → 400 `{ error: 'Tipe laporan tidak valid' }`.
- `q = (searchParams.get('q') ?? '').trim()`; `{ page, limit, skip } = parsePagination(searchParams, 10, 100)`.
- `counts` via `Promise.all([prisma.product.count, supplier.count, customer.count])` with `{ tenantId, deletedAt: null }`.
- `summary` via `prisma.$queryRaw` on `inventory_batches`: `SELECT COALESCE(SUM("currentQty"),0)::int AS "totalStock", COALESCE(SUM("currentQty" * "unitCost"),0) AS "totalStockValue" FROM inventory_batches WHERE "tenantId" = ${tenantId}::uuid AND "deletedAt" IS NULL`; convert value to `Number`.
- `products`: `prisma.product.findMany` where tenant, `deletedAt: null`, `q` → `OR: [{ sku: contains insensitive }, { name: contains insensitive }, { barcode: contains insensitive }]`; orderBy `name asc`; skip/take; select `id, sku, name, itemType, basePrice, categoryRef { name }, brandRef { name }, baseUnit { code }, inventoryBatches { where: { deletedAt: null }, select: { currentQty: true, unitCost: true } }`. Map row: `categoryName`, `brandName`, `unitName`, `basePrice: Number`, `stockQty` sum, `stockValue` sum rounded with `roundMoney`. `total` via `prisma.product.count` with same where.
- `suppliers`: where tenant, `deletedAt: null`, `q` on `code/name/phone/email`; select `id, code, name, phone, email`; orderBy `name asc`. `customers`: same + `customerGroup { select: { name, discount } }`; map `groupName`, `groupDiscount: Number`. `total` via `count` with same where.
- Return `{ type, counts: { products, suppliers, customers }, summary, data, pagination: buildPagination(page, limit, total) }`.

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/reports/master/route.ts
git commit -m "add master report API"
```

---

### Task 3: `/laporan-master` page + sidebar item

**Files:**
- Create: `src/app/(dashboard)/laporan-master/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (import `BookOpen`; add nav item)

**Interfaces:**
- Consumes: `GET /api/reports/master` (Task 2), `buildMasterCsv` (Task 1), `TablePagination`, `formatIDR`, `MasterProductRow`/`MasterSupplierRow`/`MasterCustomerRow`.
- Produces: owner-only page `/laporan-master`; nav item `Laporan Master` → `/laporan-master`, group `'Laporan'`, roles `['owner']`.

- [ ] **Step 1: Create the page**

Client component modeled on `/laporan-pembelian`:

- `useRequireAuth(['owner'])`; role guard; `type` state `'products' | 'suppliers' | 'customers'` (default `'products'`), `search`/`debouncedSearch` (350 ms), `page`, `pageSize`, `data`, `isLoading` (starts `true`), `isError`, `tick`.
- Reset `page` to 1 on `type` or `debouncedSearch` change; clear `data` on error.
- Fetch `apiFetch('/api/reports/master?type=&q=&page=&limit=')` with abort cleanup; deps `[type, debouncedSearch, page, pageSize, tick]`.
- Header: tab buttons (`Produk`, `Supplier`, `Pelanggan`) with `aria-pressed`, search input, Ekspor CSV button (disabled while loading/error/!data).
- KPI cards: Jumlah Produk, Jumlah Supplier, Jumlah Pelanggan, Nilai Stok (from `counts` + `summary.totalStockValue`); skeleton while first load.
- Tables (loading skeleton, empty row, `aria-busy` on section):
  - Produk: SKU (mono), Nama, Jenis, Kategori, Merek, Satuan, Harga Jual (right), Stok (right), Nilai Stok (right).
  - Supplier: Kode, Nama, Telepon, Email.
  - Pelanggan: Kode, Nama, Grup, Diskon Grup (%) right, Telepon, Email.
- `TablePagination` inside the table section.
- Error banner `role="alert"` + Coba lagi (increments `tick`).
- CSV export: async loop `pageNo = 1..totalPages` with `limit=100` using same `type`/`q`; collect rows; `buildMasterCsv(type, allRows)`; download `laporan-master-${type}-${wibDate(Date.now())}.csv` using Blob + `\uFEFF`.

- [ ] **Step 2: Add sidebar item**

`RetailShell.tsx`: import `BookOpen` from `lucide-react`; add
`{ label: 'Laporan Master', href: '/laporan-master', icon: <BookOpen className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] }`
in the Laporan group.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS (only pre-existing `gen-icons.js` warning).

- [ ] **Step 4: Commit**

```bash
git add "src/app/(dashboard)/laporan-master/page.tsx" src/shared/layouts/RetailShell.tsx
git commit -m "add laporan master page and sidebar item"
```

---

### Final verification

- [ ] `npm run test` — full suite plus new `masterCsv` tests pass.
- [ ] `npx prisma generate && npx next build --webpack` — clean build (skip `prisma migrate deploy`, no schema changes).
- [ ] Manual smoke: owner sees "Laporan Master" in sidebar group LAPORAN; tabs switch data; search filters; CSV downloads all matching rows.
