# Master Data Satuan (Unit of Measure) Implementation Plan

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> **For agentic workers:** This plan was migrated from a Kiro spec as a historical record. Completed tasks are kept for traceability; to finish any open task, use superpowers:executing-plans (native) or superpowers:subagent-driven-development. Track progress with `- [ ]`.

**Goal:** Implementasi fitur Master Data Satuan secara offline-first. Urutan mengikuti dependency layer: database schema → WatermelonDB model → backend API → sync integration → frontend UI → navigasi → property tests → seed integration.

**Architecture:** Arsitektur fitur ini mengikuti pola feature-driven yang sudah ada: UI layer membaca dari WatermelonDB (offline), sync engine menghubungkan WatermelonDB dengan backend API, dan API meneruskan ke PostgreSQL via Prisma.

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, jose JWT

**Spec:** [2026-12-02-master-data-satuan-design.md](../specs/2026-12-02-master-data-satuan-design.md)

**Status:** Migrated from Kiro on 2026-12-12 — 42 of 42 tasks complete.

---

## Tasks

- [x] 1. Prisma Schema — tambah model `Unit` dan perbarui model `Product` dan `Tenant`
  - [x] 1.1 Tambah model `Unit` ke `prisma/schema.prisma` dengan kolom: `id` (UUID PK), `tenantId` (FK ke `tenants`), `code` (VarChar 50), `name` (VarChar 100 opsional), `createdAt`, `updatedAt`, `deletedAt`; serta unique constraint `@@unique([tenantId, code])` dan composite index `@@index([tenantId, deletedAt])`
    - Tambahkan relasi `tenant Tenant @relation(...)` dan `products Product[]` ke model `Unit`
    - Gunakan `@@map("units")` agar konsisten dengan konvensi naming
    - _Requirements: 7.1, 7.2, 7.3_

  - [x] 1.2 Perbarui model `Product` di `prisma/schema.prisma`: tambah kolom `unitId String? @db.Uuid` (nullable) dan relasi `unitRef Unit? @relation(fields: [unitId], references: [id], onDelete: SetNull)`; pertahankan kolom `unit String` selama masa transisi migrasi
    - _Requirements: 7.4, 8.4_

  - [x] 1.3 Tambah relasi `units Unit[]` ke model `Tenant` di `prisma/schema.prisma`
    - _Requirements: 7.1_

  - [x] 1.4 Jalankan `npx prisma generate` untuk meregenerasi Prisma Client setelah perubahan schema
    - Verifikasi tidak ada TypeScript error pada Prisma Client yang di-generate

- [x] 2. Prisma Migration — 6 tahap data migration
  - [x] 2.1 Buat migration file untuk tahap 1 dan 2: buat tabel `units` dan tambah kolom `unitId NULLABLE` di tabel `products`
    - File: `prisma/migrations/<timestamp>_add_units_table/migration.sql`
    - SQL tahap 1: `CREATE TABLE units (...)` dengan semua kolom, unique constraint, dan index
    - SQL tahap 2: `ALTER TABLE products ADD COLUMN "unitId" UUID REFERENCES units(id) ON DELETE SET NULL;`
    - _Requirements: 7.1, 7.2, 7.3, 7.4_

  - [x] 2.2 Buat seed function `createSeedUnits(tenantId: string)` di file `src/features/units/seed.ts`
    - 10 satuan bawaan sesuai Requirement 10.1: `pcs/Pieces / Satuan`, `lusin/Lusin (12 pcs)`, `karton/Karton`, `kg/Kilogram`, `gram/Gram`, `liter/Liter`, `ml/Mililiter`, `botol/Botol`, `pak/Pak / Paket`, `kodi/Kodi (20 pcs)`
    - Implementasi idempotent dengan `upsert` dan `skipDuplicates: true` atau cek `findFirst` sebelum insert
    - _Requirements: 10.1, 10.2, 10.3_

  - [x] 2.3 Buat migration script `prisma/scripts/migrate-unit-fk.ts` untuk tahap 3–5: data migration yang mencocokkan `products.unit` (string) → `products.unitId` (FK), lalu verifikasi dan drop kolom `unit` lama
    - Tahap 3: query setiap produk yang `unitId IS NULL`; cari match case-insensitive di tabel `units` milik tenant yang sama; buat record `units` baru jika tidak ditemukan; skip jika `unit` NULL atau kosong (Requirement 7.5, 7.6, 7.7)
    - Tahap 4: tambah FK constraint `products.unitId → units.id` via `ALTER TABLE ... ADD CONSTRAINT`
    - Tahap 5: `SELECT COUNT(*) FROM products WHERE "unitId" IS NULL` — batalkan jika > 0 (Requirement 8.2); lalu `ALTER TABLE products DROP COLUMN unit` (Requirement 8.3)
    - Jalankan `createSeedUnits` untuk semua tenant yang ada sebelum data migration (Requirement 10.5)
    - _Requirements: 7.5, 7.6, 7.7, 8.1, 8.2, 8.3, 10.5_

