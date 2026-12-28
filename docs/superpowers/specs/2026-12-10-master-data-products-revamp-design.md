# Master Data Produk Revamp — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/master-data-produk-revamp` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-12-10-master-data-products-revamp.md](../plans/2026-12-10-master-data-products-revamp.md).

**Status:** 35 of 40 tasks complete (5 open).

## Requirements

### Introduction

Revamp fitur Master Data Produk pada sistem POS offline-first multi-tenant untuk retailer Indonesia. Perubahan mencakup: (1) form tambah/edit produk dipindah dari modal ke dedicated page dengan 3 tab, (2) model data produk diperluas untuk mendukung tipe item, keterangan, multi-satuan dengan konversi, dan multi-skema harga jual, (3) fitur import bermigrasi dari CSV ke Excel (.xlsx) dengan format multi-baris per produk.

Fitur ini beroperasi di atas stack Next.js App Router, Prisma/PostgreSQL, WatermelonDB (offline sync), dengan aturan multi-tenant (tenantId selalu dari JWT).

### Glossary

- **Product**: Master data barang/item yang bisa dijual atau digunakan dalam transaksi.
- **ItemType**: Klasifikasi produk — `INV` (Barang Inventori), `ASM` (Rakitan), `NON-INV` (Non Inventori), `SRV` (Jasa).
- **BaseUnit**: Satuan terkecil yang dapat dijual dari suatu produk (contoh: PCS dari pasangan PCS–DUS).
- **ConversionUnit**: Satuan tambahan dengan faktor konversi ke BaseUnit (contoh: 1 DUS = 40 PCS).
- **UnitConversion**: Entitas yang menyimpan relasi antara suatu Unit dengan Product beserta faktor konversi dan barcode-nya.
- **PriceScheme**: Skema penentuan harga jual produk; salah satu dari: `SINGLE`, `BY_QTY`, `BY_LEVEL`, `BY_UNIT`.
- **PriceTier**: Satu baris aturan harga dalam skema `BY_QTY` atau `BY_LEVEL` atau `BY_UNIT`.
- **CustomerGroup**: Grup pelanggan yang memiliki `priceLevel` (integer) dan `discount`, digunakan sebagai referensi level harga.
- **ProductForm**: Halaman dedicated (bukan modal) untuk membuat atau mengedit produk, berisi 3 tab: Data Umum, Satuan, Harga Jual.
- **ImportService**: Layanan backend yang memproses file Excel (.xlsx) dan melakukan upsert data produk beserta satuan dan harga.
- **Tenant**: Organisasi/toko yang menggunakan sistem; seluruh data produk terikat pada `tenantId` dari JWT.
- **SKU**: Kode unik internal produk per tenant (akan ditampilkan sebagai "Kode Item" di UI).
- **Barcode**: Kode barcode yang unik per kombinasi produk–satuan dalam satu tenant.

### Requirements

#### Requirement 1: Tipe Item pada Produk

**User Story:** Sebagai Admin, saya ingin mengklasifikasikan setiap produk dengan tipe item (Barang, Rakitan, Non Inventori, Jasa), sehingga sistem dapat menerapkan aturan inventori dan COGS yang sesuai.

##### Acceptance Criteria

1. THE Product_Model SHALL store an `itemType` field that accepts exactly one of the values: `INV`, `NON-INV`, `ASM`, or `SRV`.
2. THE Product_Model SHALL enforce `itemType` as a required field (non-nullable) with no default value.
3. THE System SHALL expose `itemType` values through a shared constants module so that both frontend and backend reference the same set of valid values.
4. WHEN a product is created without an `itemType`, THE API SHALL return a 400 error with a descriptive validation message.
5. WHEN a product has `itemType` of `SRV` or `NON-INV`, THE Sync_Engine SHALL skip FEFO batch deduction for that product during transaction processing.
6. WHEN a product has `itemType` of `INV` or `ASM`, THE Sync_Engine SHALL apply FEFO batch deduction and generate `TransactionItemBatch` ledger entries during transaction processing.
7. WHEN an Admin attempts to reclassify an `INV` or `ASM` product to `SRV` or `NON-INV` while `currentQty > 0`, THE API SHALL return a 422 error indicating the product has active stock and cannot be reclassified.
8. THE ProductForm_Page SHALL display `itemType` as a required radio button group with labels: "Barang" (INV), "Rakitan" (ASM), "Non Inventori" (NON-INV), "Jasa" (SRV).

---

#### Requirement 2: Kolom Keterangan pada Produk

**User Story:** Sebagai Admin, saya ingin menambahkan keterangan bebas pada produk, sehingga informasi tambahan seperti deskripsi atau catatan internal dapat disimpan.

##### Acceptance Criteria

1. THE Product_Model SHALL store an optional `note` field of type text with a maximum length of 1000 characters.
2. WHEN a product is created or updated without a `note`, THE System SHALL store the value as `null`.
3. WHEN a product is created or updated with a `note` value of 1 to 1000 characters, THE System SHALL persist the value exactly as provided without transformation.
4. IF a product is created or updated with a `note` exceeding 1000 characters, THEN THE System SHALL reject the request and return an error indicating the note length limit has been exceeded without modifying the existing product record.

---

#### Requirement 3: Multi-Satuan dengan Konversi

**User Story:** Sebagai Admin, saya ingin mendefinisikan beberapa satuan penjualan per produk dengan faktor konversi ke satuan dasar, sehingga cashier bisa menjual produk dalam satuan DUS sekaligus PCS dengan harga dan barcode berbeda.

##### Acceptance Criteria

