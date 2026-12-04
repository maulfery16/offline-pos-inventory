# Requirements Document
## Introduction
Fitur master data pelanggan untuk sistem POS offline-first multi-tenant. Fitur ini berada di dalam menu Master Data (route `/pelanggan`, group "Master Data", role admin) dan berfungsi mengelola data pelanggan: tambah, lihat daftar, cari, ubah, dan hapus (soft delete).
Form tambah/ubah pelanggan terdiri dari: Kode Pelanggan (auto-generate `PL0001` dst), Nama (required), Alamat (opsional), No. Handphone (required, 10–13 digit, react-number-format PatternFormat), Email (opsional, validasi format email), dropdown berjenjang wilayah (Provinsi → Kabupaten/Kota → Kecamatan → Desa/Kelurahan, searchable), Grup Pelanggan (dari `customer_groups`), dan Tipe Potongan (Per Item / Per Faktur).
Tipe Potongan hanya disimpan sebagai preferensi master data pada scope fitur ini. Perilaku penerapan potongan di POS (per item vs per faktur) adalah integrasi lanjutan dan out of scope.
Model `Customer` di `prisma/schema.prisma` sudah ada tapi belum lengkap (hanya `id` + `customerGroupId`); fitur ini melengkapinya (tenantId, code, name, address, phone, email, wilayah, tipe potongan, soft delete, timestamps) mengikuti pola model master data lain (`@@unique([tenantId, code])`, `@@index([tenantId, deletedAt])`).
## Glossary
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
## Requirements
### Requirement 1: Data Model & Migrasi Customer

**User Story:** Sebagai developer, saya ingin model `Customer` yang lengkap di Prisma, sehingga data pelanggan tersimpan konsisten dengan pola master data lain.

#### Acceptance Criteria

1. THE Prisma Schema SHALL mendefinisikan model `Customer` dengan field: `id` (UUID, `gen_random_uuid()` default, pola model lain), `tenantId` (UUID, NOT NULL, referensi `Tenant` dengan `onDelete: Cascade`), `code` (VarChar(20), NOT NULL, format `PL` + 4 digit zero-padded), `name` (VarChar(255), NOT NULL), `address` (Text, nullable), `phone` (VarChar(13), NOT NULL), `email` (VarChar(255), nullable), `provinsiId`/`kabupatenId`/`kecamatanId`/`kelurahanId` (nullable, tipe string sesuai kode BPS model wilayah: VarChar(2)/VarChar(4)/VarChar(6)/VarChar(10)), `customerGroupId` (UUID, NOT NULL, referensi `CustomerGroup`), `discountType` (enum `DiscountType` dengan nilai `PER_ITEM` | `PER_FAKTUR`, NOT NULL), `createdAt` (default now), `updatedAt` (`@updatedAt`), `deletedAt` (DateTime, nullable).
2. THE Prisma Schema SHALL menerapkan constraint `@@unique([tenantId, code])` dan `@@index([tenantId, deletedAt])` pada model `Customer`; query daftar pelanggan aktif menggunakan composite index tersebut (`tenantId` + `deletedAt IS NULL`).
3. WHEN migrasi Prisma dijalankan pada database existing, THE Migration SHALL mempertahankan setiap row `Customer` lama (jumlah row sebelum = sesudah) dengan backfill: `tenantId` diisi dari `tenantId` grup pelanggan terkait row tersebut, `code` diisi kode `PL` unik per-tenant yang belum dipakai (urut, `PL0001` dst.), `name` diisi placeholder, `phone` diisi placeholder 10 digit, `discountType` diisi nilai default, dan kolom nullable diisi `NULL`.
4. IF row `Customer` lama merujuk grup pelanggan yang tidak memiliki `tenantId` valid (atau grup sudah terhapus hard), THEN THE Migration SHALL memindahkan row tersebut ke tabel karantina terpisah (bukan dihapus) dan mencatat jumlah row yang dipindahkan, sehingga tidak ada data hilang tanpa jejak.
5. WHEN relasi `Customer`-`CustomerGroup` didefinisikan, THE Prisma Schema SHALL menggunakan `customerGroupId` NOT NULL dengan `onDelete: Restrict`; IF ada usaha penghapusan grup yang masih direferensikan pelanggan (aktif maupun soft-deleted), THEN database SHALL menolak penghapusan dengan error constraint referensial.

