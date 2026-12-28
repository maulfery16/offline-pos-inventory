# Master Data Grup Pelanggan (Customer Group) Implementation Plan

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> **For agentic workers:** This plan was migrated from a Kiro spec as a historical record. Completed tasks are kept for traceability; to finish any open task, use superpowers:executing-plans (native) or superpowers:subagent-driven-development. Track progress with `- [ ]`.

**Goal:** Implementasi fitur Master Data Grup Pelanggan secara offline-first. Fitur ini menambahkan klasifikasi pelanggan dengan atribut kunci: persentase potongan harga (discount) dan level harga (price level). Urutan mengikuti dependency layer: database schema → WatermelonDB model → backend API → sync integration → frontend UI → navigasi → POS integration → property tests.

**Architecture:** ### Component Hierarchy

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, jose JWT

**Spec:** [2026-12-03-master-data-customer-groups-design.md](../specs/2026-12-03-master-data-customer-groups-design.md)

**Status:** Migrated from Kiro on 2026-12-12 — 41 of 42 tasks complete (1 open).

---

## Tasks

- [x] 1. Prisma Schema — tambah model `CustomerGroup` dan kolom `customerGroupId` di model `Customer`
  - [x] 1.1 Tambah model `CustomerGroup` ke `prisma/schema.prisma` dengan kolom: `id` (String @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid), `tenantId` (String @db.Uuid), `code` (String @db.VarChar(20)), `name` (String @db.VarChar(100)), `discount` (Decimal @default(0) @db.Decimal(5,2)), `priceLevel` (Int), `createdAt` (DateTime @default(now())), `updatedAt` (DateTime @updatedAt), `deletedAt` (DateTime?); serta relasi `tenant Tenant @relation(...)` dan `customers Customer[]`; unique constraint `@@unique([tenantId, code])` dan composite index `@@index([tenantId, deletedAt])`; gunakan `@@map("customer_groups")`
    - _Requirements: 7.1, 7.2, 7.3, 7.6_

  - [x] 1.2 Perbarui model `Customer` di `prisma/schema.prisma` (jika tabel sudah ada): tambah kolom `customerGroupId String? @db.Uuid` (nullable) dan relasi `customerGroup CustomerGroup? @relation(fields: [customerGroupId], references: [id], onDelete: SetNull)`; jika tabel `customers` belum ada, buat file catatan dokumentasi di `prisma/migrations/notes/customer-group-fk.md` yang mendokumentasikan kolom ini harus ditambahkan nanti
    - _Requirements: 7.4, 7.5_

  - [x] 1.3 Tambah relasi `customerGroups CustomerGroup[]` ke model `Tenant` di `prisma/schema.prisma`
    - _Requirements: 7.1_

  - [x] 1.4 Jalankan `npx prisma generate` untuk meregenerasi Prisma Client setelah perubahan schema
    - Verifikasi tidak ada TypeScript error pada Prisma Client yang di-generate

- [x] 2. Prisma Migration — buat tabel `customer_groups` dan kolom `customerGroupId`
  - [x] 2.1 Buat migration file `prisma/migrations/<timestamp>_add_customer_groups_table/migration.sql` untuk membuat tabel `customer_groups` dengan: kolom id (UUID PK), tenant_id (UUID NOT NULL FK → tenants ON DELETE CASCADE), code (VARCHAR(20) NOT NULL), name (VARCHAR(100) NOT NULL), discount (DECIMAL(5,2) NOT NULL DEFAULT 0), price_level (INTEGER NOT NULL), created_at (TIMESTAMPTZ NOT NULL DEFAULT NOW()), updated_at (TIMESTAMPTZ NOT NULL DEFAULT NOW()), deleted_at (TIMESTAMPTZ NULL); tambahkan CONSTRAINT uq_customer_groups_tenant_code UNIQUE (tenant_id, code); tambahkan CHECK constraint discount >= 0 AND discount <= 100; tambahkan CHECK constraint price_level >= 1 AND price_level <= 999; buat composite index idx_customer_groups_tenant_deleted ON customer_groups(tenant_id, deleted_at)
    - _Requirements: 7.1, 7.2, 7.3, 7.7, 7.8_

  - [x] 2.2 Tambahkan SQL ke migration file yang sama untuk menambahkan kolom `customer_group_id UUID REFERENCES customer_groups(id) ON DELETE SET NULL` ke tabel `customers` HANYA jika tabel `customers` sudah ada (gunakan conditional SQL `DO $$ ... IF EXISTS ... THEN ... END IF; END $$;`); jika tabel belum ada, buat file notes dokumentasi sebagai reminder
    - _Requirements: 7.4, 7.5_

