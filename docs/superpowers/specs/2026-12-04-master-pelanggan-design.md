# Master Pelanggan (Customer Master Data) — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/master-pelanggan` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-12-04-master-pelanggan.md](../plans/2026-12-04-master-pelanggan.md).

**Status:** 35 of 48 tasks complete (13 open).

## Requirements

### Introduction
Fitur master data pelanggan untuk sistem POS offline-first multi-tenant. Fitur ini berada di dalam menu Master Data (route `/pelanggan`, group "Master Data", role admin) dan berfungsi mengelola data pelanggan: tambah, lihat daftar, cari, ubah, dan hapus (soft delete).
Form tambah/ubah pelanggan terdiri dari: Kode Pelanggan (auto-generate `PL0001` dst), Nama (required), Alamat (opsional), No. Handphone (required, 10–13 digit, react-number-format PatternFormat), Email (opsional, validasi format email), dropdown berjenjang wilayah (Provinsi → Kabupaten/Kota → Kecamatan → Desa/Kelurahan, searchable), Grup Pelanggan (dari `customer_groups`), dan Tipe Potongan (Per Item / Per Faktur).
Tipe Potongan hanya disimpan sebagai preferensi master data pada scope fitur ini. Perilaku penerapan potongan di POS (per item vs per faktur) adalah integrasi lanjutan dan out of scope.
Model `Customer` di `prisma/schema.prisma` sudah ada tapi belum lengkap (hanya `id` + `customerGroupId`); fitur ini melengkapinya (tenantId, code, name, address, phone, email, wilayah, tipe potongan, soft delete, timestamps) mengikuti pola model master data lain (`@@unique([tenantId, code])`, `@@index([tenantId, deletedAt])`).
### Glossary
- **System**: Aplikasi web Offline-First Multi-Tenant POS (Next.js App Router, WatermelonDB, Prisma/PostgreSQL).
- **Pelanggan (Customer)**: Entitas master data pelanggan milik satu tenant, berisi kode, nama, alamat, no. handphone, email, wilayah, grup, dan tipe potongan.
- **Kode Pelanggan**: Kode unik per-tenant berformat `PL` diikuti 4 digit zero-padded, contoh `PL0001`, `PL0002`. Auto-generate oleh backend, immutable setelah dibuat.
- **Tenant**: Satu organisasi/bisnis dalam sistem multi-tenant. `tenantId` SELALU diekstrak dari server-verified JWT, tidak pernah dari request body.
- **Grup Pelanggan (Customer Group)**: Master data `customer_groups` yang menentukan diskon (persen) dan level harga pelanggan.
- **Tipe Potongan**: Preferensi cara penerapan potongan grup pelanggan. Nilai: `PER_ITEM` ("Pot. Grup Per Item") dan `PER_FAKTUR` ("Pot. Grup Per Faktur").
- **Wilayah Berjenjang**: Rantai wilayah administratif Indonesia berbasis kode BPS: Provinsi → Kabupaten/Kota → Kecamatan → Desa/Kelurahan, tersedia melalui `src/features/wilayah` (model Provinsi/Kabupaten/Kecamatan/Kelurahan, komponen `WilayahCascade`).
- **Soft Delete**: Penghapusan data dengan menandai `deletedAt`, bukan `DELETE` SQL. Record terhapus tidak boleh muncul di query aktif.
- **Admin**: Role pengguna yang mengelola master data (role `admin` pada `RetailShell` menu).
- **PatternFormat**: Komponen `react-number-format` untuk mask input nomor handphone.
- **Sync Engine**: WatermelonDB push/pull yang menyinkronkan master data (Products, Batches, dst.) antara klien offline dan backend.
### Requirements
#### Requirement 1: Data Model & Migrasi Customer

**User Story:** Sebagai developer, saya ingin model `Customer` yang lengkap di Prisma, sehingga data pelanggan tersimpan konsisten dengan pola master data lain.

##### Acceptance Criteria

1. THE Prisma Schema SHALL mendefinisikan model `Customer` dengan field: `id` (UUID, `gen_random_uuid()` default, pola model lain), `tenantId` (UUID, NOT NULL, referensi `Tenant` dengan `onDelete: Cascade`), `code` (VarChar(20), NOT NULL, format `PL` + 4 digit zero-padded), `name` (VarChar(255), NOT NULL), `address` (Text, nullable), `phone` (VarChar(13), NOT NULL), `email` (VarChar(255), nullable), `provinsiId`/`kabupatenId`/`kecamatanId`/`kelurahanId` (nullable, tipe string sesuai kode BPS model wilayah: VarChar(2)/VarChar(4)/VarChar(6)/VarChar(10)), `customerGroupId` (UUID, NOT NULL, referensi `CustomerGroup`), `discountType` (enum `DiscountType` dengan nilai `PER_ITEM` | `PER_FAKTUR`, NOT NULL), `createdAt` (default now), `updatedAt` (`@updatedAt`), `deletedAt` (DateTime, nullable).
2. THE Prisma Schema SHALL menerapkan constraint `@@unique([tenantId, code])` dan `@@index([tenantId, deletedAt])` pada model `Customer`; query daftar pelanggan aktif menggunakan composite index tersebut (`tenantId` + `deletedAt IS NULL`).
3. WHEN migrasi Prisma dijalankan pada database existing, THE Migration SHALL mempertahankan setiap row `Customer` lama (jumlah row sebelum = sesudah) dengan backfill: `tenantId` diisi dari `tenantId` grup pelanggan terkait row tersebut, `code` diisi kode `PL` unik per-tenant yang belum dipakai (urut, `PL0001` dst.), `name` diisi placeholder, `phone` diisi placeholder 10 digit, `discountType` diisi nilai default, dan kolom nullable diisi `NULL`.
4. IF row `Customer` lama merujuk grup pelanggan yang tidak memiliki `tenantId` valid (atau grup sudah terhapus hard), THEN THE Migration SHALL memindahkan row tersebut ke tabel karantina terpisah (bukan dihapus) dan mencatat jumlah row yang dipindahkan, sehingga tidak ada data hilang tanpa jejak.
5. WHEN relasi `Customer`-`CustomerGroup` didefinisikan, THE Prisma Schema SHALL menggunakan `customerGroupId` NOT NULL dengan `onDelete: Restrict`; IF ada usaha penghapusan grup yang masih direferensikan pelanggan (aktif maupun soft-deleted), THEN database SHALL menolak penghapusan dengan error constraint referensial.

#### Requirement 2: Auto-Generate Kode Pelanggan (PL0001)

**User Story:** Sebagai Admin, saya ingin kode pelanggan terisi otomatis dengan format `PL0001`, sehingga saya tidak perlu mengetik kode manual.

##### Acceptance Criteria