### Requirement 2: Auto-Generate Kode Pelanggan (PL0001)

**User Story:** Sebagai Admin, saya ingin kode pelanggan terisi otomatis dengan format `PL0001`, sehingga saya tidak perlu mengetik kode manual.

#### Acceptance Criteria

1. WHEN Admin membuka form tambah pelanggan, THE Form SHALL menampilkan field Kode (readonly) yang terisi preview kode pelanggan berikutnya yang diambil dari endpoint next-code.
2. WHEN backend menerima request create pelanggan, THE API Handler SHALL menghitung kode per-tenant (tenantId diekstrak dari JWT, bukan request body) dari kode numerik terbesar yang sudah ada termasuk soft-deleted rows, dan SHALL mengabaikan nilai `code` yang disuplai client.
3. IF tenant belum memiliki satu pun pelanggan, THEN THE API Handler SHALL menghasilkan kode pertama `PL0001`.
4. WHEN race condition menyebabkan pelanggaran unique constraint pada kode, THEN THE API Handler SHALL retry generate kode maksimal 3 kali; IF masih gagal setelah 3 retry, THEN THE API Handler SHALL mengembalikan error eksplisit tanpa menyimpan data parsial.
5. IF kode pelanggan melewati `PL9999`, THEN THE API Handler SHALL melanjutkan ke 5 digit (`PL10000`) tanpa error.
6. WHEN record pelanggan di-update, THEN THE `code` SHALL bersifat immutable; IF request body update memuat field `code`, THEN THE API Handler SHALL mengabaikannya.

### Requirement 3: Form Tambah & Ubah Pelanggan (Validasi)

**User Story:** Sebagai Admin, saya ingin form tambah/ubah pelanggan dengan validasi lengkap, sehingga data yang tersimpan bersih dan konsisten.

#### Acceptance Criteria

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

### Requirement 4: Dropdown Wilayah Berjenjang (Searchable)

**User Story:** Sebagai Admin, saya ingin memilih wilayah pelanggan melalui dropdown berjenjang yang searchable, sehingga alamat pelanggan terstruktur dan akurat.

#### Acceptance Criteria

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

### Requirement 5: Dropdown Grup Pelanggan & Tipe Potongan

**User Story:** Sebagai Admin, saya ingin memilih grup pelanggan dan tipe potongan, sehingga pelanggan terhubung ke kebijakan diskon yang benar.

#### Acceptance Criteria

1. THE Dropdown Grup Pelanggan SHALL menampilkan daftar grup pelanggan milik tenant dari master data `customer_groups` (code + name), difilter pada `tenantId` dari payload JWT server-side, terurut menaik berdasarkan kolom `name` (A→Z), dan hanya mencakup baris dengan `deletedAt` bernilai NULL (definisi "aktif"), dimuat via API/hook existing di `src/features/customer-groups`.
2. IF tenant belum memiliki satu pun grup pelanggan aktif (`deletedAt` NULL), THEN THE Dropdown SHALL menampilkan empty-state dengan aksi menuju halaman Grup Pelanggan.
3. THE Dropdown Tipe Potongan SHALL berisi dua opsi berlabel persis: "Pot. Grup Per Item" (nilai `PER_ITEM`) dan "Pot. Grup Per Faktur" (nilai `PER_FAKTUR`).
4. IF Admin menekan submit tanpa memilih Tipe Potongan, THEN THE Form SHALL menolak submit, menampilkan pesan error di bawah field Tipe Potongan berisi teks "Tipe potongan wajib dipilih", tanpa mengirim request ke backend, dan seluruh isian form lain dipertahankan.
5. IF Admin menekan submit tanpa memilih Grup Pelanggan, THEN THE Form SHALL menolak submit, menampilkan pesan error di bawah field Grup Pelanggan berisi teks "Grup pelanggan wajib dipilih", tanpa mengirim request ke backend, dan seluruh isian form lain dipertahankan.
6. WHEN record pelanggan disimpan, THE API Handler SHALL menyimpan `discountType` sebagai enum `PER_ITEM` atau `PER_FAKTUR` dan `customerGroupId` yang tidak NULL (kolom wajib, bukan nullable).
7. IF nilai `discountType` pada request bukan `PER_ITEM` atau `PER_FAKTUR`, THEN THE Backend SHALL menolak seluruh request secara atomik: tidak ada field yang tersimpan, tidak ada record pelanggan dibuat atau diubah, dan handler mengembalikan error yang menunjukkan field `discountType` tidak valid beserta nilai yang ditolak.
8. IF nilai `customerGroupId` pada request NULL, kosong, atau merujuk grup milik tenant lain / grup dengan `deletedAt` tidak NULL, THEN THE Backend SHALL menolak seluruh request secara atomik: tidak ada field yang tersimpan, dan handler mengembalikan error yang menunjukkan field `customerGroupId` tidak valid.
9. THE Tampilan daftar pelanggan SHALL menampilkan nama grup pelanggan dan tipe potongan (label "Per Item" / "Per Faktur") pada setiap baris; baris dengan `customerGroupId` NULL atau tidak ditemukan SHALL menampilkan "-" pada kolom grup pelanggan.

