# Laporan Pembelian — Design (Short)

Date: 2026-12-27
Branch: `feat/laporan-pembelian`

## Intent

Give the owner an iPos-style purchase report (Laporan Pembelian: pembelian per
supplier, pembelian per item, retur pembelian) over a branch and date range,
built from existing goods receipts, batches, and supplier credits.

## Goals

1. New owner-only page `/laporan-pembelian` with KPI summary, per-supplier
   table, per-item table, returns table, date/branch filters, and CSV export.
2. New API `GET /api/reports/purchase` backing the page.
3. Sidebar group "Laporan" gets a "Laporan Pembelian" item.

## Non-goals

- No purchase orders (PO) / DP, no AP/hutang, no editing documents.
- No changes to inbound flow, batches, or supplier credits.
- No supplier filter (date + branch scope only).

## Constraints

- Reuse `parseProfitRange` (API), `defaultReportRange` / `applyDateChange`
  (page), and the branch-scope validation pattern from the profit/cash routes.
- Owner-only: API `authenticateRole(request, ['owner'])`, page
  `useRequireAuth(['owner'])`.
- Keep Indonesian UI labels and DESIGN.md tokens; `tabular-nums` on money.
- Read-only. No schema changes.

## Approaches

1. **Chosen** — new sibling page `/laporan-pembelian` + `/api/reports/purchase`,
   aggregates computed in a pure helper from receipts (with batches/supplier)
   and posted supplier credits.
2. Rejected — tab inside `/laporan-laba`: mixes purchase data into the profit
   report page.
3. Rejected — reuse `/api/inbound/receipts` and aggregate client-side: that
   endpoint is paginated and has no date-range or returns data.

## Decisions

### API `GET /api/reports/purchase`

Query: `from`, `to` (WIB via `parseProfitRange`), `branchId` (`all` or validated
tenant branch, owner only).

Data:
- `GoodsReceipt` where tenant, branch scope, `receivedDate` in range, including
  `supplier { name }` and `batches { productId, initialQty, bonusQty, unitCost,
  product { sku, name } }`.
- `SupplierCredit` where tenant, branch scope, `status: 'posted'`, `creditDate`
  in range.

Response:

```json
{
  "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "branchId": "uuid|null",
  "summary": {
    "invoiceCount": 0, "totalQty": 0, "totalHpp": 0,
    "returnCount": 0, "totalReturns": 0
  },
  "perSupplier": [
    { "supplierId": "uuid", "supplierName": "string",
      "invoiceCount": 0, "totalQty": 0, "totalHpp": 0 }
  ],
  "perItem": [
    { "productId": "uuid", "sku": "string", "productName": "string",
      "qty": 0, "totalHpp": 0 }
  ],
  "returns": [
    { "id": "uuid", "documentNumber": "string", "supplierName": "string",
      "creditDate": "ISO", "totalCost": 0 }
  ]
}
```

Semantics:
- Line value = `initialQty * unitCost` (same as inbound `totalHpp`). `totalQty`
  sums `initialQty` (not bonus).
- `perSupplier` grouped by `supplierId`, sorted `totalHpp` desc.
- `perItem` grouped by `productId`, sorted `totalHpp` desc.
- `returns` sorted `creditDate` desc.
- Pure helper `src/features/reports/purchaseSummary.ts` with
  `summarizePurchases(receipts, credits)` returning the summary + tables,
  unit-tested.

### Page `/laporan-pembelian`

- Header actions: branch scope toggle (Cabang ini / Semua cabang), Dari/Sampai
  date inputs (`applyDateChange`), Ekspor CSV.
- KPI cards: Total pembelian (HPP), Jumlah faktur, Total qty, Retur pembelian
  (totalReturns, sub: returnCount retur).
- Three tables (client-side pagination like the profit page):
  1. Pembelian per supplier: Supplier, Faktur, Qty, Total HPP.
  2. Pembelian per item: Produk (nama + SKU), Qty, Total HPP.
  3. Retur pembelian: Tanggal, No. Dokumen, Supplier, Nilai.
- Empty states for each table; error banner + retry.
- CSV export: summary lines + per-item rows (`SKU,Nama Item,Qty,Total HPP`) via
  a tested pure helper `purchaseCsv.ts` using `escapeCsvCell`.

### Navigation

- `RetailShell.tsx`: add `Laporan Pembelian` (`/laporan-pembelian`, group
  `'Laporan'`, roles `['owner']`) with a lucide icon (e.g. `ShoppingCart`).

## What's left to the builder

- Exact JSX/Tailwind matches existing `/laporan-kas` patterns.
- No new dependencies.
