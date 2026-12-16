# Master Data Satuan (Unit of Measure) — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/master-data-satuan` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-12-02-master-data-satuan.md](../plans/2026-12-02-master-data-satuan.md).

**Status:** 42 of 42 tasks complete.

## Requirements

### Introduction

Fitur Master Data Satuan menambahkan manajemen Unit of Measure (UoM) ke dalam aplikasi POS retail offline-first. Saat ini kolom `unit` pada tabel `products` adalah free-text string tanpa validasi. Fitur ini memperkenalkan tabel `units` baru sebagai master data per-tenant, mengubah relasi `products.unit` menjadi foreign key tervalidasi, dan menyediakan halaman CRUD inline di sidebar grup "Master Data" yang dapat diakses oleh Admin.

Data satuan disimpan secara offline-first menggunakan WatermelonDB dan disinkronisasi ke PostgreSQL melalui mekanisme sync yang sudah ada. Migrasi diperlukan untuk memindahkan data free-text `unit` yang sudah ada ke referensi foreign key.

### Glossary

- **Unit**: Satu record satuan pengukuran, terdiri dari kode unik dan keterangan opsional, cakupannya per tenant.
- **Unit_Table**: Tabel UI yang menampilkan daftar Unit dan mendukung pengeditan inline per baris.
- **Inline_Editor**: Mekanisme edit/tambah langsung di dalam baris tabel tanpa membuka modal atau popup terpisah.
- **UoM_Service**: Lapisan backend (Next.js API Route) yang menangani operasi CRUD untuk Unit.
- **Sync_Engine**: Mekanisme WatermelonDB pull/push yang sudah ada untuk sinkronisasi data antara frontend dan backend.
- **Tenant**: Organisasi/toko yang menjadi pemilik data dalam sistem multi-tenant.
- **Soft_Delete**: Penandaan record sebagai dihapus menggunakan kolom `deletedAt` tanpa menghapus baris dari database.
- **Migration**: Skrip Prisma yang mengubah skema database dan memigrasikan data yang sudah ada.
- **Seed_Data**: Data satuan bawaan yang diisi otomatis saat tenant baru dibuat atau saat migrasi awal.

### Requirements

#### Requirement 1: Navigasi Sidebar — Grup Master Data

**User Story:** Sebagai Admin, saya ingin melihat menu "Satuan" di sidebar dalam grup "Master Data", sehingga saya dapat mengakses manajemen satuan dengan mudah dari halaman mana pun.

##### Acceptance Criteria

1. THE RetailShell SHALL menampilkan grup navigasi baru bernama "Master Data" setelah grup "Operasional" dan sebelum grup "Analitik".
2. WHEN grup "Master Data" dirender, THE RetailShell SHALL menampilkan tepat satu item navigasi berlabel "Satuan" dengan href `/satuan` dan ikon dari library yang sama dengan item navigasi lainnya.
3. IF pengguna memiliki role `admin`, THE RetailShell SHALL menampilkan item navigasi "Satuan" di sidebar.
4. IF pengguna memiliki role `kasir` atau `owner`, THE RetailShell SHALL tidak merender elemen DOM untuk item navigasi "Satuan" di sidebar.
5. WHEN pengguna berada di halaman `/satuan` atau sub-path-nya, THE RetailShell SHALL menerapkan kelas visual aktif yang identik dengan item navigasi aktif lainnya dan menambahkan atribut `aria-current="page"` pada elemen navigasi tersebut.
6. WHILE nilai `userRole` belum selesai diresolvasi dari token, THE RetailShell SHALL tidak merender item navigasi berbasis role sehingga tidak ada flash-of-wrong-content.

---

#### Requirement 2: Tampilan Halaman Satuan

**User Story:** Sebagai Admin, saya ingin melihat semua satuan dalam tabel dua kolom, sehingga saya dapat memahami data satuan yang tersedia sekaligus status setiap entri.

##### Acceptance Criteria

