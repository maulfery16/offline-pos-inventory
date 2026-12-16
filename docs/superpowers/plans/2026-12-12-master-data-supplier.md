# Master Data Supplier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add supplier master data and wire a searchable, quick-add supplier picker into barang-masuk.

**Architecture:** A `Supplier` Prisma model + `/api/suppliers` routes mirrored from customers, a single `/supplier` page with a responsive add/edit dialog, and a `SearchableSelect` + `QuickAddOption` pair in barang-masuk.

**Tech Stack:** Next.js 14 App Router, Prisma/PostgreSQL, react-hook-form + zod, Radix Select, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-master-data-supplier-design.md`

## Global Constraints

- Every query filters `tenantId` from request headers + `deletedAt: null`.
- POST/PATCH/DELETE require `requireRole(request, ['admin'])`; GET uses `requireActiveDevice`.
- Supplier `code` is server-generated (`SP####`), immutable after create.
- Dialog widths follow the 520px scale; full-screen `100dvh` below 640px.
- Teal `#0f6d5f` only for the single primary CTA/active nav; tabular numerals on numbers.
- Indonesian copy throughout.

## Review Focus

- Two devices create a supplier simultaneously → unique `(tenantId, code)` retry, not a 500.
- Quick-add with only a name → phone/email/wilayah nullable, no validation trap.
- Supplier list > one page → picker still contains the selected supplier.
- Phone with spaces/`+`/`-`/parentheses → accepted; letters rejected.
- Wilayah child chosen without its parent → rejected with the field named.

---

### Task 1: Schema, migration, code-generator prefix

**Files:**
- Modify: `prisma/schema.prisma` (Tenant relation + `Supplier` model)
- Create: `prisma/migrations/20261212160000_add_supplier/migration.sql`
- Modify: `src/features/customers/handlers.ts`
- Test: `src/features/customers/__tests__/generateNextCode.test.ts`

**Interfaces:**
- Produces: `parseCodeSuffix(code: string, prefix?: string): number | null`, `generateNextCode(existingCodes: string[], prefix?: string): string`

- [x] **Step 1: Add failing prefix tests**

```ts
it('prefix "SP" → "SP0001"', () => {
  expect(generateNextCode([], 'SP')).toBe('SP0002'.replace('2', '1'));
});
it('prefix "SP" continues the SP sequence', () => {
  expect(generateNextCode(['SP0001', 'SP0002'], 'SP')).toBe('SP0003');
});
it('codes from another prefix are ignored', () => {
  expect(generateNextCode(['PL0009'], 'SP')).toBe('SP0001');
});
```

- [x] **Step 2: Run tests, expect failure** — `npx vitest run src/features/customers/__tests__/generateNextCode.test.ts`
- [x] **Step 3: Add optional `prefix = 'PL'` to both functions; build code as `prefix + digits`.**
- [x] **Step 4: Add `Supplier` model + `Tenant.suppliers`, then migration SQL**