1. THE Product_Model SHALL designate exactly one `Unit` as the `baseUnitId` (satuan dasar) per product, where the base unit has an implicit `conversionFactor` of 1.
2. THE System SHALL allow zero or more `UnitConversion` records per product, each referencing a different `Unit` and storing an integer `conversionFactor` between 2 and 10,000 (inclusive) representing the quantity of base units contained in that selling unit.
3. THE UnitConversion_Model SHALL store a `barcode` field (1–64 characters) that is unique per tenant across all unit conversions and all base barcodes of products within that tenant; uniqueness is enforced at the time of creation and update.
4. WHEN two `UnitConversion` records for the same product carry the same `unitId`, THE API SHALL return a 409 error response indicating a duplicate unit conflict, without persisting either record.
5. WHEN a `UnitConversion` is deleted, THE System SHALL set `deletedAt` to the current timestamp and retain the record in the database, and all subsequent queries for active unit conversions SHALL exclude records where `deletedAt` is not null.
6. THE UnitConversion_Model SHALL store a `unitCost` field (Decimal 12,2, range 0.01–999,999,999.99) representing the cost of goods for that selling unit, entered independently from the base unit cost.
7. WHEN a `UnitConversion` record is saved with `conversionFactor` less than 2 or greater than 10,000, THE API SHALL return a 400 error response indicating the valid range, without persisting the record.
8. WHEN a `UnitConversion` record is saved with a `barcode` that already exists for another active (non-deleted) unit conversion or product base barcode within the same tenant, THE API SHALL return a 409 error response indicating a duplicate barcode conflict, without persisting the record.
9. IF a product's `baseUnitId` is changed, THEN THE API SHALL return a 400 error response if any active `UnitConversion` record for that product references the new `baseUnitId`, without applying the change.

---

#### Requirement 4: Skema Harga Jual

**User Story:** Sebagai Admin, saya ingin memilih skema harga jual produk (Satu Harga, Berdasarkan Jumlah, Berdasarkan Level Harga, atau Berdasarkan Satuan), sehingga sistem dapat menerapkan harga yang tepat pada saat transaksi berlangsung.

##### Acceptance Criteria

1. THE Product_Model SHALL store a `priceScheme` field accepting exactly one of: `SINGLE`, `BY_QTY`, `BY_LEVEL`, `BY_UNIT`.
2. THE Product_Model SHALL store a `basePrice` field (Decimal 12,2) with a minimum value of 0.01 and a maximum value of 999,999,999.99, representing the selling price when `priceScheme` is `SINGLE` or the fallback price for other schemes.
3. WHEN `priceScheme` is `SINGLE`, THE System SHALL use `basePrice` as the selling price regardless of transaction quantity or unit.
4. WHEN `priceScheme` is `BY_QTY`, THE System SHALL store one or more `PriceTier` records each containing: `unitId`, `qtyFrom` (Integer ≥ 1), `qtyTo` (Integer > `qtyFrom`, or `null` for open-ended), and `price` (Decimal 12,2, minimum 0.01).
5. WHEN `priceScheme` is `BY_LEVEL`, THE System SHALL store one or more `PriceTier` records each containing: `unitId`, `customerGroupId` (FK to `CustomerGroup`), and `price` (Decimal 12,2, minimum 0.01).
6. WHEN `priceScheme` is `BY_UNIT`, THE System SHALL store one or more `PriceTier` records each containing: `unitId` and `price` (Decimal 12,2, minimum 0.01).
7. WHEN a product is saved with `priceScheme` other than `SINGLE` and no `PriceTier` records are provided, THE API SHALL return a 400 error indicating that at least one price tier is required.
8. WHEN `priceScheme` changes on an existing product, THE System SHALL delete all existing `PriceTier` records for that product before persisting the new tier records supplied in the same request.
9. WHEN `priceScheme` is `BY_QTY` and the transaction quantity matches no defined tier range, THE Transaction_Engine SHALL apply `basePrice` as the selling price.
10. WHEN `priceScheme` is `BY_LEVEL` and the transacting customer belongs to no matching `customerGroupId` in any `PriceTier`, THE Transaction_Engine SHALL apply `basePrice` as the selling price.
11. WHEN `priceScheme` is `BY_UNIT` and the transaction unit matches no `unitId` in any `PriceTier`, THE Transaction_Engine SHALL apply `basePrice` as the selling price.
12. IF a `PriceTier` record references a `unitId` that does not exist in the Units table, THEN THE API SHALL return a 400 error indicating the invalid unit reference and reject the entire save operation without persisting any changes.

---

#### Requirement 5: Halaman Dedicated ProductForm

**User Story:** Sebagai Admin, saya ingin mengisi atau mengedit data produk pada halaman tersendiri dengan 3 tab, sehingga form yang lebih kaya (tabel inline, banyak field) dapat dioperasikan tanpa batasan ruang modal/drawer.

##### Acceptance Criteria

1. THE ProductForm_Page SHALL be accessible at the routes `/produk/tambah` (create) and `/produk/[id]/edit` (edit).
2. THE ProductForm_Page SHALL render three tabs in order: "Data Umum", "Satuan", "Harga Jual".
3. WHEN a user navigates between tabs, THE ProductForm_Page SHALL retain all previously entered values without resetting state.
4. THE "Data Umum" tab SHALL contain: `itemType` radio buttons (INV/ASM/NON-INV/SRV with labels Barang/Rakitan/Non Inventori/Jasa), Kode Item (maps to `sku`, max 50 chars), Nama Item (required, max 200 chars), Jenis (Category dropdown, optional), Merek (Brand dropdown, optional), Rak (rack location text, max 100 chars, optional), Keterangan (textarea, max 1000 chars, optional).
5. THE "Satuan" tab SHALL contain: Satuan Dasar dropdown (required), Harga Pokok numeric input (0–999,999,999 using NumericFormat), Barcode text input for the base unit (optional, max 64 chars), and an inline-editable conversion unit table (max 20 rows) with columns: Satuan, Konversi (integer ≥ 2), Barcode (max 64 chars), Harga Pokok (NumericFormat).
6. THE "Harga Jual" tab SHALL contain: a `priceScheme` radio group (SINGLE/BY_QTY/BY_LEVEL/BY_UNIT) and an inline-editable price table whose columns adapt to the selected scheme.
7. WHEN a user submits the form with any required field empty, THE ProductForm_Page SHALL display inline validation errors on the relevant field without navigating away. Required fields: itemType, Kode Item, Nama Item, Satuan Dasar, Harga Pokok.
8. WHEN a product is successfully saved, THE ProductForm_Page SHALL redirect the user to `/produk` and display a success toast notification.
9. WHEN a user opens the edit page for an existing product, THE ProductForm_Page SHALL pre-populate all fields including conversion units and price tiers from the API response.
10. WHEN the API call to fetch product data for the edit page fails, THE ProductForm_Page SHALL display an error message and SHALL NOT render the form fields.

