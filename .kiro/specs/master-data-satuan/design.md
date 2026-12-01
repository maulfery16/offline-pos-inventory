# Design Document

## Overview

Fitur Master Data Satuan memperkenalkan manajemen Unit of Measure (UoM) sebagai entitas first-class dalam sistem POS offline-first multi-tenant. Saat ini kolom `unit` di tabel `products` adalah free-text tanpa validasi referensial. Fitur ini menggantikannya dengan tabel `units` terstruktur, halaman CRUD inline di `/satuan`, dan integrasi penuh ke WatermelonDB sync engine yang sudah ada.

Desain mengikuti pola offline-first yang sudah berjalan: perubahan ditulis ke WatermelonDB lokal terlebih dahulu, kemudian sync engine mendorong/menarik data ke PostgreSQL di background. Migrasi dilakukan dua tahap untuk menghindari downtime dan menjaga integritas referensial data produk yang sudah ada.

## Architecture

Arsitektur fitur ini mengikuti pola feature-driven yang sudah ada: UI layer membaca dari WatermelonDB (offline), sync engine menghubungkan WatermelonDB dengan backend API, dan API meneruskan ke PostgreSQL via Prisma.

```mermaid
graph TD
    A[RetailShell.tsx<br/>nav item Satuan] --> B[SatuanPage<br/>app/dashboard/satuan/page.tsx]
    B --> C[useUnits hook<br/>features/units/hooks/useUnits.ts]
    C --> D[WatermelonDB<br/>units table]
    D --> E[Sync Engine<br/>core/sync/index.ts]
    E -->|GET /api/sync| F[Sync API Route<br/>api/sync/route.ts]
    E -->|POST /api/sync| F
    F --> G[Prisma ORM]
    G --> H[(PostgreSQL<br/>units table)]
    B -->|direct CRUD| I[Units API<br/>api/units/route.ts]
    I --> G

    subgraph "Frontend (Browser)"
        A
        B
        C
        D
    end

    subgraph "Backend (Next.js API)"
        E
        F
        I
        G
    end
```

**Multi-tenant data flow:** Setiap request API membaca `tenantId` dari header `x-tenant-id` yang di-inject oleh middleware dari JWT yang sudah divalidasi. Tidak ada `tenantId` dari request body yang dipercaya (sesuai constraint teknis yang berlaku).

## Components and Interfaces

### 1. RetailShell.tsx — Navigasi Tambahan

Menambahkan satu item navigasi ke array `navigationItems` yang sudah ada:

```typescript
// Posisi: setelah item 'Kedaluwarsa & FEFO', sebelum item 'Laporan Laba'
{ 
  label: 'Satuan', 
  href: '/satuan', 
  icon: <Ruler className="w-[18px] h-[18px]" />, 
  group: 'Master Data',  // grup baru — RetailShell sudah handle grup otomatis
  roles: ['admin'] 
}
```

Grup "Master Data" muncul otomatis karena `renderNavItems()` menggunakan perubahan nilai `item.group` untuk merender label grup. Tidak ada perubahan logika rendering diperlukan.

### 2. SatuanPage (`app/(dashboard)/satuan/page.tsx`)

Client component utama. Mengelola state inline editing dan orchestrate operasi CRUD ke WatermelonDB.

**Interface state:**

```typescript
interface UnitRow {
  id: string;
  code: string;
  name: string | null;
  deletedAt: Date | null;
}

interface InlineRowState {
  editingId: string | null;        // ID unit yang sedang diedit
  isAddingNew: boolean;            // apakah baris tambah baru aktif
  draftCode: string;               // nilai field "Satuan" di baris aktif
  draftName: string;               // nilai field "Keterangan" di baris aktif
  codeError: string | null;        // pesan error untuk field "Satuan"
}
```

**State transitions:**

```mermaid
stateDiagram-v2
    [*] --> Read: initial load
    Read --> Edit: klik tombol Edit
    Read --> New: klik Tambah Satuan
    Edit --> Read: Simpan (valid) / Batal
    New --> Read: Simpan (valid) / Batal
    Edit --> Edit: validasi gagal (tetap di mode edit)
    New --> New: validasi gagal (tetap di mode tambah)
```

