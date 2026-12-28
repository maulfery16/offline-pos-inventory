# Laporan Master — Design (Short)

Date: 2026-12-27
Branch: `feat/laporan-master`

## Intent

Add an iPos-style master-data report (Laporan Master: item barang, supplier,
pelanggan) as a single owner-only page with three tabs, search, server
pagination, summary counts, and CSV export — built from existing master
tables.

## Goals

1. New owner-only page `/laporan-master` with tabs Produk / Supplier /
   Pelanggan, search, pagination, KPI cards, and CSV export per tab.
2. New API `GET /api/reports/master` backing the page.
3. Sidebar group "Laporan" gets a "Laporan Master" item.

## Non-goals

- No edits/CRUD from the report (read-only; master pages own editing).
- No branch filter (master data is tenant-wide); product stock columns sum
  active batches across all branches of the tenant.
- No date range (master data is current state).
- No changes to existing master APIs or schema.

## Constraints

- Owner-only: API `authenticateRole(request, ['owner'])`; page
  `useRequireAuth(['owner'])`.
- Active rows only: `deletedAt: null` for products, suppliers, customers.
- Keep Indonesian labels, DESIGN.md tokens, `tabular-nums` on money/numbers.
- CSV cells use `escapeCsvCell` (`src/shared/utils/csv.ts`). No new deps.

## Approaches

1. **Chosen** — `/laporan-master` page with 3 tabs + `/api/reports/master`
   (one endpoint switching on `type`), server pagination, CSV loop fetching
   all matching pages.
2. Rejected — three separate report pages: duplicate chrome for similar tables.
3. Rejected — client-side aggregation of existing master list APIs: those
   endpoints lack stock columns and cross-type counts.

## Decisions

### API `GET /api/reports/master`

Query: `type=products|suppliers|customers` (required, else 400), `q` (search,
optional), `page`, `limit` (via `parsePagination`, default 10, max 100).

Response:

```json
{
  "type": "products",
  "counts": { "products": 0, "suppliers": 0, "customers": 0 },
  "summary": { "totalStock": 0, "totalStockValue": 0 },
  "data": [],
  "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 1 }
}
```

- `counts`: active (`deletedAt: null`) counts for the tenant across all three
  models, independent of `q`.
- `summary`: tenant-wide active-batch stock (`SUM(currentQty)`,
  `SUM(currentQty * unitCost)`, batches with `deletedAt: null`) — computed on
  every response (cheap) so the KPI cards stay filled.
- `products` rows (ordered `name asc`): `id, sku, name, itemType, categoryName,
  brandName, unitName, basePrice, stockQty, stockValue`; `q` filters `sku`,
  `name`, or `barcode` (contains, insensitive). Stock per row sums its
  non-deleted batches across branches.
- `suppliers` rows (ordered `name asc`): `id, code, name, phone, email`; `q`
  filters `code`, `name`, `phone`, or `email`.
- `customers` rows (ordered `name asc`): `id, code, name, phone, email,
  groupName, groupDiscount`; `q` filters `code`, `name`, `phone`, or `email`.

### Page `/laporan-master`

- Owner guard; tab state `'products' | 'suppliers' | 'customers'` (default
  products); debounced search (350 ms); server pagination (`page`, `pageSize`).
- Reset page to 1 when tab or search changes; abort in-flight fetch on cleanup;
  clear data on error so stale rows never export.
- KPI cards: Jumlah Produk, Jumlah Supplier, Jumlah Pelanggan, Nilai Stok
  (`totalStockValue`).
- Tab tables:
  - Produk: SKU, Nama, Jenis, Kategori, Merek, Satuan, Harga Jual, Stok,
    Nilai Stok.
  - Supplier: Kode, Nama, Telepon, Email.
  - Pelanggan: Kode, Nama, Grup, Diskon Grup (%), Telepon, Email.
- CSV export: fetches all pages for the active tab + `q` (`limit=100` loop),
  builds CSV via tested pure helper `src/features/reports/masterCsv.ts`
  (`buildMasterCsv(type, rows)`), downloads
  `laporan-master-<type>-<YYYY-MM-DD>.csv`.
- Error banner with `role="alert"` + retry; `aria-busy` on content while
  loading; loading skeleton.

### Navigation

- `RetailShell.tsx`: add `Laporan Master` (`/laporan-master`, group `'Laporan'`,
  roles `['owner']`) with a lucide icon (e.g. `BookOpen` / `ClipboardList`).

## What's left to the builder

- Exact JSX/Tailwind matches `/laporan-pembelian`.
- No new dependencies.