1. WHEN Admin membuka form tambah pelanggan, THE Form SHALL menampilkan field Kode (readonly) yang terisi preview kode pelanggan berikutnya yang diambil dari endpoint next-code.
2. WHEN backend menerima request create pelanggan, THE API Handler SHALL menghitung kode per-tenant (tenantId diekstrak dari JWT, bukan request body) dari kode numerik terbesar yang sudah ada termasuk soft-deleted rows, dan SHALL mengabaikan nilai `code` yang disuplai client.
3. IF tenant belum memiliki satu pun pelanggan, THEN THE API Handler SHALL menghasilkan kode pertama `PL0001`.
4. WHEN race condition menyebabkan pelanggaran unique constraint pada kode, THEN THE API Handler SHALL retry generate kode maksimal 3 kali; IF masih gagal setelah 3 retry, THEN THE API Handler SHALL mengembalikan error eksplisit tanpa menyimpan data parsial.
5. IF kode pelanggan melewati `PL9999`, THEN THE API Handler SHALL melanjutkan ke 5 digit (`PL10000`) tanpa error.
6. WHEN record pelanggan di-update, THEN THE `code` SHALL bersifat immutable; IF request body update memuat field `code`, THEN THE API Handler SHALL mengabaikannya.

#### Requirement 3: Form Tambah & Ubah Pelanggan (Validasi)

**User Story:** Sebagai Admin, saya ingin form tambah/ubah pelanggan dengan validasi lengkap, sehingga data yang tersimpan bersih dan konsisten.

##### Acceptance Criteria

1. THE Form SHALL memakai React Hook Form + Zod schema, dengan field: Kode (readonly auto), Nama, Alamat, No. Handphone (PatternFormat), Email, wilayah berjenjang, Grup Pelanggan, Tipe Potongan.
2. WHEN Nama kosong atau lebih dari 255 karakter, THEN THE Form SHALL menolak submit dengan pesan "Nama wajib diisi" / "Nama maksimal 255 karakter".
3. WHEN Nama berisi karakter selain huruf, spasi, titik, koma, apostrof, dan tanda hubung, THEN THE Form SHALL menampilkan pesan kesalahan validasi nama.
4. WHEN No. Handphone diisi, THE PatternFormat (react-number-format) SHALL membatasi input hanya digit dan placeholder format nomor Indonesia, dengan panjang 10–13 digit.
5. WHEN No. Handphone kurang dari 10 digit atau lebih dari 13 digit, THEN THE Form SHALL menolak submit dengan pesan "No. Handphone harus 10–13 digit".
6. WHEN No. Handphone kosong, THEN THE Form SHALL menolak submit dengan pesan "No. Handphone wajib diisi".
7. IF No. Handphone tidak diawali "08" (format lokal) atau "+62" (format internasional), THEN THE Form SHALL menolak submit dengan pesan kesalahan prefix nomor handphone.
8. THE No. Handphone SHALL disimpan sebagai string agar leading zero ("08...") tidak hilang saat diserialisasi; penghitungan panjang digit 10–13 tidak menghitung tanda plus pada prefix "+62".
9. WHEN Email diisi dengan format tidak valid, THEN THE Form SHALL menolak submit dengan pesan "Format email tidak valid".
10. WHEN Email kosong, THEN THE Form SHALL menerima submit (opsional).
11. WHEN Alamat diisi lebih dari 500 karakter, THEN THE Form SHALL menolak submit dengan pesan "Alamat maksimal 500 karakter".
12. WHEN Alamat kosong, THEN THE Form SHALL menerima submit (opsional, text area).
13. WHEN seluruh input valid, THE Zod Schema SHALL melakukan parse-serialize-round-trip tanpa kehilangan informasi, termasuk leading zero No. Handphone.
14. WHEN terdapat satu atau lebih input tidak valid, THE Zod Schema SHALL menolak dengan pesan kesalahan yang menyebutkan field dan alasannya.

#### Requirement 4: Dropdown Wilayah Berjenjang (Searchable)

**User Story:** Sebagai Admin, saya ingin memilih wilayah pelanggan melalui dropdown berjenjang yang searchable, sehingga alamat pelanggan terstruktur dan akurat.

##### Acceptance Criteria

1. THE Form SHALL menampilkan empat dropdown wilayah berjenjang (Provinsi, Kabupaten/Kota, Kecamatan, Desa/Kelurahan) yang diimplementasikan dengan komponen `WilayahCascade` (atau turunannya yang searchable) dari `src/features/wilayah`.
2. WHEN Admin memilih satu Provinsi, THE Dropdown Kabupaten/Kota SHALL hanya menampilkan kabupaten/kota pada provinsi terpilih dan mereset pilihan Kecamatan serta Desa menjadi kosong.
3. WHEN Admin memilih satu Kabupaten/Kota, THE Dropdown Kecamatan SHALL hanya menampilkan kecamatan pada kabupaten/kota terpilih dan mereset pilihan Desa menjadi kosong.
4. WHEN Admin memilih satu Kecamatan, THE Dropdown Desa/Kelurahan SHALL hanya menampilkan desa/kelurahan pada kecamatan terpilih.
5. WHERE Admin mengetik minimal 1 karakter pada kotak pencarian dropdown wilayah, THE Dropdown SHALL menampilkan hanya opsi yang namanya mengandung teks tersebut secara case-insensitive; IF tidak ada opsi yang cocok, THEN THE Dropdown SHALL menampilkan indikasi "tidak ada hasil" tanpa mengubah pilihan saat ini.
6. IF Admin mengosongkan (clear) dropdown pada suatu level, THEN THE Form SHALL mengosongkan pilihan level di bawahnya dan menyimpan nilai level tersebut sebagai kosong.
7. IF Admin mengubah pilihan level atas (mis. provinsi), THEN THE Form SHALL mengosongkan pilihan semua level di bawah (kabupaten/kecamatan/desa) yang tidak lagi valid.
8. THE Wilayah pada form bersifat opsional; WHEN semua level wilayah kosong saat submit, THE Form SHALL diterima dan backend menyimpan `null` untuk semua level wilayah.
9. IF Admin mengisi level wilayah bawah tanpa mengisi level atasnya, THEN THE Form SHALL menolak submit dengan pesan validasi yang menunjukkan level wilayah yang belum diisi (kombinasi valid: provinsi saja, provinsi+kabupaten, provinsi+kabupaten+kecamatan, atau lengkap sampai desa).
10. WHEN Admin membuka form edit pelanggan yang sudah memiliki wilayah tersimpan, THE Dropdown Berjenjang SHALL menampilkan keempat dropdown terisi dengan label yang sesuai rantai ID tersimpan, selesai dalam waktu kurang dari 3 detik setelah form terbuka; nilai ID yang dikirim saat submit tanpa perubahan SHALL identik dengan nilai tersimpan (round-trip: nilai tersimpan → render → kembali identik).
11. IF salah satu level rantai wilayah tersimpan tidak ditemukan pada data BPS (mis. data kode wilayah berubah), THEN THE Form SHALL menampilkan wilayah yang tersimpan sebagai teks read-only pada level terakhir yang valid, mengosongkan dropdown level di bawahnya, dan menampilkan pesan peringatan bahwa wilayah perlu dipilih ulang; submit tetap diizinkan dengan level terakhir yang valid.

