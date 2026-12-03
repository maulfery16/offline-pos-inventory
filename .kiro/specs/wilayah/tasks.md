# Implementation Plan: Fitur Wilayah

## Overview

Implementasi data referensi wilayah administratif Indonesia (Provinsi → Kabupaten → Kecamatan → Kelurahan) berbasis kode BPS. Dibagi menjadi empat lapisan: Prisma models, seed script dengan batch insert CSV, empat API endpoint read-only, dan komponen `WilayahCascade` dengan empat Shadcn UI combobox bertingkat.

Design tidak menyertakan Correctness Properties — semua acceptance criteria berbentuk schema definitions, integration behavior, dan UI example tests. Oleh karena itu, tasks hanya menggunakan unit tests dan integration tests (tidak ada property-based tests).

## Tasks

- [x] 1. Tambah dependency `csv-parse` dan setup struktur direktori
  - [x] 1.1 Install `csv-parse` sebagai production dependency
    - Jalankan `npm install csv-parse` di root project
    - Verifikasi `csv-parse` muncul di `dependencies` di `package.json`
    - _Requirements: 2.1_

  - [x] 1.2 Buat direktori `prisma/wilayah/` dan placeholder CSV
    - Buat direktori `prisma/wilayah/`
    - Tambahkan `provinces.csv`, `regencies.csv`, `districts.csv`, `villages.csv` — file harus ada di path ini sebelum seed dijalankan
    - Format header CSV: `provinces.csv` → `id,name`; `regencies.csv` → `id,province_id,name`; `districts.csv` → `id,regency_id,name`; `villages.csv` → `id,district_id,name`
    - _Requirements: 2.1, 2.5_

- [x] 2. Tambah Prisma models untuk empat level wilayah
  - [x] 2.1 Tambahkan empat model ke `prisma/schema.prisma`
    - Tambahkan model `Provinsi`, `Kabupaten`, `Kecamatan`, `Kelurahan` sesuai spesifikasi design
    - Gunakan `@id`, `@db.VarChar(N)`, relasi dengan `onDelete: Restrict`, `@@index`, dan `@@map`
    - Letakkan di antara section AUTH dan MASTER DATA (setelah section 2, sebelum section 3)
    - Tidak ada field `createdAt`, `updatedAt`, `deletedAt`, `tenantId`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

  - [x] 2.2 Jalankan Prisma migration
    - Jalankan `npx prisma migrate dev --name add_wilayah_tables`
    - Verifikasi file migration SQL ter-generate di `prisma/migrations/`
    - Verifikasi tabel `provinsis`, `kabupatens`, `kecamatans`, `kelurahans` terbentuk dengan FK dan index yang benar
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

- [x] 3. Implementasi seed script `seedWilayah()`
  - [x] 3.1 Tambahkan fungsi `parseCsv<T>()` dan tipe CSV row ke `prisma/seed.ts`
    - Import `parse` dari `csv-parse/sync` dan `readFileSync` dari `fs`
    - Implementasikan `parseCsv<T>(filename: string): T[]` yang membaca dari `prisma/wilayah/{filename}`
    - Lempar error dengan absolute path jika file tidak ditemukan (Requirement 2.7)
    - Definisikan interface: `ProvinceRow`, `RegencyRow`, `DistrictRow`, `VillageRow` sesuai kolom CSV
    - _Requirements: 2.1, 2.5, 2.7_

  - [x] 3.2 Implementasikan `seedWilayah(prisma: PrismaClient): Promise<void>` di `prisma/seed.ts`
    - Idempotency guard: cek apakah `provinsis` sudah ada data → skip semua jika sudah ada
    - Insert provinces: `createMany({ skipDuplicates: true })`
    - Parent empty guard sebelum setiap level child: lempar error jika parent table kosong (Requirement 2.8)
    - Insert regencies dan districts: `createMany({ skipDuplicates: true })`
    - Insert villages dalam batch 500 record per operasi (Requirement 2.3)
    - Log progress tiap kelipatan 5.000 record villages dikirim dengan format yang menyertakan jumlah dan total (Requirement 2.4)
    - Petakan kolom CSV ke field Prisma: `province_id` → `provinsiId`, `regency_id` → `kabupatenId`, `district_id` → `kecamatanId` (Requirement 2.5)
    - Cetak summary jumlah record per level setelah selesai (Requirement 2.6)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

  - [x] 3.3 Panggil `seedWilayah()` dari fungsi `main()` di `prisma/seed.ts`
    - Tambahkan `await seedWilayah(prisma)` di dalam `main()`, sebelum seeding tenant data atau di awal, dengan console log section header
    - _Requirements: 2.1_

  - [ ]* 3.4 Tulis unit tests untuk seed script di `prisma/__tests__/seedWilayah.test.ts`
    - Test `parseCsv` dengan file valid: returns array dengan kolom yang benar
    - Test `parseCsv` dengan file tidak ada: throws error dengan absolute path
    - Test idempotency guard: jika provinces sudah ada, tidak ada insert yang dipanggil
    - Test parent empty guard untuk kabupaten, kecamatan, kelurahan: throw jika parent kosong
    - Test batch size villages: `createMany` dipanggil dengan maksimal 500 record per call
    - Test progress log: `console.log` dipanggil tiap 5.000 record
    - Test column mapping: `province_id` → `provinsiId`, dst.
    - Test summary output: `console.log` mencetak jumlah per level setelah selesai
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