- [x] 3. WatermelonDB — schema version bump dan model `Unit`
  - [x] 3.1 Perbarui `src/core/db/schema.ts`: naikkan `version` dari `1` ke `2`, tambah `tableSchema` untuk tabel `units` dengan kolom: `tenant_id` (string), `code` (string), `name` (string, isOptional), `created_at` (number), `updated_at` (number), `deleted_at` (number, isOptional)
    - _Requirements: 9.1_

  - [x] 3.2 Buat `src/core/db/models/Unit.ts`: class `Unit extends Model` dengan `static table = 'units'` dan dekorator `@field`/`@date` untuk semua kolom sesuai pola yang ada di `Product.ts`
    - Export: `tenantId`, `code`, `name`, `createdAt`, `updatedAt`, `deletedAt`
    - _Requirements: 9.1_

  - [x] 3.3 Perbarui `src/core/db/models/index.ts`: import dan export class `Unit`, tambah `Unit` ke array `modelClasses`
    - _Requirements: 9.1_

- [x] 4. Units API Routes — CRUD backend
  - [x] 4.1 Buat `src/app/api/units/route.ts` dengan handler `GET` (list semua units aktif) dan `POST` (buat unit baru)
    - `GET`: baca `tenantId` dari header `x-tenant-id`; query `prisma.unit.findMany({ where: { tenantId, deletedAt: null }, orderBy: { code: 'asc' } })`; response `{ data: [...] }`
    - `POST`: validasi body `{ code, name? }`; pastikan `code` non-empty dan ≤ 50 karakter; buat record baru; return 201 atau 409 jika kode duplikat (Prisma error P2002)
    - _Requirements: 6.1, 6.2_

  - [x] 4.2 Buat `src/app/api/units/[id]/route.ts` dengan handler `PATCH` dan `DELETE`
    - `PATCH`: validasi `code` ≤ 20 karakter (edit rule); return 409 jika kode duplikat pada tenant yang sama, kecualikan record sendiri dari cek keunikan
    - `DELETE`: cek jumlah `products` aktif yang merujuk unit ini (`where: { unitId: id, deletedAt: null }`); tolak dengan 409 `{ error: 'Unit masih digunakan oleh N produk aktif' }` jika ada; lakukan soft delete `{ deletedAt: new Date() }` jika aman
    - Semua handler baca `tenantId` dari header, bukan request body
    - _Requirements: 5.4, 6.1, 6.3, 8.5_

  - [x] 4.3 Integrasikan `createSeedUnits` ke dalam `src/app/api/auth/register/route.ts`: panggil `createSeedUnits(tenant.id)` di dalam transaksi setelah device berhasil didaftarkan, sehingga tenant baru selalu mendapat 10 satuan bawaan
    - _Requirements: 10.1, 10.4_

- [x] 5. Sync Integration — tambah tabel `units` ke pull/push
  - [x] 5.1 Perbarui handler `GET` di `src/app/api/sync/route.ts`: tambah query `prisma.unit.findMany` untuk units yang berubah sejak `lastPulledAt`; tambah `mapUnit` function; sertakan `units: { created, updated, deleted }` di dalam response `changes`
    - `tenantId` selalu dari JWT header, bukan query param
    - Ikuti pola `createdUnits`, `updatedUnits`, `deletedUnitIds` yang sama dengan products
    - _Requirements: 9.2_

  - [x] 5.2 Perbarui handler `POST` di `src/app/api/sync/route.ts`: tambah interface `WDBUnitRecord`; proses `body.changes.units.created` (upsert idempotent via id), `body.changes.units.updated` (update code/name jika tenantId cocok), `body.changes.units.deleted` (soft delete jika tidak ada produk aktif yang merujuk)
    - Push unit changes diproses di luar transaksi utama (tidak mixed dengan transactions FEFO)
    - _Requirements: 9.3, 9.4_