- [x] 3. WatermelonDB — schema version bump dan model `CustomerGroup`
  - [x] 3.1 Perbarui `src/core/db/schema.ts`: naikkan `version` (increment dari versi saat ini), tambah `tableSchema` untuk tabel `customer_groups` dengan kolom: `tenant_id` (string), `code` (string), `name` (string), `discount` (number), `price_level` (number), `created_at` (number), `updated_at` (number), `deleted_at` (number, isOptional: true)
    - _Requirements: 8.1_

  - [x] 3.2 Buat `src/core/db/models/CustomerGroup.ts`: class `CustomerGroup extends Model` dengan `static table = 'customer_groups'` dan dekorator `@field` untuk: tenantId, code, name, discount, priceLevel; dekorator `@date` untuk: createdAt, updatedAt, deletedAt
    - Export semua field sebagai public properties dengan tipe yang sesuai
    - _Requirements: 8.1_

  - [x] 3.3 Perbarui `src/core/db/models/index.ts`: import dan export class `CustomerGroup`, tambah `CustomerGroup` ke array `modelClasses`
    - _Requirements: 8.1_

- [x] 4. Customer Groups API Routes — CRUD backend
  - [x] 4.1 Buat `src/app/api/customer-groups/route.ts` dengan handler `GET` (list semua customer groups aktif) dan `POST` (buat customer group baru)
    - `GET`: baca `tenantId` dari JWT header (gunakan helper `decodeSessionToken` atau ekstrak dari header `x-tenant-id` yang sudah ter-validasi); query `prisma.customerGroup.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ priceLevel: 'asc' }, { code: 'asc' }] })` (sort berdasarkan priceLevel lalu code sebagai tiebreaker); response `{ data: [...] }`
    - `POST`: validasi body `{ code, name, discount, priceLevel }`; pastikan `code` non-empty, 1-20 karakter, alfanumerik + underscore saja (regex `/^[A-Z0-9_]{1,20}$/`), uppercase; `name` 1-100 karakter; `discount` adalah number 0.00–100.00 dengan max 2 desimal; `priceLevel` adalah integer 1–999; buat record baru dengan `tenantId` dari JWT; return 201 dengan data created atau 409 jika kode duplikat (Prisma error P2002)
    - Semua handler harus return 401 jika JWT tidak valid atau tidak ada `tenantId`
    - _Requirements: 10.1, 10.2, 10.5_

  - [x] 4.2 Buat `src/app/api/customer-groups/[id]/route.ts` dengan handler `PATCH` dan `DELETE`
    - `PATCH`: validasi body `{ name?, discount?, priceLevel? }` (code TIDAK dapat diubah setelah dibuat sesuai Requirement 10.3); pastikan record dengan `id` tersebut dimiliki oleh `tenantId` dari JWT sebelum update; return 404 jika tidak ditemukan; return 409 jika ada konflik nama (jika sistem enforce nama unique per tenant, tapi requirement tidak menyebutkan ini — skip nama uniqueness check); return 400 jika nilai discount atau priceLevel di luar rentang valid
    - `DELETE`: verifikasi kepemilikan tenant; cek jumlah `customers` aktif yang merujuk group ini (`prisma.customer.count({ where: { customerGroupId: id, deletedAt: null } })`); tolak dengan 400 dan pesan `{ error: 'Grup masih digunakan oleh N pelanggan aktif' }` jika ada; lakukan soft delete `{ deletedAt: new Date() }` jika aman; return 204 on success
    - _Requirements: 5.3, 5.4, 10.3, 10.4, 10.5, 10.6_

