# Master Pelanggan (Customer Master Data) Implementation Plan

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> **For agentic workers:** This plan was migrated from a Kiro spec as a historical record. Completed tasks are kept for traceability; to finish any open task, use superpowers:executing-plans (native) or superpowers:subagent-driven-development. Track progress with `- [ ]`.

**Goal:** Implementasi fitur master data pelanggan end-to-end: Prisma schema + migrasi backfill/karantina, WatermelonDB v5 (schema + model + sync pull), pure function handlers + Zod schemas, API CRUD + next-code, UI `/pelanggan` (form dialog, tabel, delete dialog, wilayah searchable), navigasi RetailShell, dan verifikasi akhir. Semua file implementasi diberi tag `/** Feature: master-pelanggan */`. PBT menggunakan fast-check (devDependency baru), dijalankan via `vitest --run`.

**Architecture:** Struktur file mengikuti feature-driven directory existing: see the spec's Architecture section.

**Tech Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, jose JWT

**Spec:** [2026-12-04-master-pelanggan-design.md](../specs/2026-12-04-master-pelanggan-design.md)

**Status:** Migrated from Kiro on 2026-12-12 — 35 of 48 tasks complete (13 open).

---

## Tasks

- [x] 1. Prisma schema, enum, dan migrasi backfill/karantina
  - [x] 1.1 Lengkapi model `Customer` di `prisma/schema.prisma`
    - Field: `id` UUID `gen_random_uuid()`, `tenantId` (Cascade), `code` VarChar(20), `name` VarChar(255), `address` Text nullable, `phone` VarChar(13), `email` VarChar(255) nullable, wilayah ids (VarChar 2/4/6/10 nullable), `customerGroupId` UUID NOT NULL, `discountType` NOT NULL, timestamps, `deletedAt`
    - Tambah enum `DiscountType` (`PER_ITEM` | `PER_FAKTUR`)
    - Constraint `@@unique([tenantId, code])`, `@@index([tenantId, deletedAt])`, `onDelete: Restrict` ke CustomerGroup
    - Tambah relasi balik `customers Customer[]` pada `CustomerGroup`
    - Tag `/** Feature: master-pelanggan, Task 1.1 */`
    - _Requirements: 1.1, 1.2, 1.5_
  - [x] 1.2 Tulis migrasi backfill + karantina
    - Buat migration folder + `migration.sql`: backfill `tenant_id` dari grup, quarantine row dengan grup invalid, assign kode `PL` unik per-tenant (lanjut dari max existing), placeholder name/phone/discountType, lalu NOT NULL + unique/index + FK Restrict
    - Verifikasi: `prisma migrate dev` sukses; row count before = retained + quarantined
    - _Requirements: 1.3, 1.4_
  - [x] 1.3 Tulis integration test constraint Prisma (example)
    - Test: insert duplicate `[tenantId, code]` gagal; delete grup yang direferensikan pelanggan gagal (Restrict)
    - _Requirements: 1.2, 1.5_

- [x] 2. WatermelonDB schema v5, migration, dan model Customer
  - [x] 2.1 Bump schema ke version 5 + tabel `customers`
    - `src/core/db/schema.ts`: `version: 5`, tabel `customers` dengan kolom snake_case sesuai design (tenant_id, code, name, address, phone, email, provinsi_id, kabupaten_id, kecamatan_id, kelurahan_id, customer_group_id, discount_type, created_at, updated_at, deleted_at)
    - `src/core/db/migrations.ts`: `toVersion(5)` — `addTable('customers')` + `addColumn` tiap kolom, ikuti pola existing
    - _Requirements: 10.4a, 10.4b (persiapan)_
  - [x] 2.2 Model `Customer` WatermelonDB + register
    - `src/core/db/models/Customer.ts` meniru pola `CustomerGroup.ts` (`@field`, `@date` decorator)
    - Register di `src/core/db/models/index.ts` `modelClasses`
    - Tag `/** Feature: master-pelanggan, Task 2.2 */`
    - _Requirements: 10.4c_
  - [ ]* 2.3 Unit test schema v5
    - Test adapter migrasi dari v4 → v5 tanpa kehilangan tabel lama, tabel customers ada
    - _Requirements: 10.4c_