1. WHEN Unit_Table merender baris data, THE Unit_Table SHALL menampilkan kolom "Satuan" berisi kode satuan (maks 50 karakter) dan kolom "Keterangan" berisi deskripsi opsional (maks 100 karakter); jika kolom "Keterangan" kosong, sel tersebut ditampilkan sebagai teks "-".
2. THE Unit_Table SHALL menampilkan kolom aksi di ujung kanan setiap baris untuk operasi Edit dan Hapus.
3. WHEN halaman `/satuan` dimuat pertama kali, THE Unit_Table SHALL menampilkan data dari WatermelonDB lokal tanpa menunggu respons jaringan.
4. WHEN WatermelonDB lokal mengandung satu atau lebih record Unit aktif, THE Unit_Table SHALL menampilkan seluruh record tersebut termasuk Seed_Data bawaan (pcs, lusin, karton, kg, gram, liter, ml, botol, pak, kodi) yang telah disinkronisasi pada siklus pull pertama.
5. WHEN WatermelonDB lokal tidak mengandung record Unit aktif sama sekali, THE Unit_Table SHALL menampilkan pesan kosong "Belum ada satuan. Tambahkan satuan pertama." beserta tombol "Tambah Satuan" yang identik dengan tombol tambah di atas tabel.

---

#### Requirement 3: Tambah Satuan Baru Secara Inline

**User Story:** Sebagai Admin, saya ingin menambah satuan baru langsung di dalam tabel tanpa membuka modal, sehingga alur kerja input data saya tetap cepat dan tidak terganggu.

##### Acceptance Criteria

1. THE Unit_Table SHALL menampilkan tombol "Tambah Satuan" di atas tabel.
2. WHEN Admin mengklik tombol "Tambah Satuan", THE Inline_Editor SHALL menambahkan baris baru kosong di paling bawah tabel dengan kolom "Satuan" (maks 50 karakter) dan "Keterangan" (maks 200 karakter) dalam mode input aktif.
3. WHEN baris baru ditambahkan, THE Inline_Editor SHALL memfokuskan kursor ke kolom "Satuan" secara otomatis.
4. WHEN Admin menekan tombol Simpan pada baris baru, THE Inline_Editor SHALL memvalidasi bahwa kolom "Satuan" tidak kosong, tidak melebihi 50 karakter, dan kodenya belum digunakan oleh Unit lain dalam tenant yang sama, sebelum menyimpan.
5. IF kolom "Satuan" kosong saat disimpan, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Kode satuan wajib diisi" di bawah kolom tersebut tanpa menutup baris.
6. WHEN Admin menekan tombol Batal pada baris baru, THE Inline_Editor SHALL menghapus baris input tersebut tanpa menyimpan data.
7. WHEN Admin menekan tombol Simpan pada baris baru dengan data valid, THE Inline_Editor SHALL menyimpan Unit baru ke WatermelonDB lokal dan baris tersebut beralih ke tampilan read-only di tempat yang sama.
8. IF WatermelonDB gagal menyimpan Unit baru, THEN THE Inline_Editor SHALL menampilkan pesan error "Gagal menyimpan satuan. Coba lagi." tanpa menutup baris.
9. IF terdapat baris input yang sedang aktif (mode tambah atau mode edit), THEN tombol "Tambah Satuan" SHALL dinonaktifkan sehingga hanya satu baris dapat dalam mode input secara bersamaan.
10. WHEN Admin menyimpan Unit baru dengan kode yang sudah dimiliki Unit lain dalam tenant yang sama, THE Inline_Editor SHALL menampilkan pesan error keunikan di bawah kolom "Satuan" tanpa menutup baris.

---

#### Requirement 4: Edit Satuan Secara Inline

**User Story:** Sebagai Admin, saya ingin mengedit data satuan langsung di baris tabel, sehingga saya tidak perlu berpindah halaman untuk melakukan koreksi.

##### Acceptance Criteria