- [x] 4. Checkpoint — Verifikasi schema dan seed
  - Pastikan `prisma generate` berjalan tanpa error
  - Pastikan TypeScript types untuk model `Provinsi`, `Kabupaten`, `Kecamatan`, `Kelurahan` tersedia dari `@prisma/client`
  - Tanyakan kepada user jika ada pertanyaan sebelum melanjutkan ke API layer

- [x] 5. Buat types dan handler layer untuk Wilayah API
  - [x] 5.1 Buat `src/features/wilayah/types.ts`
    - Definisikan `ProvinsiItem`, `KabupatenItem`, `KecamatanItem`, `KelurahanItem`
    - Definisikan `WilayahResponse<T> = { data: T[] } | { error: string }`
    - Definisikan `WilayahValue` dan `WilayahCascadeProps` untuk komponen UI
    - _Requirements: 3.3, 4.5, 5.5, 6.5, 7.7, 7.8_

  - [x] 5.2 Implementasikan handler `src/features/wilayah/handlers/provinsi.ts`
    - Export `queryAllProvinsi()`: query semua Provinsi diurutkan `name asc`
    - _Requirements: 3.1, 3.3_

  - [x] 5.3 Implementasikan helper `validateId()` di `src/features/wilayah/handlers/`
    - Fungsi shared untuk validasi path parameter: return `{ valid: false, response }` jika kosong/whitespace
    - Digunakan oleh handler kabupaten, kecamatan, kelurahan
    - _Requirements: 4.2, 5.2, 6.2_

  - [x] 5.4 Implementasikan handler `src/features/wilayah/handlers/kabupaten.ts`
    - Export `queryKabupatenByProvinsi(provinsiId: string)`: cek parent exists → 404 jika tidak ada, query kabupaten diurutkan `name asc`
    - _Requirements: 4.1, 4.3, 4.5_

  - [x] 5.5 Implementasikan handler `src/features/wilayah/handlers/kecamatan.ts`
    - Export `queryKecamatanByKabupaten(kabupatenId: string)`: cek parent exists → 404 jika tidak ada, query kecamatan diurutkan `name asc`
    - _Requirements: 5.1, 5.3, 5.5_

  - [x] 5.6 Implementasikan handler `src/features/wilayah/handlers/kelurahan.ts`
    - Export `queryKelurahanByKecamatan(kecamatanId: string)`: cek parent exists → 404 jika tidak ada, query kelurahan diurutkan `name asc`
    - _Requirements: 6.1, 6.3, 6.5_