#### Requirement 5: Dropdown Grup Pelanggan & Tipe Potongan

**User Story:** Sebagai Admin, saya ingin memilih grup pelanggan dan tipe potongan, sehingga pelanggan terhubung ke kebijakan diskon yang benar.

##### Acceptance Criteria

1. THE Dropdown Grup Pelanggan SHALL menampilkan daftar grup pelanggan milik tenant dari master data `customer_groups` (code + name), difilter pada `tenantId` dari payload JWT server-side, terurut menaik berdasarkan kolom `name` (A→Z), dan hanya mencakup baris dengan `deletedAt` bernilai NULL (definisi "aktif"), dimuat via API/hook existing di `src/features/customer-groups`.
2. IF tenant belum memiliki satu pun grup pelanggan aktif (`deletedAt` NULL), THEN THE Dropdown SHALL menampilkan empty-state dengan aksi menuju halaman Grup Pelanggan.
3. THE Dropdown Tipe Potongan SHALL berisi dua opsi berlabel persis: "Pot. Grup Per Item" (nilai `PER_ITEM`) dan "Pot. Grup Per Faktur" (nilai `PER_FAKTUR`).
4. IF Admin menekan submit tanpa memilih Tipe Potongan, THEN THE Form SHALL menolak submit, menampilkan pesan error di bawah field Tipe Potongan berisi teks "Tipe potongan wajib dipilih", tanpa mengirim request ke backend, dan seluruh isian form lain dipertahankan.
5. IF Admin menekan submit tanpa memilih Grup Pelanggan, THEN THE Form SHALL menolak submit, menampilkan pesan error di bawah field Grup Pelanggan berisi teks "Grup pelanggan wajib dipilih", tanpa mengirim request ke backend, dan seluruh isian form lain dipertahankan.
6. WHEN record pelanggan disimpan, THE API Handler SHALL menyimpan `discountType` sebagai enum `PER_ITEM` atau `PER_FAKTUR` dan `customerGroupId` yang tidak NULL (kolom wajib, bukan nullable).
7. IF nilai `discountType` pada request bukan `PER_ITEM` atau `PER_FAKTUR`, THEN THE Backend SHALL menolak seluruh request secara atomik: tidak ada field yang tersimpan, tidak ada record pelanggan dibuat atau diubah, dan handler mengembalikan error yang menunjukkan field `discountType` tidak valid beserta nilai yang ditolak.
8. IF nilai `customerGroupId` pada request NULL, kosong, atau merujuk grup milik tenant lain / grup dengan `deletedAt` tidak NULL, THEN THE Backend SHALL menolak seluruh request secara atomik: tidak ada field yang tersimpan, dan handler mengembalikan error yang menunjukkan field `customerGroupId` tidak valid.
9. THE Tampilan daftar pelanggan SHALL menampilkan nama grup pelanggan dan tipe potongan (label "Per Item" / "Per Faktur") pada setiap baris; baris dengan `customerGroupId` NULL atau tidak ditemukan SHALL menampilkan "-" pada kolom grup pelanggan.

#### Requirement 6: List, Search, & Pagination Master Pelanggan

**User Story:** Sebagai Admin, saya ingin halaman daftar pelanggan dengan pencarian dan pagination, sehingga saya dapat menemukan pelanggan dengan cepat.

##### Acceptance Criteria

1. WHEN Admin membuka halaman `/pelanggan` (group menu "Master Data", role admin, entry di `RetailShell`), THE Halaman SHALL menampilkan tabel pelanggan dengan kolom: Kode, Nama, No. Handphone, Email, Wilayah, Grup, Tipe Potongan, dan aksi Ubah/Hapus, serta indikator total baris pelanggan aktif tenant.
2. WHEN Admin mengetik kata kunci pada search box, THE Sistem SHALL menunggu hingga tidak ada ketikan selama 300 milidetik sebelum menjalankan query, dan THE API Handler SHALL memfilter baris berdasarkan kode, nama, no. handphone, atau email secara case-insensitive; IF kata kunci tidak menghasilkan satu pun baris, THEN THE Tabel SHALL menampilkan pesan bahwa tidak ada pelanggan yang cocok beserta tombol reset filter.
3. THE Tabel SHALL mendukung sorting pada kolom Kode dan Nama, dan pagination server-side dengan ukuran halaman dapat dipilih (10/25/50). WHERE Admin belum mengubah urutan atau filter, THE Tabel SHALL menampilkan urutan default Kode ascending, halaman 1, ukuran halaman 25, beserta total jumlah record dan total halaman.
4. WHILE Admin terautentikasi dengan JWT valid, THE API Handler query daftar pelanggan SHALL selalu memfilter `tenantId` dari payload JWT dan `deletedAt IS NULL`, dengan batas waktu respons API 500 milidetik pada dataset hingga 10.000 record pelanggan. IF JWT tidak valid atau kedaluwarsa, THEN THE API Handler SHALL menolak permintaan dengan respons error indikasi autentikasi gagal tanpa mengungkapkan data pelanggan apa pun.
5. WHEN pengguna non-admin mengakses halaman `/pelanggan` atau API daftar pelanggan, THEN THE Sistem SHALL menolak akses dengan respons error indikasi akses ditolak, tanpa menampilkan data pelanggan.
6. WHEN Admin mengosongkan kata kunci setelah sebelumnya memfilter, THEN THE Tabel SHALL kembali menampilkan daftar penuh; hasil filter search `q` SELALU subset dari daftar penuh.
7. WHEN Admin klik Ubah pada satu baris, THE Form Edit SHALL terbuka dengan seluruh field terisi dari data record (round-trip identik). IF record yang diambil ternyata telah di-soft-delete (`deletedAt` terisi) sebelum form dibuka, THEN THE Sistem SHALL menampilkan error indikasi record tidak lagi tersedia dan menolak penyimpanan perubahan.

#### Requirement 7: CRUD API & Multi-Tenant Isolation

**User Story:** Sebagai Owner, saya ingin data pelanggan terisolasi per tenant dan hanya dikelola lewat API tervalidasi, sehingga keamanan data multi-tenant terjaga.

##### Acceptance Criteria