---

#### Requirement 6: Tab Data Umum — Validasi & Uniqueness

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode item dan barcode satuan dasar dalam satu tenant, sehingga data master tetap konsisten dan pencarian barcode di POS selalu memberikan hasil tepat.

##### Acceptance Criteria

1. WHEN a product is created with a `sku` that already exists for the same `tenantId` (and `deletedAt IS NULL`), THE API SHALL return a 409 error with body `{ "field": "sku", "code": "DUPLICATE_SKU" }`.
2. WHEN a product is updated with a `sku` that conflicts with another active product in the same tenant (excluding the product being updated), THE API SHALL return a 409 error with body `{ "field": "sku", "code": "DUPLICATE_SKU" }`.
3. WHEN a base unit `barcode` is provided and is non-empty, and it already exists in the tenant's active product base barcodes or active unit-conversion barcodes (`deletedAt IS NULL`), THE API SHALL return a 409 error with body `{ "field": "barcode", "code": "DUPLICATE_BARCODE" }`.
4. THE ProductForm_Page SHALL surface API 409 errors as inline field-level validation messages on the conflicting field using the `field` value from the error response body.
5. WHEN a base unit `barcode` is an empty string or null, THE System SHALL skip the barcode uniqueness check.

---

#### Requirement 7: Tab Satuan — Tabel Konversi Inline

**User Story:** Sebagai Admin, saya ingin menambah, mengedit, dan menghapus satuan konversi langsung di dalam form produk tanpa membuka modal terpisah, sehingga alur pengisian data lebih cepat.

##### Acceptance Criteria

1. THE Conversion_Table SHALL allow adding a new row with an "Tambah Satuan" button that appends an editable row at the bottom.
2. THE Conversion_Table SHALL allow editing any cell in a row inline without navigating away.
3. THE Conversion_Table SHALL allow removing a row via a delete icon on each row.
4. WHEN a row is removed before the product is saved, THE System SHALL remove the row from local form state without calling the API.
5. WHEN a user attempts to save a conversion row where `unitId` equals the product's `baseUnitId`, THE Conversion_Table SHALL display an inline row-level error message without submitting the form.
6. WHEN the `baseUnitId` changes, THE ProductForm_Page SHALL display a confirmation dialog stating "Mengubah satuan dasar akan menghapus semua konversi satuan yang telah diisi. Lanjutkan?" with Cancel and Confirm buttons. IF the user confirms, THE ProductForm_Page SHALL clear all existing conversion rows. IF the user cancels, THE ProductForm_Page SHALL revert the `baseUnitId` to its previous value.

---

#### Requirement 8: Tab Harga Jual — Tabel Harga Inline

**User Story:** Sebagai Admin, saya ingin mengisi baris harga dalam tabel inline sesuai skema yang dipilih, sehingga konfigurasi harga multi-tier tidak memerlukan modal terpisah.

##### Acceptance Criteria

1. WHEN `priceScheme` is `BY_QTY`, THE Price_Table SHALL show columns: Satuan (dropdown of product units), Jumlah Dari (integer input, ≥ 1), Jumlah Sampai (integer input, > Jumlah Dari or blank for open-ended last row), Harga Jual (NumericFormat input).
2. WHEN `priceScheme` is `BY_LEVEL`, THE Price_Table SHALL show columns: Satuan (dropdown), Level (dropdown populated from active `CustomerGroup` records ordered by `priceLevel` ascending), Harga Jual (NumericFormat input).
3. WHEN `priceScheme` is `BY_UNIT`, THE Price_Table SHALL show columns: Satuan (dropdown), Harga Jual (NumericFormat input).
4. WHEN `priceScheme` changes, THE Price_Table SHALL clear all existing rows and reset the table to empty.
5. THE Price_Table SHALL allow adding rows via "Tambah Baris" and removing rows via a delete icon per row.
6. WHEN `priceScheme` is `BY_LEVEL`, THE Price_Table SHALL prevent saving duplicate `customerGroupId` entries within the same `unitId` for the same product, displaying an inline row-level error if a duplicate is detected before submission.

---

#### Requirement 9: Import Produk dari Excel

**User Story:** Sebagai Admin, saya ingin mengimpor data produk dari file Excel (.xlsx) dengan format multi-baris per produk, sehingga onboarding data massal lebih cepat dan mendukung format yang sudah digunakan oleh toko.

##### Acceptance Criteria

