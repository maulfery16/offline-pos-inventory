# Laporan Kas — Design (Short)

Date: 2026-12-27
Branch: `feat/laporan-kas`

## Intent

Give the owner a cash-drawer report (iPos 4 "Laporan Kas Masuk/Keluar") over a
branch and date range, and split the report routes by context so `/laporan` does
not keep growing into one giant page.

## Goals

1. New page `/laporan-kas` (owner-only) showing cash-drawer mutations from
   `CashDrawerEntry` plus a summary tied to sales and shift closes.
2. New API `GET /api/reports/cash` backing the page.
3. Rename the existing profit report route `/laporan` → `/laporan-laba`;
   `/laporan` stays as a redirect to `/laporan-laba`.
4. Sidebar: add "Laporan Kas" (`/laporan-kas`) and a new group label
   "Laporan" replacing "Analitik" (also applies to "Riwayat Transaksi").

## Non-goals

- No `transfer` cash type, no editing/deleting cash entries, no new entry types.
- No accounting journal, no cash/bank accounts, no hutang-piutang.
- No changes to `/kasir` cash-entry flow or shift close/open endpoints.

## Constraints

- Reuse `parseProfitRange` for API range validation, and
  `defaultReportRange` / `applyDateChange` (`src/features/reports/reportRange.ts`)
  for page date inputs.
- Branch scoping follows other report routes: owner may pass `branchId=all`;
  any other branch id must belong to the tenant and is validated.
- Soft-delete rule n/a (entries have no `deletedAt`). Read-only report.
- Keep Indonesian UI labels and DESIGN.md tokens.

## Approaches

1. **Chosen** — top-level sibling pages `/laporan-laba` (moved) and
   `/laporan-kas` (new), new `/api/reports/cash`, sidebar group "Laporan".
2. Rejected — `/laporan/kas` sub-route: mixes cash report under the profit
   report path the user wants separated.
3. Rejected — tab inside the existing `/laporan` page: page is already ~700
   lines and stays the profit report.

## Decisions

### API `GET /api/reports/cash`

Query: `from`, `to` (YYYY-MM-DD, WIB via `parseProfitRange`), `branchId`
(`all` or tenant branch, owner only), `page`, `limit` (default 10, max 100 via
`parsePagination`).

Response:

```json
{
  "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "branchId": "uuid|null",
  "summary": {
    "openingCash": 0, "cashIn": 0, "cashOut": 0,
    "cashSales": 0, "totalRevenue": 0, "transactionCount": 0,
    "paymentBreakdown": { "tunai": 0, "qris": 0, "kartu": 0 },
    "shiftCount": 0, "expectedCash": 0, "physicalCash": 0, "variance": 0
  },
  "rows": [
    { "id": "uuid", "createdAt": "ISO", "type": "opening|in|out",
      "amount": 0, "note": "string|null", "userName": "string|null",
      "branchName": "string" }
  ],
  "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 1 }
}
```

- `rows`: `CashDrawerEntry` where tenant, branch scope, `createdAt` within the
  WIB `from..to` range, ordered `createdAt desc`, paginated.
- `summary.openingCash/cashIn/cashOut`: sums of entries by `type` across the
  whole range (not just the page).
- `summary.cashSales/totalRevenue/transactionCount/paymentBreakdown`: from
  non-void `Transaction` rows in range, same bucketing as `summarizeShift`
  (`tunai`/`qris`/`kartu`).
- `summary.shiftCount/expectedCash/physicalCash/variance`: sums over
  `ShiftReport` closed in range.

### Page `/laporan-kas`

- Owner guard, mirroring the moved `/laporan-laba` page.
- Header actions: branch scope toggle (Cabang ini / Semua cabang), Dari/Sampai
  date inputs (with clamp helper), Ekspor CSV button.
- KPI cards: Kas awal, Penjualan tunai, Kas masuk, Kas keluar, Selisih shift.
- Mutation table: Tanggal, Tipe (badge Kas awal / Kas masuk / Kas keluar),
  Keterangan, Petugas, Cabang (shown when scope = all), Jumlah (+/−, tabular
  nums). Paginated with `TablePagination`.
- CSV export: header summary + rows (same client-side blob pattern as
  `/laporan-laba`).

### Navigation & route rename

- Move `src/app/(dashboard)/laporan/page.tsx` → `laporan-laba/page.tsx`.
- `src/app/(dashboard)/laporan/page.tsx` becomes `redirect('/laporan-laba')`.
- Update `/laporan` references in `src/app/masuk/page.tsx` and
  `src/core/auth/useRequireAuth.ts` to `/laporan-laba`.
- `RetailShell.tsx`: `Laporan Laba` → `/laporan-laba`, new `Laporan Kas` →
  `/laporan-kas`, group `'Analitik'` → `'Laporan'` on both (plus Riwayat
  Transaksi).

### Pure helper

- `src/features/reports/cashSummary.ts` with `summarizeCashEntries(entries)`
  (type totals + row type) and `summarizeCashDrawer(entries, transactions,
  shifts)` used by the API; unit-tested in
  `src/features/reports/__tests__/cashSummary.test.ts`.

## What's left to the builder

- Exact JSX/Tailwind matches the existing report page patterns.
- No new dependencies.