```sql
CREATE TABLE "suppliers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenantId" UUID NOT NULL,
  "code" VARCHAR(20) NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "address" TEXT,
  "phone" VARCHAR(30),
  "email" VARCHAR(255),
  "provinsiId" VARCHAR(2),
  "kabupatenId" VARCHAR(4),
  "kecamatanId" VARCHAR(6),
  "kelurahanId" VARCHAR(10),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "suppliers_tenantId_code_key" ON "suppliers"("tenantId", "code");
CREATE INDEX "suppliers_tenantId_deletedAt_idx" ON "suppliers"("tenantId", "deletedAt");
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [x] **Step 5: `npx prisma migrate deploy && npx prisma generate`; run tests.** Expected: PASS.
- [x] **Step 6: Commit.**

---

### Task 2: Supplier feature module (schema, handlers, types)

**Files:**
- Create: `src/features/suppliers/schemas.ts`, `handlers.ts`, `types.ts`, `index.ts`
- Create: `src/features/wilayah/schemas.ts` (move `wilayahPrefixRule`)
- Modify: `src/features/customers/schemas.ts` (import shared rule)
- Test: `src/features/suppliers/__tests__/schemas.test.ts`

**Interfaces:**
- Produces: `supplierSchema`, `supplierUpdateSchema`, `SupplierInput`, `SupplierRow`, `getNextCodePreview(tenantId)`, `createSupplier(tenantId, input)`, `updateSupplier(tenantId, id, input)`, `softDeleteSupplier(tenantId, id)`, `CodeConflictError`.

- [x] **Step 1: Failing schema tests** — name required; `{ name: 'Toko' }` valid with phone/email omitted; `phone: '0812-3456-7890'` valid; `phone: 'abc'` invalid; `kabupatenId` without `provinsiId` invalid; bad email invalid.
- [x] **Step 2: Implement schema** — `name: min(1).max(255)`; `phone: /^[0-9+()\-\s]{6,30}$/` optional; `email` optional; wilayah ids optional; `.superRefine(wilayahPrefixRule)`.
- [x] **Step 3: Implement handlers** — mirror `features/customers/handlers.ts` with prefix `SP`, fields sans group/discount.
- [x] **Step 4: Run tests; commit.**

---

### Task 3: API routes

**Files:**
- Create: `src/app/api/suppliers/route.ts`, `src/app/api/suppliers/[id]/route.ts`, `src/app/api/suppliers/next-code/route.ts`

**Interfaces:**
- Consumes: Task 2 handlers + schemas.
- Produces: `GET /api/suppliers?q=&page=&pageSize=&sort=&order=` → `{ data, total, page, pageSize, totalPages }`; `POST` → supplier 201; `PATCH/DELETE /[id]`; `GET /next-code` → `{ code }`.

- [x] **Step 1: Implement list/create** — `VALID_PAGE_SIZES = [10, 25, 50, 200]` (200 serves the picker), `VALID_SORTS = ['code','name']`; strip `code`/`tenantId`; 409 on `CodeConflictError`.
- [x] **Step 2: Implement detail/update/delete** — strip `code`; 404 when missing; soft delete.
- [x] **Step 3: Implement next-code.**
- [x] **Step 4: `npm run typecheck`; commit.**

---

### Task 4: Wilayah component move + supplier master page

**Files:**
- Move: `src/features/customers/components/WilayahCascadeSearchable.tsx` → `src/features/wilayah/components/WilayahCascadeSearchable.tsx`
- Modify: `src/features/customers/components/CustomerFormDialog.tsx`, `src/app/(dashboard)/pelanggan/tambah/page.tsx`, `src/app/(dashboard)/pelanggan/[id]/ubah/page.tsx`
- Create: `src/features/suppliers/components/SupplierFormDialog.tsx`, `SupplierDeleteDialog.tsx`
- Create: `src/app/(dashboard)/supplier/page.tsx`
- Modify: `src/shared/layouts/RetailShell.tsx` (Mitra child)

**Interfaces:**
- Consumes: Task 3 API; `supplierSchema`.
- Produces: `/supplier` route; `SupplierFormDialog({ mode, open, onOpenChange, record, onSuccess })`.

- [x] **Step 1: Move component; update three imports; typecheck.**
- [x] **Step 2: Build `SupplierFormDialog`** — RHF + zod; code preview from `/api/suppliers/next-code`; fields Nama*, Telepon, Email, Alamat, Wilayah; submit POST/PATCH; 400 field errors; full-screen mobile dialog shell (fixed header, scrolling body, fixed footer).
- [x] **Step 3: Build `/supplier` page** — role guard, search input (300ms debounce), pagination, table (Kode/Nama/Telepon/Email/Wilayah? show name only), edit/delete actions, empty/loading/error states; `+ Tambah Supplier`.
- [x] **Step 4: Build delete confirmation; nav child; typecheck.**
- [x] **Step 5: Commit.**

---

### Task 5: Barang-masuk supplier picker + quick add

**Files:**
- Modify: `src/features/produk/QuickAddOption.tsx` (add `supplier` kind)
- Modify: `src/features/inventory/schemas.ts` (`supplier` → `supplierId`)
- Modify: `src/app/(dashboard)/barang-masuk/page.tsx`
- Modify: `src/features/suppliers/schemas.ts` (add `newSupplierSchema`)

**Interfaces:**
- Consumes: `GET/POST /api/suppliers`, `QuickAddOption`, `SearchableSelect`.
- Produces: form value `supplierId: string`; submitting sends `supplierId`.

- [x] **Step 1: Add `supplier` quick-add config** (name primary, phone optional, no forced uppercase) + schema parse branch.
- [x] **Step 2: Replace input with `SearchableSelect` + `QuickAddOption`** — load suppliers on mount (`pageSize=200`), `onCreated` updates list and selects id, refetch after create.
- [x] **Step 3: Update schema/defaults/sidebar summary and payload (`supplierId`).**
- [x] **Step 4: `npm run typecheck` + `npm test`; commit.**

---

### Task 6: Rendered verification

- [x] **Step 1:** Start dev server; log in as admin.
- [x] **Step 2:** `impeccable shot /supplier --viewport 1440x900,390x844 --full` — check table, empty state, dialog.
- [x] **Step 3:** Drive the dialog open at mobile width; confirm header/footer stay, body scrolls, no clipping/overlap.
- [x] **Step 4:** Check barang-masuk: picker lists suppliers; quick-add creates and selects; grid alignment of button.
- [x] **Step 5:** `npx impeccable detect --json --changed`; fix mechanical findings.
- [x] **Step 6:** `npm run typecheck && npm test`; commit.