1. THE Import_Page SHALL accept only `.xlsx` files; IF a non-.xlsx file is submitted, THEN THE Import_Page SHALL display an error "Format file tidak valid. Gunakan file .xlsx".
2. THE ImportService SHALL parse the Excel file expecting columns in order: Kode Item, Barcode, Nama Item, Jenis, Merek, Rak, Tipe Item, Konversi, Satuan, Harga Pokok, Harga Jual, Keterangan.
3. WHEN multiple rows share the same Kode Item, THE ImportService SHALL treat the row with Konversi=1 as the base unit row and remaining rows (Konversi ≥ 2) as conversion unit rows. IF a Kode Item group contains multiple rows with Konversi=1, THE ImportService SHALL skip all rows of that Kode Item and add an entry to the error report.
4. WHEN a row has Harga Jual=0 on a non-base-unit row, THE ImportService SHALL create the `UnitConversion` record but SHALL NOT create a `PriceTier` for that unit.
5. THE ImportService SHALL upsert products by `sku` within the same tenant: existing products are updated (all sub-records replaced, not merged), new products are created.
6. WHEN an imported row references a `Category` name that does not exist in the tenant, THE ImportService SHALL create the `Category` record automatically.
7. WHEN an imported row references a `Brand` name that does not exist in the tenant, THE ImportService SHALL create the `Brand` record automatically.
8. WHEN an imported row references a `Unit` code that does not exist in the tenant, THE ImportService SHALL create the `Unit` record automatically.
9. WHEN the import file contains a barcode that already exists in the tenant for a different product's unit, THE ImportService SHALL skip that specific row and include the row number, the conflicting barcode, and the reason "DUPLICATE_BARCODE" in the error report.
10. THE ImportService SHALL return a summary response containing: `created` count, `updated` count, `skipped` count, and an array of `errors` with `row` (1-based row number), `kodeItem`, and `reason`.
11. WHEN the import file contains more than 1000 unique Kode Item values, THE ImportService SHALL return a 400 error before processing.
12. THE ImportService SHALL execute all upsert operations within a single Prisma `$transaction` to ensure atomicity; IF any exception is thrown during processing, THEN THE ImportService SHALL roll back all changes and return a 500 error with the exception message.

---

#### Requirement 10: Sinkronisasi Skema Data ke WatermelonDB

**User Story:** Sebagai sistem, saya ingin schema WatermelonDB pada klien mencerminkan kolom baru (`itemType`, `note`, `priceScheme`, `basePrice`, `baseUnitId`), sehingga data produk yang disinkronisasi dari server dapat disimpan dan dibaca secara offline.

##### Acceptance Criteria

1. THE WatermelonDB_Schema SHALL include `item_type` (string), `note` (string, nullable), `price_scheme` (string), `base_price` (number), and `base_unit_id` (string) columns on the `products` table.
2. THE Sync_Pull_Handler SHALL include `itemType`, `note`, `priceScheme`, `basePrice`, and `baseUnitId` in the `updated` and `created` payloads for the `products` collection.
3. THE System SHALL increment the WatermelonDB schema version number when new columns are added.
4. WHEN a client runs a sync pull after the schema migration, all existing product records SHALL retain their prior field values, with `item_type` defaulting to `'INV'`, `note` defaulting to `null`, `price_scheme` defaulting to `'SINGLE'`, and `base_price` defaulting to `0` for records that did not have these fields before the migration.

## Design

### Overview

Revamp Master Data Produk mengubah tiga hal utama: (1) form tambah/edit dipindahkan dari modal ke halaman dedicated 3-tab, (2) model data diperluas dengan `itemType`, `note`, multi-satuan dengan konversi, dan multi-skema harga jual, (3) import bermigrasi dari CSV ke Excel (.xlsx) dengan format multi-baris per produk.

Implementasi menyentuh empat lapisan secara bersamaan: Prisma schema migration → API route handlers → Frontend pages/components → WatermelonDB offline schema. Semua perubahan multi-tenant-safe (tenantId selalu dari JWT header, tidak pernah dari request body).

---

### Architecture

#### Lapisan dan Dependensi

```
Browser (Next.js App Router)
  └── /produk          → list page (table + search + pagination)
  └── /produk/tambah   → ProductForm (tabs: Data Umum, Satuan, Harga Jual)
  └── /produk/[id]/edit → ProductForm (pre-populated)

API Layer (Next.js Route Handlers — Node runtime)
  GET  /api/products             → list with pagination
  POST /api/products             → create + conversions + priceTiers (atomic)
  GET  /api/products/[id]        → detail + conversions + priceTiers
  PATCH /api/products/[id]       → update + replace conversions + priceTiers (atomic)
  DELETE /api/products/[id]      → soft delete
  POST /api/products/import      → xlsx batch upsert (atomic $transaction)

Database Layer (PostgreSQL via Prisma)
  products          ← tambah itemType, note, priceScheme, basePrice, baseUnitId
  unit_conversions  ← model baru
  price_tiers       ← model baru

WatermelonDB (IndexedDB — offline)
  products table    ← tambah kolom baru, schema v6, migration step
  sync pull handler ← mapProduct updated
```

#### Data Flow: Create/Edit Product

```
ProductForm.tsx
  react-hook-form (productFormSchema)
    └── Tab 1: Data Umum  → { itemType, sku, name, categoryId, brandId, rack, note }
    └── Tab 2: Satuan     → { baseUnitId, baseCost, baseBarcode, conversions[] }
    └── Tab 3: Harga Jual → { priceScheme, basePrice, priceTiers[] }
  onSubmit → apiFetch POST /api/products (atau PATCH /api/products/[id])
    └── API validates with zod
    └── Prisma $transaction:
          1. upsert Product
          2. deleteMany UnitConversion (soft delete existing)
          3. createMany UnitConversion
          4. deleteMany PriceTier
          5. createMany PriceTier
    └── Response: product detail + conversions + priceTiers
  On success → router.push('/produk') + toast.success
```

#### Data Flow: Import Excel

```
Import button → <input accept=".xlsx"> → FormData POST /api/products/import
  └── Validate MIME type (.xlsx only)
  └── Parse with xlsx (SheetJS) library
  └── Group rows by Kode Item
  └── Validate each group (exactly one Konversi=1 row)
  └── Prisma $transaction:
        for each valid group:
          1. auto-create Category/Brand/Unit if not exists
          2. upsert Product (by tenantId_sku)
          3. deleteMany UnitConversion (soft delete)
          4. createMany UnitConversion
          5. deleteMany PriceTier (replace)
          6. createMany PriceTier
  └── Return { created, updated, skipped, errors[] }
```

##### Excel Column Mapping

Kolom Excel (urutan: Kode Item, Barcode, Nama Item, Jenis, Merek, Rak, Tipe Item, Konversi, Satuan, Harga Pokok, Harga Jual, Keterangan) dipetakan ke field database sebagai berikut:

