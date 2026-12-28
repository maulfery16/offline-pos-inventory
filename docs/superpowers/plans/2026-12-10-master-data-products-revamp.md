# Master Data Produk Revamp Implementation Plan

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> **For agentic workers:** This plan was migrated from a Kiro spec as a historical record. Completed tasks are kept for traceability; to finish any open task, use superpowers:executing-plans (native) or superpowers:subagent-driven-development. Track progress with `- [ ]`.

**Goal:** Implementasi revamp Master Data Produk dalam lima fase berurutan: fondasi database → backend API → frontend pages/components → WatermelonDB sync → tests. Setiap fase hanya dapat dimulai setelah fondasi fase sebelumnya terpasang. Semua perubahan multi-tenant-safe (tenantId selalu dari JWT header).

**Architecture:** ### Lapisan dan Dependensi

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, jose JWT

**Spec:** [2026-12-10-master-data-products-revamp-design.md](../specs/2026-12-10-master-data-products-revamp-design.md)

**Status:** Migrated from Kiro on 2026-12-12 — 35 of 40 tasks complete (5 open).

---

## Tasks

- [x] 1. Fase 1 — Database & Shared Constants

  - [x] 1.1 Update Prisma schema: tambah kolom baru ke model `Product` dan buat model `UnitConversion` dan `PriceTier`
    - Tambah ke `Product`: `itemType String @db.VarChar(10)`, `note String? @db.Text`, `baseCost Decimal @default(0) @db.Decimal(12,2)`, `baseBarcode String? @db.VarChar(64)`, `rack String? @db.VarChar(100)`, `priceScheme String @default("SINGLE") @db.VarChar(20)`, `basePrice Decimal @default(0) @db.Decimal(12,2)`, `baseUnitId String? @db.Uuid` dengan relation ke `Unit`
    - Tambah index `@@index([tenantId, baseBarcode])` ke `Product`
    - Buat model `UnitConversion` lengkap dengan field `tenantId`, `productId`, `unitId`, `conversionFactor Int`, `barcode String? @db.VarChar(64)`, `unitCost Decimal @db.Decimal(12,2)`, timestamps + `deletedAt`, constraints `@@unique([tenantId, productId, unitId])`, `@@index([tenantId, barcode])`
    - Buat model `PriceTier` lengkap dengan field `productId`, `unitId`, `priceScheme String @db.VarChar(20)`, `qtyFrom Int?`, `qtyTo Int?`, `customerGroupId String? @db.Uuid`, `price Decimal @db.Decimal(12,2)`, timestamps, `@@index([productId, priceScheme])`
    - Tambah relasi `unitConversions UnitConversion[]` dan `priceTiers PriceTier[]` ke `Product`
    - Tambah relasi `PriceTier[]` ke `CustomerGroup`
    - Tambah relasi `UnitConversion[]` dan `PriceTier[]` ke `Unit`
    - Tambah relasi `UnitConversion[]` ke `Tenant`
    - File: `prisma/schema.prisma`
    - _Requirements: 1.1, 1.2, 2.1, 3.1, 3.2, 3.3, 3.6, 4.1, 4.2, 4.4, 4.5, 4.6_

  - [x] 1.2 Jalankan Prisma migration untuk schema baru
    - Buat migration SQL dengan nama `add_product_revamp_fields` menggunakan `npx prisma migrate dev`
    - Migration harus menambah kolom dengan DEFAULT sementara: `item_type VARCHAR(10) NOT NULL DEFAULT 'INV'`, `price_scheme VARCHAR(20) NOT NULL DEFAULT 'SINGLE'`, `base_price DECIMAL(12,2) NOT NULL DEFAULT 0`
    - Buat tabel `unit_conversions` dan `price_tiers`
    - File: `prisma/migrations/…` (auto-generated)
    - _Requirements: 1.1, 3.2, 4.1_

  - [x] 1.3 Buat shared constant `itemType`
    - Buat file `src/shared/constants/itemType.ts` dengan `ITEM_TYPE` const object, `ItemType` type, dan `ITEM_TYPE_LABELS` record (label bahasa Indonesia: Barang/Rakitan/Non Inventori/Jasa)
    - File: `src/shared/constants/itemType.ts`
    - _Requirements: 1.3, 1.8_

  - [x] 1.4 Buat shared constant `priceScheme`
    - Buat file `src/shared/constants/priceScheme.ts` dengan `PRICE_SCHEME` const object, `PriceScheme` type, dan `PRICE_SCHEME_LABELS` record (label bahasa Indonesia: Satu Harga/Berdasarkan Jumlah/Berdasarkan Level Harga/Berdasarkan Satuan)
    - File: `src/shared/constants/priceScheme.ts`
    - _Requirements: 4.1_