**Komponen-komponen dalam SatuanPage:**

- `UnitTable` — tabel dua kolom yang merender daftar `UnitRow`. Menerima props state inline editing dan handler callbacks.
- `InlineReadRow` — baris read-only dengan tombol Edit dan Hapus.
- `InlineEditRow` — baris dalam mode edit dengan input field, tombol Simpan dan Batal, dan pesan error inline.
- `InlineNewRow` — baris tambah baru di paling bawah tabel, struktur identik dengan `InlineEditRow`.
- Delete confirmation dialog — menggunakan `AlertDialog` dari Shadcn UI, bukan inline.

### 3. useUnits Hook (`features/units/hooks/useUnits.ts`)

```typescript
'use client';
import { useState, useEffect } from 'react';
import { Q } from '@nozbe/watermelondb';
import { useDatabase } from '@/core/db/hooks';
import Unit from '@/core/db/models/Unit';

export function useUnits(): { units: Unit[]; isLoading: boolean } {
  const db = useDatabase();
  const [units, setUnits] = useState<Unit[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<Unit>('units')
      .query(Q.where('deleted_at', Q.eq(null)), Q.sortBy('code', Q.asc))
      .observe()
      .subscribe(result => {
        setUnits(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { units, isLoading };
}
```

### 4. Units API Routes

**`GET /api/units`** — list semua units aktif untuk tenant

```typescript
// Response shape
{ data: Array<{ id, code, name, createdAt, updatedAt }> }
```

**`POST /api/units`** — buat unit baru

```typescript
// Request body
{ code: string; name?: string }
// Response: 201 dengan record yang dibuat, atau 409 jika code duplikat
```

**`PATCH /api/units/[id]`** — update unit

```typescript
// Request body  
{ code?: string; name?: string }
// Response: 200 dengan record terbaru, atau 409 jika code duplikat
```

**`DELETE /api/units/[id]`** — soft delete

```typescript
// Response: 200 jika berhasil
// Response: 409 jika unit masih digunakan produk aktif
{ error: 'Unit masih digunakan oleh N produk aktif' }
```

Semua route membaca `tenantId` dari header `x-tenant-id`. Middleware yang sudah ada mengisi header ini dari JWT.

### 5. Sync API — Perubahan di `/api/sync`

**Pull (GET):** Tambah query `units` dan sertakan dalam response `changes`:

```typescript
// Tambah ke GET /api/sync
const units = await prisma.unit.findMany({
  where: {
    tenantId,
    OR: [
      { createdAt: { gt: lastPulledAt } },
      { updatedAt: { gt: lastPulledAt } },
    ],
  },
});

const mapUnit = (u: Unit) => ({
  id: u.id,
  tenant_id: u.tenantId,
  code: u.code,
  name: u.name ?? '',
  created_at: u.createdAt.getTime(),
  updated_at: u.updatedAt.getTime(),
  deleted_at: u.deletedAt ? u.deletedAt.getTime() : null,
});

// Dalam changes response:
units: {
  created: createdUnits.map(mapUnit),
  updated: updatedUnits.map(mapUnit),
  deleted: deletedUnitIds,
}
```

**Push (POST):** Proses `body.changes.units.created`, `updated`, `deleted`:

```typescript
interface WDBUnitRecord {
  id: string;
  tenant_id: string;
  code: string;
  name?: string;
  created_at?: number;
  updated_at?: number;
}

// created: upsert (idempotent via id check)
// updated: update code/name jika id ditemukan dan tenantId cocok
// deleted: set deletedAt = NOW() jika tidak ada produk aktif yang merujuk
```

## Data Models

### Prisma Schema — Model Unit (Baru)

```prisma
model Unit {
  id        String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId  String    @db.Uuid
  code      String    @db.VarChar(50)
  name      String?   @db.VarChar(100)
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  deletedAt DateTime?
  tenant    Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  products  Product[]
  @@unique([tenantId, code])
  @@index([tenantId, deletedAt])
  @@map("units")
}
```