| Kolom Excel | Field Database | Keterangan |
|-------------|---------------|------------|
| Kode Item | `products.sku` | Identifier group; baris dengan Konversi=1 adalah base row |
| Barcode | `products.barcode` (base) / `unit_conversions.barcode` (konversi) | Bergantung nilai Konversi |
| Nama Item | `products.name` | Hanya dari base row |
| **Jenis** | `products.categoryId` | Lookup by name di tabel `categories`; auto-create jika belum ada |
| **Merek** | `products.brandId` | Lookup by name di tabel `brands`; auto-create jika belum ada |
| **Rak** | `products.rack` | Field rak/lokasi produk |
| **Tipe Item** | `products.itemType` | Nilai valid: `INV`, `ASM`, `NON-INV`, `SRV`; jika kosong atau tidak dikenali → default `INV` |
| Konversi | `unit_conversions.conversionFactor` | Nilai 1 = base unit row; ≥2 = conversion unit row |
| Satuan | `products.baseUnitId` (Konversi=1) / `unit_conversions.unitId` (Konversi≥2) | Lookup by code di tabel `units`; auto-create jika belum ada |
| Harga Pokok | `products.baseCost` (Konversi=1) / `unit_conversions.unitCost` (Konversi≥2) | |
| Harga Jual | `products.basePrice` (Konversi=1) / `price_tiers.price` (Konversi≥2, skip jika 0) | Konversi≥2 dengan Harga Jual=0: buat UnitConversion, skip PriceTier |
| Keterangan | `products.note` | Hanya dari base row |

---

### Components and Interfaces

#### File Manifest — Baru & Dimodifikasi

| Path | Status | Keterangan |
|------|--------|------------|
| `prisma/schema.prisma` | Modify | Tambah kolom ke `products`, tambah `UnitConversion`, `PriceTier` |
| `prisma/migrations/…` | New | Migration file untuk perubahan schema |
| `src/shared/constants/itemType.ts` | New | ITEM_TYPE const + label Indonesia |
| `src/shared/constants/priceScheme.ts` | New | PRICE_SCHEME const + label Indonesia |
| `src/features/produk/schemas.ts` | New | Zod schemas untuk ProductForm |
| `src/app/api/products/route.ts` | Modify | POST terima payload baru; GET tetap tapi include baru |
| `src/app/api/products/[id]/route.ts` | Modify | Tambah GET handler; PATCH terima payload baru |
| `src/app/api/products/import/route.ts` | Modify | Migrasi CSV → xlsx |
| `src/app/(dashboard)/produk/page.tsx` | Modify | Hapus modal, navigate ke halaman form |
| `src/app/(dashboard)/produk/tambah/page.tsx` | New | Halaman tambah produk |
| `src/app/(dashboard)/produk/[id]/edit/page.tsx` | New | Halaman edit produk |
| `src/features/produk/ProductForm.tsx` | New | Container form 3 tab |
| `src/features/produk/TabDataUmum.tsx` | New | Tab 1 |
| `src/features/produk/TabSatuan.tsx` | New | Tab 2 |
| `src/features/produk/TabHargaJual.tsx` | New | Tab 3 |
| `src/features/produk/ConversionTable.tsx` | New | Inline editable table untuk satuan |
| `src/features/produk/PriceTierTable.tsx` | New | Inline editable table untuk harga |
| `src/core/db/schema.ts` | Modify | WatermelonDB schema v6, tambah kolom products |
| `src/core/db/migrations.ts` | Modify | Tambah migration step v5→v6 |
| `src/core/db/models/Product.ts` | Modify | Tambah field decorator baru |
| `src/app/api/sync/route.ts` | Modify | `mapProduct` include kolom baru |

#### Shared Constants

**`src/shared/constants/itemType.ts`**
```typescript
export const ITEM_TYPE = {
  INV:     'INV',
  ASM:     'ASM',
  NON_INV: 'NON-INV',
  SRV:     'SRV',
} as const;

export type ItemType = typeof ITEM_TYPE[keyof typeof ITEM_TYPE];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  INV:     'Barang',
  ASM:     'Rakitan',
  'NON-INV': 'Non Inventori',
  SRV:     'Jasa',
};
```

**`src/shared/constants/priceScheme.ts`**
```typescript
export const PRICE_SCHEME = {
  SINGLE:   'SINGLE',
  BY_QTY:   'BY_QTY',
  BY_LEVEL: 'BY_LEVEL',
  BY_UNIT:  'BY_UNIT',
} as const;

export type PriceScheme = typeof PRICE_SCHEME[keyof typeof PRICE_SCHEME];

export const PRICE_SCHEME_LABELS: Record<PriceScheme, string> = {
  SINGLE:   'Satu Harga',
  BY_QTY:   'Berdasarkan Jumlah',
  BY_LEVEL: 'Berdasarkan Level Harga',
  BY_UNIT:  'Berdasarkan Satuan',
};
```

#### Zod Schemas (`src/features/produk/schemas.ts`)

```typescript
// Tab 1 — Data Umum
export const productDataUmumSchema = z.object({
  itemType:   z.enum(['INV', 'ASM', 'NON-INV', 'SRV']),
  sku:        z.string().min(1).max(50),
  name:       z.string().min(1).max(200),
  categoryId: z.string().uuid().optional().nullable(),
  brandId:    z.string().uuid().optional().nullable(),
  rack:       z.string().max(100).optional().nullable(),
  note:       z.string().max(1000).optional().nullable(),
});

// Tab 2 — Satuan
export const unitConversionRowSchema = z.object({
  unitId:           z.string().uuid(),
  conversionFactor: z.coerce.number().int().min(2).max(10000),
  barcode:          z.string().max(64).optional().nullable(),
  unitCost:         z.coerce.number().min(0).max(999_999_999.99),
});

export const productSatuanSchema = z.object({
  baseUnitId:   z.string().uuid(),
  baseCost:     z.coerce.number().min(0).max(999_999_999.99),
  baseBarcode:  z.string().max(64).optional().nullable(),
  conversions:  z.array(unitConversionRowSchema).max(20),
});

// Tab 3 — Harga Jual
export const priceTierRowSchema = z.object({
  unitId:          z.string().uuid(),
  qtyFrom:         z.coerce.number().int().min(1).optional().nullable(),
  qtyTo:           z.coerce.number().int().optional().nullable(),
  customerGroupId: z.string().uuid().optional().nullable(),
  price:           z.coerce.number().min(0.01).max(999_999_999.99),
});

export const productHargaJualSchema = z.object({
  priceScheme: z.enum(['SINGLE', 'BY_QTY', 'BY_LEVEL', 'BY_UNIT']),
  basePrice:   z.coerce.number().min(0.01).max(999_999_999.99),
  priceTiers:  z.array(priceTierRowSchema),
});

// Merged form schema
export const productFormSchema = productDataUmumSchema
  .merge(productSatuanSchema)
  .merge(productHargaJualSchema);
```

