# English Codebase Naming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename Indonesian code-facing identifiers, files, routes, comments, and active docs to English while keeping the product UI, demo data, persisted values, and physical database schema Indonesian-compatible.

**Architecture:** Rename by domain in cohesive commits: region hierarchy, stock count documents, product feature, page routes/navigation/login, then a final identifier/comment sweep and active-docs translation. Prisma code-level models/fields are renamed with `@map`/`@@map` so existing PostgreSQL tables and columns stay untouched.

**Tech Stack:** Next.js 16 App Router, TypeScript, Prisma 5 / PostgreSQL, Vitest, Playwright, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-12-28-english-codebase-naming-design.md`

## Global Constraints

- Product UI copy, toast/error messages shown to users, and accessibility labels stay Indonesian.
- Seed/demo data, Indonesian region names, and Excel import headers (`Kode Item`, `Nama Item`, `Jenis`, `Merek`, `Satuan`, `Harga Pokok`, `Harga Jual`, `Keterangan`, `Konversi`) stay unchanged.
- Physical DB tables/columns, migration folders, and persisted values (`kasir`, `opname`, `return_supplier`, `PER_FAKTUR`) stay unchanged.
- Historical docs `docs/superpowers/**`, `docs/design/**`, and `.impeccable/**` stay untouched.
- No new features or behavior changes; only naming, route relocation, and docs translation.
- Every task ends with `npm run typecheck` and targeted tests passing.

## Review Focus

- Old page URLs (including dynamic `/pelanggan/:id/ubah`) must redirect to the new routes; test `next.config.js` redirect entries.
- Prisma model/field renames must map to existing physical tables/columns; verify `prisma generate` succeeds and no migration file is created.
- All callers of `/api/wilayah/*` and `/api/inventory/opname*` must switch to `/api/regions/*` and `/api/inventory/stock-count*`; proxy public skip must use `/api/regions/`.
- Customer/supplier region payload fields (`provinsiId` → `provinceId`, etc.) must round-trip through schemas, handlers, forms, and Prisma mapping; existing customer/supplier schema tests cover the renamed fields.
- User-visible Indonesian strings must not be translated; existing tests/e2e selectors that assert Indonesian labels remain valid.

---

### Task 1: Region domain rename (Prisma + feature + API + fields)

**Files:**
- Modify: `prisma/schema.prisma` (`Provinsi/Kabupaten/Kecamatan/Kelurahan`, relation fields, `Customer`/`Supplier` region fields)
- Rename: `src/features/wilayah/**` → `src/features/regions/**`
- Rename: `src/app/api/wilayah/**` → `src/app/api/regions/**`
- Modify: `src/proxy.ts`, `src/features/customers/**`, `src/features/suppliers/**`, `src/app/(dashboard)/pelanggan/**`, `src/app/(dashboard)/supplier/**`, `prisma/seed.ts`, `prisma/seed-production.mjs`, relevant tests

**Interfaces:**
- Prisma models: `Province`, `Regency`, `District`, `Village` with `@@map` to existing physical table names and `@map` for existing physical column names (`provinsiId`, `kabupatenId`, `kecamatanId`, `kelurahanId` in region tables; `provinsi_id`, etc. in `Customer`/`Supplier`).
- Types: `ProvinceItem`, `RegencyItem`, `DistrictItem`, `VillageItem`, `RegionResponse`, `RegionValue`.
- Functions/components: `queryAllProvinces`, `queryRegenciesByProvince`, `queryDistrictsByRegency`, `queryVillagesByDistrict`, `regionPrefixRule`, `RegionCascade`, `RegionCascadeSearchable`.
- API paths: `/api/regions/provinces`, `/api/regions/provinces/[id]/regencies`, `/api/regions/regencies/[id]/districts`, `/api/regions/districts/[id]/villages`.
- Request/response fields: `provinceId`, `regencyId`, `districtId`, `villageId`.

- [ ] **Step 1: Verify baseline**

Run: `npm run typecheck && npm run test`
Expected: PASS (or record pre-existing failures before touching code).

- [ ] **Step 2: Rename feature files and symbols**

Run `git mv` for `src/features/wilayah` → `src/features/regions`, rename components/handlers (`WilayahCascade.tsx` → `RegionCascade.tsx`, `WilayahCascadeSearchable.tsx` → `RegionCascadeSearchable.tsx`, `handlers/provinsi.ts` → `province.ts`, `kabupaten.ts` → `regency.ts`, `kecamatan.ts` → `district.ts`, `kelurahan.ts` → `village.ts`), and update all symbols/imports to the Interfaces names.

- [ ] **Step 3: Rename Prisma models/fields with physical maps**

In `prisma/schema.prisma` rename models `Provinsi/Kabupaten/Kecamatan/Kelurahan` to `Province/Regency/District/Village`, rename relation fields (`kabupatens` → `regencies`, `kecamatans` → `districts`, `kelurahans` → `villages`), and add `@map` to every renamed scalar field so existing columns stay:
- `Regency.provinceId @map("provinsiId")`, `District.regencyId @map("kabupatenId")`, `Village.districtId @map("kecamatanId")`.
- `Customer`/`Supplier`: `provinceId @map("provinsi_id")`, `regencyId @map("kabupaten_id")`, `districtId @map("kecamatan_id")`, `villageId @map("kelurahan_id")`.
Keep `@@map("provinsis")`, `@@map("kabupatens")`, `@@map("kecamatans")`, `@@map("kelurahans")`.

- [ ] **Step 4: Rename API routes and update callers**

Move API route directories under `src/app/api/regions/**` with the new route names; update `src/proxy.ts` skip to `/api/regions/`. Update all customers/suppliers forms, schemas, handlers, pages, tests, and seed scripts to `provinceId/regencyId/districtId/villageId` and `prisma.province/regency/district/village`. Keep Indonesian validation/error messages unchanged.

- [ ] **Step 5: Generate, typecheck, test**

Run: `npx prisma generate && npm run typecheck && npx vitest run src/features/customers src/features/suppliers`
Expected: generate/typecheck PASS; tests PASS. Confirm `git status` shows no new migration files.

- [ ] **Step 6: Commit**

```bash
git add -A prisma/schema.prisma src/features src/app/api src/app/\(dashboard\)/pelanggan src/app/\(dashboard\)/supplier src/proxy.ts prisma/seed.ts prisma/seed-production.mjs
git commit -m "refactor: rename region domain to English"
```

### Task 2: Stock count domain rename (Prisma + feature + API)

**Files:**
- Modify: `prisma/schema.prisma` (`StockOpname`/`StockOpnameItem` → `StockCount`/`StockCountItem`, `opnameId` → `stockCountId @map("opnameId")`, relations)
- Rename: `src/features/inventory/opname.ts` → `stockCount.ts`, `opname.test.ts` → `stockCount.test.ts`, `opnameSheet.ts` → `stockCountSheet.ts`, `opnameSheet.test.ts` → `stockCountSheet.test.ts`
- Rename: `src/app/api/inventory/opname/**` → `src/app/api/inventory/stock-count/**`
- Modify: `src/features/inventory/index.ts`, `src/features/inventory/types.ts`, `src/app/(dashboard)/inventaris/opname/page.tsx`, integration tests referencing `/api/inventory/opname`

**Interfaces:**
- Prisma models: `StockCount` (`@@map("stock_opnames")`), `StockCountItem` (`@@map("stock_opname_items")`); relation fields `stockCounts` on Tenant/Branch/User; `StockCountItem.stockCountId @map("opnameId")`, relation `stockCount`.
- Identifiers: `MAX_STOCK_COUNT_ROWS`, `STOCK_COUNT_REASONS`, `StockCountReason`, `STOCK_COUNT_REASON_LABELS`, `stockCountRowSchema`, `stockCountPayloadSchema`, `StockCountRow`, `StockCountPayload`, `stockCountDateStamp`, `buildStockCountSheetHtml`, `buildStockCountCsv`.
- API paths: `/api/inventory/stock-count`, `/api/inventory/stock-count/[id]`, `/api/inventory/stock-count/[id]/void`.

- [ ] **Step 1: Rename files and code identifiers**

Run `git mv` for the inventory files and API directories above; rename exported symbols and imports. Keep persisted strings `type: 'opname'`, `referenceType: 'opname'`, UI labels (`Stok Opname`, etc.), and validation messages Indonesian.

- [ ] **Step 2: Rename Prisma models/fields with physical maps**

Rename models `StockOpname` → `StockCount` and `StockOpnameItem` → `StockCountItem`; rename relations `stockOpnames` → `stockCounts`; map `StockCountItem.opnameId` to `stockCountId @map("opnameId")` and relation `opname` to `stockCount`. Keep existing `@@map` table names and physical column names.

- [ ] **Step 3: Update callers and route references**

Update `src/app/(dashboard)/inventaris/opname/page.tsx` API calls/imports and all integration tests/helpers to `/api/inventory/stock-count*` and `prisma.stockCount/stockCountItem`. Leave the page route path for Task 4.

- [ ] **Step 4: Generate, typecheck, test**

Run: `npx prisma generate && npm run typecheck && npx vitest run src/features/inventory`
Expected: PASS. Confirm no migration file added.

- [ ] **Step 5: Commit**

```bash
git add -A prisma/schema.prisma src/features/inventory src/app/api/inventory src/app/\(dashboard\)/inventaris/opname/page.tsx
git commit -m "refactor: rename stock opname domain to stock count"
```

### Task 3: Products feature and import identifiers

**Files:**
- Rename: `src/features/produk/**` → `src/features/products/**`
- Rename: `TabDataUmum.tsx` → `GeneralTab.tsx`, `TabSatuan.tsx` → `UnitsTab.tsx`, `TabHargaJual.tsx` → `PricingTab.tsx`
- Modify: `src/features/products/schemas.ts`, `ProductForm.tsx`, `src/app/(dashboard)/produk/**`, `src/app/api/products/import/route.ts`, related tests

**Interfaces:**
- Components: `GeneralTab`, `UnitsTab`, `PricingTab` with matching `*Props`.
- Schemas: `productGeneralSchema`, `productUnitsSchema`, `productPricingSchema`.
- `ProductForm` tab ids: `general`, `units`, `pricing`; tab labels stay Indonesian (`Data Umum`, `Satuan`, `Harga Jual`).
- Product import local variables renamed to English (`itemCode`, `itemName`, `category`, `brand`, `baseUnit`, `baseCost`, `basePrice`, `note`, `conversion`, `conversionUnit`, `conversionCost`, `conversionPrice`, `sellingPrice`); Excel header literals stay Indonesian.

- [ ] **Step 1: Move feature directory and rename files**

Run `git mv src/features/produk src/features/products` and rename the three tab files. Update all imports across app pages/tests.

- [ ] **Step 2: Rename symbols and local identifiers**

Rename schema exports/props, tab ids/values, and import-route locals to Interfaces names. Update comment text in these files to English while preserving UI copy and error strings.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npx vitest run src/features/products`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add -A src/features src/app/\(dashboard\)/produk src/app/api/products/import/route.ts
git commit -m "refactor: rename product feature identifiers to English"
```

### Task 4: Page routes, page components, navigation, login identifiers, redirects

**Files:**
- Move: all Indonesian route folders under `src/app/(dashboard)/**` and `src/app/masuk/**` to the new paths in the spec route table
- Modify: `src/shared/layouts/RetailShell.tsx`, `src/shared/layouts/navPaths.ts`, `src/shared/layouts/__tests__/navPaths.test.ts`, `src/app/page.tsx`, `src/core/auth/client.ts`, `src/core/auth/client.test.ts`, `src/core/auth/useRequireAuth.ts`, `src/core/auth/schemas.ts`, `src/core/auth/schemas.test.ts`, `src/app/masuk/page.tsx` (now `login`), `e2e/must-fix.spec.ts`, `next.config.js`
- Delete legacy redirect pages: `src/app/(dashboard)/pengaturan/kasir/page.tsx`, `pengaturan/pengguna/page.tsx` (centralize redirects in `next.config.js`)
- Create: `src/__tests__/routeRedirects.test.ts`

**Interfaces:**
- Page routes exactly as listed in the spec table; dynamic customer edit `/customers/[id]/edit`.
- `next.config.js` exports `redirects()` mapping every old page path in the spec table (including `/pelanggan/:id/ubah` → `/customers/:id/edit`, `/pengaturan/kasir` and `/pengaturan/pengguna` → `/account/users`) with `permanent: true`.
- Login/auth identifiers: `LoginPage`, `cashierLoginSchema`, `CashierLoginForm` field `cashierId`, `cashierLoginSchema`; login form local state `selectedCashier`, `handleSubmitCashier`, `controlCashier`, `setCashierError`, `cashierErrors`, `onCashierSubmit`, `adminBranch`, form field `branch`; update DOM ids from `kasir`/`cabang` to `cashier`/`branch` and matching e2e selectors. Keep role value `'kasir'` and UI labels Indonesian.

- [ ] **Step 1: Move route directories and rename page components**

Use `git mv` to relocate each route directory per the spec table. Rename every default page component to English (`LoginPage`, `PosPage`, `InboundPage`, `InventoryPage`, `StockCountPage`, `StockOutPage`, `OpeningStockPage`, `StockCardPage`, `ExpiryPage`, `ProductsPage`, `NewProductPage`, `EditProductPage`, `BrandsPage`, `CategoriesPage`, `UnitsPage`, `CustomersPage`, `NewCustomerPage`, `EditCustomerPage`, `CustomerGroupsPage`, `ProfitReportPage`, `CashReportPage`, `PurchaseReportPage`, `MasterReportPage`, `PriceHistoryReportPage`, `SalesByItemReportPage`, `TransactionHistoryPage`, `SettingsPage`, `SettingsLayout`, `BranchesPage`, `DevicesPage`, `StoreInfoPage`, `AccountLayout`, `UsersPage`, `AccountSecurityPage`). Update every link, `router.push/replace`, `redirect`, and test path to the new routes.

- [ ] **Step 2: Add central redirects + test**

Add `async redirects()` to `next.config.js` for all old page routes in the spec table. Add `src/__tests__/routeRedirects.test.ts` that requires `next.config.js` and asserts each old→new pair is present (including `/pelanggan/:id/ubah` and legacy settings paths). Keep UI labels/sidebar copy Indonesian while updating `href` values.

- [ ] **Step 3: Rename login/cashier identifiers and schemas**

Update `src/core/auth/schemas.ts` (`kasirLoginSchema` → `cashierLoginSchema`, `KasirLoginForm` → `CashierLoginForm`, field `kasirId` → `cashierId`, admin field `cabang` → `branch`), login page local identifiers/DOM ids, auth redirects (`/masuk` → `/login`, `/kasir` → `/pos`, etc.), and all unit/e2e tests. Keep role string values (`'kasir'`), validation messages, and UI labels Indonesian.

- [ ] **Step 4: Verify**

Run: `npm run typecheck && npx vitest run src/__tests__/routeRedirects.test.ts src/core/auth src/shared/layouts/__tests__/navPaths.test.ts src/app/login` (adjust test path to renamed `login` test dir)
Expected: PASS. Run `rg -n "href=\"/(masuk|kasir|barang-masuk|inventaris|kedaluwarsa|produk|pelanggan|merek|jenis|satuan|grup-pelanggan|pengaturan|akun|laporan|riwayat-transaksi)" src e2e` and expect no matches.

- [ ] **Step 5: Commit**

```bash
git add -A next.config.js src/app src/core/auth src/shared/layouts e2e/must-fix.spec.ts src/__tests__
git commit -m "refactor: rename app routes and page components to English"
```

### Task 5: Remaining identifiers and code comments sweep

**Files:**
- Modify: `src/app/(dashboard)/grup-pelanggan/page.tsx` (now customer-groups), `src/app/(dashboard)/satuan/page.tsx`, `src/app/(dashboard)/jenis/page.tsx`, `src/app/(dashboard)/merek/page.tsx` (`TambahButton` → `AddButton`)
- Modify: `src/features/suppliers/components/SupplierFormDialog.tsx`, `src/features/customers/components/CustomerFormDialog.tsx`, callers/tests (`mode: 'tambah'` → `'create'`)
- Modify: all src/prisma/scripts/e2e files with Indonesian comments or remaining Indonesian identifiers not required as data/UI contracts
- Modify: `prisma/schema.prisma` comments; `prisma/seed.ts`/`seed-production.mjs` code identifiers/comments (keep demo data strings Indonesian)

**Interfaces:**
- No behavior/interface change beyond renamed local identifiers/comments.
- `AddButton` replaces `TambahButton`; mode union is `'create' | 'edit'`.
- Keep `'kasir'`, `'opname'`, `'return_supplier'`, `'PER_FAKTUR'`, UI strings, and domain data unchanged.

- [ ] **Step 1: Rename remaining identifiers**

Apply the remaining renames from the spec and scan output (`TambahButton`/`AddButton`, form modes, local variables such as `missing.push('satuan')` → `'unit'` if internal only, any leftover `cabang`/`kasir` identifiers that are not persisted values/role strings). Keep `satuan`/`kasir` only where it is a user-facing string, persisted value, or data contract.

- [ ] **Step 2: Translate code comments**

Translate Indonesian comments/JSDoc in `src/`, `prisma/`, `scripts/`, and `e2e/` to English. Do not translate UI strings, test expectations for Indonesian messages, or archived docs. Update comments that mention old routes/names to new ones.

- [ ] **Step 3: Verification scan**

Run:
```bash
npm run typecheck && npm run lint && npx vitest run
```
Expected: PASS. Scan for remaining Indonesian identifiers/comments with the audit script/regex and confirm only allowed UI strings, data contracts, and archive matches remain.

- [ ] **Step 4: Commit**

```bash
git add -A src prisma scripts e2e
git commit -m "refactor: translate remaining code identifiers and comments"
```

### Task 6: Active documentation translation and final verification

**Files:**
- Modify: `AGENTS.md`, `DESIGN.md`, `PRODUCT.md`
- Translate: `docs/ipos4-reference.md`, `docs/roadmap-ipos4.md`, `docs/production-runbook.md`
- Translate: `prisma/docs/notes/customer-group-fk.md`
- Modify: any `README.md` with Indonesian prose or old route paths

**Interfaces:**
- Docs use English prose; preserve proper Indonesian product/domain terms and quoted UI labels where needed; update all route paths, file paths (`src/features/products`, `src/features/regions`), API paths, and component names to the new English ones.

- [ ] **Step 1: Translate active docs and update references**

Translate the listed active docs to English and update all references to renamed routes/files/agents instructions. Leave `docs/superpowers/**`, `docs/design/**`, `.impeccable/**` untouched.

- [ ] **Step 2: Final verification**

Run:
```bash
npm run typecheck && npm run lint && npm run test
npx prisma generate
```
Expected: PASS. Run a final search for old page/API routes outside archive/UI-data allowances; verify `git diff --stat` contains no unintended migration or archive changes.

- [ ] **Step 3: Commit**

```bash
git add -A AGENTS.md DESIGN.md PRODUCT.md docs/ipos4-reference.md docs/roadmap-ipos4.md docs/production-runbook.md prisma/docs/notes/customer-group-fk.md README.md src
git commit -m "docs: translate active documentation to English"
```
