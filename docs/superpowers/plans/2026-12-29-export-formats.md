# Multi-Format Report Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add shared Excel (.xlsx), semicolon CSV, and Cetak/PDF export across all existing report exports, plus transaction history.

**Architecture:** Pure `ExportDocument` sections feed CSV/XLSX/print serializers. A client hook opens print windows before async fetches, and one `ExportMenu` dropdown drives every report page.

**Tech Stack:** Next.js client components, TypeScript, SheetJS `xlsx`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-export-formats-design.md`

## Global Constraints

- CSV delimiter is `;` with UTF-8 BOM; every cell passes through `escapeCsvCell`.
- No new library for PDF; browser print only. Use existing `xlsx` package moved to production dependencies.
- Indonesian UI copy; English identifiers/comments; tests in `__tests__/`.
- Existing URLs, filters, pagination, and print sheets for profit/stock-count stay intact.

## Review Focus

- Semicolon/quotes/formula cells survive CSV quoting and neutralization.
- XLSX numeric cells remain numbers.
- Print HTML escapes user text and handles blocked popups by showing toast and closing the window.
- Full filtered exports loop every API page with a stable filter snapshot.
- Empty data still produces summary/header exports and correct disabled states.

---

### Task 1: Shared export model and serializers

**Files:**
- Create: `src/shared/export/document.ts`
- Create: `src/shared/export/print.ts`
- Create: `src/shared/export/xlsx.ts`
- Modify: `src/shared/utils/csv.ts`
- Test: `src/shared/export/__tests__/document.test.ts`
- Test: `src/shared/utils/__tests__/csv.test.ts`

**Interfaces:**
- `ExportCell = string | number | null | undefined`
- `ExportSection { heading?: string; headers?: ExportCell[]; rows: ExportCell[][] }`
- `ExportDocument { title: string; filename: string; sections: ExportSection[] }`
- `spreadsheetRows(doc): ExportCell[][]` flattens sections with blank rows between sections.
- `serializeCsv(doc): string` returns `\uFEFF` + semicolon-separated rows.
- `buildPrintHtml(doc): string` escapes HTML and renders sections.
- `buildXlsxArrayBuffer(doc): ArrayBuffer` writes one worksheet with numeric cells and column widths.

- [x] Write failing tests for semicolon quoting in `escapeCsvCell`, CSV section flattening/BOM, print escaping, and XLSX round-trip numeric cells.
- [x] Run `npx vitest run src/shared/export/__tests__/document.test.ts src/shared/utils/__tests__/csv.test.ts`; expect failure because new modules do not exist.
- [x] Implement the shared model/serializers and update `escapeCsvCell` to quote semicolons too.
- [x] Run the same tests; expect pass.
- [x] Move `xlsx` to `dependencies` in `package.json` (lockfile updated via npm).
- [x] Commit.

### Task 2: Convert existing report builders to `ExportDocument`

**Files:**
- Modify: `src/features/reports/cashCsv.ts`, `purchaseCsv.ts`, `salesByItemCsv.ts`, `priceHistoryCsv.ts`, `masterCsv.ts`
- Modify: `src/features/inventory/report.ts`, `stockCountSheet.ts`
- Create: `src/features/reports/profitExport.ts`
- Create: `src/features/inventory/stockCardExport.ts`
- Tests: update existing CSV tests in `src/features/reports/__tests__/` and `src/features/inventory/__tests__/`; add tests for profit/stock-card builders.

**Interfaces:**
- Each module exports `build<Name>Export(...): ExportDocument`.
- Existing `build<Name>Csv(...)` wrappers remain for compatibility and call `serializeCsv` on the document.
- `buildStockCountExport(rows, meta?: { date?: string })`; `buildStockCardExport({ productName, sku, productSku, from, to, rows })`.

- [x] Update tests to expect `;` separators, semicolons in cells, and add profit/stock-card coverage.
- [x] Run the report/inventory export tests; expect failures.
- [x] Implement export documents and wrappers.
- [x] Run the report/inventory export tests; expect pass.
- [x] Commit.

### Task 3: Export UI, browser delivery, and pages

**Files:**
- Create: `src/shared/export/browser.ts`
- Create: `src/shared/export/useExportDocument.ts`
- Create: `src/shared/components/ExportMenu.tsx`
- Modify pages:
  - `src/app/(dashboard)/reports/cash/page.tsx`
  - `src/app/(dashboard)/reports/purchase/page.tsx`
  - `src/app/(dashboard)/reports/sales-by-item/page.tsx`
  - `src/app/(dashboard)/reports/price-history/page.tsx`
  - `src/app/(dashboard)/reports/master/page.tsx`
  - `src/app/(dashboard)/reports/profit/page.tsx`
  - `src/app/(dashboard)/inventory/report/page.tsx`
  - `src/app/(dashboard)/inventory/stock-card/page.tsx`
  - `src/app/(dashboard)/inventory/stock-count/page.tsx`
- Test: `src/shared/export/__tests__/print.test.ts` if print assertions live separately.

**Interfaces:**
- `ExportFormat = 'xlsx' | 'csv' | 'print'`
- `ExportMenu({ onExport, disabled?, busy?, showPrint? })` renders `Ekspor` dropdown with Excel, CSV, Cetak/PDF.
- `useExportDocument()` returns `{ exporting, run }`; `run(format, buildDoc)` opens print tab before awaiting, downloads CSV/XLSX, and toasts errors.
- `downloadCsvDocument(doc)`, `downloadXlsxDocument(doc)`, `writePrintDocument(win, doc)`.

- [x] Replace standalone CSV buttons with `ExportMenu`; keep existing data-fetch loops and filenames (extension chosen by serializer).
- [x] Profit keeps its custom print function in the menu; stock-count keeps its separate “Cetak lembar” button and hides generic print.
- [x] Run typecheck/lint later after Task 4.
- [x] Commit.

### Task 4: Transaction history export

**Files:**
- Create: `src/features/reports/transactionHistoryExport.ts`
- Create: `src/features/reports/transactionHistoryRows.ts`
- Modify: `src/app/(dashboard)/reports/transactions/page.tsx`
- Test: `src/features/reports/__tests__/transactionHistoryExport.test.ts`
- Test: `src/features/reports/__tests__/transactionHistoryRows.test.ts`

**Interfaces:**
- `fetchAllTransactionRows({ from, to, search, allBranches })` loops `GET /api/transactions` with `limit=200` until `totalPages`.
- `buildTransactionHistoryExport({ from, to, scopeLabel, rows })` includes meta rows, headers, and one row per transaction.

- [x] Write failing tests for pagination loop parameters and CSV/XLSX-ready document rows.
- [x] Run tests; expect failure.
- [x] Implement fetch helper, export builder, and add `ExportMenu` to the page header actions.
- [x] Run tests; expect pass.
- [x] Commit.

### Task 5: Verification and docs

- [x] Run `npm run test`, `npm run typecheck`, `npm run lint`.
- [x] Update spec/plan status and any active docs if behavior/commands changed.
- [x] Inspect git diff for unintended changes.