#### API Payload Contracts

**POST/PATCH `/api/products[/id]` Request Body**
```typescript
interface ProductUpsertPayload {
  // Data Umum
  itemType:   ItemType;
  sku:        string;
  name:       string;
  categoryId?: string | null;
  brandId?:   string | null;
  rack?:      string | null;
  note?:      string | null;
  // Satuan
  baseUnitId:   string;
  baseCost:     number;
  baseBarcode?: string | null;
  conversions:  ConversionRow[];
  // Harga Jual
  priceScheme: PriceScheme;
  basePrice:   number;
  priceTiers:  PriceTierRow[];
}
```

**GET `/api/products/[id]` Response**
```typescript
interface ProductDetailResponse {
  id: string;
  tenantId: string;
  itemType: ItemType;
  sku: string;
  name: string;
  barcode: string | null;
  rack: string | null;
  note: string | null;
  baseUnitId: string | null;
  baseCost: number;
  priceScheme: PriceScheme;
  basePrice: number;
  reorderPoint: number;
  categoryRef: { id: string; name: string } | null;
  brandRef:    { id: string; name: string } | null;
  unitRef:     { id: string; code: string; name: string | null } | null;
  conversions: ConversionRow[];
  priceTiers:  PriceTierRow[];
}
```

#### Frontend Components

**`ProductForm.tsx`** — single entry point, owns all form state via `react-hook-form`

```
ProductForm
  ├── Tabs (shadcn) — "Data Umum" | "Satuan" | "Harga Jual"
  │    ├── TabDataUmum    — receives { control, errors }
  │    ├── TabSatuan      — receives { control, errors, watch('baseUnitId') }
  │    └── TabHargaJual   — receives { control, errors, watch('priceScheme') }
  └── Footer — Batal (back to /produk) | Simpan (submit)
```

State dipertahankan antar tab karena semua field terdaftar di satu `useForm` instance. `useFieldArray` digunakan untuk `conversions` dan `priceTiers`.

**`ConversionTable.tsx`** — props: `{ fields, append, remove, control, baseUnitId, units }`
- Render `<table>` dengan 1 row per conversion
- Setiap cell adalah controlled input via `control`
- Delete icon memanggil `remove(index)`
- Guard: tampilkan inline error jika `unitId === baseUnitId`

**`PriceTierTable.tsx`** — props: `{ fields, append, remove, control, priceScheme, units, customerGroups }`
- Column set berubah berdasarkan `priceScheme`:
  - `SINGLE`: tidak ada tabel
  - `BY_QTY`: Satuan | Jml Dari | Jml Sampai | Harga Jual
  - `BY_LEVEL`: Satuan | Level (CustomerGroup) | Harga Jual
  - `BY_UNIT`: Satuan | Harga Jual

---

### Data Models

#### Prisma Schema Changes

##### `products` — Kolom Baru

```prisma
model Product {
  // ... existing fields ...
  itemType     String      @db.VarChar(10)           // 'INV' | 'ASM' | 'NON-INV' | 'SRV'
  note         String?     @db.Text
  baseCost     Decimal     @default(0) @db.Decimal(12, 2)
  baseBarcode  String?     @db.VarChar(64)
  rack         String?     @db.VarChar(100)
  priceScheme  String      @default("SINGLE") @db.VarChar(20)
  basePrice    Decimal     @default(0) @db.Decimal(12, 2)
  baseUnitId   String?     @db.Uuid
  baseUnit     Unit?       @relation("ProductBaseUnit", fields: [baseUnitId], references: [id], onDelete: SetNull)

  // existing: unitId → kept as-is for backward compat (aliases to baseUnitId at API layer)
  unitConversions UnitConversion[]
  priceTiers      PriceTier[]
}
```

> **Keputusan `unitId` vs `baseUnitId`:** Prisma schema menyimpan `baseUnitId` sebagai kolom baru (UUID FK ke units). Kolom `unitId` yang lama dipertahankan untuk backward compat dan di-alias ke `baseUnitId` di API layer. Migration akan mengisi `baseUnitId` dari `unitId` untuk record existing.

##### Model Baru: `UnitConversion`

```prisma
model UnitConversion {
  id               String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId         String    @db.Uuid
  productId        String    @db.Uuid
  unitId           String    @db.Uuid
  conversionFactor Int                               // 2–10,000
  barcode          String?   @db.VarChar(64)
  unitCost         Decimal   @db.Decimal(12, 2)
  createdAt        DateTime  @default(now())
  updatedAt        DateTime  @updatedAt
  deletedAt        DateTime?
  tenant           Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  product          Product   @relation(fields: [productId], references: [id], onDelete: Cascade)
  unit             Unit      @relation(fields: [unitId], references: [id], onDelete: Restrict)

  @@unique([tenantId, productId, unitId])
  @@index([tenantId, barcode])                       // barcode lookup for POS scan
  @@map("unit_conversions")
}
```

##### Model Baru: `PriceTier`