- [x] 6. Buat API route files (Next.js App Router)
  - [x] 6.1 Buat `src/app/api/wilayah/provinsi/route.ts`
    - `export const runtime = 'nodejs'`
    - Handler `GET`: panggil `queryAllProvinsi()`, kembalikan `{ data }` dengan header `Cache-Control: public, max-age=86400`
    - `try/catch` → 500 `{ error: "Internal server error" }`, log ke `console.error`
    - Tidak memerlukan autentikasi
    - _Requirements: 3.1, 3.2, 3.4, 3.5, 3.6_

  - [x] 6.2 Buat `src/app/api/wilayah/provinsi/[id]/kabupaten/route.ts`
    - `export const runtime = 'nodejs'`
    - Handler `GET`: validasi `id` via `validateId()` → 400, cek parent → 404, kembalikan data + `Cache-Control` header
    - `try/catch` → 500
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [x] 6.3 Buat `src/app/api/wilayah/kabupaten/[id]/kecamatan/route.ts`
    - `export const runtime = 'nodejs'`
    - Handler `GET`: validasi `id` → 400, cek parent → 404, kembalikan data + `Cache-Control` header
    - `try/catch` → 500
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

  - [x] 6.4 Buat `src/app/api/wilayah/kecamatan/[id]/kelurahan/route.ts`
    - `export const runtime = 'nodejs'`
    - Handler `GET`: validasi `id` → 400, cek parent → 404, kembalikan data + `Cache-Control` header
    - `try/catch` → 500
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [ ]* 6.5 Tulis unit tests untuk API handlers di `src/features/wilayah/__tests__/handlers.test.ts`
    - GET /provinsi: 200 + `{ data: [...] }` diurutkan ascending, header Cache-Control ada
    - GET /provinsi/[id]/kabupaten: happy path 200, ID kosong 400, ID whitespace 400, ID tidak ada 404, DB error 500
    - GET /kabupaten/[id]/kecamatan: happy path 200, validasi 400/404/500
    - GET /kecamatan/[id]/kelurahan: happy path 200, validasi 400/404/500
    - Response array kosong: 200 + `{ data: [] }`
    - _Requirements: 3.1, 3.2, 3.5, 4.1, 4.2, 4.3, 4.7, 5.1, 5.2, 5.3, 5.7, 6.1, 6.2, 6.3, 6.7_

- [x] 7. Checkpoint — Verifikasi API layer
  - Pastikan semua route files compile tanpa TypeScript error
  - Pastikan semua unit tests handler lulus
  - Tanyakan kepada user jika ada pertanyaan sebelum melanjutkan ke komponen UI

