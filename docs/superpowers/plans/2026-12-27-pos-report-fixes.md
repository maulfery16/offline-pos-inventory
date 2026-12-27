# POS Report Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish two half-done pieces of `/laporan` — render the already-computed `customerBreakdown`, and let the owner pick an arbitrary date range.

**Architecture:** Pure client-side changes to `src/app/(dashboard)/laporan/page.tsx`, plus one tiny pure helper module for the WIB date-range default (extracted so it is unit-testable). No backend or API changes.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind CSS, Vitest (Node).

**Spec:** `docs/superpowers/specs/2026-12-27-pos-report-fixes-design.md`

## Global Constraints

- `GET /api/reports/profit` already accepts `from`/`to` (`YYYY-MM-DD`) and validates via `parseProfitRange`; do not modify the API, the profit route, or `parseProfitRange`.
- Keep Indonesian UI labels and the existing design tokens (`DESIGN.md`): `border-[#e2e6ec]`, text `#5a6675`, success `#136b3f`, teal `#0f6d5f`.
- No new dependencies.
- Tabular numerals (`tabular-nums`) on every monetary value.

## Review Focus

1. **Reversed range (`from > to`)** — a reversed range must not reach the API (which would 400). Pinned by the clamp guard; verified manually in Task 2.
2. **WIB day boundary** — a timestamp late in UTC (evening) must still land on the correct WIB calendar day. Pinned by the `wibDate` unit test in Task 1.
3. **Year rollover in the default range** — "today − 6 days" crossing Dec→Jan must not produce an invalid date. Pinned by the `wibDate`/`defaultReportRange` unit tests in Task 1.
4. **Walk-in customers (`customerId === null`)** — must render as "Umum", never crash. The API already names them "Umum"; the render is a plain map. Verified manually in Task 3.
5. **Empty `customerBreakdown`** — the "Penjualan per pelanggan" block must not render when there is no data. Guarded by the same `length > 0` conditional as the kasir block. Verified manually in Task 3.

---

### Task 1: Date-range helper (`defaultReportRange`, `wibDate`)

**Files:**
- Create: `src/features/reports/reportRange.ts`
- Test: `src/features/reports/__tests__/reportRange.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `wibDate(ms: number): string` — WIB `YYYY-MM-DD` for a UTC-millis timestamp.
  - `defaultReportRange(now?: number): { from: string; to: string }` — `{ from: today−6 days, to: today }` in WIB; `now` defaults to `Date.now()`.

- [ ] **Step 1: Write the failing test**

Create `src/features/reports/__tests__/reportRange.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { defaultReportRange, wibDate } from '../reportRange';

describe('wibDate', () => {
  it('rolls the date forward on the WIB boundary', () => {
    // 2026-12-31 20:00 UTC = 2027-01-01 03:00 WIB
    expect(wibDate(Date.UTC(2026, 11, 31, 20, 0, 0))).toBe('2027-01-01');
  });
});

describe('defaultReportRange', () => {
  it('returns today and 6 days ago in WIB', () => {
    expect(defaultReportRange(Date.UTC(2026, 11, 27, 0, 0, 0))).toEqual({
      from: '2026-12-21',
      to: '2026-12-27',
    });
  });

  it('crosses a month boundary correctly', () => {
    expect(defaultReportRange(Date.UTC(2026, 11, 2, 0, 0, 0))).toEqual({
      from: '2026-11-26',
      to: '2026-12-02',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/reports/__tests__/reportRange.test.ts`
Expected: FAIL — cannot resolve `../reportRange`.

- [ ] **Step 3: Implement `wibDate` and `defaultReportRange` in `src/features/reports/reportRange.ts`**

Two pure functions; use `24 * 60 * 60 * 1000` as the day constant and the +7h WIB offset. `wibDate` mirrors the body currently inlined in `laporan/page.tsx`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/reports/__tests__/reportRange.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/features/reports/reportRange.ts src/features/reports/__tests__/reportRange.test.ts
git commit -m "add WIB report date-range helper with tests"
```

---

### Task 2: Replace period presets with free date range

**Files:**
- Modify: `src/app/(dashboard)/laporan/page.tsx`

**Interfaces:**
- Consumes: `defaultReportRange` from `src/features/reports/reportRange.ts` (Task 1).
- Produces: page state `from: string`, `to: string` used by `fetchReport`, `exportCsv`, and the UI labels.

- [ ] **Step 1: Swap state and remove dead code**

In `laporan/page.tsx`:
- Remove `type Period`, `getPeriodRange`, `periodLabel`, and the local `wibDate` function.
- Add `const [from, setFrom] = useState(() => defaultReportRange().from);` and `const [to, setTo] = useState(() => defaultReportRange().to);`.
- In `fetchReport`, replace `const { from, to } = getPeriodRange(period);` with the `from`/`to` state directly.
- Change the report `useEffect` deps from `[period, branchScope]` to `[from, to, branchScope]`.
- In `exportCsv`, replace `getPeriodRange(period).from` / `.to` with `from` / `to` (header line and download filename).

- [ ] **Step 2: Add the date inputs and clamp guard**

In the header action row (next to the branch-scope toggle), add two `<input type="date">` fields bound to `from` and `to`. On `from` change: if the new value is later than `to`, also set `to` to it. On `to` change: if the new value is earlier than `from`, also set `from` to it.

- [ ] **Step 3: Update the KPI / chart period labels**

Replace the two `periodLabel(period)` usages (KPI "transaksi · …" sub-label and the trend-chart footer) with a range label built from `from`/`to` (e.g. `` `${from} – ${to}` ``).

- [ ] **Step 4: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS, no unused-import / type errors from the removed helpers.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(dashboard)/laporan/page.tsx"
git commit -m "allow free date range on profit report"
```

---

### Task 3: Render customer breakdown

**Files:**
- Modify: `src/app/(dashboard)/laporan/page.tsx`

**Interfaces:**
- Consumes: `reportData.customerBreakdown` (already typed in the page's `ReportData` interface, already returned by the API).
- Produces: a "Penjualan per pelanggan" block inside the "Ringkasan periode" card.

- [ ] **Step 1: Add the block**

Inside the "Ringkasan periode" card, after the "Penjualan per kasir" block, add a "Penjualan per pelanggan" block that mirrors the kasir block: render the top 5 rows of `reportData.customerBreakdown` (name · count trx, right-aligned `totalRevenue`), guarded by `length > 0`. Use `customerName` and `customerId ?? 'unknown'` as the key.

- [ ] **Step 2: Verify**

Run: `npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(dashboard)/laporan/page.tsx"
git commit -m "render sales per customer on profit report"
```

---

### Final verification

- [ ] Run `npm run test` — expect the existing suite (including `parseProfitRange` and the new `reportRange` tests) to pass.
- [ ] Run `npm run build` — expect a clean production build (prisma generate + migrate deploy + next build).
- [ ] Manual smoke: open `/laporan` as owner, confirm both date fields default to the last 7 days, pick a custom range, and confirm the customer block appears when the period has attributed sales.