```prisma
model PriceTier {
  id              String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  productId       String    @db.Uuid
  unitId          String    @db.Uuid
  priceScheme     String    @db.VarChar(20)          // snapshot of scheme at creation
  qtyFrom         Int?
  qtyTo           Int?
  customerGroupId String?   @db.Uuid
  price           Decimal   @db.Decimal(12, 2)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  product         Product   @relation(fields: [productId], references: [id], onDelete: Cascade)
  unit            Unit      @relation(fields: [unitId], references: [id], onDelete: Restrict)
  customerGroup   CustomerGroup? @relation(fields: [customerGroupId], references: [id], onDelete: SetNull)

  @@index([productId, priceScheme])
  @@map("price_tiers")
}
```

##### Index untuk POS Barcode Scan

```prisma
// products — base barcode lookup
@@index([tenantId, baseBarcode])

// unit_conversions — conversion barcode lookup
@@index([tenantId, barcode])  // ← already in model above
```

#### WatermelonDB Schema (`src/core/db/schema.ts`)

Schema version bump: **5 → 6**. Tambah kolom ke tabel `products`:

```typescript
tableSchema({
  name: 'products',
  columns: [
    { name: 'tenant_id',    type: 'string' },
    { name: 'name',         type: 'string' },
    { name: 'sku',          type: 'string' },
    { name: 'selling_price', type: 'number' },     // backward compat
    { name: 'reorder_point', type: 'number' },
    { name: 'deleted_at',   type: 'number', isOptional: true },
    // NEW v6
    { name: 'item_type',    type: 'string' },
    { name: 'note',         type: 'string', isOptional: true },
    { name: 'price_scheme', type: 'string' },
    { name: 'base_price',   type: 'number' },
    { name: 'base_unit_id', type: 'string', isOptional: true },
  ],
}),
```

Migration step di `migrations.ts` (v5 → v6):

```typescript
{
  toVersion: 6,
  steps: [
    addColumns({
      table: 'products',
      columns: [
        { name: 'item_type',    type: 'string' },
        { name: 'note',         type: 'string', isOptional: true },
        { name: 'price_scheme', type: 'string' },
        { name: 'base_price',   type: 'number' },
        { name: 'base_unit_id', type: 'string', isOptional: true },
      ],
    }),
  ],
},
```

WatermelonDB mengisi kolom baru dengan nilai default (`''` untuk string, `0` untuk number, `null` untuk optional) secara otomatis pada migration. `mapProduct` di sync pull handler akan selalu mengirimkan nilai eksplisit: `item_type: 'INV'`, `price_scheme: 'SINGLE'`, `base_price: 0` untuk record lama yang belum punya nilai.

#### Database Migration Plan

1. `prisma migrate dev --name add_product_revamp_fields` menghasilkan migration SQL yang:
   - Menambah kolom baru ke `products` dengan default: `item_type VARCHAR(10) NOT NULL DEFAULT 'INV'`, `price_scheme VARCHAR(20) NOT NULL DEFAULT 'SINGLE'`, `base_price DECIMAL(12,2) NOT NULL DEFAULT 0`
   - Membuat tabel `unit_conversions`
   - Membuat tabel `price_tiers`
2. Setelah migration, default dihapus dari schema (kolom menjadi required tanpa default di Prisma) agar validasi API berjalan.

---

### Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

#### Property 1: itemType SRV/NON-INV Skip FEFO Deduction

*For any* transaction item whose product has `itemType` of `SRV` or `NON-INV`, the FEFO batch deduction step SHALL produce zero `TransactionItemBatch` entries for that item, regardless of transaction quantity or available stock.

**Validates: Requirements 1.5**

---

#### Property 2: itemType INV/ASM Apply FEFO Deduction

*For any* transaction item whose product has `itemType` of `INV` or `ASM` and has sufficient `currentQty` across batches, the FEFO deduction SHALL create one or more `TransactionItemBatch` records whose `qtyDeducted` values sum exactly to the transaction item's `quantity`.

**Validates: Requirements 1.6**

---

#### Property 3: Note Round-Trip Preservation

*For any* string of length 1 to 1000 characters, storing it as a product's `note` field and then retrieving that product SHALL return the identical string without any transformation, truncation, or escaping.

**Validates: Requirements 2.3**

---

#### Property 4: conversionFactor Valid Range

*For any* integer value `f`, attempting to create a `UnitConversion` with `conversionFactor = f` SHALL succeed if and only if `2 ≤ f ≤ 10,000`; all values outside this range SHALL be rejected with a 400 error.

**Validates: Requirements 3.2, 3.7**

---

#### Property 5: Barcode Global Uniqueness per Tenant

*For any* set of active (non-deleted) product base barcodes and unit-conversion barcodes within the same tenant, no two records SHALL share the same non-empty barcode value. Any attempt to save a record with a barcode that already exists in the tenant's active barcode space SHALL be rejected with a 409 error.

**Validates: Requirements 3.3, 3.8, 6.3**

---

#### Property 6: SKU Uniqueness per Tenant

*For any* set of active (non-deleted) products within the same tenant, no two records SHALL share the same `sku` value. Creating or updating a product with a `sku` that conflicts with another active product in the same tenant SHALL return a 409 error.

**Validates: Requirements 6.1, 6.2**

---

#### Property 7: PriceScheme Replace Atomicity

*For any* product with existing `PriceTier` records of scheme A, changing its `priceScheme` to scheme B and providing a new set of tiers SHALL result in exactly the new tier records persisting — no tier from scheme A SHALL remain after the operation completes.

**Validates: Requirements 4.8**

---

#### Property 8: basePrice Fallback for Unmatched Tiers

*For any* transaction lookup where the transaction's quantity, customer level, or selling unit matches no defined `PriceTier` for the product, the resolved selling price SHALL equal the product's `basePrice`.

**Validates: Requirements 4.9, 4.10, 4.11**

---

#### Property 9: Import Base-Row Uniqueness per Kode Item Group