1. WHEN Admin mengklik tombol Edit pada suatu baris, THE Inline_Editor SHALL mengubah baris tersebut menjadi mode edit dengan kolom "Satuan" dan "Keterangan" berubah menjadi input field yang dapat diedit.
2. WHEN baris masuk mode edit, THE Inline_Editor SHALL mempertahankan nilai saat ini di dalam input field sebagai nilai awal.
3. WHEN Admin mengklik tombol Edit, THE Inline_Editor SHALL menyembunyikan tombol Edit dan Hapus di baris yang sama dan menggantinya dengan tombol Simpan dan Batal.
4. WHEN Admin menekan tombol Simpan pada baris edit, THE Inline_Editor SHALL memvalidasi bahwa kolom "Satuan" tidak kosong dan tidak melebihi 20 karakter sebelum menyimpan perubahan.
5. IF kolom "Satuan" dikosongkan saat edit, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Kode satuan wajib diisi" tanpa menutup baris edit.
6. IF kolom "Satuan" melebihi 20 karakter, THEN THE Inline_Editor SHALL menampilkan pesan error inline yang menunjukkan batas maksimal karakter tanpa menutup baris edit.
7. WHEN Admin menekan tombol Simpan dengan data valid, THE Inline_Editor SHALL memperbarui record Unit di WatermelonDB lokal, menutup mode edit, dan menampilkan nilai terbaru pada baris yang sama dalam tampilan read-only.
8. WHEN Admin menekan tombol Batal, THE Inline_Editor SHALL membuang perubahan dan mengembalikan baris ke tampilan read-only dengan nilai semula.
9. WHILE satu baris dalam mode edit, THE Inline_Editor SHALL menonaktifkan tombol Edit pada semua baris lain sehingga hanya satu baris dapat berada dalam mode edit secara bersamaan.

---

#### Requirement 5: Hapus Satuan (Soft Delete)

**User Story:** Sebagai Admin, saya ingin menghapus satuan yang tidak digunakan lagi, sehingga daftar satuan tetap bersih tanpa merusak data transaksi historis.

##### Acceptance Criteria

1. WHEN Admin mengklik tombol Hapus pada suatu baris, THE Unit_Table SHALL menampilkan dialog konfirmasi yang memuat nama/kode satuan yang akan dihapus beserta tombol Konfirmasi dan Batal.
2. WHEN Admin mengonfirmasi penghapusan, THE UoM_Service SHALL melakukan Soft_Delete dengan mengisi kolom `deletedAt` pada record Unit, menghapus baris tersebut dari tampilan daftar, dan menampilkan notifikasi sukses.
3. WHEN sebuah Unit telah di-soft delete, THE Unit_Table SHALL tidak lagi menampilkan Unit tersebut dalam daftar maupun dalam dropdown selector di formulir lain.
4. IF Unit yang akan dihapus masih digunakan oleh satu atau lebih record `products` aktif (di mana `deletedAt IS NULL`), THEN THE UoM_Service SHALL menolak penghapusan, mempertahankan record Unit tidak berubah, dan menampilkan pesan error yang menyebutkan jumlah produk yang masih menggunakan satuan tersebut.
5. WHEN Admin membatalkan konfirmasi hapus, THE Unit_Table SHALL tetap menampilkan baris tersebut tanpa perubahan.

---

#### Requirement 6: Validasi Keunikan Kode Satuan

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode satuan dalam tenant yang sama, sehingga data referensi tetap konsisten.

##### Acceptance Criteria

1. THE UoM_Service SHALL memastikan kombinasi `tenantId` dan kode satuan (case-insensitive) bersifat unik dalam tabel `units`, dengan mengecualikan record Unit itu sendiri saat validasi edit.
2. WHEN Admin menyimpan Unit baru dengan kode yang sudah dimiliki Unit lain dalam tenant yang sama, THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang mengindikasikan kode satuan sudah digunakan.
3. WHEN Admin menyimpan perubahan Unit yang sudah ada dengan kode yang sudah dimiliki Unit lain dalam tenant yang sama, THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang mengindikasikan kode satuan sudah digunakan.
4. IF validasi keunikan gagal, THEN THE Inline_Editor SHALL menampilkan pesan error tersebut di bawah kolom "Satuan" tanpa menutup baris, dengan mempertahankan seluruh data yang telah diisi pada baris tersebut.
5. WHEN Admin mengubah nilai pada kolom "Satuan" setelah pesan error keunikan ditampilkan, THE Inline_Editor SHALL menghapus pesan error tersebut.