### Prisma Schema — Model Product (Diperbarui)

Kolom `unit String` diganti secara bertahap:

```prisma
model Product {
  // ... field yang sudah ada ...
  unit    String   @default("pcs") @db.VarChar(50)  // ← dipertahankan selama migrasi
  unitId  String?  @db.Uuid                          // ← ditambahkan dulu (nullable)
  unitRef Unit?    @relation(fields: [unitId], references: [id], onDelete: SetNull)
  // Setelah migrasi data selesai:
  // - unitId menjadi non-nullable
  // - kolom unit dihapus
}
```

### WatermelonDB Schema — Tabel `units` (Baru, `schema.ts`)

```typescript
tableSchema({
  name: 'units',
  columns: [
    { name: 'tenant_id',   type: 'string' },
    { name: 'code',        type: 'string' },
    { name: 'name',        type: 'string', isOptional: true },
    { name: 'created_at',  type: 'number' },
    { name: 'updated_at',  type: 'number' },
    { name: 'deleted_at',  type: 'number', isOptional: true },
  ],
})
```

Schema version dinaikkan dari `1` ke `2`. Karena WatermelonDB dengan LokiJS adapter tidak mendukung incremental migration di development, perubahan versi schema akan memicu reset database lokal pada device yang sudah ada (data akan di-pull ulang dari server).

### WatermelonDB Model — `Unit.ts` (Baru)

```typescript
'use client'
import { Model } from '@nozbe/watermelondb'
// @ts-ignore
import { field, date } from '@nozbe/watermelondb/decorators'

export default class Unit extends Model {
  static table = 'units'

  // @ts-ignore
  @field('tenant_id')  tenantId!: string
  // @ts-ignore
  @field('code')       code!: string
  // @ts-ignore
  @field('name')       name!: string | null
  // @ts-ignore
  @date('created_at')  createdAt!: Date
  // @ts-ignore
  @date('updated_at')  updatedAt!: Date
  // @ts-ignore
  @date('deleted_at')  deletedAt!: Date | null
}
```

### Seed Data (10 Satuan Bawaan)

```typescript
const SEED_UNITS = [
  { code: 'pcs',    name: 'Pieces / Satuan' },
  { code: 'lusin',  name: 'Lusin (12 pcs)' },
  { code: 'karton', name: 'Karton' },
  { code: 'kg',     name: 'Kilogram' },
  { code: 'gram',   name: 'Gram' },
  { code: 'liter',  name: 'Liter' },
  { code: 'ml',     name: 'Mililiter' },
  { code: 'botol',  name: 'Botol' },
  { code: 'pak',    name: 'Pak / Paket' },
  { code: 'kodi',   name: 'Kodi (20 pcs)' },
] as const;
```

Seed dijalankan: (1) saat tenant baru dibuat via `POST /api/tenants`, (2) saat migration awal pada tenant yang sudah ada. Seed bersifat idempotent — menggunakan `upsert` dengan `skipDuplicates: true` atau cek `findFirst` sebelum insert.

### Migration Plan (6 Tahap)

| Tahap | Aksi | Dapat di-rollback? |
|-------|------|--------------------|
| 1 | Buat tabel `units` + jalankan seed per tenant | Ya |
| 2 | Tambah kolom `unitId UUID NULLABLE` di `products` | Ya |
| 3 | Jalankan data migration: cocokkan `unit` string → `unitId` FK | Ya (set null) |
| 4 | Tambah FK constraint `products.unitId → units.id` | Ya (drop constraint) |
| 5 | Verifikasi `unitId NOT NULL` untuk semua produk, lalu hapus kolom `unit` | Tidak (data lama hilang) |
| 6 | Update Prisma schema + WatermelonDB schema version bump | Tidak |

Tahap 5 hanya dieksekusi setelah verifikasi `SELECT COUNT(*) FROM products WHERE unit_id IS NULL = 0`. Jika masih ada produk dengan `unitId NULL`, migration dibatalkan dengan error eksplisit.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Keunikan kode satuan per tenant

