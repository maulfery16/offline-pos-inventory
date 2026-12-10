# Design Document

## Overview

Revamp Master Data Produk mengubah tiga hal utama: (1) form tambah/edit dipindahkan dari modal ke halaman dedicated 3-tab, (2) model data diperluas dengan `itemType`, `note`, multi-satuan dengan konversi, dan multi-skema harga jual, (3) import bermigrasi dari CSV ke Excel (.xlsx) dengan format multi-baris per produk.

Implementasi menyentuh empat lapisan secara bersamaan: Prisma schema migration → API route handlers → Frontend pages/components → WatermelonDB offline schema. Semua perubahan multi-tenant-safe (tenantId selalu dari JWT header, tidak pernah dari request body).

---

## Architecture

### Lapisan dan Dependensi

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

### Data Flow: Create/Edit Product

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

### Data Flow: Import Excel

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

#### Excel Column Mapping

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

## Components and Interfaces

### File Manifest — Baru & Dimodifikasi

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

### Shared Constants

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

### Zod Schemas (`src/features/produk/schemas.ts`)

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

### API Payload Contracts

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

### Frontend Components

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

## Data Models

### Prisma Schema Changes

#### `products` — Kolom Baru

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

#### Model Baru: `UnitConversion`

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

#### Model Baru: `PriceTier`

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

#### Index untuk POS Barcode Scan

```prisma
// products — base barcode lookup
@@index([tenantId, baseBarcode])

// unit_conversions — conversion barcode lookup
@@index([tenantId, barcode])  // ← already in model above
```

### WatermelonDB Schema (`src/core/db/schema.ts`)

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

### Database Migration Plan

1. `prisma migrate dev --name add_product_revamp_fields` menghasilkan migration SQL yang:
   - Menambah kolom baru ke `products` dengan default: `item_type VARCHAR(10) NOT NULL DEFAULT 'INV'`, `price_scheme VARCHAR(20) NOT NULL DEFAULT 'SINGLE'`, `base_price DECIMAL(12,2) NOT NULL DEFAULT 0`
   - Membuat tabel `unit_conversions`
   - Membuat tabel `price_tiers`
2. Setelah migration, default dihapus dari schema (kolom menjadi required tanpa default di Prisma) agar validasi API berjalan.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: itemType SRV/NON-INV Skip FEFO Deduction

*For any* transaction item whose product has `itemType` of `SRV` or `NON-INV`, the FEFO batch deduction step SHALL produce zero `TransactionItemBatch` entries for that item, regardless of transaction quantity or available stock.

**Validates: Requirements 1.5**

---

### Property 2: itemType INV/ASM Apply FEFO Deduction

*For any* transaction item whose product has `itemType` of `INV` or `ASM` and has sufficient `currentQty` across batches, the FEFO deduction SHALL create one or more `TransactionItemBatch` records whose `qtyDeducted` values sum exactly to the transaction item's `quantity`.

**Validates: Requirements 1.6**

---

### Property 3: Note Round-Trip Preservation

*For any* string of length 1 to 1000 characters, storing it as a product's `note` field and then retrieving that product SHALL return the identical string without any transformation, truncation, or escaping.

**Validates: Requirements 2.3**

---

### Property 4: conversionFactor Valid Range

*For any* integer value `f`, attempting to create a `UnitConversion` with `conversionFactor = f` SHALL succeed if and only if `2 ≤ f ≤ 10,000`; all values outside this range SHALL be rejected with a 400 error.

**Validates: Requirements 3.2, 3.7**

---

### Property 5: Barcode Global Uniqueness per Tenant

*For any* set of active (non-deleted) product base barcodes and unit-conversion barcodes within the same tenant, no two records SHALL share the same non-empty barcode value. Any attempt to save a record with a barcode that already exists in the tenant's active barcode space SHALL be rejected with a 409 error.

**Validates: Requirements 3.3, 3.8, 6.3**

---

### Property 6: SKU Uniqueness per Tenant

*For any* set of active (non-deleted) products within the same tenant, no two records SHALL share the same `sku` value. Creating or updating a product with a `sku` that conflicts with another active product in the same tenant SHALL return a 409 error.

**Validates: Requirements 6.1, 6.2**

---

### Property 7: PriceScheme Replace Atomicity

*For any* product with existing `PriceTier` records of scheme A, changing its `priceScheme` to scheme B and providing a new set of tiers SHALL result in exactly the new tier records persisting — no tier from scheme A SHALL remain after the operation completes.

**Validates: Requirements 4.8**

---

### Property 8: basePrice Fallback for Unmatched Tiers

*For any* transaction lookup where the transaction's quantity, customer level, or selling unit matches no defined `PriceTier` for the product, the resolved selling price SHALL equal the product's `basePrice`.

**Validates: Requirements 4.9, 4.10, 4.11**

---

### Property 9: Import Base-Row Uniqueness per Kode Item Group

*For any* import file group sharing the same Kode Item, the import SHALL process the group if and only if exactly one row has `Konversi = 1`; groups with zero or more than one `Konversi = 1` rows SHALL be entirely skipped and reported in the error array with reason `INVALID_BASE_ROW`.

**Validates: Requirements 9.3**

---

## Error Handling

### API Error Response Shape

Semua error response mengikuti format:

```typescript
// Generic error
{ "error": "Human-readable message" }

// Field-level conflict (409)
{ "field": "sku" | "barcode", "code": "DUPLICATE_SKU" | "DUPLICATE_BARCODE" }

// Import error array item
{ "row": number, "kodeItem": string, "reason": string }
```

### Error Strategies by Layer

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

### Frontend Error Handling

- **409 field errors**: `ProductForm.tsx` mendeteksi `response.status === 409` dan memanggil `setError(field, { message: ... })` pada field yang dimaksud dari `error.field`
- **400 validation errors**: Toast error dengan pesan dari API
- **Network errors**: Toast error generic + form tetap terbuka (tidak navigate away)
- **Import errors**: Toast ringkasan + detail baris error ditampilkan di panel expandable di bawah tombol import

---

## Testing Strategy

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

### Mermaid Diagram: Priceresolution Flow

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

### Mermaid Diagram: FEFO Deduction Decision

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
