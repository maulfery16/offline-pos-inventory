# Requirements Document

## Introduction

Revamp fitur Master Data Produk pada sistem POS offline-first multi-tenant untuk retailer Indonesia. Perubahan mencakup: (1) form tambah/edit produk dipindah dari modal ke dedicated page dengan 3 tab, (2) model data produk diperluas untuk mendukung tipe item, keterangan, multi-satuan dengan konversi, dan multi-skema harga jual, (3) fitur import bermigrasi dari CSV ke Excel (.xlsx) dengan format multi-baris per produk.

Fitur ini beroperasi di atas stack Next.js App Router, Prisma/PostgreSQL, WatermelonDB (offline sync), dengan aturan multi-tenant (tenantId selalu dari JWT).

## Glossary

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

## Requirements

### Requirement 1: Tipe Item pada Produk

**User Story:** Sebagai Admin, saya ingin mengklasifikasikan setiap produk dengan tipe item (Barang, Rakitan, Non Inventori, Jasa), sehingga sistem dapat menerapkan aturan inventori dan COGS yang sesuai.

#### Acceptance Criteria

1. THE Product_Model SHALL store an `itemType` field that accepts exactly one of the values: `INV`, `NON-INV`, `ASM`, or `SRV`.
2. THE Product_Model SHALL enforce `itemType` as a required field (non-nullable) with no default value.
3. THE System SHALL expose `itemType` values through a shared constants module so that both frontend and backend reference the same set of valid values.
4. WHEN a product is created without an `itemType`, THE API SHALL return a 400 error with a descriptive validation message.
5. WHEN a product has `itemType` of `SRV` or `NON-INV`, THE Sync_Engine SHALL skip FEFO batch deduction for that product during transaction processing.
6. WHEN a product has `itemType` of `INV` or `ASM`, THE Sync_Engine SHALL apply FEFO batch deduction and generate `TransactionItemBatch` ledger entries during transaction processing.
7. WHEN an Admin attempts to reclassify an `INV` or `ASM` product to `SRV` or `NON-INV` while `currentQty > 0`, THE API SHALL return a 422 error indicating the product has active stock and cannot be reclassified.
8. THE ProductForm_Page SHALL display `itemType` as a required radio button group with labels: "Barang" (INV), "Rakitan" (ASM), "Non Inventori" (NON-INV), "Jasa" (SRV).

---

### Requirement 2: Kolom Keterangan pada Produk

**User Story:** Sebagai Admin, saya ingin menambahkan keterangan bebas pada produk, sehingga informasi tambahan seperti deskripsi atau catatan internal dapat disimpan.

#### Acceptance Criteria

1. THE Product_Model SHALL store an optional `note` field of type text with a maximum length of 1000 characters.
2. WHEN a product is created or updated without a `note`, THE System SHALL store the value as `null`.
3. WHEN a product is created or updated with a `note` value of 1 to 1000 characters, THE System SHALL persist the value exactly as provided without transformation.
4. IF a product is created or updated with a `note` exceeding 1000 characters, THEN THE System SHALL reject the request and return an error indicating the note length limit has been exceeded without modifying the existing product record.

---

### Requirement 3: Multi-Satuan dengan Konversi

**User Story:** Sebagai Admin, saya ingin mendefinisikan beberapa satuan penjualan per produk dengan faktor konversi ke satuan dasar, sehingga cashier bisa menjual produk dalam satuan DUS sekaligus PCS dengan harga dan barcode berbeda.

#### Acceptance Criteria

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

### Requirement 4: Skema Harga Jual

**User Story:** Sebagai Admin, saya ingin memilih skema harga jual produk (Satu Harga, Berdasarkan Jumlah, Berdasarkan Level Harga, atau Berdasarkan Satuan), sehingga sistem dapat menerapkan harga yang tepat pada saat transaksi berlangsung.

#### Acceptance Criteria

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

### Requirement 5: Halaman Dedicated ProductForm

**User Story:** Sebagai Admin, saya ingin mengisi atau mengedit data produk pada halaman tersendiri dengan 3 tab, sehingga form yang lebih kaya (tabel inline, banyak field) dapat dioperasikan tanpa batasan ruang modal/drawer.

#### Acceptance Criteria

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

### Requirement 6: Tab Data Umum — Validasi & Uniqueness

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode item dan barcode satuan dasar dalam satu tenant, sehingga data master tetap konsisten dan pencarian barcode di POS selalu memberikan hasil tepat.

#### Acceptance Criteria