### Requirement 6: List, Search, & Pagination Master Pelanggan

**User Story:** Sebagai Admin, saya ingin halaman daftar pelanggan dengan pencarian dan pagination, sehingga saya dapat menemukan pelanggan dengan cepat.

#### Acceptance Criteria

1. WHEN Admin membuka halaman `/pelanggan` (group menu "Master Data", role admin, entry di `RetailShell`), THE Halaman SHALL menampilkan tabel pelanggan dengan kolom: Kode, Nama, No. Handphone, Email, Wilayah, Grup, Tipe Potongan, dan aksi Ubah/Hapus, serta indikator total baris pelanggan aktif tenant.
2. WHEN Admin mengetik kata kunci pada search box, THE Sistem SHALL menunggu hingga tidak ada ketikan selama 300 milidetik sebelum menjalankan query, dan THE API Handler SHALL memfilter baris berdasarkan kode, nama, no. handphone, atau email secara case-insensitive; IF kata kunci tidak menghasilkan satu pun baris, THEN THE Tabel SHALL menampilkan pesan bahwa tidak ada pelanggan yang cocok beserta tombol reset filter.
3. THE Tabel SHALL mendukung sorting pada kolom Kode dan Nama, dan pagination server-side dengan ukuran halaman dapat dipilih (10/25/50). WHERE Admin belum mengubah urutan atau filter, THE Tabel SHALL menampilkan urutan default Kode ascending, halaman 1, ukuran halaman 25, beserta total jumlah record dan total halaman.
4. WHILE Admin terautentikasi dengan JWT valid, THE API Handler query daftar pelanggan SHALL selalu memfilter `tenantId` dari payload JWT dan `deletedAt IS NULL`, dengan batas waktu respons API 500 milidetik pada dataset hingga 10.000 record pelanggan. IF JWT tidak valid atau kedaluwarsa, THEN THE API Handler SHALL menolak permintaan dengan respons error indikasi autentikasi gagal tanpa mengungkapkan data pelanggan apa pun.
5. WHEN pengguna non-admin mengakses halaman `/pelanggan` atau API daftar pelanggan, THEN THE Sistem SHALL menolak akses dengan respons error indikasi akses ditolak, tanpa menampilkan data pelanggan.
6. WHEN Admin mengosongkan kata kunci setelah sebelumnya memfilter, THEN THE Tabel SHALL kembali menampilkan daftar penuh; hasil filter search `q` SELALU subset dari daftar penuh.
7. WHEN Admin klik Ubah pada satu baris, THE Form Edit SHALL terbuka dengan seluruh field terisi dari data record (round-trip identik). IF record yang diambil ternyata telah di-soft-delete (`deletedAt` terisi) sebelum form dibuka, THEN THE Sistem SHALL menampilkan error indikasi record tidak lagi tersedia dan menolak penyimpanan perubahan.

### Requirement 7: CRUD API & Multi-Tenant Isolation

**User Story:** Sebagai Owner, saya ingin data pelanggan terisolasi per tenant dan hanya dikelola lewat API tervalidasi, sehingga keamanan data multi-tenant terjaga.

#### Acceptance Criteria