---

#### Requirement 7: Skema Database — Tabel `units` Baru

**User Story:** Sebagai Developer, saya ingin tabel `units` di PostgreSQL memiliki struktur yang benar dan terintegrasi dengan model multi-tenant yang sudah ada, sehingga data satuan tersimpan dengan konsisten.

##### Acceptance Criteria

1. THE Migration SHALL membuat tabel `units` dengan kolom: `id` (UUID, PK), `tenantId` (UUID, FK ke `tenants`), `code` (VarChar 50), `name` (VarChar 100, opsional), `createdAt`, `updatedAt`, `deletedAt`.
2. THE Migration SHALL membuat unique constraint pada kombinasi `(tenantId, code)` di tabel `units`.
3. THE Migration SHALL membuat composite index pada kolom `(tenantId, deletedAt)` di tabel `units`.
4. THE Migration SHALL menambahkan kolom `unitId` (UUID, nullable, FK ke `units`) ke tabel `products` sebagai kolom transisi sebelum migrasi data selesai.
5. WHEN Migration dijalankan pada database dengan data produk yang sudah ada, THE Migration SHALL mengisi kolom `unitId` pada setiap produk yang belum memiliki `unitId` dengan mencocokkan nilai kolom `unit` (case-insensitive) terhadap kolom `code` di tabel `units` dalam tenant yang sama, mengutamakan record `units` yang sudah ada dari Seed_Data sebelum membuat record baru.
6. WHEN pencocokan case-insensitive tidak ditemukan untuk suatu produk, THE Migration SHALL membuat record `units` baru dengan `code` berisi nilai `unit` yang dinormalisasi menjadi huruf kecil (lowercase), `name` bernilai NULL, dan `tenantId` yang sesuai, lalu mengisi `unitId` produk dengan `id` record baru tersebut.
7. IF kolom `unit` pada suatu record `products` bernilai NULL atau string kosong, THEN THE Migration SHALL membiarkan kolom `unitId` pada produk tersebut tetap NULL tanpa membuat record `units` baru.

---

#### Requirement 8: Migrasi Kolom `unit` di Tabel `products`

**User Story:** Sebagai Developer, saya ingin kolom `unit` pada tabel `products` bermigrasi dari free-text menjadi foreign key ke tabel `units`, sehingga integritas referensial terjaga.

##### Acceptance Criteria

1. WHEN semua record `products` telah memiliki nilai `unitId` yang tidak NULL dan merujuk ke record yang ada di tabel `units`, THE Migration SHALL membuat foreign key constraint dari `products.unitId` ke `units.id`.
2. IF satu atau lebih record `products` masih memiliki nilai `unitId` NULL atau tidak valid saat langkah penghapusan kolom dieksekusi, THEN THE Migration SHALL membatalkan langkah tersebut dan mengembalikan error yang menunjukkan jumlah record yang belum termigrasi.
3. WHEN semua record `products` telah terverifikasi memiliki `unitId` valid sesuai Kriteria 1, THE Migration SHALL menghapus kolom `unit` (free-text) dari tabel `products` dalam migration step yang terpisah dari langkah pembuatan FK constraint.
4. THE Prisma_Schema SHALL memperbarui model `Product` dengan mengganti field `unit String` menjadi field `unitId String @db.Uuid` (non-nullable) dan relasi `unit Unit @relation(...)`, setelah migration step penghapusan kolom `unit` selesai dieksekusi.
5. IF `unitId` yang dikirim saat membuat atau memperbarui produk tidak ditemukan di tabel `units`, atau merujuk ke record `units` yang telah di-soft delete, atau merujuk ke record `units` milik tenant lain, THEN THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang menunjukkan bahwa satuan tidak valid, tanpa menyimpan perubahan pada record produk.
6. WHEN produk dikirim ke frontend melalui API atau sync, THE Sync_Engine SHALL menyertakan nilai `unitCode` (kolom `code` dari record `units` yang dirujuk) dan `unitName` (kolom `name` dari record `units` yang dirujuk) dalam payload produk.

---