- [x] 5. Sync Integration — tambah tabel `customer_groups` ke pull/push
  - [x] 5.1 Perbarui handler `GET` di `src/app/api/sync/route.ts`: tambah query `prisma.customerGroup.findMany` untuk groups yang berubah sejak `lastPulledAt` (filter: `tenantId` dari JWT dan `updatedAt > lastPulledAt` atau `deletedAt > lastPulledAt`); buat `mapCustomerGroup` function yang convert Prisma record ke WDB format (camelCase → snake_case, timestamps ke Unix ms); sertakan `customer_groups: { created, updated, deleted }` di dalam response `changes`
    - Ikuti pola existing sync tables (products, units, brands)
    - _Requirements: 8.2, 8.3_

  - [x] 5.2 Perbarui handler `POST` di `src/app/api/sync/route.ts`: tambah interface `WDBCustomerGroupRecord` untuk type checking; proses `body.changes.customer_groups.created` (upsert idempotent via id dengan `tenantId` dari JWT), `body.changes.customer_groups.updated` (update code/name/discount/priceLevel jika tenantId cocok), `body.changes.customer_groups.deleted` (soft delete jika tidak ada customers aktif yang merujuk; skip jika ada referensi aktif dan log warning)
    - Push customer group changes diproses di luar transaksi utama
    - _Requirements: 8.4, 8.5_

- [x] 6. useCustomerGroups Hook dan Zod Schemas
  - [x] 6.1 Buat `src/features/customer-groups/hooks/useCustomerGroups.ts`: hook yang subscribe ke WatermelonDB collection `customer_groups` dengan filter `Q.where('deleted_at', Q.eq(null))` dan sort `Q.sortBy('price_level', Q.asc), Q.sortBy('code', Q.asc)` (double sort: price level primary, code tiebreaker); return `{ groups: CustomerGroup[], isLoading: boolean }`
    - Gunakan `useDatabase` dari `@/core/db/hooks` sesuai pola `useBrands` dan `useUnits`
    - _Requirements: 2.3, 2.5_

  - [x] 6.2 Buat `src/features/customer-groups/schemas.ts`: dua Zod schemas — `newCustomerGroupSchema` dengan fields: `code` (string min 1 max 20, regex `/^[A-Z0-9_]+$/` dengan pesan error "Kode hanya boleh huruf besar, angka, dan underscore"), `name` (string min 1 max 100), `discount` (number min 0 max 100 dengan refine untuk check max 2 desimal), `priceLevel` (number int min 1 max 999); dan `editCustomerGroupSchema` tanpa field `code` (karena immutable) dengan field `name`, `discount`, `priceLevel` yang sama
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 4.4, 4.5_

  - [x] 6.3 Buat `src/features/customer-groups/index.ts`: re-export `useCustomerGroups` dan schemas sebagai barrel export
    - _Requirements: 8.1_