*For any* import file group sharing the same Kode Item, the import SHALL process the group if and only if exactly one row has `Konversi = 1`; groups with zero or more than one `Konversi = 1` rows SHALL be entirely skipped and reported in the error array with reason `INVALID_BASE_ROW`.

**Validates: Requirements 9.3**

---

### Error Handling

#### API Error Response Shape

Semua error response mengikuti format:

```typescript
// Generic error
{ "error": "Human-readable message" }

// Field-level conflict (409)
{ "field": "sku" | "barcode", "code": "DUPLICATE_SKU" | "DUPLICATE_BARCODE" }

// Import error array item
{ "row": number, "kodeItem": string, "reason": string }
```

#### Error Strategies by Layer

| Scenario | HTTP Status | Handling |
|----------|-------------|----------|
| `itemType` missing | 400 | Zod validation sebelum Prisma |
| `note` > 1000 chars | 400 | Zod validation |
| `conversionFactor` out of range | 400 | Zod validation |
| Duplicate SKU | 409 | Prisma P2002 → `{ field: "sku", code: "DUPLICATE_SKU" }` |
| Duplicate barcode | 409 | Manual uniqueness check sebelum insert → `{ field: "barcode", code: "DUPLICATE_BARCODE" }` |
| Reclassify INV/ASM → SRV/NON-INV with active stock | 422 | Explicit currentQty check sebelum update |
| `unitId` === `baseUnitId` in conversion | 409 | Explicit guard sebelum Prisma |
| baseUnitId change conflicts existing conversion | 400 | Explicit guard |
| priceTier references non-existent unitId | 400 | FK check via Prisma include |
| Prisma transaction failure | 500 | Catch + rollback otomatis |
| Import non-.xlsx file | 400 | MIME type check sebelum parse |
| Import > 1000 unique Kode Item | 400 | Count check sebelum loop |
| Import atomic failure | 500 | `$transaction` auto-rollback + error message |

#### Frontend Error Handling

- **409 field errors**: `ProductForm.tsx` mendeteksi `response.status === 409` dan memanggil `setError(field, { message: ... })` pada field yang dimaksud dari `error.field`
- **400 validation errors**: Toast error dengan pesan dari API
- **Network errors**: Toast error generic + form tetap terbuka (tidak navigate away)
- **Import errors**: Toast ringkasan + detail baris error ditampilkan di panel expandable di bawah tombol import

---

### Testing Strategy

Fitur ini mencakup business logic murni (FEFO skip/apply, price resolution, barcode uniqueness) yang sangat cocok untuk property-based testing, serta UI rendering dan routing yang lebih cocok untuk example-based tests.

**Library PBT:** [`fast-check`](https://fast-check.dev/) — cocok untuk Node environment Vitest yang sudah dikonfigurasi.

**Unit Tests (Vitest, example-based):**
- Schema validation: setiap Zod schema diuji dengan valid dan invalid input
- `itemType` guard: test 400 ketika field kosong
- Reclassify guard: test 422 dengan mock stock > 0
- PriceTier column adaption: render snapshot per priceScheme
- ProductForm tab retention: navigasi tab tidak reset form state
- Import MIME validation: non-.xlsx file ditolak
- Import multi-base-row: group dengan 2 baris Konversi=1 diskip

**Property Tests (Vitest + fast-check, min 100 iterasi per property):**

Konfigurasi tag per test:
```typescript
// Feature: master-data-produk-revamp, Property 1: itemType SRV/NON-INV skip FEFO deduction
```

- **P1 & P2** — FEFO deduction logic ditest pada pure function `applyFefoDeduction(product, transactionItem, batches)`: generate random product dengan setiap itemType, random qty, random batch list → verifikasi output
- **P3** — Note round-trip: generate arbitrary string fc.string({ minLength: 1, maxLength: 1000 }) → store → retrieve → assert equal
- **P4** — conversionFactor range: generate integer seluruh range Int32 → assert accepted iff [2, 10000]
- **P5** — Barcode uniqueness: generate set barcode string per tenant → assert no duplicates exist post-save
- **P6** — SKU uniqueness: generate set SKU string per tenant → assert no active duplicates
- **P7** — PriceScheme replace: generate arbitrary tier list scheme A → switch to scheme B → assert zero scheme-A tiers remain
- **P8** — basePrice fallback: generate transaction input that deliberately misses all tiers → assert resolved price equals basePrice
- **P9** — Import base-row: generate row groups with varying Konversi=1 count → assert only groups with exactly one pass

**Integration Tests:**
- GET /api/products/[id] returns conversions + priceTiers included
- POST /api/products/import atomic rollback: inject deliberate error mid-batch → assert zero records created

#### Mermaid Diagram: Priceresolution Flow

```mermaid
flowchart TD
    A[Transaction Item: productId, qty, unitId, customerId] --> B{priceScheme?}
    B -->|SINGLE| C[use basePrice]
    B -->|BY_QTY| D{any tier where unitId match AND qtyFrom≤qty≤qtyTo?}
    D -->|Yes| E[use tier.price]
    D -->|No| C
    B -->|BY_LEVEL| F{any tier where unitId match AND customerGroupId match?}
    F -->|Yes| G[use tier.price]
    F -->|No| C
    B -->|BY_UNIT| H{any tier where unitId match?}
    H -->|Yes| I[use tier.price]
    H -->|No| C
```

#### Mermaid Diagram: FEFO Deduction Decision

```mermaid
flowchart TD
    A[Transaction Item: productId, qty] --> B{product.itemType?}
    B -->|SRV or NON-INV| C[Skip deduction\nNo TransactionItemBatch created]
    B -->|INV or ASM| D[Query batches ORDER BY expiryDate ASC NULLS LAST,\nreceivedDate ASC WHERE currentQty > 0]
    D --> E[Deduct from earliest-expiry batch first]
    E --> F{remaining qty > 0?}
    F -->|Yes| E
    F -->|No| G[Create TransactionItemBatch records\nsum qtyDeducted = transaction qty]
```