#### Requirement 9: WatermelonDB Model untuk Offline-First

**User Story:** Sebagai Developer, saya ingin model WatermelonDB untuk `units` terdefinisi dengan benar agar halaman Satuan berfungsi secara offline dan dapat disinkronisasi.

##### Acceptance Criteria

1. THE Sync_Engine SHALL mendefinisikan model `Unit` di WatermelonDB dengan kolom string: `tenant_id`, `code`, `name`; dan kolom number: `deleted_at`, `created_at`, `updated_at` — sehingga sync engine dapat membandingkan timestamp perubahan antar perangkat.
2. WHEN Sync_Engine menarik data dari backend (`GET /api/sync`), THE Sync_Engine SHALL menyertakan tabel `units` dalam respons `created`, `updated`, dan `deleted` records, di mana setiap record hanya dikembalikan jika `tenantId`-nya sesuai dengan nilai `tenantId` dari JWT yang tervalidasi.
3. WHEN Sync_Engine mendorong data ke backend (`POST /api/sync`), THE Sync_Engine SHALL mengirimkan perubahan lokal tabel `units` dalam tiga array terpisah: `created` (record baru belum pernah disinkronkan), `updated` (record yang diubah sejak pull terakhir), dan `deleted` (array ID record yang dihapus secara lokal).
4. WHEN Admin melakukan soft-delete pada record Unit secara lokal, THE Sync_Engine SHALL memanggil `markAsDeleted()` pada record tersebut di WatermelonDB sehingga record masuk ke array `deleted` pada siklus push berikutnya — dan THE UoM_Service SHALL mengisi kolom `deletedAt` pada record yang sesuai di PostgreSQL saat menerima push.
5. WHILE perangkat dalam mode offline, THE Unit_Table SHALL menampilkan dan mengizinkan perubahan data satuan dari WatermelonDB lokal tanpa memerlukan koneksi jaringan.
6. WHEN koneksi jaringan pulih, THE Sync_Engine SHALL mendorong semua perubahan tabel `units` yang tertunda ke backend dalam satu siklus push berikutnya.

---

#### Requirement 10: Seed Data Satuan Bawaan

**User Story:** Sebagai Admin yang baru mendaftarkan tenant, saya ingin satuan-satuan umum sudah tersedia sejak awal, sehingga saya tidak perlu menginput data dasar secara manual.

##### Acceptance Criteria

1. WHEN tenant baru dibuat, THE UoM_Service SHALL otomatis membuat Seed_Data berisi 10 satuan bawaan di tabel `units` untuk tenant tersebut, dengan pasangan `code`/`name` berikut: `pcs`/`Pieces / Satuan`, `lusin`/`Lusin (12 pcs)`, `karton`/`Karton`, `kg`/`Kilogram`, `gram`/`Gram`, `liter`/`Liter`, `ml`/`Mililiter`, `botol`/`Botol`, `pak`/`Pak / Paket`, `kodi`/`Kodi (20 pcs)`.
2. WHEN Admin menghapus salah satu Seed_Data, THE UoM_Service SHALL memproses penghapusan sesuai aturan Requirement 5 — tidak dapat dihapus jika `deletedAt IS NULL` pada produk yang merujuknya.
3. WHEN seed data dijalankan, THE UoM_Service SHALL melewati pembuatan record untuk `code` yang sudah ada dalam tenant tersebut sehingga operasi bersifat idempotent dan aman dijalankan ulang.
4. IF proses seed gagal saat pembuatan tenant baru, THEN THE UoM_Service SHALL membatalkan seluruh transaksi pembuatan tenant dan mengembalikan error yang mengindikasikan kegagalan inisialisasi data satuan.
5. WHEN database diinisialisasi untuk tenant yang sudah ada (migrasi), THE Migration SHALL menjalankan Seed_Data untuk memastikan satuan bawaan tersedia sebelum pencocokan data produk lama.

## Design

### Overview

Fitur Master Data Satuan memperkenalkan manajemen Unit of Measure (UoM) sebagai entitas first-class dalam sistem POS offline-first multi-tenant. Saat ini kolom `unit` di tabel `products` adalah free-text tanpa validasi referensial. Fitur ini menggantikannya dengan tabel `units` terstruktur, halaman CRUD inline di `/satuan`, dan integrasi penuh ke WatermelonDB sync engine yang sudah ada.