- [x] 2. Fase 2 — Backend API

  - [x] 2.1 Buat Zod schemas untuk ProductForm dan API validation
    - Buat `productDataUmumSchema`, `unitConversionRowSchema`, `productSatuanSchema`, `priceTierRowSchema`, `productHargaJualSchema`, dan `productFormSchema` (merged)
    - Validasi range: `conversionFactor` integer 2–10000, `baseCost`/`unitCost`/`price`/`basePrice` Decimal min 0.01 max 999_999_999.99, `note` max 1000 chars, `sku` max 50 chars, `name` max 200 chars, `barcode` max 64 chars
    - File: `src/features/produk/schemas.ts`
    - _Requirements: 1.1, 1.2, 2.1, 2.4, 3.2, 3.6, 3.7, 4.1, 4.2_

  - [x] 2.2 Tambah `GET /api/products/[id]` untuk detail produk lengkap
    - Handler baru di `src/app/api/products/[id]/route.ts`
    - Query Prisma `findUnique` dengan `include: { conversions: { where: { deletedAt: null } }, priceTiers: true, categoryRef: true, brandRef: true, unitRef: true }`
    - Return `ProductDetailResponse` shape sesuai design (termasuk `conversions[]` dan `priceTiers[]`)
    - Validasi `tenantId` dari header `x-tenant-id` (tidak dari body)
    - Return 404 jika produk tidak ditemukan atau `deletedAt` tidak null
    - File: `src/app/api/products/[id]/route.ts`
    - _Requirements: 5.9, 5.10_

  - [x] 2.3 Update `POST /api/products` untuk menerima payload baru
    - Validasi request body dengan `productFormSchema` (Zod)
    - Cek duplikasi SKU: query `products` by `tenantId + sku + deletedAt:null` → 409 `{ field:"sku", code:"DUPLICATE_SKU" }` jika conflict
    - Cek duplikasi barcode (`baseBarcode` dan tiap `conversions[].barcode`): query lintas `products.baseBarcode` dan `unit_conversions.barcode` by `tenantId` → 409 `{ field:"barcode", code:"DUPLICATE_BARCODE" }` jika conflict
    - Guard: jika `priceScheme !== 'SINGLE'` dan `priceTiers` kosong → 400
    - Prisma `$transaction`: (1) `create Product`, (2) `createMany UnitConversion`, (3) `createMany PriceTier`
    - Return product detail lengkap (sama shape dengan GET `/[id]`)
    - File: `src/app/api/products/route.ts`
    - _Requirements: 1.4, 3.3, 3.4, 3.7, 3.8, 4.7, 6.1, 6.3_

  - [x] 2.4 Update `PATCH /api/products/[id]` untuk replace conversions dan priceTiers secara atomik
    - Validasi request body dengan `productFormSchema`
    - Guard reklasifikasi: jika `itemType` berubah dari `INV`/`ASM` ke `SRV`/`NON-INV` dan produk memiliki `currentQty > 0` di `InventoryBatch` → 422
    - Guard `baseUnitId` change: jika `baseUnitId` baru konflik dengan `unitId` di active UnitConversion → 400
    - Guard duplicate unit dalam conversions: jika ada dua baris dengan `unitId` sama → 409
    - Cek duplikasi SKU (excluding current product) → 409 `DUPLICATE_SKU`
    - Cek duplikasi barcode (excluding records dari product ini) → 409 `DUPLICATE_BARCODE`
    - Prisma `$transaction`: (1) `update Product`, (2) `updateMany UnitConversion set deletedAt=now()`, (3) `createMany UnitConversion`, (4) `deleteMany PriceTier`, (5) `createMany PriceTier`
    - File: `src/app/api/products/[id]/route.ts`
    - _Requirements: 1.7, 3.4, 3.5, 3.8, 3.9, 4.7, 4.8, 6.2, 6.3_

  - [x] 2.5 Update `POST /api/products/import` — migrasi dari CSV ke xlsx
    - Validasi MIME: hanya `.xlsx` diterima → 400 jika bukan
    - Parse file menggunakan `xlsx` (SheetJS) library — `npm install xlsx` jika belum ada
    - Kolom yang diharapkan (urutan): Kode Item, Barcode, Nama Item, Jenis, Merek, Rak, Tipe Item, Konversi, Satuan, Harga Pokok, Harga Jual, Keterangan
    - Mapping kolom Excel ke field database sesuai tabel di design.md: Jenis→categoryId (lookup/auto-create), Merek→brandId (lookup/auto-create), Rak→rack, Tipe Item→itemType (default `INV` jika kosong/tidak dikenal)
    - Guard: > 1000 unique Kode Item → 400 sebelum processing
    - Group rows by Kode Item; validasi setiap group: tepat satu row Konversi=1; group dengan 0 atau >1 base row → skip + error `INVALID_BASE_ROW`
    - Row Konversi≥2 dengan Harga Jual=0: buat `UnitConversion`, skip `PriceTier`
    - Barcode conflict dengan produk/unit berbeda dalam tenant → skip baris + error `DUPLICATE_BARCODE`
    - Prisma `$transaction` mencakup seluruh iterasi — rollback jika exception → 500
    - Return `{ created, updated, skipped, errors[] }` dengan errors berisi `{ row, kodeItem, reason }`
    - File: `src/app/api/products/import/route.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12_

- [x] 3. Checkpoint — Verifikasi API Layer
  - Jalankan `npm run typecheck` dan `npm run lint`, pastikan tidak ada error.

- [x] 4. Fase 3 — Frontend Pages & Components

  - [x] 4.1 Update list page produk — hapus modal, navigasi ke halaman form
    - Hapus state dan rendering modal dari halaman list
    - Tombol "Tambah Produk" navigate ke `/produk/tambah`
    - Tombol edit tiap row navigate ke `/produk/[id]/edit`
    - File: `src/app/(dashboard)/produk/page.tsx`
    - _Requirements: 5.1_

  - [x] 4.2 Buat `ConversionTable.tsx` — tabel inline konversi satuan
    - Props: `{ fields, append, remove, control, baseUnitId, units }` (dari `useFieldArray`)
    - Render `<table>` dengan 1 row per conversion: Satuan (dropdown), Konversi (integer input ≥2), Barcode (text, max 64), Harga Pokok (NumericFormat)
    - Tombol "Tambah Satuan" memanggil `append(defaultRow)`; delete icon memanggil `remove(index)`
    - Guard inline: jika row `unitId === baseUnitId` tampilkan error message di bawah row tersebut, blok submit
    - Semua cell controlled via `Controller` dari `react-hook-form`
    - File: `src/features/produk/ConversionTable.tsx`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [x] 4.3 Buat `PriceTierTable.tsx` — tabel inline harga jual
    - Props: `{ fields, append, remove, control, priceScheme, units, customerGroups }`
    - Jika `priceScheme === 'SINGLE'` render null (tidak ada tabel)
    - Jika `BY_QTY`: kolom Satuan | Jumlah Dari | Jumlah Sampai | Harga Jual
    - Jika `BY_LEVEL`: kolom Satuan | Level (CustomerGroup dropdown) | Harga Jual; guard inline duplicate `customerGroupId` per `unitId`
    - Jika `BY_UNIT`: kolom Satuan | Harga Jual
    - Tombol "Tambah Baris" + delete icon per row
    - File: `src/features/produk/PriceTierTable.tsx`
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.6_

  - [x] 4.4 Buat `TabDataUmum.tsx` — tab pertama ProductForm
    - Props: `{ control, errors }`
    - Field: `itemType` radio buttons (INV/ASM/NON-INV/SRV, label Indonesia), `sku` input (max 50), `name` input (required, max 200), `categoryId` dropdown, `brandId` dropdown, `rack` input (max 100), `note` textarea (max 1000)
    - Semua field menggunakan `Controller` dari `react-hook-form`
    - File: `src/features/produk/TabDataUmum.tsx`
    - _Requirements: 5.4, 1.8_

  - [x] 4.5 Buat `TabSatuan.tsx` — tab kedua ProductForm
    - Props: `{ control, errors, watch, setValue, units }`
    - Field: Satuan Dasar dropdown (required), Harga Pokok NumericFormat, Barcode base (max 64)
    - Embed `ConversionTable` dengan `useFieldArray` untuk `conversions`
    - Ketika `baseUnitId` berubah: tampilkan dialog konfirmasi "Mengubah satuan dasar akan menghapus semua konversi satuan yang telah diisi. Lanjutkan?" — konfirm → `remove all`, batal → `setValue('baseUnitId', prevValue)`
    - File: `src/features/produk/TabSatuan.tsx`
    - _Requirements: 5.5, 7.6_

  - [x] 4.6 Buat `TabHargaJual.tsx` — tab ketiga ProductForm
    - Props: `{ control, errors, watch, units, customerGroups }`
    - Field: `priceScheme` radio group (SINGLE/BY_QTY/BY_LEVEL/BY_UNIT, label Indonesia), `basePrice` NumericFormat
    - Embed `PriceTierTable` dengan `useFieldArray` untuk `priceTiers`
    - Ketika `priceScheme` berubah: `replace([])` untuk clear semua priceTiers
    - File: `src/features/produk/TabHargaJual.tsx`
    - _Requirements: 5.6, 8.4_

  - [x] 4.7 Buat `ProductForm.tsx` — container form 3 tab
    - Single `useForm` instance dengan `resolver: zodResolver(productFormSchema)` dan `defaultValues`
    - Render shadcn `Tabs` dengan tiga tab: Data Umum, Satuan, Harga Jual (tab switching tidak reset state)
    - Footer: tombol "Batal" (navigate ke `/produk`) di kiri, tombol "Simpan" (type submit) di kanan
    - `onSubmit`: `apiFetch` POST (tambah) atau PATCH (edit); handle 409 response → `setError(field, { message })` pada field yang dimaksud; handle 400/network error → toast error
    - On success: `router.push('/produk')` + `toast.success`
    - Fetch daftar `units` dan `customerGroups` untuk dropdown
    - Jika `mode === 'edit'`: fetch product detail dari `GET /api/products/[id]`, pre-populate form; handle fetch error → tampilkan error message, sembunyikan form
    - File: `src/features/produk/ProductForm.tsx`
    - _Requirements: 5.1, 5.2, 5.3, 5.7, 5.8, 5.9, 5.10, 6.4_

  - [x] 4.8 Buat halaman tambah produk
    - Render `<ProductForm mode="create" />`
    - File: `src/app/(dashboard)/produk/tambah/page.tsx`
    - _Requirements: 5.1_

  - [x] 4.9 Buat halaman edit produk
    - Ambil `id` dari `params`, render `<ProductForm mode="edit" productId={id} />`
    - File: `src/app/(dashboard)/produk/[id]/edit/page.tsx`
    - _Requirements: 5.1, 5.9, 5.10_

- [x] 5. Checkpoint — Verifikasi Frontend
  - Jalankan `npm run typecheck` dan `npm run lint`, pastikan tidak ada error.

- [x] 6. Fase 4 — WatermelonDB Sync

  - [x] 6.1 Update WatermelonDB schema v5→v6
    - Bump `appSchema` version dari 5 ke 6
    - Tambah kolom ke tabel `products`: `item_type` (string), `note` (string, isOptional), `price_scheme` (string), `base_price` (number), `base_unit_id` (string, isOptional)
    - Tambah migration step `{ toVersion: 6, steps: [addColumns({ table: 'products', columns: [...] })] }` ke array migrations
    - Update `Product` model class: tambah `@field('item_type')`, `@field('note')`, `@field('price_scheme')`, `@field('base_price')`, `@field('base_unit_id')` decorators
    - File: `src/core/db/schema.ts`, `src/core/db/migrations.ts`, `src/core/db/models/Product.ts`
    - _Requirements: 10.1, 10.3_

  - [x] 6.2 Update `mapProduct` di sync pull handler untuk kolom baru
    - Tambah mapping ke object yang dikembalikan: `item_type: p.itemType ?? 'INV'`, `note: p.note ?? null`, `price_scheme: p.priceScheme ?? 'SINGLE'`, `base_price: Number(p.basePrice ?? 0)`, `base_unit_id: p.baseUnitId ?? null`
    - Pastikan nilai default (`INV`, `SINGLE`, `0`) dikirim eksplisit untuk record lama yang belum punya nilai
    - File: `src/app/api/sync/route.ts`
    - _Requirements: 10.2, 10.4_

- [x] 7. Fase 5 — Tests

  - [x] 7.1 Tulis unit tests untuk Zod schemas di `schemas.ts`
    - Test setiap schema dengan valid input dan invalid input
    - Khusus: `itemType` missing → error, `note` > 1000 chars → error, `conversionFactor` = 1 → error, `conversionFactor` = 10001 → error
    - File: `src/features/produk/schemas.test.ts`
    - _Requirements: 1.4, 2.4, 3.7_

  - [x]* 7.2 Tulis property test P4 — conversionFactor valid range
    - Gunakan `fast-check` dengan `fc.integer()` di seluruh range Int32
    - Assert: `unitConversionRowSchema.safeParse({ conversionFactor: n, ... })` succeeds iff `2 ≤ n ≤ 10000`
    - **Property 4: conversionFactor Valid Range**
    - **Validates: Requirements 3.2, 3.7**
    - File: `src/features/produk/schemas.test.ts`

  - [x]* 7.3 Tulis property test P3 — Note round-trip preservation
    - Gunakan `fast-check` `fc.string({ minLength: 1, maxLength: 1000 })`
    - Test pure: `productDataUmumSchema.parse({ note: s, ... }).note === s` untuk arbitrary string
    - **Property 3: Note Round-Trip Preservation**
    - **Validates: Requirements 2.3**
    - File: `src/features/produk/schemas.test.ts`

  - [x] 7.4 Tulis unit tests untuk FEFO deduction logic
    - Ekstrak atau buat pure function `applyFefoDeduction(product, transactionQty, batches)` di `src/features/inventory/fefoDeduction.ts`
    - Test SRV/NON-INV: output harus array kosong `TransactionItemBatch` entries
    - Test INV/ASM dengan cukup stock: sum `qtyDeducted` harus equal `transactionQty`
    - File: `src/features/inventory/fefoDeduction.test.ts`
    - _Requirements: 1.5, 1.6_

  - [x]* 7.5 Tulis property test P1 — itemType SRV/NON-INV skip FEFO
    - Gunakan `fast-check` `fc.record({ itemType: fc.constantFrom('SRV', 'NON-INV'), qty: fc.integer({ min: 1, max: 1000 }), batches: fc.array(fc.record(...)) })`
    - Assert: hasil `applyFefoDeduction` selalu return array kosong
    - **Property 1: itemType SRV/NON-INV Skip FEFO Deduction**
    - **Validates: Requirements 1.5**
    - File: `src/features/inventory/fefoDeduction.test.ts`

  - [x]* 7.6 Tulis property test P2 — itemType INV/ASM apply FEFO
    - Gunakan `fast-check` generate product INV/ASM + batches dengan total currentQty ≥ transactionQty
    - Assert: sum `qtyDeducted` === `transactionQty`
    - **Property 2: itemType INV/ASM Apply FEFO Deduction**
    - **Validates: Requirements 1.6**
    - File: `src/features/inventory/fefoDeduction.test.ts`

  - [ ]* 7.7 Tulis property test P6 — SKU uniqueness per tenant
    - Gunakan `fast-check` generate set arbitrary SKU strings dan tenant ID
    - Test pure: mock Prisma context, assert second insert dengan SKU sama return 409
    - **Property 6: SKU Uniqueness per Tenant**
    - **Validates: Requirements 6.1, 6.2**
    - File: `src/features/produk/uniqueness.test.ts`

  - [ ]* 7.8 Tulis property test P5 — Barcode global uniqueness per tenant
    - Gunakan `fast-check` generate arbitrary non-empty barcode strings
    - Assert: tidak ada dua active records (product baseBarcode + unit_conversions barcode) dalam tenant yang sama memiliki barcode identik
    - **Property 5: Barcode Global Uniqueness per Tenant**
    - **Validates: Requirements 3.3, 3.8, 6.3**
    - File: `src/features/produk/uniqueness.test.ts`

  - [ ]* 7.9 Tulis property test P7 — PriceScheme replace atomicity
    - Gunakan `fast-check` generate arbitrary tier list scheme A, lalu switch ke scheme B dengan tier list baru
    - Assert: post-replace, tidak ada tier dari scheme A yang tersisa (pure function test dengan mock DB state)
    - **Property 7: PriceScheme Replace Atomicity**
    - **Validates: Requirements 4.8**
    - File: `src/features/produk/priceTier.test.ts`

  - [ ]* 7.10 Tulis property test P8 — basePrice fallback for unmatched tiers
    - Gunakan `fast-check` generate transaction input yang deliberately tidak cocok dengan tier manapun (qty, unitId, customerGroupId di luar range/set tier)
    - Assert: resolved price === `basePrice`
    - **Property 8: basePrice Fallback for Unmatched Tiers**
    - **Validates: Requirements 4.9, 4.10, 4.11**
    - File: `src/features/produk/priceTier.test.ts`

  - [ ]* 7.11 Tulis property test P9 — Import base-row uniqueness per Kode Item group
    - Gunakan `fast-check` generate row groups dengan varying count Konversi=1 (0, 1, 2+)
    - Assert: hanya group dengan tepat satu Konversi=1 yang diproses; group lain discarded dengan reason `INVALID_BASE_ROW`
    - **Property 9: Import Base-Row Uniqueness per Kode Item Group**
    - **Validates: Requirements 9.3**
    - File: `src/features/produk/import.test.ts`

  - [x] 7.12 Tulis integration tests untuk GET/POST/PATCH API handlers
    - Test `GET /api/products/[id]`: return 404 untuk produk deleted, return 200 + conversions + priceTiers untuk valid product
    - Test `POST /api/products/import` atomic rollback: inject deliberate error mid-batch → assert zero records created
    - Test `POST /api/products`: 409 pada duplicate SKU, 409 pada duplicate barcode, 400 pada missing itemType
    - File: `src/features/produk/api.test.ts`
    - _Requirements: 5.10, 9.12, 1.4, 6.1, 6.3_

- [x] 8. Final Checkpoint — Semua Tests Pass
  - Jalankan `npm run test -- --run` dan pastikan semua test pass.
  - Jalankan `npm run typecheck` dan `npm run lint` tanpa error.

## Notes

- Tasks bertanda `*` bersifat opsional dan dapat dilewati untuk MVP yang lebih cepat
- Urutan fase wajib dipatuhi: Fase 1 → Fase 2 → Fase 3 → Fase 4 → Fase 5
- `tenantId` dan `branchId` selalu diambil dari header JWT (`x-tenant-id`), tidak pernah dari request body
- Soft delete (`deletedAt`) wajib untuk `UnitConversion` — tidak boleh hard DELETE
- Semua Prisma write yang melibatkan `UnitConversion` + `PriceTier` harus dalam satu `$transaction`
- `fast-check` diinstal via `npm install --save-dev fast-check` jika belum tersedia
- Task opsional 7.7–7.11 dilewati (bertanda `*`). Perilaku yang dicakup P5/P6 sudah diuji example-based di `src/features/produk/api.test.ts` (409 duplicate SKU/barcode); P7 diuji via PATCH replace; P8 belum ada production resolver `resolveSellingPrice`, P9 belum ada pure function grouping — keduanya menunggu implementasi POS pricing/import grouping.
- Catatan checkpoint 8: `npm run test` masih merah di `src/app/masuk/__tests__/bug-condition-401.test.tsx` — test eksplorasi bug-condition yang memang dirancang gagal pada kode belum diperbaiki (tidak terkait revamp produk).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2", "2.3", "2.4", "2.5"] },
    { "id": 4, "tasks": ["4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "6.1"] },
    { "id": 5, "tasks": ["4.7", "6.2"] },
    { "id": 6, "tasks": ["4.8", "4.9"] },
    { "id": 7, "tasks": ["7.1", "7.4"] },
    { "id": 8, "tasks": ["7.2", "7.3", "7.5", "7.6", "7.7", "7.8", "7.9", "7.10", "7.11", "7.12"] }
  ]
}
```