1. THE API Handler untuk create/update/list/delete pelanggan SHALL mengekstrak `tenantId` dari server-verified JWT dan mengabaikan nilai `tenantId` apabila ditemukan di request body, tanpa mengembalikan error atas keberadaannya.
2. WHEN Admin membuat pelanggan, THE API Handler SHALL memvalidasi payload dengan Zod schema backend (nama wajib maks. 255 karakter, phone 10–13 digit numerik, email format RFC 5321 opsional, `discountType` enum salah satu dari: `PER_ITEM` | `PER_FAKTUR`) dan menolak payload tidak valid dengan HTTP 400 beserta daftar field yang gagal validasi beserta alasannya.
3. WHEN create sukses, THE API Handler SHALL mengembalikan HTTP 201 dengan body JSON yang memuat minimal field: `id`, `code` (auto-generated server), `name`, `phone`, `email`, `discountType`, `customerGroupId`, `tenantId`, dan `createdAt`.
4. WHEN Admin mengubah pelanggan milik tenant lain (id tidak ditemukan di tenant JWT), THE API Handler SHALL mengembalikan HTTP 404 tanpa membocorkan keberadaan record.
5. WHEN backend menerima `code` dari request body pada create/update, THE API Handler SHALL mengabaikannya; kode hanya dihasilkan server.
6. THE API Handler SHALL menyertakan kondisi `tenantId` = nilai dari JWT pada setiap query Prisma where-clause untuk operasi update/list/delete; request dengan tenant A tidak boleh menghasilkan pembacaan, perubahan, atau penghapusan record milik tenant B.
7. IF duplikasi `code` terjadi akibat race condition, THEN THE API Handler SHALL mengandalkan unique constraint database dan mengembalikan HTTP 409 dengan body JSON yang menyebutkan field yang duplikat (`code`).

#### Requirement 8: Soft Delete

**User Story:** Sebagai Admin, saya ingin menghapus pelanggan tanpa kehilangan data historis, sehingga integritas referensi transaksi tetap terjaga.

##### Acceptance Criteria

1. WHEN Admin menghapus pelanggan milik tenant-nya, THE API Handler SHALL menandai record dengan `deletedAt` diisi timestamp server saat ini via Prisma `updateMany` yang memfilter `tenantId` (dari JWT) dan `id` record, tanpa menjalankan perintah `DELETE` SQL, lalu mengembalikan respons sukses berisi record dengan `deletedAt` terisi.
2. IF `id` pelanggan tidak ditemukan pada tenant JWT (termasuk record milik tenant lain atau record yang sudah soft-deleted), THEN THE API Handler SHALL mengembalikan HTTP 404 tanpa membocorkan keberadaan record.
3. THE Semua query aktif — list `/pelanggan`, pencarian, dropdown Grup Pelanggan di form pelanggan, dan pemilihan pelanggan di POS — SHALL memfilter `deletedAt IS NULL` sehingga record ter-soft-delete tidak pernah tampil; IF record soft-deleted diakses langsung by `id` untuk edit, THEN THE API Handler SHALL mengembalikan HTTP 404.
4. IF pelanggan masih direferensikan oleh transaksi aktif, THEN THE API Handler SHALL tetap mengizinkan soft delete, karena transaksi historis mempertahankan snapshot referensi (nama, kode) pelanggan pada saat transaksi dibuat; record transaksi tidak berubah setelah pelanggan di-soft-delete.
5. WHEN Admin menekan aksi Hapus, THE UI SHALL menampilkan dialog konfirmasi berisi nama pelanggan; request delete HANYA dikirim setelah Admin mengonfirmasi; WHEN Admin membatalkan dialog, THEN tidak ada request yang dikirim dan record tetap tampil.
6. WHEN soft delete berhasil, THE UI SHALL menghilangkan baris pelanggan dari daftar dalam waktu maksimal 1 detik tanpa reload penuh halaman, dan menampilkan indikasi sukses.
7. THE Soft Delete bersifat idempotent: WHEN request delete dikirim untuk record yang `deletedAt`-nya sudah terisi, THEN THE API Handler SHALL mengembalikan respons sukses TANPA mengubah nilai `deletedAt`, `updatedAt`, maupun field lain pada record (f(f(x)) = f(x)).
8. WHEN pelanggan dihapus, THE Kode Pelanggan-nya tidak di-generate ulang untuk pelanggan baru; sequence kode berlanjut dari kode numerik terbesar yang pernah ada di tenant, termasuk pelanggan yang sudah soft-deleted (konsisten dengan Requirement 2).

#### Requirement 9: Integrasi Menu & Navigasi Master Data

**User Story:** Sebagai Admin, saya ingin menu Pelanggan muncul di grup Master Data, sehingga saya dapat mengakses fitur dengan konsisten.

##### Acceptance Criteria

1. THE RetailShell Navigation SHALL menambahkan entry "Pelanggan" (route `/pelanggan`, icon `Users` dari lucide, group "Master Data", roles `['admin']`) berdampingan dengan entry Produk, Satuan, Jenis, Merek, dan Grup Pelanggan.
2. IF pengguna memiliki role kasir, THEN THE menu "Pelanggan" SHALL tidak tampil pada navigasi.
3. THE Halaman `/pelanggan` SHALL menampilkan elemen observable: header dengan judul dan deskripsi, tombol "Tambah Pelanggan", serta tabel daftar pelanggan, dengan layout dan styling konsisten dengan halaman `/merek` dan `/grup-pelanggan`.
4. WHEN pengguna non-admin mengakses route `/pelanggan` atau API pelanggan, THEN THE route guard SHALL menolak akses (respons 403 atau redirect) tanpa menampilkan data pelanggan.
5. WHEN admin membuka menu "Pelanggan", THEN THE halaman SHALL ter-render dalam waktu kurang dari 2 detik (happy path).

#### Requirement 10: Kompatibilitas Sync Engine (Persiapan)

**User Story:** Sebagai Owner, saya ingin master pelanggan siap disinkronkan, sehingga POS offline dapat memilih pelanggan saat transaksi.

##### Acceptance Criteria

1. WHEN klien mengirim permintaan `GET /api/sync` dengan parameter `lastPulledAt`, THE Sync Pull Phase SHALL mengembalikan record pelanggan dalam kelompok `created`, `updated`, dan `deleted` yang di-filter berdasarkan `tenantId` yang diekstrak dari JWT (bukan dari request body), mencakup hanya record dengan `updatedAt > lastPulledAt` untuk kelompok `created`/`updated` dan record dengan `deletedAt > lastPulledAt` (tidak null) untuk kelompok `deleted`.
2. WHEN Sync Pull Phase mengirim record pelanggan ke klien, THE System SHALL memastikan setiap record menggunakan UUID sebagai `id` sehingga upsert idempoten (insert jika belum ada, update jika sudah ada berdasarkan `id` yang sama), mengikuti pola sync master data yang sudah ada.
3. THE Scope fitur ini TIDAK mencakup perubahan perilaku POS terkait penerapan potongan per item maupun per faktur pada transaksi; Design Document SHALL mencatat integrasi lanjutan ini sebagai setidaknya tiga poin integrasi berikut: (a) model data CartItem yang perlu menerima field `customerId`, (b) logika kalkulasi diskon berbasis pelanggan di backend, dan (c) tampilan pemilih pelanggan di antarmuka POS.
4. IF implementasi sync pelanggan belum lengkap pada fase ini, THEN THE Design Document SHALL mencatat minimal empat poin integrasi yang diperlukan: (a) skema tabel `customers` di database beserta indeks `tenantId`, (b) endpoint Pull `/api/sync` yang sudah mendukung entitas `customers`, (c) model WatermelonDB lokal untuk tabel `customers`, dan (d) komponen UI pemilih pelanggan di POS, sehingga tidak ada pekerjaan tersembunyi.
5. IF permintaan `GET /api/sync` mengandung JWT yang tidak valid, kedaluwarsa, atau tidak menyertakan `tenantId`, THEN THE System SHALL menolak permintaan tersebut dengan respons error yang mengindikasikan kegagalan autentikasi, tanpa mengembalikan data pelanggan apapun, dan tanpa mengubah state data di server.