- [x] 3. Pure functions handlers + Property 1
  - [x] 3.1 Implement `src/features/customers/handlers.ts` (pure functions)
    - `generateNextCode(existingCodes: string[])`, `parseCodeSuffix`, `filterActive`, `buildCustomerWhere` sesuai pseudocode design
    - Tambah `fast-check` devDependency
    - Tag `/** Feature: master-pelanggan, Task 3.1 */`
    - _Requirements: 2.3, 2.5, 8.8_
  - [ ]* 3.2 Property test generateNextCode (fast-check)
    - **Property 1: generateNextCode valid, unik, monotonik, overflow-safe**
    - **Validates: Requirements 2.3, 2.5, 8.8**
    - Generator: arbitrary set codes `^PL\d{1,9}$`; assert not-in-S, suffix > max, zero-pad ≤9999, 5 digit past 9999, `PL0001` untuk S kosong
    - Run: `vitest --run`
  - [x] 3.3 Unit test edge overflow
    - `["PL9999"]` → `PL10000`; suffix `PL0001` vs `PL2` (numeric max, bukan lexicographic)
    - _Requirements: 2.5_

- [x] 4. Zod schema customer + Properties 2-3
  - [x] 4.1 Implement `src/features/customers/schemas.ts`
    - `customerSchema` (server+client): nama regex/255, phone `^(08\d{8,11}|\+62\d{8,11})$`, email opsional, alamat ≤500, wilayah nullable, `customerGroupId` uuid, `discountType` enum, `.superRefine(wilayahPrefixRule)`
    - `src/features/customers/types.ts`: shared types (`CustomerRow`, `CustomerInput`, `SortField`)
    - Tag `/** Feature: master-pelanggan, Task 4.1 */`
    - _Requirements: 3.2–3.14, 5.4, 5.5_
  - [ ]* 4.2 Property test form round-trip
    - **Property 2: Form schema round-trip preserves data**
    - **Validates: Requirements 3.13, 3.8**
    - Generator: valid form inputs; assert `parse(serialize(parse(v)))` = `parse(v)`, phone leading-zero/+62 preserved
  - [ ]* 4.3 Property test schema iff valid/invalid
    - **Property 3: Schema menerima semua valid, menolak semua invalid**
    - **Validates: Requirements 3.2–3.14, 4.9, 5.4, 5.5**
    - Generator: valid + mutated-invalid inputs; assert success iff all rules hold; rejection names failing field
  - [x] 4.4 Unit test contoh invalid
    - Nama 256 char, phone 9/14 digit, prefix salah, email invalid, alamat 501 char, wilayah bawah-tanpa-atas
    - _Requirements: 3.2, 3.4, 3.5, 3.7, 3.9, 3.11, 4.9_

- [x] 5. API CRUD + next-code
  - [x] 5.1 Implement `src/app/api/customers/route.ts` (GET list + POST)
    - GET: pagination (10/25/50 default 25), `q` search OR containsInsensitive code/name/phone/email, sort code|name, order asc|desc; `x-tenant-id` + `deletedAt: null`
    - POST: Zod validasi, abaikan `tenantId`/`code` body, validasi `customerGroupId` (findFirst tenant+aktif), atomic; P2002 setelah 3 retry → 409
    - Ikuti pola `src/app/api/customer-groups/route.ts`
    - Tag `/** Feature: master-pelanggan, Task 5.1 */`
    - _Requirements: 6.1, 6.2, 6.3, 7.1, 7.2, 7.3, 7.5, 7.6, 7.7_
  - [x] 5.2 Implement `src/app/api/customers/[id]/route.ts` (GET/PATCH/DELETE)
    - where `{id, tenantId, deletedAt: null}`; PATCH strip `code`; DELETE `softDeleteCustomer` via `updateMany` (idempotent, 404 bila sudah soft-deleted); 404 tenant lain
    - _Requirements: 7.4, 7.6, 8.1, 8.2, 8.7_
  - [x] 5.3 Implement `src/app/api/customers/next-code/route.ts`
    - GET 200 `{ code }` dari max suffix ALL rows (incl. soft-deleted) + 1
    - _Requirements: 2.1, 2.2, 8.8_
  - [x] 5.4 Implement DB-backed handlers (`createCustomer` atomic retry, `updateCustomer`, `softDeleteCustomer`, `getNextCodePreview`)
    - `$transaction` + retry P2002 max 3 di `handlers.ts`
    - _Requirements: 2.4, 7.7, 8.7_
  - [ ]* 5.5 Integration test API
    - Happy path create/list/search/sort/pagination; 400 invalid `discountType` (nilai ditolak disebut); 400 invalid grup; 409 code race (mock); 404 cross-tenant; 401 tanpa `x-tenant-id`; PATCH ignore `code`
    - _Requirements: 7.1–7.7, 6.4_