1. THE API Handler untuk create/update/list/delete pelanggan SHALL mengekstrak `tenantId` dari server-verified JWT dan mengabaikan nilai `tenantId` apabila ditemukan di request body, tanpa mengembalikan error atas keberadaannya.
2. WHEN Admin membuat pelanggan, THE API Handler SHALL memvalidasi payload dengan Zod schema backend (nama wajib maks. 255 karakter, phone 10–13 digit numerik, email format RFC 5321 opsional, `discountType` enum salah satu dari: `PER_ITEM` | `PER_FAKTUR`) dan menolak payload tidak valid dengan HTTP 400 beserta daftar field yang gagal validasi beserta alasannya.
3. WHEN create sukses, THE API Handler SHALL mengembalikan HTTP 201 dengan body JSON yang memuat minimal field: `id`, `code` (auto-generated server), `name`, `phone`, `email`, `discountType`, `customerGroupId`, `tenantId`, dan `createdAt`.
4. WHEN Admin mengubah pelanggan milik tenant lain (id tidak ditemukan di tenant JWT), THE API Handler SHALL mengembalikan HTTP 404 tanpa membocorkan keberadaan record.
5. WHEN backend menerima `code` dari request body pada create/update, THE API Handler SHALL mengabaikannya; kode hanya dihasilkan server.
6. THE API Handler SHALL menyertakan kondisi `tenantId` = nilai dari JWT pada setiap query Prisma where-clause untuk operasi update/list/delete; request dengan tenant A tidak boleh menghasilkan pembacaan, perubahan, atau penghapusan record milik tenant B.
7. IF duplikasi `code` terjadi akibat race condition, THEN THE API Handler SHALL mengandalkan unique constraint database dan mengembalikan HTTP 409 dengan body JSON yang menyebutkan field yang duplikat (`code`).

### Requirement 8: Soft Delete

**User Story:** Sebagai Admin, saya ingin menghapus pelanggan tanpa kehilangan data historis, sehingga integritas referensi transaksi tetap terjaga.

#### Acceptance Criteria

1. WHEN Admin menghapus pelanggan milik tenant-nya, THE API Handler SHALL menandai record dengan `deletedAt` diisi timestamp server saat ini via Prisma `updateMany` yang memfilter `tenantId` (dari JWT) dan `id` record, tanpa menjalankan perintah `DELETE` SQL, lalu mengembalikan respons sukses berisi record dengan `deletedAt` terisi.
2. IF `id` pelanggan tidak ditemukan pada tenant JWT (termasuk record milik tenant lain atau record yang sudah soft-deleted), THEN THE API Handler SHALL mengembalikan HTTP 404 tanpa membocorkan keberadaan record.
3. THE Semua query aktif — list `/pelanggan`, pencarian, dropdown Grup Pelanggan di form pelanggan, dan pemilihan pelanggan di POS — SHALL memfilter `deletedAt IS NULL` sehingga record ter-soft-delete tidak pernah tampil; IF record soft-deleted diakses langsung by `id` untuk edit, THEN THE API Handler SHALL mengembalikan HTTP 404.
4. IF pelanggan masih direferensikan oleh transaksi aktif, THEN THE API Handler SHALL tetap mengizinkan soft delete, karena transaksi historis mempertahankan snapshot referensi (nama, kode) pelanggan pada saat transaksi dibuat; record transaksi tidak berubah setelah pelanggan di-soft-delete.
5. WHEN Admin menekan aksi Hapus, THE UI SHALL menampilkan dialog konfirmasi berisi nama pelanggan; request delete HANYA dikirim setelah Admin mengonfirmasi; WHEN Admin membatalkan dialog, THEN tidak ada request yang dikirim dan record tetap tampil.
6. WHEN soft delete berhasil, THE UI SHALL menghilangkan baris pelanggan dari daftar dalam waktu maksimal 1 detik tanpa reload penuh halaman, dan menampilkan indikasi sukses.
7. THE Soft Delete bersifat idempotent: WHEN request delete dikirim untuk record yang `deletedAt`-nya sudah terisi, THEN THE API Handler SHALL mengembalikan respons sukses TANPA mengubah nilai `deletedAt`, `updatedAt`, maupun field lain pada record (f(f(x)) = f(x)).
8. WHEN pelanggan dihapus, THE Kode Pelanggan-nya tidak di-generate ulang untuk pelanggan baru; sequence kode berlanjut dari kode numerik terbesar yang pernah ada di tenant, termasuk pelanggan yang sudah soft-deleted (konsisten dengan Requirement 2).

