# Per-Branch Quick Products Implementation Plan

> **Status:** Implemented (2026-12-29) — schema/migration, auto-shift helper, product APIs/form/badge, POS quick catalog mode + toggle/empty state, integration/unit/E2E tests, docs.

> **For agentic workers:** Steps use checkbox (`- [x]`) syntax. Execute inline with TDD.

**Goal:** Admin dapat mengatur urutan `Produk cepat` POS per cabang dengan auto-sisip; POS default menampilkan produk cepat saja.

**Architecture:** `ProductBranch.quickOrder` (nullable int) per tenant+branch; helper transaksi dengan advisory lock + shift descending; endpoint catalog mode `quick=1`; form/badge master produk; toggle mode di POS.

**Tech Stack:** Next.js 16, Prisma/PostgreSQL, Zod, React Hook Form, Vitest/Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-branch-quick-products-design.md`

## Global Constraints

- Semua ID tenant/branch dari JWT terverifikasi, bukan body.
- UI copy Indonesia; kode/nama/komentar Inggris.
- Unique parsial `(tenantId, branchId, quickOrder) WHERE quickOrder IS NOT NULL`.
- Auto-sisip: clear old order → shift `>= N` turun urut desc → set N.
- Test file di dalam `__tests__/`.

## Review Focus

- Concurrent save nomor sama di satu cabang (advisory lock).
- Pindah urutan produk dari nomor besar ke kecil (unique conflict sementara).
- Produk soft-delete tidak menyisakan slot quickOrder.
- Branch/tenant lain dengan nomor sama tidak saling ganggu.
- `code`/`ids` lookup POS tetap menemukan produk non-quick.

---

### Task 1: Schema + helper auto-sisip

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261229010000_add_product_branch_quick_order/migration.sql`, `src/features/products/quickOrder.ts`, `src/app/api/pos/__tests__/quick-products.integration.test.ts`

- [x] Test integration helper: insert order, shift, move down/up, no-op, clear, branch isolation, soft-delete clears.
- [x] Schema + migration + helper.
- [x] Run test verify pass.

### Task 2: Product APIs + form field/badge

**Files:** `src/features/products/schemas.ts`, `ProductForm.tsx`, `PricingTab.tsx`, `src/app/api/products/route.ts`, `src/app/api/products/[id]/route.ts`, `src/app/(dashboard)/products/page.tsx`

- [x] Tests for GET detail/list quickOrder, POST/PATCH quickOrder auto-shift, PATCH omit preserves.
- [x] Implement API + UI form + badge.
- [x] Verify tests.

### Task 3: POS catalog quick mode + UI toggle

**Files:** `src/app/api/pos/catalog/route.ts`, `src/features/pos/catalogClient.ts`, `usePosCatalog.ts`, `src/app/(dashboard)/pos/page.tsx`

- [x] Integration tests: quick filter ordered, pagination, search in quick? (quick only), non-quick excluded, branch isolation, code/ids still find non-quick.
- [x] Implement API + client + toggle/empty state.
- [x] E2E/manual verify quick tab vs Semua produk.

### Task 4: Docs + verification

- [x] Update `docs/ipos4-reference.md` / `AGENTS.md` note if needed.
- [x] Run `npm run test`, `npm run test:db`, `npm run typecheck`, `npm run build`, `npm run test:e2e`.