- [x] 6. Sync pull customers + Properties 6-7
  - [x] 6.1 Tambah blok customers di `/api/sync` GET
    - `findMany` where tenantId + OR timestamps > lastPulledAt; partisi created/updated/deleted; `mapCustomer` snake_case + ms timestamps
    - JWT invalid → 401 sebelum query (pola existing)
    - Tag `/** Feature: master-pelanggan, Task 6.1 */`
    - _Requirements: 10.1, 10.2, 10.5_
  - [ ]* 6.2 Property test sync mapper round-trip
    - **Property 6: Sync mapper round-trip**
    - **Validates: Requirements 10.1, 10.2**
    - Generator: arbitrary Prisma Customer records; assert map-back equals original
  - [ ]* 6.3 Property test pull partisi
    - **Property 7: Sync pull partisi disjoint & lengkap**
    - **Validates: Requirements 10.1**
    - Generator: records + lastPulledAt; assert disjoint, complete, no stale

- [x] 7. WilayahCascadeSearchable combobox + Property 4
  - [x] 7.1 Implement wrapper searchable
    - `src/features/customers/components/WilayahCascadeSearchable.tsx`: `WilayahCascade` + shadcn `Command`/`Popover`, filter 1 karakter case-insensitive, indikasi "tidak ada hasil", controlled `WilayahValue`, RHF `Controller` compatible, edit-hydration fetch label per level, fallback read-only + peringatan
    - Tag `/** Feature: master-pelanggan, Task 7.1 */`
    - _Requirements: 4.1–4.11_
  - [ ]* 7.2 Property test cascade reset
    - **Property 4: Wilayah cascade reset**
    - **Validates: Requirements 4.2, 4.3, 4.6, 4.7, 4.9**
    - Pure reducer level state; assert upper change clears lower, prefix rule invariant

- [x] 8. Hook useCustomers + CustomerTable + Property 5
  - [x] 8.1 Implement `src/features/customers/hooks/useCustomers.ts`
    - Debounce q 300ms, `apiFetch('/api/customers?...')`, return data/total/totalPages/isLoading/isError
    - _Requirements: 6.2, 6.3_
  - [x] 8.2 Implement `CustomerTable.tsx`
    - Kolom Kode, Nama, No. HP, Email, Wilayah (label gabungan / "-"), Grup (nama / "-"), Tipe Potongan ("Per Item"/"Per Faktur"), aksi Ubah/Hapus; sorting Kode/Nama; pagination 10/25/50; empty state + reset; mobile card variant (pola grup-pelanggan)
    - _Requirements: 5.9, 6.1, 6.2, 6.3, 6.6_
  - [ ]* 8.3 Property test search filter
    - **Property 5: Search filter subset & case-insensitive**
    - **Validates: Requirements 6.2, 6.6**
    - Generator: lists + queries; assert exact match set, subset, empty q = L

- [x] 9. CustomerFormDialog (tambah & edit)
  - [x] 9.1 Implement `CustomerFormDialog.tsx`
    - RHF + Zod; Kode readonly (next-code preview / nilai record); Nama; Alamat textarea; phone `react-number-format` PatternFormat; Email; `WilayahCascadeSearchable`; Grup Pelanggan via `useCustomerGroups()` (WDB observe, empty-state link `/grup-pelanggan`); Tipe Potongan Select ("Pot. Grup Per Item"/"Pot. Grup Per Faktur") dengan error wajib
    - Submit POST/PATCH via `apiFetch`; sukses → refresh list + `syncDatabase(db)`; 404 saat edit → error "record tidak lagi tersedia", tolak simpan
    - Tag `/** Feature: master-pelanggan, Task 9.1 */`
    - _Requirements: 2.1, 3.1–3.14, 4.1–4.11, 5.1–5.5, 6.7_
  - [ ]* 9.2 Unit test form validation flow
    - RHF render + submit invalid; assert pesan field, form values preserved
    - _Requirements: 3.14, 5.4, 5.5_