- [x] 6. useUnits Hook dan Zod Schemas
  - [x] 6.1 Buat `src/features/units/hooks/useUnits.ts`: hook yang subscribe ke WatermelonDB collection `units` dengan filter `Q.where('deleted_at', Q.eq(null))` dan sort `Q.sortBy('code', Q.asc)`; return `{ units: Unit[], isLoading: boolean }`
    - Gunakan `useDatabase` dari `@/core/db/hooks` sesuai pola existing hooks
    - _Requirements: 2.3, 2.4, 9.5_

  - [x] 6.2 Buat `src/features/units/schemas.ts`: dua Zod schemas — `newUnitSchema` (code: min 1, max 50; name: optional max 200) dan `editUnitSchema` (code: min 1, max 20; name: optional max 100) — sesuai batasan karakter di Requirement 3.4 dan 4.4
    - _Requirements: 3.4, 4.4, 4.6_

  - [x] 6.3 Buat `src/features/units/index.ts`: re-export `useUnits`, schema, dan seed function sebagai barrel export
    - _Requirements: 9.1_

- [x] 7. SatuanPage UI — halaman CRUD dengan inline editing
  - [x] 7.1 Buat `src/app/(dashboard)/satuan/page.tsx`: client component yang menggunakan `useUnits()` hook; implementasi state machine `InlineRowState` (editingId, isAddingNew, draftCode, draftName, codeError); render `UnitTable` dengan baris read-only dan tombol Tambah Satuan di atas tabel
    - Panggil `apiFetch` untuk CRUD ke `/api/units` dan `/api/units/[id]`
    - Gunakan `toast` dari `sonner` untuk notifikasi sukses/error — konsisten dengan `produk/page.tsx`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 7.2 Implementasikan `InlineReadRow`, `InlineEditRow`, dan `InlineNewRow` sebagai sub-komponen di dalam `satuan/page.tsx`: read row menampilkan tombol Edit + Hapus; edit/new row menampilkan input field beserta validasi error inline di bawah field dan tombol Simpan + Batal
    - Tombol Tambah Satuan dinonaktifkan (`disabled`) saat `isAddingNew === true` atau `editingId !== null`
    - Tombol Edit pada baris lain dinonaktifkan saat salah satu baris dalam mode edit
    - Focus otomatis ke field "Satuan" saat baris baru ditambahkan (Requirement 3.3)
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.2, 4.3, 4.7, 4.8, 4.9_

  - [x] 7.3 Implementasikan validasi inline untuk field "Satuan": kosong → "Kode satuan wajib diisi"; melebihi batas karakter → "Maks N karakter"; response 409 dari API → tampilkan pesan error di bawah field tanpa menutup baris; hapus error saat user mengetik (Requirement 6.5)
    - _Requirements: 3.4, 3.5, 3.10, 4.4, 4.5, 4.6, 6.4, 6.5_

  - [x] 7.4 Implementasikan delete confirmation dialog menggunakan `AlertDialog` dari Shadcn UI (import dari `@/shared/components/ui`): tampilkan nama kode satuan; konfirmasi → kirim DELETE ke `/api/units/[id]`; batalkan → tutup dialog tanpa perubahan; respons 409 dari API → toast error
    - Tulis operasi soft delete ke WatermelonDB lokal via `unit.markAsDeleted()` untuk offline support
    - _Requirements: 5.1, 5.2, 5.3, 5.5_

  - [x] 7.5 Implementasikan empty state: ketika `units.length === 0` dan `!isLoading`, tampilkan pesan "Belum ada satuan. Tambahkan satuan pertama." beserta tombol "Tambah Satuan" yang identik dengan tombol di atas tabel
    - _Requirements: 2.5_

- [x] 8. RetailShell Navigation — tambah item Satuan di grup Master Data
  - [x] 8.1 Perbarui array `navigationItems` di `src/shared/layouts/RetailShell.tsx`: tambah item `{ label: 'Satuan', href: '/satuan', icon: <Ruler className="w-[18px] h-[18px]" />, group: 'Master Data', roles: ['admin'] }` di antara item `Kedaluwarsa & FEFO` (group: Operasional) dan item `Laporan Laba` (group: Analitik), sehingga grup "Master Data" muncul di urutan tengah
    - Import `Ruler` dari `lucide-react`
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

  - [x] 8.2 Verifikasi bahwa item navigasi "Satuan" mematuhi kondisi role filtering yang sudah ada di `RetailShell.tsx`: hanya tampil untuk role `admin`, tidak tampil untuk `kasir` atau `owner`; dan state aktif otomatis ter-apply saat pathname `/satuan` atau sub-path-nya
    - _Requirements: 1.3, 1.4, 1.5, 1.6_

- [x] 9. Checkpoint — verifikasi integrasi end-to-end
  - Pastikan semua unit test yang ada tetap passing setelah perubahan schema
  - Verifikasi WatermelonDB schema version bump tidak menyebabkan runtime error
  - Verifikasi sync pull/push endpoint merespons dengan struktur `units` yang benar
  - Tanyakan kepada user jika ada hambatan sebelum melanjutkan ke property tests