---
### Catatan Out of Scope
1. Perilaku penerapan Tipe Potongan di POS (per item vs per faktur) — integrasi lanjutan.
2. Pemilihan pelanggan pada transaksi POS / UI POS.
3. Riwayat transaksi per pelanggan, laporan loyalitas, atau poin.
4. CRUD wilayah itu sendiri (sudah ada di `src/features/wilayah`).
5. CRUD customer groups (sudah ada di `src/features/customer-groups`).

## Design

### Introduction

Fitur master data pelanggan untuk sistem POS offline-first multi-tenant. Desain ini membentang: Prisma schema + migrasi backfill, WatermelonDB schema v5 + sync pull, API CRUD + auto-generate kode `PL0001`, UI halaman `/pelanggan` (tabel, form, wilayah berjenjang searchable), integrasi menu `RetailShell`, dan register out-of-scope untuk integrasi POS lanjutan.

### Overview

Alur utama:

```mermaid
flowchart LR
  A[Admin login] --> B[Halaman /pelanggan<br/>RetailShell menu]
  B --> C{Aksi}
  C -->|Tambah| D[Form Dialog RHF+Zod<br/>next-code preview]
  C -->|Ubah| E[Form Dialog terisi<br/>round-trip wilayah]
  C -->|Hapus| F[AlertDialog soft delete]
  D --> G[POST /api/customers]
  E --> H[PATCH /api/customers/:id]
  F --> I[DELETE /api/customers/:id]
  G --> J[(PostgreSQL Prisma)]
  H --> J
  I --> J
  J --> K[Sync Pull /api/sync]
  K --> L[(WatermelonDB customers)]
  L --> B
```

Prinsip arsitektur (mengikuti technical-spec workspace):
- `tenantId` SELALU dari header `x-tenant-id` yang di-set oleh middleware dari server-verified JWT, tidak pernah dari request body.
- Master data pelanggan dikelola online-first via API (pola halaman `grup-pelanggan`), lalu didistribusikan ke klien offline via WatermelonDB sync pull. Push customer dari klien tidak diperlukan fase ini (registrasi out-of-scope).
- Soft delete via `deletedAt`, tidak pernah `DELETE` SQL.
- Kode pelanggan hanya dihasilkan server, immutable, unik per tenant termasuk soft-deleted.

### Architecture

Struktur file mengikuti feature-driven directory existing:

```text
prisma/schema.prisma                              # +model Customer lengkap, +enum DiscountType
prisma/migrations/xxx_customer_full/              # backfill + karantina migration.sql
src/app/api/customers/route.ts                    # GET list (pagination+search), POST create
src/app/api/customers/[id]/route.ts               # GET, PATCH, DELETE (soft)
src/app/api/customers/next-code/route.ts         # GET preview kode berikutnya
src/app/api/sync/route.ts                         # +pull customers (GET), n/a push (fase ini)
src/core/db/schema.ts                             # v5 +tabel customers
src/core/db/migrations.ts                         # toVersion(5)
src/core/db/models/Customer.ts                    # model WatermelonDB
src/core/db/models/index.ts                       # register Customer
src/features/customers/schemas.ts                 # Zod client + server
src/features/customers/handlers.ts                # business logic (generateNextCode, validasi)
src/features/customers/types.ts                   # shared types
src/app/(dashboard)/pelanggan/page.tsx            # halaman daftar
src/features/customers/components/CustomerFormDialog.tsx
src/features/customers/components/CustomerTable.tsx
src/features/customers/components/CustomerDeleteDialog.tsx
src/features/customers/hooks/useCustomers.ts      # fetch list + debounce search
src/shared/layouts/RetailShell.tsx                # +nav entry Pelanggan
```

Diagram komponen:

```mermaid
flowchart TB
  subgraph UI[App /pelanggan]
    P[page.tsx] --> T[CustomerTable]
    P --> F[CustomerFormDialog]
    P --> D[CustomerDeleteDialog]
    F --> WC[WilayahCascadeSearchable]
    F --> CG[useCustomerGroups WDB]
    F --> NC[GET next-code]
    P --> U[useCustomers hook]
  end
  subgraph API[Next.js API Routes]
    R1[/api/customers/] --> H[handlers.ts<br/>Zod + generateNextCode]
    R2[/api/customers/:id/] --> H
    R3[/api/customers/next-code/] --> H
  end
  subgraph Data
    PR[(Prisma PostgreSQL)]
    WDB[(WatermelonDB v5)]
  end
  U --> R1
  F --> R1
  H --> PR
  S[/api/sync GET/] --> PR
  S --> WDB
  CG --> WDB
```

### Components and Interfaces

#### 3.1 Prisma handlers — `src/features/customers/handlers.ts`

```ts
// Pure helpers (unit/property testable)
export function generateNextCode(existingCodes: string[]): string
// "PL" + (max numeric suffix, incl. soft-deleted) + 1, zero-pad 4; >9999 → 5 digit
export function parseCodeSuffix(code: string): number | null
export function filterActive<T extends { deletedAt: Date | null }>(rows: T[]): T[]
export function buildCustomerWhere(tenantId: string, q?: string, sort?: SortField): Prisma.CustomerWhereInput

// DB-backed (integration tested)
export async function createCustomer(tenantId: string, input: CustomerInput): Promise<Customer>
// atomic: generateNextCode + insert dalam $transaction, retry P2002 max 3
export async function updateCustomer(tenantId: string, id: string, input: CustomerUpdateInput): Promise<Customer>
// ignores `code` field; where {id, tenantId, deletedAt: null}
export async function softDeleteCustomer(tenantId: string, id: string): Promise<Customer>
// updateMany where {id, tenantId, deletedAt: null} set deletedAt=now(); idempotent
export async function getNextCodePreview(tenantId: string): Promise<string>
// max suffix across ALL rows (incl. soft-deleted), +1
```

Pseudocode `generateNextCode`:

```
function generateNextCode(existingCodes: string[]):
  max ← 0
  for code in existingCodes:
    n ← parseCodeSuffix(code)          // regex ^PL(\d{1,9})$
    if n ≠ null and n > max: max ← n
  next ← max + 1
  digits ← if next ≤ 9999 then pad4(next) else string(next)
  return "PL" + digits
```

Retry race pada `createCustomer`:

```
attempt ← 0
loop (max 3):
  code ← generateNextCode(await fetchAllCodes(tenantId))   // incl. soft-deleted
  try: return prisma.customer.create({ ...data, code, tenantId })
  catch P2002: attempt++; continue
throw ExplicitCodeConflictError                        // 409, tanpa data parsial
```

#### 3.2 API Routes

**`GET /api/customers`** — query params: `q` (search), `page` (default 1), `pageSize` (10|25|50, default 25), `sort` (`code`|`name`, default `code`), `order` (`asc`|`desc`, default `asc`). Where: `tenantId` (header), `deletedAt: null`, `q` → `OR: [{code containsInsensitive}, {name}, {phone}, {email}]`. Response 200: `{ data: CustomerRow[], total, page, pageSize, totalPages }`. 401 bila `x-tenant-id` absen/invalid.

**`POST /api/customers`** — Zod server schema (Req. 7.2). Abaikan `tenantId` & `code` di body. Validasi `customerGroupId`: `findFirst({ id, tenantId, deletedAt: null })` — gagal → 400 atomik. Valid `discountType` selain enum → 400 + nilai yang ditolak. Sukses → 201 + body lengkap. P2002 setelah 3 retry → 409 field `code`.

**`GET /api/customers/[id]`** — where `{id, tenantId, deletedAt: null}`; tidak ketemu → 404.

**`PATCH /api/customers/[id]`** — sama, `code` diabaikan (strip dari body). 200 / 404 / 400.

**`DELETE /api/customers/[id]`** — `softDeleteCustomer`; 404 bila tidak ditemukan termasuk sudah soft-deleted; idempotent: row sudah `deletedAt` terisi → filter `deletedAt: null` gagal cocok → 404 (konsisten Req. 8.2, tanpa mengubah record — memenuhi 8.7).

**`GET /api/customers/next-code`** — 200 `{ code: "PL0042" }`.

#### 3.3 WatermelonDB schema v5

`src/core/db/schema.ts` → `version: 5`, tabel baru:

```ts
customers: {
  tenant_id: 'string',
  code: 'string',
  name: 'string',
  address: 'string (optional)',
  phone: 'string',
  email: 'string (optional)',
  provinsi_id: 'string (optional)',
  kabupaten_id: 'string (optional)',
  kecamatan_id: 'string (optional)',
  kelurahan_id: 'string (optional)',
  customer_group_id: 'string',
  discount_type: 'string',   // 'PER_ITEM' | 'PER_FAKTUR'
  created_at: 'number',
  updated_at: 'number',
  deleted_at: 'number (optional)',
}
```

Migration `toVersion(5)`: `await adapter.schema.addTable('customers')` + `addColumn` masing-masing kolom (mengikuti pola existing pada `src/core/db/migrations.ts`). Model `Customer.ts` meniru `CustomerGroup.ts` (decorator `@field`, `@date`). Register `Customer` di `models/index.ts` `modelClasses`.

Catatan desain: kolom wilayah bertipe string opsional agar pull tidak wajib; `discount_type` disimpan string (WDB tak punya enum).

#### 3.4 Sync pull customers

`GET /api/sync` ditambah blok mengikuti pola `customer_groups`:

```ts
const customers = await prisma.customer.findMany({
  where: { tenantId, OR: [
    { createdAt: { gt: lastPulledAt } },
    { updatedAt: { gt: lastPulledAt } },
    { deletedAt: { gt: lastPulledAt } },
  ]},
});
// partisi: created (createdAt > lastPulledAt, !deletedAt),
// updated (updatedAt > lastPulledAt, createdAt ≤ lastPulledAt, !deletedAt),
// deleted (deletedAt ≠ null && deletedAt > lastPulledAt)
const mapCustomer = (c) => ({ id: c.id, tenant_id: c.tenantId, code: c.code, name: c.name,
  address: c.address, phone: c.phone, email: c.email,
  provinsi_id: c.provinsiId, kabupaten_id: c.kabupatenId,
  kecamatan_id: c.kecamatanId, kelurahan_id: c.kelurahanId,
  customer_group_id: c.customerGroupId, discount_type: c.discountType,
  created_at: c.createdAt.getTime(), updated_at: c.updatedAt.getTime(),
  deleted_at: c.deletedAt?.getTime() ?? null });
changes.customers = { created: [...], updated: [...], deleted: [...ids] };
```

Push `customers` TIDAK diproses di fase ini (register out-of-scope). JWT invalid → 401 sebelum query (pola existing).

#### 3.5 UI — Halaman `/pelanggan`

**`page.tsx`**: guard role admin (pola halaman master lain). Layout konsisten `/merek`: header judul+deskripsi, tombol "Tambah Pelanggan", tabel, indikator total baris.

**`CustomerTable`**: kolom Kode, Nama, No. HP, Email, Wilayah (label gabungan 4 level, "-" bila kosong), Grup (nama grup, "-" bila NULL/tidak ditemukan), Tipe Potongan ("Per Item"/"Per Faktur"), aksi Ubah/Hapus. Sorting Kode/Nama (server param). Pagination server-side 10/25/50 default 25. Empty state: "tidak ada pelanggan yang cocok" + tombol reset filter. Search debounce 300ms via `useCustomers`:

```ts
export function useCustomers(params: { q: string; page: number; pageSize: number; sort: string; order: 'asc'|'desc' }): {
  data: CustomerRow[]; total: number; totalPages: number; isLoading: boolean; isError: boolean;
}
// debounce q 300ms, lalu apiFetch(`/api/customers?...`)
```

**`CustomerFormDialog`** (tambah + edit, mode prop): React Hook Form + Zod (`src/features/customers/schemas.ts`, mirror customer-groups pattern). Field:
- Kode: readonly, prefetched dari `next-code` (mode tambah) / nilai record (mode edit).
- Nama: required, ≤255, regex `^[A-Za-z .,'-]+$`.
- Alamat: textarea opsional ≤500.
- No. Handphone: `react-number-format` PatternFormat (sudah terinstall `^5.4.5`), `format="#### #### ####"` variasi; disimpan string; validasi: 10–13 digit (plus tidak dihitung), prefix `08` lokal atau `+62` internasional, required.
- Email: opsional, `z.string().email()`.
- Wilayah: `WilayahCascadeSearchable` (wrapper baru di `src/features/customers/components/`) — menggabung `WilayahCascade` dengan shadcn `Command`/`Popover` (combobox searchable, filter 1 karakter, case-insensitive, indikasi "tidak ada hasil"). Tetap controlled `WilayahValue`, kompatibel RHF `Controller`. Edit-hydration: fetch label per level by id; level hilang → teks read-only level terakhir valid + peringatan "wilayah perlu dipilih ulang". Validasi kombinasi: prefix lengkap (provinsi → desa), level bawah wajib ada level atas.
- Grup Pelanggan: shadcn Select dari `useCustomerGroups()` (WDB observe, `deletedAt` null). Empty-state → aksi link ke `/grup-pelanggan`.
- Tipe Potongan: Select dua opsi, label persis "Pot. Grup Per Item" (`PER_ITEM`) dan "Pot. Grup Per Faktur" (`PER_FAKTUR`), masing-masing dengan deskripsi singkat. Required.