- [x] 10. CustomerDeleteDialog + soft delete idempotence
  - [x] 10.1 Implement `CustomerDeleteDialog.tsx`
    - AlertDialog konfirmasi berisi nama pelanggan; konfirmasi → `DELETE /api/customers/:id`; optimistic remove ≤1s + toast; cancel = tanpa request
    - _Requirements: 8.5, 8.6_
  - [ ]* 10.2 Property test soft delete idempotent
    - **Property 8: Soft delete idempotent (f(f(x)) = f(x))**
    - **Validates: Requirements 8.7**
    - Mock/in-memory repository; assert second call mutates nothing

- [x] 11. Halaman /pelanggan + navigasi RetailShell
  - [x] 11.1 Implement `src/app/(dashboard)/pelanggan/page.tsx`
    - `useDatabase`, role guard admin (403/redirect non-admin), header + tombol "Tambah Pelanggan" + tabel + total baris; layout konsisten `/merek`
    - _Requirements: 6.1, 9.3, 9.4_
  - [x] 11.2 Tambah entry nav RetailShell
    - `src/shared/layouts/RetailShell.tsx` navigationItems: `{ label: 'Pelanggan', href: '/pelanggan', icon: <BookUser />, group: 'Master Data', roles: ['admin'] }` setelah Grup Pelanggan
    - _Requirements: 9.1, 9.2_
  - [ ]* 11.3 Unit test role guard
    - Non-admin render → tidak menampilkan data; admin → render tabel
    - _Requirements: 9.4_

- [x] 12. Migrasi backfill integration test + smoke
  - [x] 12.1 Integration test backfill (Property 9)
    - **Property 9: Migrasi backfill mempertahankan data**
    - **Validates: Requirements 1.3, 1.4**
    - Seed dataset pra-migrasi (grup valid, grup invalid, tenant null); jalankan migrasi; assert retained + quarantined = total, tenantId non-null, kode PL unik, placeholder terisi, quarantine intact
  - [x] 12.2 Smoke test alur penuh
    - Create → list → search → update → next-code lanjut → soft delete → 404 by id → pull sync berisi deleted id
    - _Requirements: 2.8, 6.2, 8.2, 8.3, 10.1_

- [ ] 13. Verifikasi akhir: build, lint, semua test
  - Ensure all tests pass (`vitest --run`), `rtk npm run build` sukses, lint bersih; ask the user if questions arise.

## Notes

- Tasks `*` = optional test sub-tasks (dapat dilewati untuk MVP lebih cepat); Property 9 (12.1) wajib karena migrasi berisiko.
- Setiap file implementasi diberi tag `/** Feature: master-pelanggan */` untuk traceability.
- PBT: fast-check ≥100 iterasi per property, runner `vitest --run` (bukan watch). Test files di `__tests__/` per feature.
- Semua endpoint mengekstrak tenantId dari JWT/header server-side, tidak pernah dari body.
- No direct fetch di POS; customer didistribusikan via sync pull saja (push out-of-scope).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "3.1", "4.1"] },
    { "id": 2, "tasks": ["1.3", "2.3", "3.2", "3.3", "4.2", "4.3", "4.4", "5.4"] },
    { "id": 3, "tasks": ["5.1", "5.2", "5.3", "6.1"] },
    { "id": 4, "tasks": ["5.5", "6.2", "6.3", "7.1", "8.1"] },
    { "id": 5, "tasks": ["7.2", "8.2", "8.3", "9.1"] },
    { "id": 6, "tasks": ["9.2", "10.1", "11.1"] },
    { "id": 7, "tasks": ["10.2", "11.2", "11.3"] },
    { "id": 8, "tasks": ["12.1"] },
    { "id": 9, "tasks": ["12.2"] }
  ]
}
```