1. WHEN a product is created with a `sku` that already exists for the same `tenantId` (and `deletedAt IS NULL`), THE API SHALL return a 409 error with body `{ "field": "sku", "code": "DUPLICATE_SKU" }`.
2. WHEN a product is updated with a `sku` that conflicts with another active product in the same tenant (excluding the product being updated), THE API SHALL return a 409 error with body `{ "field": "sku", "code": "DUPLICATE_SKU" }`.
3. WHEN a base unit `barcode` is provided and is non-empty, and it already exists in the tenant's active product base barcodes or active unit-conversion barcodes (`deletedAt IS NULL`), THE API SHALL return a 409 error with body `{ "field": "barcode", "code": "DUPLICATE_BARCODE" }`.
4. THE ProductForm_Page SHALL surface API 409 errors as inline field-level validation messages on the conflicting field using the `field` value from the error response body.
5. WHEN a base unit `barcode` is an empty string or null, THE System SHALL skip the barcode uniqueness check.

---

### Requirement 7: Tab Satuan — Tabel Konversi Inline

**User Story:** Sebagai Admin, saya ingin menambah, mengedit, dan menghapus satuan konversi langsung di dalam form produk tanpa membuka modal terpisah, sehingga alur pengisian data lebih cepat.

#### Acceptance Criteria

1. THE Conversion_Table SHALL allow adding a new row with an "Tambah Satuan" button that appends an editable row at the bottom.
2. THE Conversion_Table SHALL allow editing any cell in a row inline without navigating away.
3. THE Conversion_Table SHALL allow removing a row via a delete icon on each row.
4. WHEN a row is removed before the product is saved, THE System SHALL remove the row from local form state without calling the API.
5. WHEN a user attempts to save a conversion row where `unitId` equals the product's `baseUnitId`, THE Conversion_Table SHALL display an inline row-level error message without submitting the form.
6. WHEN the `baseUnitId` changes, THE ProductForm_Page SHALL display a confirmation dialog stating "Mengubah satuan dasar akan menghapus semua konversi satuan yang telah diisi. Lanjutkan?" with Cancel and Confirm buttons. IF the user confirms, THE ProductForm_Page SHALL clear all existing conversion rows. IF the user cancels, THE ProductForm_Page SHALL revert the `baseUnitId` to its previous value.

---

### Requirement 8: Tab Harga Jual — Tabel Harga Inline

**User Story:** Sebagai Admin, saya ingin mengisi baris harga dalam tabel inline sesuai skema yang dipilih, sehingga konfigurasi harga multi-tier tidak memerlukan modal terpisah.

#### Acceptance Criteria

1. WHEN `priceScheme` is `BY_QTY`, THE Price_Table SHALL show columns: Satuan (dropdown of product units), Jumlah Dari (integer input, ≥ 1), Jumlah Sampai (integer input, > Jumlah Dari or blank for open-ended last row), Harga Jual (NumericFormat input).
2. WHEN `priceScheme` is `BY_LEVEL`, THE Price_Table SHALL show columns: Satuan (dropdown), Level (dropdown populated from active `CustomerGroup` records ordered by `priceLevel` ascending), Harga Jual (NumericFormat input).
3. WHEN `priceScheme` is `BY_UNIT`, THE Price_Table SHALL show columns: Satuan (dropdown), Harga Jual (NumericFormat input).
4. WHEN `priceScheme` changes, THE Price_Table SHALL clear all existing rows and reset the table to empty.
5. THE Price_Table SHALL allow adding rows via "Tambah Baris" and removing rows via a delete icon per row.
6. WHEN `priceScheme` is `BY_LEVEL`, THE Price_Table SHALL prevent saving duplicate `customerGroupId` entries within the same `unitId` for the same product, displaying an inline row-level error if a duplicate is detected before submission.

---

### Requirement 9: Import Produk dari Excel

**User Story:** Sebagai Admin, saya ingin mengimpor data produk dari file Excel (.xlsx) dengan format multi-baris per produk, sehingga onboarding data massal lebih cepat dan mendukung format yang sudah digunakan oleh toko.

#### Acceptance Criteria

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

### Requirement 10: Sinkronisasi Skema Data ke WatermelonDB

**User Story:** Sebagai sistem, saya ingin schema WatermelonDB pada klien mencerminkan kolom baru (`itemType`, `note`, `priceScheme`, `basePrice`, `baseUnitId`), sehingga data produk yang disinkronisasi dari server dapat disimpan dan dibaca secara offline.

#### Acceptance Criteria

1. THE WatermelonDB_Schema SHALL include `item_type` (string), `note` (string, nullable), `price_scheme` (string), `base_price` (number), and `base_unit_id` (string) columns on the `products` table.
2. THE Sync_Pull_Handler SHALL include `itemType`, `note`, `priceScheme`, `basePrice`, and `baseUnitId` in the `updated` and `created` payloads for the `products` collection.
3. THE System SHALL increment the WatermelonDB schema version number when new columns are added.
4. WHEN a client runs a sync pull after the schema migration, all existing product records SHALL retain their prior field values, with `item_type` defaulting to `'INV'`, `note` defaulting to `null`, `price_scheme` defaulting to `'SINGLE'`, and `base_price` defaulting to `0` for records that did not have these fields before the migration.