- [x] 10. Property-Based Tests menggunakan fast-check
  - [x] 10.1 Buat `src/features/units/__tests__/property.test.ts`: tulis property test untuk **Property 1 — Keunikan kode satuan**
    - Generate array kode satuan acak (minLength: 1, maxLength: 50); tambahkan satu per satu via mock service; verifikasi bahwa create dengan kode yang sama (case-insensitive) selalu menghasilkan error 409
    - Tag komentar: `// Feature: master-data-satuan, Property 1: Keunikan kode satuan per tenant`
    - _Requirements: 6.1, 6.2, 6.3_

  - [x] 10.2 Tambah property test **Property 2 — Referential guard** ke file yang sama
    - Generate unit + array produk yang merujuknya (setidaknya 1 produk aktif); verifikasi soft delete ditolak dan `deletedAt` unit tetap null setelah operasi
    - Tag komentar: `// Feature: master-data-satuan, Property 2: Soft delete tidak memutus integritas referensial`
    - _Requirements: 5.4_

  - [x] 10.3 Tambah property test **Property 3 — Soft delete tidak muncul di query aktif**
    - Generate units dengan berbagai kombinasi `deletedAt` (null vs timestamp); verifikasi query dengan filter `deleted_at = null` hanya mengembalikan units yang belum dihapus
    - Tag komentar: `// Feature: master-data-satuan, Property 3: Unit yang dihapus tidak muncul di query aktif`
    - _Requirements: 5.3_

  - [x] 10.4 Tambah property test **Property 4 — Idempotency seed data**
    - Generate tenant ID dan jumlah seed runs (2–5); verifikasi count records `units` tidak bertambah setelah run pertama
    - Tag komentar: `// Feature: master-data-satuan, Property 4: Idempotency seed data`
    - _Requirements: 10.3_

  - [x] 10.5 Tambah property test **Property 5 — Kelengkapan struktur sync push**
    - Generate berbagai kombinasi perubahan lokal (created/updated/deleted, termasuk kombinasi kosong); verifikasi payload ke `POST /api/sync` selalu memiliki `changes.units` dengan tiga array: `created`, `updated`, `deleted`
    - Tag komentar: `// Feature: master-data-satuan, Property 5: Kelengkapan struktur sync push`
    - _Requirements: 9.3_

  - [x] 10.6 Tambah property test **Property 6 — Konsistensi data migration unit string ke FK**
    - Generate array produk dengan `unit` strings dan array existing units (seed data); jalankan logika matching tahap 3; verifikasi setiap produk dengan `unit` non-empty mendapat `unitId` yang merujuk `units.code` matching (case-insensitive)
    - Tag komentar: `// Feature: master-data-satuan, Property 6: Konsistensi data migration unit string ke FK`
    - _Requirements: 7.5, 7.6_

- [x] 11. Final Checkpoint — pastikan semua tests passing
  - Pastikan semua property tests passing dengan minimum 100 iterasi
  - Verifikasi tidak ada regresi pada halaman produk yang sebelumnya menggunakan field `unit` free-text
  - Tanyakan kepada user jika ada pertanyaan sebelum selesai

## Notes

- Task bertanda `*` adalah opsional dan dapat dilewati untuk MVP yang lebih cepat
- Urutan task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 adalah wajib karena setiap layer bergantung pada layer sebelumnya
- WatermelonDB schema version bump dari 1 → 2 akan memicu reset database lokal di development (data akan di-pull ulang dari server) — ini behavior normal sesuai desain
- Kolom `unit` free-text di tabel `products` dipertahankan selama task 1–2 berlangsung; baru dihapus di task 2.3 setelah data migration selesai diverifikasi
- Seed function di `src/features/units/seed.ts` digunakan oleh: (1) migration script (task 2.3), (2) auth register route (task 4.3), dan (3) tests property 4 (task 10.4) — pastikan function ini idempotent

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4"] },
    { "id": 2, "tasks": ["2.1", "2.2"] },
    { "id": 3, "tasks": ["2.3", "3.1"] },
    { "id": 4, "tasks": ["3.2", "4.1"] },
    { "id": 5, "tasks": ["3.3", "4.2", "4.3"] },
    { "id": 6, "tasks": ["5.1", "5.2", "6.1", "6.2"] },
    { "id": 7, "tasks": ["6.3"] },
    { "id": 8, "tasks": ["7.1"] },
    { "id": 9, "tasks": ["7.2", "7.3", "7.4", "7.5"] },
    { "id": 10, "tasks": ["8.1"] },
    { "id": 11, "tasks": ["8.2"] },
    { "id": 12, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5", "10.6"] }
  ]
}
```
