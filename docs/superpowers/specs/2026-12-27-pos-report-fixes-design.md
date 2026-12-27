# POS Report Fixes — Design (Short)

Date: 2026-12-27
Branch: `feat/pos-parity-point-a`

## Intent

Finish two half-done pieces of the `/laporan` (profit report) page so it reaches
iPos 4 parity with zero backend work. Both gaps are "the data exists but the
UI does not use it."

## Goals

1. Show **sales per customer**. `GET /api/reports/profit` already computes and
   returns `customerBreakdown` (sorted by revenue, walk-in named "Umum"); the
   page never renders it.
2. Let the owner pick an **arbitrary date range**. Today the page only offers
   today / 7 / 30 day presets, even though the API already accepts `from`/`to`.

## Non-goals

- No new report types (purchase, cash, hutang-piutang, full P&L, neraca).
- No multi-discount, retur jual, rakitan, barcode printing, product images,
  full laba-rugi. These are larger features, deferred to their own specs.
- No backend changes.

## Constraints

- `GET /api/reports/profit` already accepts `from`/`to` as `YYYY-MM-DD` and
  validates them via `parseProfitRange` (tested in
  `src/features/reports/__tests__/profitRange.test.ts`). Reuse it; do not touch
  the API or the profit route.
- Keep the existing page structure, design-system tokens (`DESIGN.md`), and
  Indonesian UI labels.

## Approaches

1. **Chosen — pure UI in `src/app/(dashboard)/laporan/page.tsx`**: render the
   already-returned `customerBreakdown`, and replace the period presets with two
   date inputs defaulting to the last 7 days.
2. Rejected — add a new report endpoint: unnecessary, the data is already in the
   response.
3. Rejected — keep presets and add a separate "custom range" toggle: more code
   than simply replacing the presets.

## Decisions

- **Customer breakdown**: render top 5 rows inside the existing "Ringkasan
  periode" card, using the same visual pattern as the "Penjualan per kasir"
  block. Walk-in customers display as "Umum" (the API already names them so).
- **Date range**: two `<input type="date">` fields in the header action row.
  Defaults: `from` = today − 6 days, `to` = today (WIB), matching the current
  'week' default. Use the existing `wibDate()` helper in the file. Guard: if
  `from > to`, clamp the other field so the range always stays valid.
- Remove the now-unused `Period` type, `getPeriodRange`, and `periodLabel`.

## What's left to the builder

- Exact JSX and Tailwind classes follow the existing blocks; no new dependencies.
- Backend validation is already covered by `parseProfitRange` tests; the
  frontend clamp is trivial and needs no dedicated test.