### Requirement 9: Integrasi Menu & Navigasi Master Data

**User Story:** Sebagai Admin, saya ingin menu Pelanggan muncul di grup Master Data, sehingga saya dapat mengakses fitur dengan konsisten.

#### Acceptance Criteria

1. THE RetailShell Navigation SHALL menambahkan entry "Pelanggan" (route `/pelanggan`, icon `Users` dari lucide, group "Master Data", roles `['admin']`) berdampingan dengan entry Produk, Satuan, Jenis, Merek, dan Grup Pelanggan.
2. IF pengguna memiliki role kasir, THEN THE menu "Pelanggan" SHALL tidak tampil pada navigasi.
3. THE Halaman `/pelanggan` SHALL menampilkan elemen observable: header dengan judul dan deskripsi, tombol "Tambah Pelanggan", serta tabel daftar pelanggan, dengan layout dan styling konsisten dengan halaman `/merek` dan `/grup-pelanggan`.
4. WHEN pengguna non-admin mengakses route `/pelanggan` atau API pelanggan, THEN THE route guard SHALL menolak akses (respons 403 atau redirect) tanpa menampilkan data pelanggan.
5. WHEN admin membuka menu "Pelanggan", THEN THE halaman SHALL ter-render dalam waktu kurang dari 2 detik (happy path).

### Requirement 10: Kompatibilitas Sync Engine (Persiapan)

**User Story:** Sebagai Owner, saya ingin master pelanggan siap disinkronkan, sehingga POS offline dapat memilih pelanggan saat transaksi.

#### Acceptance Criteria

1. WHEN klien mengirim permintaan `GET /api/sync` dengan parameter `lastPulledAt`, THE Sync Pull Phase SHALL mengembalikan record pelanggan dalam kelompok `created`, `updated`, dan `deleted` yang di-filter berdasarkan `tenantId` yang diekstrak dari JWT (bukan dari request body), mencakup hanya record dengan `updatedAt > lastPulledAt` untuk kelompok `created`/`updated` dan record dengan `deletedAt > lastPulledAt` (tidak null) untuk kelompok `deleted`.
2. WHEN Sync Pull Phase mengirim record pelanggan ke klien, THE System SHALL memastikan setiap record menggunakan UUID sebagai `id` sehingga upsert idempoten (insert jika belum ada, update jika sudah ada berdasarkan `id` yang sama), mengikuti pola sync master data yang sudah ada.
3. THE Scope fitur ini TIDAK mencakup perubahan perilaku POS terkait penerapan potongan per item maupun per faktur pada transaksi; Design Document SHALL mencatat integrasi lanjutan ini sebagai setidaknya tiga poin integrasi berikut: (a) model data CartItem yang perlu menerima field `customerId`, (b) logika kalkulasi diskon berbasis pelanggan di backend, dan (c) tampilan pemilih pelanggan di antarmuka POS.
4. IF implementasi sync pelanggan belum lengkap pada fase ini, THEN THE Design Document SHALL mencatat minimal empat poin integrasi yang diperlukan: (a) skema tabel `customers` di database beserta indeks `tenantId`, (b) endpoint Pull `/api/sync` yang sudah mendukung entitas `customers`, (c) model WatermelonDB lokal untuk tabel `customers`, dan (d) komponen UI pemilih pelanggan di POS, sehingga tidak ada pekerjaan tersembunyi.
5. IF permintaan `GET /api/sync` mengandung JWT yang tidak valid, kedaluwarsa, atau tidak menyertakan `tenantId`, THEN THE System SHALL menolak permintaan tersebut dengan respons error yang mengindikasikan kegagalan autentikasi, tanpa mengembalikan data pelanggan apapun, dan tanpa mengubah state data di server.

---
## Catatan Out of Scope
1. Perilaku penerapan Tipe Potongan di POS (per item vs per faktur) — integrasi lanjutan.
2. Pemilihan pelanggan pada transaksi POS / UI POS.
3. Riwayat transaksi per pelanggan, laporan loyalitas, atau poin.
4. CRUD wilayah itu sendiri (sudah ada di `src/features/wilayah`).
5. CRUD customer groups (sudah ada di `src/features/customer-groups`).