- [x] 8. Implementasi komponen `WilayahCascade`
  - [x] 8.1 Buat `src/features/wilayah/components/WilayahCascade.tsx` — struktur dan state
    - Import Shadcn UI `Combobox` (atau `Select`) dari shared components
    - Definisikan state internal: `provinsiOptions`, `kabupatenOptions`, `kecamatanOptions`, `kelurahanOptions` (masing-masing `useState<XxxItem[]>([])`)
    - Definisikan `LoadState = 'idle' | 'loading' | 'error' | 'empty'` dan state per level
    - Definisikan `errors` state: `Partial<Record<keyof WilayahValue, string>>`
    - Render empat combobox secara vertikal dengan label: Provinsi, Kabupaten, Kecamatan, Kelurahan
    - Combobox Kabupaten, Kecamatan, Kelurahan disabled jika parent belum dipilih
    - _Requirements: 7.1, 7.8_

  - [x] 8.2 Implementasikan `useEffect` untuk load provinsi saat mount
    - Fetch `/api/wilayah/provinsi` saat komponen pertama kali di-mount
    - Set `provinsiLoad = 'loading'` selama fetch, `'idle'` jika berhasil, `'error'` jika gagal, `'empty'` jika array kosong
    - Isi `provinsiOptions` dengan data dari response
    - _Requirements: 7.2_

  - [x] 8.3 Implementasikan `handleProvinsiChange()` dengan cascade reset
    - Panggil `onChange({ provinsiId: id, kabupatenId: null, kecamatanId: null, kelurahanId: null })`
    - Reset `kabupatenOptions`, `kecamatanOptions`, `kelurahanOptions` ke `[]`
    - Fetch `/api/wilayah/provinsi/${id}/kabupaten`, update `kabupatenLoad` dan `kabupatenOptions`
    - Set error message ≤ 100 karakter di `errors.kabupatenId` jika fetch gagal
    - _Requirements: 7.3, 7.6, 7.10_

  - [x] 8.4 Implementasikan `handleKabupatenChange()` dan `handleKecamatanChange()`
    - `handleKabupatenChange`: reset kecamatan + kelurahan, fetch `/api/wilayah/kabupaten/${id}/kecamatan`
    - `handleKecamatanChange`: reset kelurahan, fetch `/api/wilayah/kecamatan/${id}/kelurahan`
    - Masing-masing panggil `onChange` dengan nilai yang diperbarui dan child levels di-null
    - _Requirements: 7.4, 7.5, 7.6, 7.7_

  - [x] 8.5 Implementasikan loading state, error state, dan empty state di render
    - Loading: combobox disabled + indikator loading (spinner atau teks) saat `loadState === 'loading'`
    - Error: pesan error ≤ 100 karakter di bawah combobox saat `loadState === 'error'`
    - Empty: teks "Tidak ada data" di dalam combobox, combobox disabled saat `loadState === 'empty'`
    - Error dikosongkan saat user memilih ulang nilai parent (retry otomatis)
    - _Requirements: 7.9, 7.10, 7.11_

  - [x] 8.6 Pastikan kompatibilitas React Hook Form via `Controller` pattern
    - Komponen menerima props `value: WilayahValue` dan `onChange: (val: WilayahValue) => void`
    - Verifikasi komponen bekerja saat dibungkus `<Controller name="wilayah" control={control} render={({ field }) => <WilayahCascade value={field.value} onChange={field.onChange} />} />`
    - Combobox child hanya aktif jika nilai parent hadir dalam `value` prop (controlled state)
    - _Requirements: 7.8, 7.12_

  - [ ]* 8.7 Tulis unit tests untuk WilayahCascade di `src/features/wilayah/__tests__/WilayahCascade.test.tsx`
    - Library: React Testing Library + vitest + msw (mock service worker)
    - Initial render: 4 combobox ter-render, Kabupaten/Kecamatan/Kelurahan disabled
    - Mount → fetch provinsi: provinsi options terisi setelah mount
    - Select provinsi: kabupaten options dimuat, kecamatan + kelurahan dikosongkan
    - Select kabupaten: kecamatan options dimuat, kelurahan dikosongkan
    - Select kecamatan: kelurahan options dimuat
    - `onChange` callback: dipanggil dengan `{ provinsiId, kabupatenId: null, ... }` saat select provinsi
    - `onChange` saat cascade reset: semua child `null` saat ubah provinsi setelah chain lengkap
    - Loading state: combobox disabled + loading indicator saat fetch
    - Fetch error: pesan error ≤ 100 karakter muncul di bawah combobox
    - Empty response: "Tidak ada data" muncul, combobox disabled
    - Controlled value: combobox menampilkan nilai sesuai `value` prop
    - RHF Controller pattern: `onChange` + `value` bekerja via `<Controller />`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12_

- [x] 9. Final checkpoint — Pastikan semua tests lulus
  - Jalankan `npm run test` dan pastikan semua tests lulus
  - Jalankan `npm run typecheck` dan pastikan tidak ada TypeScript error
  - Tanyakan kepada user jika ada pertanyaan sebelum menyatakan selesai

## Notes

- Tasks bertanda `*` bersifat opsional dan dapat dilewati untuk MVP yang lebih cepat
- `csv-parse` perlu diinstall sebelum task lain dijalankan (task 1.1 adalah prerequisite)
- File CSV di `prisma/wilayah/` harus sudah diisi dengan data BPS sebelum menjalankan seed
- Komponen WilayahCascade menggunakan `Controller` pattern dari React Hook Form — tidak perlu prop `register`
- Semua API endpoint tidak memerlukan autentikasi (data wilayah bersifat publik/global)
- Tidak ada `tenantId` di tabel wilayah — data referensi global, bukan per-tenant

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["3.3", "3.4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2", "5.3"] },
    { "id": 8, "tasks": ["5.4", "5.5", "5.6"] },
    { "id": 9, "tasks": ["6.1", "6.2", "6.3", "6.4"] },
    { "id": 10, "tasks": ["6.5"] },
    { "id": 11, "tasks": ["8.1"] },
    { "id": 12, "tasks": ["8.2", "8.3"] },
    { "id": 13, "tasks": ["8.4"] },
    { "id": 14, "tasks": ["8.5", "8.6"] },
    { "id": 15, "tasks": ["8.7"] }
  ]
}
```
