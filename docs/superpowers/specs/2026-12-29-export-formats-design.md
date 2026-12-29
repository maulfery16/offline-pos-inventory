# Multi-Format Report Export Design

**Status:** Implemented — 2026-12-29
**Date:** 2026-12-29
**iPos 4 reference:** Laporan / Export Document (Excel/PDF) and report printing; see `docs/ipos4-reference.md`.

## Intent

CSV-only export makes owners and accountants work too hard: Indonesian Excel often expects semicolon separators, CSV does not carry number formats, and there is no shareable/printable report besides profit and stock-count. Add Excel `.xlsx` as the primary download, keep CSV as the data-interchange option (now semicolon-separated), and add a print/PDF path for reports. Also add export to transaction history, the one report page that has none.

## Goals

- One shared `ExportDocument` model builds CSV, XLSX, and print HTML from the same rows.
- CSV uses `;` delimiter, UTF-8 BOM, and `escapeCsvCell` for every cell.
- Export UI is a single `Ekspor` dropdown: Excel (primary), CSV, Cetak/PDF.
- Every existing report/inventory export gets Excel + Cetak/PDF; CSV stays.
- Transaction history exports all filtered pages (date, search, branch scope), not only the visible page.

## Non-Goals

- No server-side export endpoints, no email scheduling, no PDF library.
- No new export on inbound history or operational document histories (stock overview and expiry are added by `2026-12-29-inventory-surface-exports-design.md`).
- No redesign of the specialized profit print sheet or stock-count count sheet.

## Constraints

- Use existing `xlsx` (SheetJS) package; move it from devDependencies to dependencies.
- No new dependency for PDF; use browser print (`window.print`) with a generated HTML sheet.
- Keep Indonesian UI copy; code names/comments in English.
- Tests live in `__tests__/` beside tested code; Vitest only.
- Existing URLs and report filters/sorts stay unchanged.

## Approach

`src/shared/export/document.ts` defines `ExportDocument { title, filename, sections }`. Each `ExportSection` may have `heading`, `headers`, and `rows`. Pure serializers produce CSV rows and printable HTML; a browser helper writes CSV/XLSX downloads and opens print windows. XLSX uses SheetJS `aoa_to_sheet` so numbers remain numeric and column widths stay readable.

A shared `ExportMenu` component replaces each standalone “Ekspor CSV” button. A shared `useExportDocument` hook handles busy state, popup opening before async fetches (so browsers do not block print), and toast errors.

Profit keeps its richer existing print sheet (`buildProfitSheetHtml`); stock-count keeps its “Cetak lembar” sheet. Both use the shared export document for CSV/XLSX and the menu for downloads.

## Review Focus

- Semicolon cells and formula injection: a product/branch name containing `;`, quotes, or `=...` must survive CSV round-trip as one cell and stay neutered.
- Excel numeric cells: quantities/prices must be numbers in `.xlsx`, not strings.
- Print escaping: `<> & " '` in titles/rows must not inject HTML into the print window.
- Popup blocked: print must show a toast and close any opened tab on failure, never leave a blank tab.
- Filter drift during export: transaction/sales/price exports must use the current filter snapshot and fetch every page.
- Empty data: exports still build header/summary; pages keep disabled/busy states correct.