Submit: `POST /api/customers` atau `PATCH /api/customers/:id` via `apiFetch`. Setelah sukses: refresh list + `syncDatabase(db)` (pola grup-pelanggan).

**`CustomerDeleteDialog`**: AlertDialog konfirmasi berisi nama pelanggan; konfirmasi → `DELETE /api/customers/:id`; baris hilang optimistis ≤1s + toast sukses.

**Record ter-soft-delete saat edit dibuka**: fetch `GET /api/customers/:id` → 404 → tampilkan error "record tidak lagi tersedia", tolak simpan.

#### 3.6 Navigasi & Role Guard

`RetailShell.tsx` `navigationItems` + entry setelah Grup Pelanggan:

```ts
{ label: 'Pelanggan', href: '/pelanggan', icon: <BookUser />, group: 'Master Data', roles: ['admin'] }
```

Icon `BookUser` dari lucide (`Users` sudah terpakai Grup Pelanggan). Role filter existing menyembunyikan menu untuk kasir. Route guard di `page.tsx`: non-admin → 403/redirect tanpa render data.

### Data Models

#### Prisma `Customer` (final)

```prisma
enum DiscountType {
  PER_ITEM
  PER_FAKTUR
}

model Customer {
  id              String        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId        String        @map("tenant_id") @db.Uuid
  tenant          Tenant        @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  code            String        @db.VarChar(20)
  name            String        @db.VarChar(255)
  address         String?       @db.Text
  phone           String        @db.VarChar(13)
  email           String?       @db.VarChar(255)
  provinsiId      String?       @map("provinsi_id") @db.VarChar(2)
  kabupatenId     String?       @map("kabupaten_id") @db.VarChar(4)
  kecamatanId     String?       @map("kecamatan_id") @db.VarChar(6)
  kelurahanId     String?       @map("kelurahan_id") @db.VarChar(10)
  customerGroupId String        @map("customer_group_id") @db.Uuid
  customerGroup   CustomerGroup @relation(fields: [customerGroupId], references: [id], onDelete: Restrict)
  discountType    DiscountType  @map("discount_type")
  createdAt       DateTime      @default(now()) @map("created_at")
  updatedAt       DateTime      @updatedAt @map("updated_at")
  deletedAt       DateTime?     @map("deleted_at")

  @@unique([tenantId, code])
  @@index([tenantId, deletedAt])
  @@map("customers")
}
```

`CustomerGroup` ditambah relasi balik `customers Customer[]`. Wilayah ID tidak dibuat FK ke tabel BPS (kode string, data BPS read-only) — keputusan: idstring + validasi berjenjang di level form, bukan constraint DB, menghindari migrasi data BPS.

#### Migrasi backfill (SQL, satu file `migration.sql`)

```
1. CREATE TABLE customers_customer_quarantine (LIKE customers INCLUDING ALL minus FK tenant/code constraints)
2. UPDATE c SET tenant_id = g.tenant_id
     FROM customers c JOIN customer_groups g ON c.customer_group_id = g.id
     WHERE c.tenant_id IS NULL AND g.tenant_id IS NOT NULL
3. Rows dengan grup invalid/hilang → INSERT INTO quarantine, DELETE FROM customers (hanya row terkarantina)
4. Per tenant: assign kode unik: ROW_NUMBER() over (PARTITION BY tenant_id ORDER BY created_at) → 'PL' || lpad(n,4,'0'),
   skip kode yang sudah bentrok dengan data valid; n lanjut dari max existing.
5. UPDATE: name NULL → 'Pelanggan (backfill)', phone NULL → '0000000000',
   discount_type NULL → 'PER_FAKTUR' (default konservatif), kolom nullable → NULL
6. Tambah NOT NULL constraints + unique/index + FK Restrict (ALTER TABLE ... ADD CONSTRAINT)
```

Verifikasi: row count before = after + quarantined (Req. 1.3/1.4).

#### Zod schema (server & client, `src/features/customers/schemas.ts`)

```ts
export const customerSchema = z.object({
  name: z.string().min(1, 'Nama wajib diisi').max(255, 'Nama maksimal 255 karakter')
          .regex(/^[A-Za-z .,'-]+$/, 'Nama hanya boleh huruf, spasi, titik, koma, apostrof, tanda hubung'),
  address: z.string().max(500, 'Alamat maksimal 500 karakter').optional(),
  phone: z.string().regex(/^(08\d{8,11}|\+62\d{8,11})$/, 'No. Handphone harus 10–13 digit diawali 08 atau +62'),
  email: z.string().email('Format email tidak valid').optional().or(z.literal('')),
  provinsiId: z.string().optional().nullable(),
  kabupatenId: z.string().optional().nullable(),
  kecamatanId: z.string().optional().nullable(),
  kelurahanId: z.string().optional().nullable(),
  customerGroupId: z.string().uuid('Grup pelanggan wajib dipilih'),
  discountType: z.enum(['PER_ITEM', 'PER_FAKTUR']),
}).superRefine(wilayahPrefixRule)   // level bawah wajib ada level atas; kombinasi valid: p, p+k, p+k+kc, lengkap
```

Catatan: rule panjang 10–13 dihitung digit numerik; prefix `+62` panjangnya menghitung digit setelah plus. Phone disimpan string; `+62` dinormalisasi disimpan apa adanya (round-trip aman, leading zero aman).

### Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Library: **fast-check** (`fast-check` property runner, tambah devDependency).

#### Property 1: generateNextCode valid, unik, monotonik, overflow-safe

For any finite set S of existing codes (each matching `^PL\d{1,9}$`, termasuk soft-deleted), `generateNextCode(S)` SHALL produce a string `PL` + digits that (a) is not in S, (b) parses to a numeric suffix strictly greater than every suffix in S, (c) is zero-padded to 4 for values ≤ 9999, (d) has 5+ digits past 9999, and (e) equals `PL0001` when S is empty.
**Validates: Requirements 2.3, 2.5, 8.8**

#### Property 2: Form schema round-trip preserves data

For any valid customer form input v (nama valid, phone `08…`/`+62…` 10–13 digit, email valid/empty, wilayah prefix-valid, grup UUID, tipe enum), `parse(serialize(parse(v)))` SHALL equal `parse(v)`, and the serialized phone SHALL preserve the exact digit string including leading zero and any `+` prefix.
**Validates: Requirements 3.13, 3.8**

#### Property 3: Schema menerima semua valid, menolak semua invalid

For any string-based form input v: `customerSchema.safeParse(v)` succeeds if and only if v satisfies every field rule (nama non-empty ≤255 char-class, phone prefix+length, email format/empty, alamat ≤500, wilayah prefix-rule, grup/enum required). In particular, every rejection message names the failing field.
**Validates: Requirements 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.9, 3.10, 3.11, 3.12, 3.14, 4.9, 5.4, 5.5**

