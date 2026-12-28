# Laporan Kas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a cash-drawer report page/API (`/laporan-kas`, `/api/reports/cash`), rename the profit report route to `/laporan-laba`, and put both under a renamed "Laporan" sidebar group.

**Architecture:** Pure summary helper `cashSummary.ts` builds the KPI numbers from cash-drawer entries, transactions, and shift reports; a new read-only route `/api/reports/cash` queries Prisma with the same branch-scope/date validation as the profit route; a new client page renders KPIs, a paginated mutation table, and CSV export. The existing profit page is moved, not modified.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma, Tailwind CSS, Vitest (Node).

**Spec:** `docs/superpowers/specs/2026-12-27-laporan-kas-design.md`

## Global Constraints

- Reuse `parseProfitRange` (`src/features/reports/profitRange.ts`) for API date validation and `defaultReportRange` / `applyDateChange` (`src/features/reports/reportRange.ts`) for page date inputs.
- Owner-only: API `authenticateRole(request, ['owner'])`; page `useRequireAuth(['owner'])`.
- Branch scope: `branchId=all` allowed for owner → no branch filter; any other branch id must be a UUID of a non-deleted branch in the tenant (404 if not) — copy the profit route logic.
- Keep Indonesian UI labels and DESIGN.md tokens (`border-[#e2e6ec]`, text `#5a6675`, teal `#0f6d5f`, `tabular-nums` on money).
- No new dependencies. No `/laporan` route or redirect remains after the rename.

## Review Focus

1. **Empty/invalid date range** — API returns 400 (`parseProfitRange` null); page inputs never submit empty (uses `applyDateChange`).
2. **Range with zero data** — API returns zeroed summary, empty rows, and `totalPages: 1`; page shows an empty state, not a crash; CSV still exports headers.
3. **Non-owner / cross-branch access** — non-owner gets 403 at API; owner requesting an unknown or other-tenant branch id gets 404/400.
4. **`branchId=all` row labels** — every row must show a resolved branch name; entries from multiple branches in one page must not collide.
5. **Old `/laporan` path** — removed with no redirect; owner post-login and unauthorized-owner redirects must land on `/laporan-laba`, not `/laporan` (404).

---

### Task 1: `summarizeCashDrawer` helper

**Files:**
- Create: `src/features/reports/cashSummary.ts`
- Test: `src/features/reports/__tests__/cashSummary.test.ts`

**Interfaces:**
- Consumes: `summarizeShift` from `src/features/reports/shiftSummary.ts`.
- Produces:
  - `CashEntryLike { type: string; amount: unknown }`
  - `CashTransactionLike { paymentMethod: string; totalAmount: unknown }`
  - `CashShiftLike { expectedCash: unknown; physicalCash: unknown; variance: unknown }`
  - `CashSummary` (spec JSON shape: `openingCash`, `cashIn`, `cashOut`, `cashSales`, `totalRevenue`, `transactionCount`, `paymentBreakdown`, `shiftCount`, `expectedCash`, `physicalCash`, `variance`)
  - `summarizeCashDrawer(entries: CashEntryLike[], transactions: CashTransactionLike[], shifts: CashShiftLike[]): CashSummary`

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/cashSummary.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { summarizeCashDrawer } from '../cashSummary';