*For any* tenant dengan koleksi Unit aktif, tidak boleh ada dua Unit dengan `code` yang sama setelah dinormalisasi ke lowercase dalam tenant yang sama. Operasi create atau update yang menghasilkan duplikat SHALL ditolak.

**Validates: Requirements 6.1, 6.2, 6.3**

### Property 2: Soft delete tidak memutus integritas referensial

*For any* Unit yang dirujuk oleh setidaknya satu record `products` aktif (di mana `deletedAt IS NULL`), operasi soft delete SHALL ditolak dan Unit SHALL tetap memiliki `deletedAt = null` setelah operasi.

**Validates: Requirements 5.4**

### Property 3: Unit yang dihapus tidak muncul di query aktif

*For any* Unit yang telah di-soft delete (memiliki `deletedAt IS NOT NULL`), semua query yang memfilter `deleted_at = null` — baik di WatermelonDB maupun di Prisma — SHALL tidak menyertakan Unit tersebut dalam hasil, namun record SHALL tetap ada di database dengan `deletedAt` terisi.

**Validates: Requirements 5.3**

### Property 4: Idempotency seed data

*For any* tenant, menjalankan fungsi `createSeedUnits(tenantId)` sebanyak N kali berturut-turut (N ≥ 2) SHALL menghasilkan jumlah records `units` yang identik dengan menjalankannya satu kali, tanpa duplikasi kode.

**Validates: Requirements 10.3**

### Property 5: Kelengkapan struktur sync push

*For any* kombinasi perubahan lokal pada tabel `units` di WatermelonDB (created, updated, deleted — termasuk kombinasi kosong), payload yang dikirim ke `POST /api/sync` SHALL selalu memiliki struktur `changes.units` dengan tiga array: `created`, `updated`, dan `deleted`, masing-masing berisi hanya records dengan perubahan yang sesuai.

**Validates: Requirements 9.3**

### Property 6: Konsistensi data migration unit string ke FK

*For any* record `products` dengan nilai kolom `unit` yang non-null dan non-empty, setelah migration tahap 3 dieksekusi, kolom `unitId` pada record tersebut SHALL merujuk ke record `units` yang `code`-nya sama dengan nilai `unit` lama (case-insensitive).

**Validates: Requirements 7.5, 7.6**

## Error Handling

### Validation Errors (Client-Side)

| Kondisi | Pesan | Perilaku |
|---------|-------|----------|
| Kolom "Satuan" kosong | "Kode satuan wajib diisi" | Error inline di bawah field, baris tetap terbuka |
| Kolom "Satuan" > 50 karakter | "Maks 50 karakter" | Error inline, baris tetap terbuka |
| Kode duplikat (dari API 409) | "Kode satuan sudah digunakan" | Error inline, baris tetap terbuka, data input dipertahankan |

### API Errors (Server-Side)

| HTTP Status | Kondisi | Response body |
|-------------|---------|---------------|
| 400 | Field wajib tidak ada | `{ error: 'Field wajib: code' }` |
| 401 | Header `x-tenant-id` tidak ada | `{ error: 'Missing tenant context' }` |
| 404 | Unit ID tidak ditemukan | `{ error: 'Unit tidak ditemukan' }` |
| 409 | Kode duplikat (Prisma P2002) | `{ error: 'Kode satuan sudah digunakan dalam tenant ini' }` |
| 409 | Delete dengan produk aktif | `{ error: 'Unit masih digunakan oleh N produk aktif' }` |
| 500 | Error tidak terduga | `{ error: 'Internal server error' }` |

### WatermelonDB Write Errors

Jika `db.write()` gagal (storage penuh, corrupt state), UI menampilkan toast error "Gagal menyimpan satuan. Coba lagi." menggunakan `sonner` — konsisten dengan pola error di halaman produk. Baris input tetap terbuka agar user tidak kehilangan data yang sudah diketik.

### Sync Errors

Sync errors ditangani oleh `useSyncManager` yang sudah ada. Error sync tidak memblokir UI halaman Satuan — user masih bisa baca/edit data lokal. Status sync error ditampilkan di sidebar (mekanisme yang sudah ada).