#### Property 4: Wilayah cascade reset

For any wilayah state w and any change of an upper level (provinsi or kabupaten), the resulting state SHALL have all lower-level ids cleared, and for any sequence of user selections the state always satisfies the prefix rule (no lower level set without all upper levels set).
**Validates: Requirements 4.2, 4.3, 4.6, 4.7, 4.9**

#### Property 5: Search filter subset & case-insensitive

For any customer list L and any query q, `filterSearch(L, q)` SHALL return exactly the rows where q (case-insensitive) is a substring of code, name, phone, or email — hence always a subset of L; empty q returns L itself.
**Validates: Requirements 6.2, 6.6**

#### Property 6: Sync mapper round-trip

For any valid Prisma Customer record c (arbitrary field values incl. nullable wilayah and both enum values), mapping to the WatermelonDB snake_case record and back SHALL produce a record equal to c (dates via ms timestamps; UUID id preserved so upsert is idempotent by id).
**Validates: Requirements 10.1, 10.2**

#### Property 7: Sync pull partisi disjoint & lengkap

For any set of customer records and any lastPulledAt t, the pull partitioner SHALL assign each record to at most one of created/updated/deleted (disjoint), every record with any timestamp > t appears in exactly one group, and no record with all timestamps ≤ t appears anywhere.
**Validates: Requirements 10.1**

#### Property 8: Soft delete idempotent

For any customer row r, applying `softDelete` twice in sequence SHALL leave `deletedAt`, `updatedAt`, and all other fields identical to the state after the first application (f(f(x)) = f(x)); the second call mutates nothing.
**Validates: Requirements 8.7**

#### Property 9: Migrasi backfill mempertahankan data

For any pre-migration dataset D of old Customer rows (arbitrary validity of their group references), post-migration: count(retained) + count(quarantined) = count(D), every retained row has non-null tenantId, unique per-tenant `PL` code, non-null name/phone/discountType, and every quarantined row appears intact in the quarantine table.
**Validates: Requirements 1.3, 1.4**

Refleksi properti (konsolidasi redundansi): Property 1 menggabungkan 2.3/2.5/8.8 (satu property komprehensif sequence). Property 3 menggabungkan seluruh aturan validasi field, menghindari property per-field yang redundan (masing-masing implisit dari iff). Property 5 menggabungkan subset + case-insensitive. Property 4 menggabungkan semua aturan reset berjenjang. Criteria infrastruktur (Prisma constraints, API 404/409, UI dialog, role guard, latensi) diuji integration/example, bukan property.

### Error Handling

| Kondisi | Respons / Perilaku |
|---|---|
| `x-tenant-id` absen / JWT invalid (semua route + sync) | 401 `{ error: 'Unauthorized' }`, tanpa data |
| Non-admin akses halaman/API | 403 / redirect, tanpa render data |
| Zod validation gagal (POST/PATCH) | 400 `{ error, fields: [{ field, message }] }` atomik — tidak ada record tersimpan |
| `discountType` invalid | 400 menyebut field `discountType` + nilai yang ditolak |
| `customerGroupId` NULL / cross-tenant / soft-deleted grup | 400 menyebut field `customerGroupId` |
| Kode race setelah 3 retry | 409 `{ error, field: 'code' }`, tanpa data parsial |
| Update/Delete/GET by id milik tenant lain / soft-deleted / tidak ada | 404 tanpa membocorkan keberadaan |
| Penghapusan grup yang masih direferensikan pelanggan | Prisma FK Restrict → DB error → 409 dengan pesan grup masih dipakai |
| Record di-soft-delete saat form edit terbuka | 404 → UI error "record tidak lagi tersedia", simpan ditolak |
| Wilayah tersimpan tidak ditemukan di data BPS | Form: level terakhir valid read-only + peringatan, submit diizinkan |
| Sync pull partial failure | `synchronize` melempar error, state lokal tidak berubah (WatermelonDB transaksional) |
| Backfill grup invalid | Row → tabel karantina, jumlah dicatat di log migrasi |

### Testing Strategy

Pendekatan ganda: property tests (fast-check, ≥100 iterasi per property) + unit/integration example tests. PBT applicable karena inti fitur adalah fungsi murni (code generator, schema, filter, mapper, partisi, cascade).

**Property tests** (vitest + fast-check, tag `/** Feature: master-pelanggan, Property N: ... */`): Properties 1–9 di atas. Property 8 & 9 berjalan terhadap database test (SQLite/Prisma test-db atau testcontainer) atau lapisan repository dengan mock repository in-memory.

**Unit/example tests**:
- `generateNextCode` overflow: `PL9999` → `PL10000` (edge).
- Zod: nama 256 char, phone 9/14 digit, `08` vs `+62`, email invalid, alamat 501 char, wilayah bawah-tanpa-atas ditolak dengan field disebut.
- Prisma: `@@unique([tenantId, code])` & Restrict — coba delete grup direferensikan → gagal (example).
- API (integration, mock JWT header): create 201 body lengkap; body `code`/`tenantId` diabaikan; PATCH code di-ignore; DELETE idempotent → 404 kedua kali; list 401 tanpa tenant; search `q` di empat kolom; pagination default 25 page 1 sort code asc; non-admin 403.
- Migrasi: dataset fixture kecil → row count terjaga, karantina terisi (integration terhadap DB migrasi).
- UI (RTL example): form error messages persis ("Tipe potongan wajib dipilih", "Grup pelanggan wajib dipilih"); empty-state grup; dialog hapus batal → tidak ada request; debounce search 300ms (fake timers).

**Smoke**: halaman `/pelanggan` render <2s happy path; nav entry muncul untuk admin, tidak untuk kasir; schema v5 migrasi WDB berjalan.

### Out-of-Scope Integration Register (dari Requirements 10.3/10.4)

Pekerjaan lanjutan yang dicatat agar tidak ada pekerjaan tersembunyi:
1. **Pemilih pelanggan di UI POS** — komponen pencarian pelanggan (local WDB) pada antarmuka kasir.
2. **`CartItem` + `customerId`** — model CartItem/transaksi menerima field `customerId` dari pelanggan terpilih.
3. **Kalkulasi diskon pelanggan di backend** — logika penerapan potongan grup per item vs per faktur (server-side, terkait FEFO/COGS pipeline).
4. **Sync push `customers`** — bila pelanggan dibuat offline di kemudian fase (endpoint POST /api/sync menerima `changes.customers`).
5. Wilayah dropdown searchable dipakai ulang untuk fitur master data lain (supplier, cabang).

Infrastruktur yang SUDAH disiapkan fase ini: skema `customers` + indeks `tenantId`, endpoint pull `/api/sync` entitas `customers`, model WatermelonDB lokal `customers`, dan UI master pelanggan (dasar untuk picker POS).