Desain mengikuti pola offline-first yang sudah berjalan: perubahan ditulis ke WatermelonDB lokal terlebih dahulu, kemudian sync engine mendorong/menarik data ke PostgreSQL di background. Migrasi dilakukan dua tahap untuk menghindari downtime dan menjaga integritas referensial data produk yang sudah ada.

### Architecture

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

### Components and Interfaces

#### 1. RetailShell.tsx — Navigasi Tambahan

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

#### 2. SatuanPage (`app/(dashboard)/satuan/page.tsx`)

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

#### 3. useUnits Hook (`features/units/hooks/useUnits.ts`)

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

#### 4. Units API Routes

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

#### 5. Sync API — Perubahan di `/api/sync`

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

### Data Models

#### Prisma Schema — Model Unit (Baru)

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

#### Prisma Schema — Model Product (Diperbarui)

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

#### WatermelonDB Schema — Tabel `units` (Baru, `schema.ts`)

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

#### WatermelonDB Model — `Unit.ts` (Baru)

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

#### Seed Data (10 Satuan Bawaan)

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

#### Migration Plan (6 Tahap)

| Tahap | Aksi | Dapat di-rollback? |
|-------|------|--------------------|
| 1 | Buat tabel `units` + jalankan seed per tenant | Ya |
| 2 | Tambah kolom `unitId UUID NULLABLE` di `products` | Ya |
| 3 | Jalankan data migration: cocokkan `unit` string → `unitId` FK | Ya (set null) |
| 4 | Tambah FK constraint `products.unitId → units.id` | Ya (drop constraint) |
| 5 | Verifikasi `unitId NOT NULL` untuk semua produk, lalu hapus kolom `unit` | Tidak (data lama hilang) |
| 6 | Update Prisma schema + WatermelonDB schema version bump | Tidak |

Tahap 5 hanya dieksekusi setelah verifikasi `SELECT COUNT(*) FROM products WHERE unit_id IS NULL = 0`. Jika masih ada produk dengan `unitId NULL`, migration dibatalkan dengan error eksplisit.

### Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

#### Property 1: Keunikan kode satuan per tenant

*For any* tenant dengan koleksi Unit aktif, tidak boleh ada dua Unit dengan `code` yang sama setelah dinormalisasi ke lowercase dalam tenant yang sama. Operasi create atau update yang menghasilkan duplikat SHALL ditolak.

**Validates: Requirements 6.1, 6.2, 6.3**

#### Property 2: Soft delete tidak memutus integritas referensial

*For any* Unit yang dirujuk oleh setidaknya satu record `products` aktif (di mana `deletedAt IS NULL`), operasi soft delete SHALL ditolak dan Unit SHALL tetap memiliki `deletedAt = null` setelah operasi.

**Validates: Requirements 5.4**

#### Property 3: Unit yang dihapus tidak muncul di query aktif

*For any* Unit yang telah di-soft delete (memiliki `deletedAt IS NOT NULL`), semua query yang memfilter `deleted_at = null` — baik di WatermelonDB maupun di Prisma — SHALL tidak menyertakan Unit tersebut dalam hasil, namun record SHALL tetap ada di database dengan `deletedAt` terisi.

**Validates: Requirements 5.3**

#### Property 4: Idempotency seed data

*For any* tenant, menjalankan fungsi `createSeedUnits(tenantId)` sebanyak N kali berturut-turut (N ≥ 2) SHALL menghasilkan jumlah records `units` yang identik dengan menjalankannya satu kali, tanpa duplikasi kode.

**Validates: Requirements 10.3**

#### Property 5: Kelengkapan struktur sync push

*For any* kombinasi perubahan lokal pada tabel `units` di WatermelonDB (created, updated, deleted — termasuk kombinasi kosong), payload yang dikirim ke `POST /api/sync` SHALL selalu memiliki struktur `changes.units` dengan tiga array: `created`, `updated`, dan `deleted`, masing-masing berisi hanya records dengan perubahan yang sesuai.

