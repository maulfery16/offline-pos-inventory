# Inventory Surface Exports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add full-filter, multi-format exports to stock overview and expiry pages.

**Architecture:** Two page-specific fetch helpers loop every API page, two pure builders return `ExportDocument`, and both pages mount the shared `ExportMenu`/`useExportDocument`.

**Tech Stack:** Next.js client pages, TypeScript, existing shared export modules, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-inventory-surface-exports-design.md`

## Global Constraints

- CSV delimiter is `;` with UTF-8 BOM; every cell passes through `escapeCsvCell`.
- No new dependency; reuse `ExportDocument`, `ExportMenu`, XLSX/print helpers.
- Indonesian UI copy; English identifiers/comments; tests live in `__tests__/`.

## Review Focus

- Export row set uses the same filter/search/range/sort as the page and loops all pages.
- Blocked batches beyond blocked page 1 are included.
- Semicolon/formula escaping and numeric cells hold for both new builders.
- Empty data still exports headers/meta; loading/error states disable the menu.
- Expiry status/day calculations stay consistent with page wording.

---

### Task 1: Stock overview export

**Files:**
- Create: `src/features/inventory/stockOverviewRows.ts`
- Create: `src/features/inventory/stockOverviewExport.ts`
- Test: `src/features/inventory/__tests__/stockOverviewRows.test.ts`
- Test: `src/features/inventory/__tests__/stockOverviewExport.test.ts`

**Interfaces:**
- `StockOverviewFilter = 'all' | 'low' | 'expiry'`
- `StockOverviewRow { id?: string; sku; name; categoryName; rack; available; reorderPoint; expiringDays }`
- `fetchAllStockOverviewRows({ filter, search }): Promise<StockOverviewRow[]>`
- `buildStockOverviewExport({ filter, search, rows, date? }): ExportDocument`

- [x] Write failing tests for pagination params, empty search omission, status labels, semicolon escaping, and filename.
- [x] Run tests; expect missing-module failures.
- [x] Implement the fetch helper and export builder.
- [x] Run tests; expect pass.

### Task 2: Expiry export

**Files:**
- Create: `src/features/inventory/expiryRows.ts`
- Create: `src/features/inventory/expiryExport.ts`
- Test: `src/features/inventory/__tests__/expiryRows.test.ts`
- Test: `src/features/inventory/__tests__/expiryExport.test.ts`

**Interfaces:**
- `ExpiryRange = '7' | '14' | '30' | 'all'`; `ExpirySort = 'fefo' | 'latest' | 'value'`
- `ExpiryExportRow { id; productId; productName; sku; batchNumber; expiryDate; currentQty; unitCost; isBlocked }`
- `ExpiryBlockedRow { id; productName; batchNumber; currentQty }`
- `fetchAllExpiryExportData({ range, sort }): Promise<{ rows; blocked }>`
- `buildExpiryExport({ branchName, range, sort, rows, blocked, today? }): ExportDocument`

- [x] Write failing tests for main pagination, blocked pagination, params, status thresholds, blocked section, and escaping.
- [x] Run tests; expect missing-module failures.
- [x] Implement the fetch helper and export builder.
- [x] Run tests; expect pass.

### Task 3: Page integration and verification

**Files:**
- Modify: `src/app/(dashboard)/inventory/page.tsx`
- Modify: `src/app/(dashboard)/expiry/page.tsx`
- Test: `e2e/__tests__/exports.spec.ts`

**Interfaces:**
- Both pages use `useExportDocument()` and render `ExportMenu` with the page's active filters.

- [x] Wire `ExportMenu` into stock overview and expiry, disabling while loading/error.
- [x] Add Playwright coverage that downloads CSV/XLSX and captures print HTML from both pages.
- [x] Run `npm run test`, `npm run typecheck`, `npm run lint`, `npx next build --webpack`, and `npm run test:e2e`.
- [x] Update spec/plan status and commit.