describe('summarizeCashDrawer', () => {
  it('separates opening/in/out and payment buckets; sums shift variance', () => {
    const summary = summarizeCashDrawer(
      [
        { type: 'opening', amount: '100000' },
        { type: 'in', amount: 50000 },
        { type: 'out', amount: '20000' },
        { type: 'unknown', amount: 999 },
      ],
      [
        { paymentMethod: 'Tunai', totalAmount: 80000 },
        { paymentMethod: 'qris', totalAmount: '30000' },
        { paymentMethod: 'kartu', totalAmount: 10000 },
      ],
      [
        { expectedCash: '130000', physicalCash: 125000, variance: '-5000' },
        { expectedCash: 50000, physicalCash: 50000, variance: 0 },
      ],
    );
    expect(summary).toEqual({
      openingCash: 100000,
      cashIn: 50000,
      cashOut: 20000,
      cashSales: 80000,
      totalRevenue: 120000,
      transactionCount: 3,
      paymentBreakdown: { tunai: 80000, qris: 30000, kartu: 10000 },
      shiftCount: 2,
      expectedCash: 180000,
      physicalCash: 175000,
      variance: -5000,
    });
  });

  it('returns zeros for empty inputs', () => {
    expect(summarizeCashDrawer([], [], [])).toEqual({
      openingCash: 0,
      cashIn: 0,
      cashOut: 0,
      cashSales: 0,
      totalRevenue: 0,
      transactionCount: 0,
      paymentBreakdown: { tunai: 0, qris: 0, kartu: 0 },
      shiftCount: 0,
      expectedCash: 0,
      physicalCash: 0,
      variance: 0,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/cashSummary.test.ts`
Expected: FAIL — cannot resolve `../cashSummary`.

- [ ] **Step 3: Implement `src/features/reports/cashSummary.ts`**

Use `summarizeShift(transactions)` for `totalRevenue`, `transactionCount`, and `paymentBreakdown` (map to `{ tunai, qris, kartu }`); loop entries to sum `opening`/`in`/`out`; loop shifts to sum `expectedCash`/`physicalCash`/`variance` and count. Coerce every numeric with `Number(x) || 0`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/cashSummary.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/cashSummary.ts src/features/reports/__tests__/cashSummary.test.ts
git commit -m "add cash drawer summary helper with tests"
```

---

### Task 2: `GET /api/reports/cash`

**Files:**
- Create: `src/app/api/reports/cash/route.ts`

**Interfaces:**
- Consumes: `summarizeCashDrawer` (Task 1), `parseProfitRange`, `parsePagination`/`buildPagination`.
- Produces: `GET /api/reports/cash?from&to&branchId&page&limit` returning the spec JSON.

- [ ] **Step 1: Implement the route**

Mirror `src/app/api/reports/profit/route.ts` header/auth/branch validation (`authenticateRole(request, ['owner'])`, `x-tenant-id`, `x-branch-id`, `parseProfitRange`, `UUID_RE` branch checks → 400/403/404). Then:

- `const { page, limit, skip } = parsePagination(request.nextUrl.searchParams, 10, 100);`
- `const rangeWhere = { tenantId, ...(branchIdParam ? { branchId: branchIdParam } : {}), createdAt: { gte: fromDate, lte: toDate } };`
- Fetch in parallel: all entries (`type`, `amount`) for summary; `rows` = `prisma.cashDrawerEntry.findMany({ where: rangeWhere, orderBy: { createdAt: 'desc' }, skip, take: limit, select: { id, createdAt, type, amount, note, userName, branchId } })`; `total` = `prisma.cashDrawerEntry.count({ where: rangeWhere })`; non-void transactions in range (`paymentMethod`, `totalAmount`); shift reports in range (`expectedCash`, `physicalCash`, `variance`).
- Resolve distinct `branchId`s from rows via `prisma.branch.findMany({ where: { id: { in }, tenantId }, select: { id, name } })`; map name (fallback `branchId`).
- `summary = summarizeCashDrawer(entries, transactions, shifts)`.
- Return `{ from: fromDate.toISOString(), to: toDate.toISOString(), branchId: branchIdParam, summary, rows: rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString(), amount: Number(r.amount), branchName })), pagination: buildPagination(page, limit, total) }`.

- [ ] **Step 2: Verify**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/reports/cash/route.ts
git commit -m "add cash drawer report API"
```

---

### Task 3: Rename `/laporan` → `/laporan-laba`, sidebar group "Laporan"

**Files:**
- Move: `src/app/(dashboard)/laporan/page.tsx` → `src/app/(dashboard)/laporan-laba/page.tsx`
- Delete: `src/app/(dashboard)/laporan/` directory (no redirect page)
- Modify: `src/shared/layouts/RetailShell.tsx`, `src/app/masuk/page.tsx`, `src/core/auth/useRequireAuth.ts`

**Interfaces:**
- Produces: route `/laporan-laba`; nav item `Laporan Laba` → `/laporan-laba`; group label `Laporan` for both `Laporan Laba` and `Riwayat Transaksi`.

- [ ] **Step 1: Move the page directory**

`git mv "src/app/(dashboard)/laporan" "src/app/(dashboard)/laporan-laba"` (then the page file lives at `src/app/(dashboard)/laporan-laba/page.tsx`).

- [ ] **Step 2: Update nav and links**

- `RetailShell.tsx`: line `Laporan Laba` href `'/laporan-laba'`, group `'Laporan'`; `Riwayat Transaksi` group `'Laporan'`.
- `src/app/masuk/page.tsx`: owner redirect `'/laporan'` → `'/laporan-laba'`.
- `src/core/auth/useRequireAuth.ts`: owner redirect `'/laporan'` → `'/laporan-laba'`.

- [ ] **Step 3: Verify no stale references**

Run: `grep -rn "'/laporan'\"" src || true` and `npm run typecheck`
Expected: no `'/laporan'` route references left; typecheck PASS.

- [ ] **Step 4: Commit**

```bash
git add -A "src/app/(dashboard)/laporan" "src/app/(dashboard)/laporan-laba" src/shared/layouts/RetailShell.tsx src/app/masuk/page.tsx src/core/auth/useRequireAuth.ts
git commit -m "rename profit report route to /laporan-laba and group Laporan"
```

---

### Task 4: `/laporan-kas` page + sidebar item

**Files:**
- Create: `src/app/(dashboard)/laporan-kas/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (import `Banknote` from lucide-react; add nav item)

**Interfaces:**
- Consumes: `GET /api/reports/cash` (Task 2), `defaultReportRange`/`applyDateChange`, `TablePagination`, `formatIDR`.
- Produces: owner-only page at `/laporan-kas`; nav item `Laporan Kas` → `/laporan-kas`, group `'Laporan'`, roles `['owner']`.

- [ ] **Step 1: Create the page**

Client component modeled on the profit page:

- `useRequireAuth(['owner'])`; `const sessionInfo = getSessionInfo();` guard `if (sessionInfo?.role !== 'owner') return null;`.
- State: `initialRange`/`from`/`to` via `defaultReportRange()`, `branchScope` (`'current' | 'all'`), `page`, `pageSize` (`PageSize`), data (`CashReport`), loading, error. Reset `page` to 1 when `from`/`to`/`branchScope` changes.
- Fetch `apiFetch('/api/reports/cash?...')` with `from`, `to`, `page`, `limit`, and `branchId=all` when owner scope all.
- Header actions: branch scope toggle (Cabang ini / Semua cabang), Dari/Sampai date inputs with `applyDateChange`, Ekspor CSV button (disabled without data).
- KPI cards: Kas awal (`openingCash`), Penjualan tunai (`cashSales`, sub: `transactionCount` transaksi), Kas masuk (`cashIn`), Kas keluar (`cashOut`), Selisih shift (`variance`, sub: `shiftCount` shift · kas fisik `physicalCash`).
- Mutation table columns: Tanggal (`createdAt` formatted id-ID), Tipe badge (Kas awal / Kas masuk / Kas keluar), Keterangan (`note ?? '—'`), Petugas (`userName ?? '—'`), Cabang (shown when `branchScope === 'all'`), Jumlah (right-aligned `tabular-nums`, sign `+` for in/opening, `−` for out, `formatIDR`). Empty state row when no rows.
- `TablePagination` below the table.
- CSV export: date range line, summary lines, blank line, header `Tanggal,Tipe,Keterangan,Petugas,Cabang,Jumlah`, then rows (same `Blob` + `URL.createObjectURL` pattern as profit page).

- [ ] **Step 2: Add sidebar item**

`RetailShell.tsx`: import `Banknote`, add
`{ label: 'Laporan Kas', href: '/laporan-kas', icon: <Banknote className="w-[18px] h-[18px]" />, group: 'Laporan', roles: ['owner'] }`
next to `Laporan Laba`.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS (only the pre-existing `gen-icons.js` lint warning).

- [ ] **Step 4: Commit**

```bash
git add "src/app/(dashboard)/laporan-kas/page.tsx" src/shared/layouts/RetailShell.tsx
git commit -m "add laporan kas page and sidebar item"
```

---

### Final verification

- [ ] `npm run test` — full suite plus new `cashSummary` tests pass.
- [ ] `npx prisma generate && npx next build --webpack` — clean build (skip `prisma migrate deploy`, no schema changes).
- [ ] Manual smoke: owner sees sidebar group "LAPORAN" with "Laporan Laba" and "Laporan Kas"; `/laporan-kas` loads summary + table + CSV; `/laporan` no longer resolves.