- [x] 7. GrupPelangganPage UI — halaman CRUD dengan inline editing
  - [x] 7.1 Buat `src/app/(dashboard)/grup-pelanggan/page.tsx`: client component dengan state machine `InlineRowState` (editingId, isAddingNew, draftCode, draftName, draftDiscount, draftPriceLevel, codeError, nameError, discountError, priceLevelError); gunakan `useCustomerGroups()` hook; render tabel desktop (empat kolom: Kode, Grup, Potongan dengan format "X.XX%", Level Harga) dan card list mobile; tombol "Tambah Grup" di atas tabel di sisi kanan header area
    - Panggil `apiFetch` dari `@/core/auth/client` untuk CRUD ke `/api/customer-groups` dan `/api/customer-groups/[id]`
    - Gunakan `toast` dari `sonner` untuk notifikasi sukses/error
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2_

  - [x] 7.2 Implementasikan `InlineReadRow`, `InlineEditRow`, dan `InlineNewRow` sebagai sub-komponen di `grup-pelanggan/page.tsx`: read row menampilkan empat kolom data plus tombol Edit dan Hapus di kolom Actions; edit/new row menampilkan empat input fields (code uppercase auto-convert, name, discount number dengan placeholder "0.00", priceLevel integer) beserta validasi error inline di bawah masing-masing field; tombol Simpan dan Batal
    - Tombol "Tambah Grup" dinonaktifkan saat `isAddingNew === true` atau `editingId !== null`
    - Tombol Edit/Hapus pada semua baris lain dinonaktifkan (opacity 50%, cursor not-allowed) saat salah satu baris dalam mode edit
    - Focus otomatis ke field "Kode" saat baris baru ditambahkan (Requirement 3.3)
    - Kolom "Kode" readonly (disabled input) saat mode edit, karena code immutable
    - _Requirements: 3.1, 3.2, 3.3, 3.12, 4.1, 4.2, 4.9_

  - [x] 7.3 Implementasikan validasi inline untuk semua field: kosong → error message sesuai field (Requirements 3.5, 3.6, 3.7, 3.8); melebihi batas karakter atau format tidak valid → error message yang jelas; multiple errors dapat muncul bersamaan (Requirement 3.9); response 409 dari API (kode duplikat) → tampilkan "Kode sudah digunakan" di bawah field code tanpa menutup baris (Requirement 3.13); hapus error saat user mengetik (Requirement 6.5); focus ke field pertama yang error jika ada multiple errors
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.13, 4.4, 4.5, 4.6, 6.4, 6.5_

  - [x] 7.4 Implementasikan handler CRUD: `handleSaveNew` validasi dengan Zod schema → POST `/api/customer-groups` → tulis ke WatermelonDB lokal via `db.write` → reset state ke IDLE → toast success; `handleSaveEdit` validasi → PATCH `/api/customer-groups/[id]` → update WatermelonDB via `group.update()` → reset state → toast success; kedua handler handle error 409 dan error jaringan dengan toast
    - _Requirements: 3.10, 4.6, 4.7_

  - [x] 7.5 Implementasikan delete confirmation dialog menggunakan `AlertDialog` dari `@/shared/components/ui/alert-dialog`: tampilkan nama dan kode grup; tombol Konfirmasi dinonaktifkan dan menampilkan loading spinner selama proses DELETE; konfirmasi → DELETE `/api/customer-groups/[id]` → soft delete di WatermelonDB lokal via `group.markAsDeleted()` → tutup dialog → toast success; response 400 dari API (grup masih digunakan pelanggan) → tutup dialog dan toast error dengan pesan dari server; batal → tutup dialog tanpa perubahan
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

  - [x] 7.6 Implementasikan empty state: ketika `groups.length === 0` dan `!isLoading`, tampilkan flex column centered dengan pesan "Belum ada grup pelanggan. Tambahkan grup pertama." dan tombol "Tambah Grup" yang identik dengan tombol di atas tabel
    - _Requirements: 2.4_

  - [x] 7.7 Implementasikan layout mobile responsif menggunakan card list (`<ul>` dengan border-top dan divide-y) untuk viewport < sm breakpoint: setiap card menampilkan empat field data (Kode uppercase bold, Nama grup, Potongan dengan format "X.XX%", Level Harga) dan tombol Edit + Hapus di bawah; mode edit menampilkan form fields vertikal dengan tombol Simpan (flex-1) dan Batal (fixed width); semua interaksi sama dengan desktop
    - Gunakan breakpoint `hidden sm:block` untuk desktop table dan `sm:hidden` untuk mobile cards sesuai pola `merek/page.tsx`
    - _Requirements: 2.1_

