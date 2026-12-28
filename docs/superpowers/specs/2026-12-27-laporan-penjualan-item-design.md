# Laporan Penjualan per Item — Design (Short)

Date: 2026-12-27
Branch: `feat/laporan-penjualan-item`

## Intent

Give the owner a dedicated iPos-style "Laporan Penjualan per Item" report:
per-product sales for a date range/branch with search, sorting, server
pagination, summary KPIs, and CSV export — read-only from existing
transactions and FEFO batches (no schema changes).

## Goals

1. New API `GET /api/reports/sales-by-item` aggregating per product.
2. New owner-only page `/laporan-penjualan-item` with filters, sort, server
   pagination, KPIs, table, and full CSV export.
3. Sidebar group "Laporan" gets a "Laporan Penjualan Item" item.

## Non-goals

- No changes to checkout/pricing/FEFO, no new tables or migrations.
- No sales-by-cashier/customer/region report, no chart, no date preset
  beyond Dari/Sampai inputs.
- No unit price average column; unit-level breakdown is out of scope.

## Constraints

- Owner-only: API `authenticateRole(request, ['owner'])`, page
  `useRequireAuth(['owner'])`.
- Date range WIB via `parseProfitRange`; branch scope same pattern as other
  reports (`branchId=all` or validated tenant branch).
- Exclude void transactions (`status <> 'void'`).
- Quantity is normalized to base units: `SUM(ti.quantity * ti.unitFactor)`.
- Revenue per item = `SUM(ti.quantity * ti.sellingPrice - ti.discountAmount)`.
- COGS = sum over `transaction_item_batches` (`qtyDeducted * costApplied`);
  gross profit = revenue − COGS; margin % = grossProfit / revenue × 100
  (0 when revenue = 0), rounded to 2 decimals.
- Reuse `parsePagination`/`buildPagination`, `escapeCsvCell`, `roundMoney`.
- Keep Indonesian labels, DESIGN.md tokens, `tabular-nums`. No new deps.

## Approaches

1. **Chosen** — dedicated `/laporan-penjualan-item` page + SQL-aggregated
   `/api/reports/sales-by-item` with server-side search/sort/pagination.
2. Rejected — add controls to the existing "Kontribusi laba per produk" table
   in `/laporan-laba`: mixes reports and cannot server-paginate.
3. Rejected — reuse `/api/reports/profit` client-side: heavy payload for many
   products and no server sort/pagination.

## Decisions

### API `GET /api/reports/sales-by-item`

Query: `from`, `to` (WIB), `branchId`, `q` (product name/sku, contains
insensitive), `sort` = `revenue|qty|profit` (default `revenue`),
`order` = `desc|asc` (default `desc`, invalid falls back), `page`, `limit`
(`parsePagination`, default 10, max 100).

Response:

```json
{
  "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "branchId": "uuid|null",
  "summary": {
    "productCount": 0, "totalQty": 0, "totalRevenue": 0,
    "totalCogs": 0, "totalGrossProfit": 0, "transactionCount": 0
  },
  "data": [
    { "productId": "uuid", "sku": "string", "productName": "string",
      "qty": 0, "transactionCount": 0, "revenue": 0, "cogs": 0,
      "grossProfit": 0, "marginPct": 0 }
  ],
  "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 1 }
}
```

SQL (Prisma `$queryRaw`): CTE `item_sales` groups non-void transactions in
tenant/branch/date range by `ti."productId"` with `qty`, `transaction_count`
(`COUNT(DISTINCT t.id)`), `revenue`, `cogs` (correlated subquery over
`transaction_item_batches`); join `products` for sku/name; apply `q` with
`ILIKE` on name/sku; sort by mapped column (`revenue`, `qty`,
`revenue - cogs` for `profit`) then product name/id tie-breaker; `LIMIT/OFFSET`.
Summary uses the same CTE (filtered by `q`? **no** — summary covers the whole
branch/date range, independent of `q`) plus distinct transaction count from
`transactions` non-void in range. Monetary values rounded with `roundMoney`.

### CSV helper

`src/features/reports/salesByItemCsv.ts`:
`buildSalesByItemCsv(from, to, summary, rows)` using `escapeCsvCell` and
`roundMoney`. Header:
`SKU,Produk,Qty,Transaksi,Penjualan,HPP,Laba Kotor,Margin (%)`; summary lines
first (Tanggal, Total qty, Total penjualan, Total HPP, Total laba kotor).
Unit-tested for escaping/formula neutralization and rounding.

### Page `/laporan-penjualan-item`

- Owner guard; header actions: branch toggle, Dari/Sampai date inputs
  (`applyDateChange`), search product (debounced 350 ms, reset page/data/
  loading in debounce callback), sort select (Penjualan tertinggi / Qty
  terbanyak / Laba tertinggi), Ekspor CSV.
- KPI cards: Qty terjual, Penjualan, HPP, Laba kotor, Item terjual
  (`productCount` sub: `transactionCount` transaksi).
- Table: SKU (mono), Produk, Qty, Transaksi, Penjualan, HPP, Laba Kotor,
  Margin %. Server pagination via `TablePagination` in section footer.
- Loading skeleton, empty state, error banner `role="alert"` + retry,
  `aria-busy`, sr-only status, table caption.
- CSV: full-range loop all pages (`limit=100`, same filters/sort), stale
  snapshot guard via `latestKeyRef`, `isExporting` guard, toast on error,
  filename `laporan-penjualan-item-${from}-${to}.csv`.

### Navigation

- `RetailShell.tsx`: add `Laporan Penjualan Item` (`/laporan-penjualan-item`,
  group `'Laporan'`, roles `['owner']`) with lucide `BarChart3` icon.

## What's left to the builder

- Exact JSX/Tailwind matches `/laporan-pembelian`.
- Integration test (opt-in DB) for branch isolation, void exclusion, search/
  sort/pagination, role guard.