**Validates: Requirements 9.3**

#### Property 6: Konsistensi data migration unit string ke FK

*For any* record `products` dengan nilai kolom `unit` yang non-null dan non-empty, setelah migration tahap 3 dieksekusi, kolom `unitId` pada record tersebut SHALL merujuk ke record `units` yang `code`-nya sama dengan nilai `unit` lama (case-insensitive).

**Validates: Requirements 7.5, 7.6**

### Error Handling

#### Validation Errors (Client-Side)

| Kondisi | Pesan | Perilaku |
|---------|-------|----------|
| Kolom "Satuan" kosong | "Kode satuan wajib diisi" | Error inline di bawah field, baris tetap terbuka |
| Kolom "Satuan" > 50 karakter | "Maks 50 karakter" | Error inline, baris tetap terbuka |
| Kode duplikat (dari API 409) | "Kode satuan sudah digunakan" | Error inline, baris tetap terbuka, data input dipertahankan |

#### API Errors (Server-Side)

| HTTP Status | Kondisi | Response body |
|-------------|---------|---------------|
| 400 | Field wajib tidak ada | `{ error: 'Field wajib: code' }` |
| 401 | Header `x-tenant-id` tidak ada | `{ error: 'Missing tenant context' }` |
| 404 | Unit ID tidak ditemukan | `{ error: 'Unit tidak ditemukan' }` |
| 409 | Kode duplikat (Prisma P2002) | `{ error: 'Kode satuan sudah digunakan dalam tenant ini' }` |
| 409 | Delete dengan produk aktif | `{ error: 'Unit masih digunakan oleh N produk aktif' }` |
| 500 | Error tidak terduga | `{ error: 'Internal server error' }` |

#### WatermelonDB Write Errors

Jika `db.write()` gagal (storage penuh, corrupt state), UI menampilkan toast error "Gagal menyimpan satuan. Coba lagi." menggunakan `sonner` — konsisten dengan pola error di halaman produk. Baris input tetap terbuka agar user tidak kehilangan data yang sudah diketik.

#### Sync Errors

Sync errors ditangani oleh `useSyncManager` yang sudah ada. Error sync tidak memblokir UI halaman Satuan — user masih bisa baca/edit data lokal. Status sync error ditampilkan di sidebar (mekanisme yang sudah ada).

#### Delete Confirmation Guard

Sebelum soft delete dikirim ke API, frontend menampilkan `AlertDialog` dengan nama kode satuan. Ini mencegah penghapusan tidak disengaja. Jika API menolak (409), error ditampilkan sebagai toast.

### Testing Strategy

#### Unit Tests

Fokus pada logika validasi dan transformasi data yang deterministik:

- `schemas.ts` — Zod schema untuk unit form: test valid input, empty code, code > 50 chars, code > 20 chars (edit).
- `useUnits.ts` — test bahwa hook memfilter `deleted_at != null` dengan benar menggunakan mock WatermelonDB.
- Migration script (tahap 3) — test fungsi matching `unit` string → `unitId` dengan berbagai kombinasi: exact match, case-insensitive match, no match (harus create baru), null/empty (harus skip).
- Seed function — test bahwa seed menghasilkan 10 records untuk tenant baru, dan idempotent untuk tenant yang sudah punya sebagian/semua seed data.

#### Property-Based Tests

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

#### Integration Tests

- End-to-end sync pull: verifikasi tabel `units` muncul dalam response `/api/sync` dengan struktur `created/updated/deleted` yang benar.
- End-to-end sync push: push unit baru dari "device", verifikasi muncul di PostgreSQL.
- Tenant isolation: verifikasi unit tenant A tidak muncul di response untuk tenant B.

#### E2E / Manual Tests

- Buka `/satuan`, verifikasi 10 seed units muncul setelah sync pull.
- Tambah unit baru → verifikasi muncul di dropdown unit di halaman produk.
- Delete unit yang dipakai produk → verifikasi error message muncul.
- Offline: tambah unit tanpa internet → reconect → verifikasi sync berhasil.
