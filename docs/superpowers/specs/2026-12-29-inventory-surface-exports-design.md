# Inventory Surface Exports Design

**Status:** Implemented — 2026-12-29
**Date:** 2026-12-29
**iPos 4 reference:** Laporan / Export Document and stock/expiry reporting; extends `2026-12-29-export-formats-design.md`.

## Intent

Stock overview and the expiry dashboard are operational lists owners/admins need outside the screen: for stock checks, supplier returns, shelf checks, and archives. Add the shared `Ekspor` menu (Excel, semicolon CSV, Cetak/PDF) to both pages, exporting every page matching the active filters.

## Goals

- `/inventory` exports all rows matching the active `filter` and debounced `search`, not just the visible page.
- `/expiry` exports all expiry rows matching active `range` and `sort`, plus all blocked batches.
- Both reuse `ExportDocument`, `ExportMenu`, and `useExportDocument` from the existing export system.

## Non-Goals

- No inbound-history export in this change.
- No changes to stock/expiry APIs, queries, pagination limits, or screen table controls.
- No server-side export endpoints or new dependencies.

## Approach

- `stockOverviewRows.ts` loops `/api/inventory/stock-list` with `limit=100`, `filter`, and optional `search`.
- `stockOverviewExport.ts` builds meta (`Filter`, `Pencarian`, `Jumlah SKU`) plus columns `SKU, Produk, Kategori, Rak, Tersedia, Reorder, Status, Sisa Hari Kedaluwarsa`.
- `expiryRows.ts` loops `/api/inventory/expiry` with `limit=100`, active `range`/`sort`, and collects all blocked-batch pages (`blockedLimit=100`).
- `expiryExport.ts` builds meta (`Cabang`, `Rentang`, `Urutan`, `Jumlah batch`) plus batch rows and an optional `Diblokir dari kasir` section. Status labels follow the page: `Diblokir`, `Kritis`, `Hari terakhir`, `Prioritas`, `Perhatian`, `Normal`.
- Export filenames include the active filter/range and WIB date for snapshots.

## Review Focus

- Export must include rows beyond the visible page and use the same filter/search/range/sort as the screen.
- CSV cells with semicolons/formulas stay escaped; numbers stay numeric in XLSX.
- Blocked batches beyond the first blocked page must appear in the export.
- Empty lists still export headers/meta; buttons stay disabled while loading/error.
- Expiry day/status must not drift around day boundaries or invalid dates.