### Delete Confirmation Guard

Sebelum soft delete dikirim ke API, frontend menampilkan `AlertDialog` dengan nama kode satuan. Ini mencegah penghapusan tidak disengaja. Jika API menolak (409), error ditampilkan sebagai toast.

## Testing Strategy

### Unit Tests

Fokus pada logika validasi dan transformasi data yang deterministik:

- `schemas.ts` — Zod schema untuk unit form: test valid input, empty code, code > 50 chars, code > 20 chars (edit).
- `useUnits.ts` — test bahwa hook memfilter `deleted_at != null` dengan benar menggunakan mock WatermelonDB.
- Migration script (tahap 3) — test fungsi matching `unit` string → `unitId` dengan berbagai kombinasi: exact match, case-insensitive match, no match (harus create baru), null/empty (harus skip).
- Seed function — test bahwa seed menghasilkan 10 records untuk tenant baru, dan idempotent untuk tenant yang sudah punya sebagian/semua seed data.

### Property-Based Tests

Menggunakan library **fast-check** (sudah tersedia di ekosistem Node.js/TypeScript). Minimum 100 iterasi per property test.

Setiap test diberi tag komentar dengan format:
```
// Feature: master-data-satuan, Property N: <property_text>
```

**Property 1 — Keunikan kode satuan:**
```typescript
// Feature: master-data-satuan, Property 1: Keunikan kode satuan per tenant
// Generate: array of random unit codes, tambahkan satu per satu, verifikasi
// bahwa create dengan code yang sudah ada (case-insensitive) selalu ditolak.
fc.property(fc.array(fc.string({ minLength: 1, maxLength: 50 }), { minLength: 2 }), ...)
```

**Property 2 — Referential guard:**
```typescript
// Feature: master-data-satuan, Property 2: Soft delete tidak memutus integritas referensial
// Generate: unit + array produk yang merujuk unit tersebut (setidaknya 1 produk aktif)
// Verifikasi: soft delete ditolak, unitId pada produk tidak berubah
fc.property(fc.record({ unitCode: fc.string(), productCount: fc.integer({ min: 1, max: 10 }) }), ...)
```

**Property 3 — Soft delete visibility:**
```typescript
// Feature: master-data-satuan, Property 3: Unit yang dihapus tidak muncul di query aktif  
// Generate: unit dengan berbagai kombinasi deletedAt (null vs timestamp)
// Verifikasi: hanya unit dengan deletedAt = null yang muncul di hasil query
```

**Property 4 — Seed idempotency:**
```typescript
// Feature: master-data-satuan, Property 4: Idempotency seed data
// Generate: tenant ID, jumlah seed runs (2-5), verify count tidak bertambah setelah run pertama
fc.property(fc.uuid(), fc.integer({ min: 2, max: 5 }), ...)
```

**Property 5 — Sync push structure:**
```typescript
// Feature: master-data-satuan, Property 5: Kelengkapan struktur sync push
// Generate: random kombinasi created/updated/deleted unit changes
// Verifikasi: payload selalu punya { created: [], updated: [], deleted: [] }
```

**Property 6 — Migration matching:**
```typescript
// Feature: master-data-satuan, Property 6: Konsistensi data migration unit string ke FK
// Generate: array produk dengan unit strings, array existing units (seed data)
// Verifikasi: setiap produk dengan unit non-empty mendapat unitId yang merujuk unit.code matching
```

### Integration Tests

- End-to-end sync pull: verifikasi tabel `units` muncul dalam response `/api/sync` dengan struktur `created/updated/deleted` yang benar.
- End-to-end sync push: push unit baru dari "device", verifikasi muncul di PostgreSQL.
- Tenant isolation: verifikasi unit tenant A tidak muncul di response untuk tenant B.

### E2E / Manual Tests

- Buka `/satuan`, verifikasi 10 seed units muncul setelah sync pull.
- Tambah unit baru → verifikasi muncul di dropdown unit di halaman produk.
- Delete unit yang dipakai produk → verifikasi error message muncul.
- Offline: tambah unit tanpa internet → reconect → verifikasi sync berhasil.