- [x] 8. RetailShell Navigation — tambah item Grup Pelanggan di grup Master Data
  - [x] 8.1 Perbarui array `navigationItems` di `src/shared/layouts/RetailShell.tsx`: tambah item `{ label: 'Grup Pelanggan', href: '/grup-pelanggan', icon: <Users className="w-[18px] h-[18px]" />, group: 'Master Data', roles: ['admin'] }` di antara item "Merek" (group: Master Data) dan item "Laporan Laba" (group: Analitik) sehingga posisinya di urutan terakhir dalam grup Master Data
    - Import `Users` dari `lucide-react`
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

  - [x] 8.2 Verifikasi bahwa item navigasi "Grup Pelanggan" mematuhi kondisi role filtering yang sudah ada di `RetailShell.tsx`: hanya tampil untuk role `admin` (filtered out untuk `kasir` dan `owner`); state aktif otomatis ter-apply saat pathname `/grup-pelanggan`; active state menggunakan class bg-[#0f6d5f] dan text-white serta menambahkan atribut `aria-current="page"`
    - _Requirements: 1.3, 1.4, 1.5_

- [x] 9. Checkpoint — verifikasi integrasi end-to-end
  - Pastikan semua unit test yang ada tetap passing setelah perubahan schema
  - Verifikasi WatermelonDB schema version bump tidak menyebabkan runtime error
  - Verifikasi sync pull/push endpoint merespons dengan struktur `customer_groups` yang benar
  - Test manual: buat grup pelanggan, edit, hapus (dengan dan tanpa referensi pelanggan)
  - Tanyakan kepada user jika ada hambatan sebelum melanjutkan ke property tests

- [x]* 10. Property-Based Tests menggunakan fast-check
  - [x]* 10.1 Buat `src/features/customer-groups/__tests__/property.test.ts`: tulis property test untuk **Property 3: Table sort order**
    - Generate array customer groups (minLength: 2, maxLength: 50) dengan berbagai kombinasi `priceLevel` dan `code`; jalankan `sortCustomerGroups` function (atau query WDB dengan sort order yang sama); verifikasi bahwa untuk setiap pasangan consecutive items, `priceLevel[i] <= priceLevel[i+1]`, dan jika sama maka `code[i] <= code[i+1]` (lexicographic)
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 3: Table sort order */`
    - Minimum 100 runs via `{ numRuns: 100 }`
    - _Requirements: 2.5_

  - [x]* 10.2 Tambah property test **Property 6: Validation rejects all invalid inputs** ke file yang sama
    - Generate berbagai kombinasi invalid inputs (empty code, lowercase code, code with special chars, discount < 0, discount > 100, discount with 3+ decimals, priceLevel < 1, priceLevel > 999, non-integer priceLevel); verifikasi bahwa `newCustomerGroupSchema.safeParse()` selalu return `success: false` dan `error.issues.length > 0`
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 6: Validation rejects all invalid inputs */`
    - Minimum 100 runs
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 4.4, 4.5_

  - [x]* 10.3 Tambah property test **Property 7: Duplicate code rejection**
    - Generate base code (valid format `[A-Z0-9_]{1,20}`); create first group via API POST; generate case variations (lowercase, uppercase, mixed case); attempt POST with duplicate code; verifikasi selalu return 409 dan pesan error contains "sudah digunakan"
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 7: Duplicate code rejection */`
    - Minimum 100 runs
    - _Requirements: 3.13, 6.1, 6.2, 6.3_

  - [x]* 10.4 Tambah property test **Property 9: Soft delete prerequisite check**
    - Generate customer group dan array customers yang merujuknya (0 to N customers); attempt DELETE via API; verifikasi: jika N > 0 maka return 400 dan `deletedAt` tetap null; jika N === 0 maka return 204 dan `deletedAt` terisi timestamp
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 9: Soft delete prerequisite check */`
    - Minimum 100 runs
    - _Requirements: 5.3, 5.4_

  - [x]* 10.5 Tambah property test **Property 10: Discount calculation formula**
    - Generate subtotal (integer 1000–10000000 rupiah) dan discount (double 0.00–100.00 with 2 decimals); hitung expected: `discountedSubtotal = Math.round(subtotal * (1 - discount / 100))` dan `discountAmount = subtotal - discountedSubtotal`; jalankan `calculateDiscount(subtotal, discount)` function (implementasi di POS service atau helper); verifikasi hasil match expected; verifikasi invariants: `discountedSubtotal >= 0`, `discountedSubtotal <= subtotal`, `discountAmount >= 0`, `discountAmount <= subtotal`
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 10: Discount calculation formula */`
    - Minimum 100 runs
    - _Requirements: 9.4, 9.6_

  - [x]* 10.6 Tambah property test **Property 11: Backend range validation**
    - Generate invalid discount values (negative atau > 100) dan invalid priceLevel values (< 1 atau > 999 atau non-integer); POST ke `/api/customer-groups` dengan payload invalid; verifikasi selalu return 400
    - Tag komentar: `/* Feature: master-data-grup-pelanggan, Property 11: Backend range validation */`
    - Minimum 100 runs (50 untuk discount, 50 untuk priceLevel)
    - _Requirements: 7.7, 7.8_

- [ ] 11. Final Checkpoint — pastikan semua tests passing
  - Pastikan semua property tests passing dengan minimum 100 iterasi
  - Verifikasi tidak ada regresi pada halaman master data lain (Produk, Satuan, Jenis, Merek)
  - Verifikasi sync pull/push bekerja offline dan online
  - Test manual end-to-end: register tenant baru → lihat apakah sidebar muncul → buat grup → edit → hapus
  - Tanyakan kepada user jika ada pertanyaan sebelum selesai

## Notes

- Task bertanda `*` adalah opsional (property tests) dan dapat dilewati untuk MVP yang lebih cepat
- Urutan task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 adalah wajib karena setiap layer bergantung pada layer sebelumnya
- WatermelonDB schema version bump akan memicu reset database lokal di development (data akan di-pull ulang dari server) — ini behavior normal sesuai desain offline-first
- Kolom `code` pada `CustomerGroup` adalah immutable setelah record dibuat (tidak bisa diubah via PATCH endpoint) untuk menjaga konsistensi referensi dan mencegah konflik sync
- Field `discount` disimpan sebagai Decimal(5,2) di PostgreSQL (range 0.00–100.00) dan number di WatermelonDB; representasi persentase (contoh: 2.50 untuk 2.5%)
- Field `priceLevel` adalah integer 1–999 yang mempersiapkan sistem untuk tiered pricing di masa depan; belum digunakan dalam logika transaksi pada fase ini
- POS integration (Requirement 9) belum diimplementasikan dalam task list ini karena bergantung pada fitur Customer yang belum ada; akan dikerjakan sebagai feature terpisah
- Soft delete wajib digunakan untuk menjaga integritas data historis dan mendukung sync bidirectional WatermelonDB

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2", "3.1"] },
    { "id": 4, "tasks": ["3.2", "4.1"] },
    { "id": 5, "tasks": ["3.3", "4.2"] },
    { "id": 6, "tasks": ["5.1", "5.2", "6.1", "6.2"] },
    { "id": 7, "tasks": ["6.3"] },
    { "id": 8, "tasks": ["7.1"] },
    { "id": 9, "tasks": ["7.2", "7.3", "7.4", "7.5", "7.6", "7.7"] },
    { "id": 10, "tasks": ["8.1"] },
    { "id": 11, "tasks": ["8.2"] },
    { "id": 12, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5", "10.6"] }
  ]
}
```
