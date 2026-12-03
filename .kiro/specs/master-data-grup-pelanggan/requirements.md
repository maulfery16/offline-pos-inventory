# Requirements Document

## Introduction

Fitur Master Data Grup Pelanggan menambahkan manajemen Customer Group ke dalam aplikasi POS retail offline-first. Grup pelanggan digunakan untuk mengklasifikasikan pelanggan ke dalam segmen seperti Silver, Bronze, Gold, dengan dua atribut utama yang mempengaruhi transaksi: persentase potongan harga (discount) dan level harga (price level). Halaman ini ditambahkan ke dalam sidebar grup "Master Data" dan hanya dapat diakses oleh Admin.

Data grup pelanggan disimpan secara offline-first menggunakan WatermelonDB dan disinkronisasi ke PostgreSQL melalui mekanisme sync yang sudah ada. Skema disiapkan untuk mendukung relasi ke tabel `customers` di masa depan (feature tersebut belum termasuk dalam spesifikasi ini). Potongan harga dari grup pelanggan akan mempengaruhi kalkulasi transaksi pada halaman `/kasir`.

## Glossary

- **CustomerGroup**: Satu record grup pelanggan, terdiri dari kode unik, nama grup, persentase potongan, dan level harga, cakupannya per tenant.
- **CustomerGroup_Table**: Tabel UI yang menampilkan daftar CustomerGroup dan mendukung pengeditan inline per baris.
- **Inline_Editor**: Mekanisme edit/tambah langsung di dalam baris tabel tanpa membuka modal atau popup terpisah.
- **CustomerGroup_Service**: Lapisan backend (Next.js API Route) yang menangani operasi CRUD untuk CustomerGroup.
- **Sync_Engine**: Mekanisme WatermelonDB pull/push yang sudah ada untuk sinkronisasi data antara frontend dan backend.
- **Tenant**: Organisasi/toko yang menjadi pemilik data dalam sistem multi-tenant.
- **Soft_Delete**: Penandaan record sebagai dihapus menggunakan kolom `deletedAt` tanpa menghapus baris dari database.
- **Potongan**: Persentase diskon yang diberikan ke grup pelanggan, dinyatakan dalam angka desimal (misalnya, `0.5` berarti potongan 0.5%). Nilai ini digunakan dalam kalkulasi subtotal transaksi di halaman `/kasir`.
- **Level_Harga**: Angka integer positif (misalnya 1, 2, 3) yang merepresentasikan tier harga. Dipersiapkan untuk penggunaan pricing tier di masa depan.

## Requirements

### Requirement 1: Navigasi Sidebar — Menu Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin melihat menu "Grup Pelanggan" di sidebar dalam grup "Master Data", sehingga saya dapat mengakses manajemen grup pelanggan dengan mudah dari halaman mana pun.

#### Acceptance Criteria

1. THE RetailShell SHALL menampilkan item navigasi berlabel "Grup Pelanggan" di dalam grup "Master Data" pada sidebar, diposisikan setelah item "Merek" dan sebelum grup navigasi "Transaksi".
2. THE RetailShell SHALL menggunakan ikon `Users` dari library Lucide dengan ukuran dan stroke yang sama dengan sibling item navigasi Master Data lainnya, dan href `/grup-pelanggan`.
3. IF pengguna memiliki role `admin`, THE RetailShell SHALL menampilkan item navigasi "Grup Pelanggan" di sidebar.
4. IF pengguna tidak memiliki role `admin`, THE RetailShell SHALL tidak merender elemen DOM untuk item navigasi "Grup Pelanggan" di sidebar.
5. WHEN pengguna berada di halaman `/grup-pelanggan`, THE RetailShell SHALL menerapkan kelas active state yang sama dengan yang digunakan oleh item navigasi aktif lainnya dan menambahkan atribut `aria-current="page"` pada elemen `<a>` navigasi tersebut.
6. WHILE nilai `userRole` belum selesai diresolvasi dari token, THE RetailShell SHALL tidak merender item navigasi berbasis role sehingga tidak ada flash-of-wrong-content.

---

### Requirement 2: Tampilan Halaman Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin melihat semua grup pelanggan dalam tabel empat kolom, sehingga saya dapat memahami data klasifikasi pelanggan beserta ketentuan diskon dan level harga masing-masing.

#### Acceptance Criteria

1. WHEN CustomerGroup_Table merender baris data, THE CustomerGroup_Table SHALL menampilkan empat kolom: "Kode" (kode unik, maks 20 karakter), "Grup" (nama grup, maks 100 karakter), "Potongan" (persentase diskon, dua desimal, diformat dengan simbol `%`), dan "Level Harga" (integer positif).
2. THE CustomerGroup_Table SHALL menampilkan kolom aksi di ujung kanan setiap baris dengan tombol Edit dan Hapus.
3. WHEN halaman `/grup-pelanggan` dimuat pertama kali, THE CustomerGroup_Table SHALL menampilkan data dari WatermelonDB lokal dalam waktu kurang dari 500ms sejak komponen ter-mount, tanpa menunggu respons jaringan.
4. WHEN WatermelonDB lokal tidak mengandung record CustomerGroup dengan `deletedAt IS NULL` sama sekali, THE CustomerGroup_Table SHALL menampilkan pesan kosong "Belum ada grup pelanggan. Tambahkan grup pertama." beserta tombol "Tambah Grup" yang identik dengan tombol tambah di atas tabel.
5. THE CustomerGroup_Table SHALL menampilkan seluruh record aktif (`deletedAt IS NULL`) terurut secara ascending berdasarkan kolom "Level Harga", kemudian "Kode" sebagai tiebreaker, terlepas dari mekanisme paginasi yang diterapkan.

---

### Requirement 3: Tambah Grup Pelanggan Baru Secara Inline

**User Story:** Sebagai Admin, saya ingin menambah grup pelanggan baru langsung di dalam tabel tanpa membuka modal, sehingga alur kerja input data saya tetap cepat.

#### Acceptance Criteria

1. THE CustomerGroup_Table SHALL menampilkan tombol "Tambah Grup" di atas tabel di sisi kanan header area.
2. WHEN Admin mengklik tombol "Tambah Grup", THE Inline_Editor SHALL menambahkan baris baru kosong di paling bawah tabel dengan keempat kolom dalam mode input aktif dalam waktu kurang dari 200ms.
3. WHEN baris baru ditambahkan, THE Inline_Editor SHALL memfokuskan kursor ke kolom "Kode" secara otomatis.
4. WHEN Admin menekan tombol Simpan pada baris baru, THE Inline_Editor SHALL memvalidasi seluruh kolom sebelum menyimpan: "Kode" wajib diisi (1–20 karakter alfanumerik dan underscore), "Grup" wajib diisi (1–100 karakter), "Potongan" adalah angka numerik antara 0.00 hingga 100.00 (dua desimal), dan "Level Harga" adalah bilangan bulat dalam rentang 1–999.
5. IF kolom "Kode" kosong atau tidak memenuhi format alfanumerik+underscore saat disimpan, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Kode wajib diisi (maks 20 karakter alfanumerik/underscore)" di bawah kolom tersebut tanpa menutup baris.
6. IF kolom "Grup" kosong saat disimpan, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Nama grup wajib diisi" di bawah kolom tersebut tanpa menutup baris.
7. IF kolom "Potongan" berisi nilai di luar rentang 0.00–100.00, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Potongan harus antara 0 dan 100" tanpa menutup baris.
8. IF kolom "Level Harga" berisi nilai di luar rentang 1–999 atau bukan bilangan bulat, THEN THE Inline_Editor SHALL menampilkan pesan error inline "Level harga harus bilangan bulat 1–999" tanpa menutup baris.
9. IF terdapat beberapa kolom dengan validasi error secara bersamaan, THEN THE Inline_Editor SHALL menampilkan semua pesan error secara serentak dan memfokuskan kursor ke kolom bermasalah pertama (urutan: Kode → Grup → Potongan → Level Harga).
10. WHEN Admin menekan tombol Simpan dengan data valid, THE Inline_Editor SHALL menyimpan CustomerGroup baru ke WatermelonDB lokal dalam waktu kurang dari 500ms dan baris tersebut beralih ke tampilan read-only.
11. WHEN Admin menekan tombol Batal pada baris baru, THE Inline_Editor SHALL menghapus baris input tersebut tanpa menyimpan data.
12. IF terdapat baris input yang sedang aktif (mode tambah atau mode edit), THEN tombol "Tambah Grup" SHALL dinonaktifkan sehingga hanya satu baris dapat dalam mode input secara bersamaan.
13. IF Kode yang diinput sudah digunakan oleh grup lain dalam tenant yang sama, THEN THE Inline_Editor SHALL menampilkan pesan error "Kode sudah digunakan" di bawah kolom "Kode" tanpa menutup baris.

---

### Requirement 4: Edit Grup Pelanggan Secara Inline

**User Story:** Sebagai Admin, saya ingin mengedit data grup pelanggan langsung di baris tabel, sehingga saya tidak perlu berpindah halaman untuk melakukan koreksi.

#### Acceptance Criteria

1. WHEN Admin mengklik tombol Edit pada suatu baris, THE Inline_Editor SHALL mengubah baris tersebut menjadi mode edit dengan keempat kolom (Kode, Grup, Potongan, Level Harga) berubah menjadi input field yang dapat diedit.
2. WHEN baris masuk mode edit, THE Inline_Editor SHALL mempertahankan nilai saat ini (termasuk string kosong atau null) di dalam input field sebagai nilai awal.
3. WHEN baris masuk mode edit, THE Inline_Editor SHALL mengganti tombol Edit dan Hapus dengan tombol Simpan dan Batal.
4. WHEN Admin menekan tombol Simpan pada baris edit, THE Inline_Editor SHALL memvalidasi seluruh kolom dengan aturan yang identik dengan Requirement 3, Kriteria 4.
5. IF validasi pada Kriteria 4 gagal, THEN THE Inline_Editor SHALL menampilkan pesan kesalahan di bawah input field yang bermasalah dan mempertahankan baris dalam mode edit.
6. WHEN Admin menekan tombol Simpan dengan data valid, THE Inline_Editor SHALL memperbarui record CustomerGroup di WatermelonDB lokal dan menampilkan nilai terbaru dalam tampilan read-only dalam waktu maksimal 500 milidetik.
7. IF pembaruan WatermelonDB gagal, THEN THE Inline_Editor SHALL menampilkan notifikasi error yang menjelaskan kegagalan dan mempertahankan baris dalam mode edit dengan data yang telah diinput Admin.
8. WHEN Admin menekan tombol Batal, THE Inline_Editor SHALL membuang perubahan dan mengembalikan baris ke tampilan read-only dengan nilai semula.
9. WHILE satu baris dalam mode edit, THE Inline_Editor SHALL menonaktifkan tombol Edit dan Hapus pada semua baris lain dengan mengubah opacity tombol menjadi 50% dan mengabaikan event klik pada tombol tersebut.

---

### Requirement 5: Hapus Grup Pelanggan (Soft Delete)

**User Story:** Sebagai Admin, saya ingin menghapus grup pelanggan yang tidak digunakan, sehingga daftar tetap bersih tanpa merusak data historis.

#### Acceptance Criteria

1. WHEN Admin mengklik tombol Hapus pada suatu baris, THE CustomerGroup_Table SHALL menampilkan dialog konfirmasi yang memuat nama dan kode grup yang akan dihapus beserta tombol Konfirmasi dan Batal.
2. WHEN Admin mengonfirmasi penghapusan, THE CustomerGroup_Table SHALL menonaktifkan tombol Konfirmasi dan menampilkan indikator loading selama permintaan penghapusan diproses oleh CustomerGroup_Service.
3. IF tidak ada `customers` aktif (`deletedAt IS NULL`) yang merujuk ke CustomerGroup tersebut, THEN THE CustomerGroup_Service SHALL mengisi kolom `deletedAt` dengan timestamp saat ini, menghilangkan baris dari tampilan tabel, menutup dialog, dan menampilkan notifikasi sukses selama 3 detik.
4. IF satu atau lebih `customers` aktif (`deletedAt IS NULL`) masih merujuk ke CustomerGroup tersebut, THEN THE CustomerGroup_Service SHALL menolak penghapusan dan menampilkan pesan error yang menyebutkan bahwa grup tidak dapat dihapus karena masih memiliki pelanggan aktif, tanpa mengubah data.
5. IF CustomerGroup_Service mengembalikan error selain konflik pelanggan aktif (misalnya kegagalan jaringan atau server), THEN THE CustomerGroup_Table SHALL menutup dialog, menampilkan pesan error umum yang mengindikasikan kegagalan operasi, dan mempertahankan baris tersebut di tampilan tanpa perubahan.
6. WHEN Admin membatalkan konfirmasi hapus, THE CustomerGroup_Table SHALL menutup dialog dan tetap menampilkan baris tersebut tanpa perubahan.

---

### Requirement 6: Validasi Keunikan Kode Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode grup dalam tenant yang sama, sehingga data referensi tetap konsisten.

#### Acceptance Criteria

1. IF Admin mencoba menyimpan CustomerGroup dengan kombinasi `tenantId` dan kode yang sudah ada (perbandingan case-insensitive), THEN THE CustomerGroup_Service SHALL menolak operasi, mengecualikan record itu sendiri saat operasi edit.
2. WHEN Admin menyimpan CustomerGroup baru dengan kode yang sudah ada dalam tenant yang sama (perbandingan case-insensitive), THE CustomerGroup_Service SHALL menolak operasi dan mengembalikan HTTP 409 dengan pesan error yang mengindikasikan kode sudah digunakan.
3. WHEN Admin menyimpan perubahan CustomerGroup yang sudah ada dengan kode yang dimiliki grup lain dalam tenant yang sama (perbandingan case-insensitive, mengecualikan record itu sendiri berdasarkan ID), THE CustomerGroup_Service SHALL menolak operasi dan mengembalikan HTTP 409.
4. IF validasi keunikan gagal, THEN THE Inline_Editor SHALL menampilkan pesan error di bawah kolom "Kode" tanpa menutup baris, mempertahankan seluruh nilai field lain di baris yang sama yang sudah diisi oleh Admin.
5. WHEN Admin mengubah nilai pada kolom "Kode" setelah pesan error keunikan ditampilkan, THE Inline_Editor SHALL menghapus pesan error tersebut.

---

### Requirement 7: Skema Database — Tabel `customer_groups`

**User Story:** Sebagai Developer, saya ingin tabel `customer_groups` di PostgreSQL memiliki struktur yang benar dan terintegrasi dengan model multi-tenant, serta mempersiapkan relasi untuk tabel `customers` di masa depan.

#### Acceptance Criteria

1. THE Migration SHALL membuat tabel `customer_groups` dengan kolom: `id` (UUID, PK), `tenantId` (UUID, NOT NULL, FK ke `tenants` dengan ON DELETE CASCADE), `code` (VarChar 20, NOT NULL), `name` (VarChar 100, NOT NULL), `discount` (Decimal(5,2), DEFAULT 0, NOT NULL), `priceLevel` (Integer, NOT NULL), `createdAt` (TimestampTZ, NOT NULL, DEFAULT NOW()), `updatedAt` (TimestampTZ, NOT NULL, DEFAULT NOW()), `deletedAt` (TimestampTZ, nullable).
2. THE Migration SHALL membuat unique constraint pada kombinasi `(tenantId, code)` di tabel `customer_groups`.
3. THE Migration SHALL membuat composite index pada `(tenantId, deletedAt)` di tabel `customer_groups`.
4. IF tabel `customers` sudah ada pada saat migration dijalankan, THEN THE Migration SHALL menambahkan kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) ke tabel `customers`.
5. IF tabel `customers` belum ada pada saat migration dijalankan, THEN THE Migration SHALL membuat file catatan migrasi yang mendokumentasikan bahwa kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) harus ditambahkan ke tabel `customers` ketika tabel tersebut dibuat.
6. THE Prisma_Schema SHALL mendefinisikan model `CustomerGroup` dengan field: `id` (String, @id), `tenantId` (String), `code` (String, @db.VarChar(20)), `name` (String, @db.VarChar(100)), `discount` (Decimal, @db.Decimal(5,2)), `priceLevel` (Int), `createdAt` (DateTime), `updatedAt` (DateTime), `deletedAt` (DateTime?), dan relasi opsional `customers Customer[]`.
7. IF nilai `discount` yang dikirim ke backend berada di luar rentang 0.00–100.00 (inklusif), THEN THE CustomerGroup_Service SHALL menolak operasi, mengembalikan HTTP 400, dan menyertakan pesan error yang menunjukkan batas nilai yang valid.
8. IF nilai `priceLevel` yang dikirim ke backend bukan bilangan bulat dalam rentang 1–99 (inklusif), THEN THE CustomerGroup_Service SHALL menolak operasi, mengembalikan HTTP 400, dan menyertakan pesan error yang menunjukkan batas nilai yang valid.

---

### Requirement 8: WatermelonDB Model untuk Offline-First

**User Story:** Sebagai Developer, saya ingin model WatermelonDB untuk `customer_groups` terdefinisi dengan benar agar halaman Grup Pelanggan berfungsi secara offline dan dapat disinkronisasi.

#### Acceptance Criteria

1. THE Sync_Engine SHALL mendefinisikan model `CustomerGroup` di WatermelonDB dengan kolom string: `tenant_id`, `code`, `name`; kolom number: `discount` (nilai 0.00 hingga 100.00), `price_level` (nilai integer 1 hingga 10), `deleted_at`, `created_at`, `updated_at`; di mana `deleted_at`, `created_at`, dan `updated_at` merepresentasikan Unix timestamp dalam milidetik.
2. WHEN Sync_Engine menarik data dari backend (`GET /api/sync`), THE Sync_Engine SHALL menyertakan tabel `customer_groups` dalam respons `created`, `updated`, dan `deleted` records, di mana setiap record hanya dikembalikan jika `tenantId`-nya sesuai dengan nilai `tenantId` dari JWT yang tervalidasi.
3. IF JWT tidak valid atau tidak menyertakan `tenantId` saat Sync_Engine menarik data, THEN THE Sync_Engine SHALL menolak permintaan pull dengan respons error yang mengindikasikan kegagalan autentikasi dan tidak mengembalikan record `customer_groups` apapun.
4. WHEN Sync_Engine mendorong data ke backend (`POST /api/sync`), THE Sync_Engine SHALL mengirimkan perubahan lokal tabel `customer_groups` dalam tiga array: `created`, `updated`, dan `deleted`.
5. WHEN Admin melakukan soft-delete pada record CustomerGroup secara lokal, THE Sync_Engine SHALL memanggil `markAsDeleted()` pada record tersebut di WatermelonDB sehingga record masuk ke array `deleted` pada siklus push berikutnya.
6. IF `markAsDeleted()` gagal dieksekusi pada record CustomerGroup, THEN THE Sync_Engine SHALL mempertahankan record dalam status semula tanpa memodifikasi data lokal dan menampilkan indikasi error kepada pengguna.
7. WHILE perangkat dalam mode offline, THE CustomerGroup_Table SHALL mengizinkan operasi baca, tambah, ubah, dan soft-delete data dari WatermelonDB lokal tanpa memerlukan koneksi jaringan.
8. WHEN koneksi jaringan pulih, THE Sync_Engine SHALL memulai siklus push untuk semua perubahan tabel `customer_groups` yang tertunda dalam waktu maksimal 30 detik setelah koneksi terdeteksi aktif.

---

### Requirement 9: Integrasi Diskon di Halaman Kasir (/kasir)

**User Story:** Sebagai Kasir, saya ingin sistem secara otomatis menerapkan potongan harga dari grup pelanggan yang dipilih pada transaksi, sehingga harga yang dibayar pelanggan sudah mencerminkan diskon yang berlaku.

#### Acceptance Criteria

1. WHEN transaksi baru dibuat di halaman `/kasir` dan pelanggan dengan CustomerGroup tertentu dipilih, THE POS_Service SHALL mengambil nilai `discount` dari CustomerGroup pelanggan tersebut dari WatermelonDB lokal.
2. IF CustomerGroup yang dirujuk oleh pelanggan tidak ditemukan di WatermelonDB lokal, THEN THE POS_Service SHALL memperlakukan transaksi seolah tidak ada grup pelanggan yang dipilih dan tidak menerapkan diskon apapun.
3. IF nilai `discount` pada CustomerGroup berada di luar rentang 0.00–100.00, THEN THE POS_Service SHALL menolak penerapan diskon tersebut dan menampilkan pesan error yang mengindikasikan data grup tidak valid.
4. WHEN nilai `discount` dari CustomerGroup lebih besar dari 0 dan valid (0.00–100.00), THE POS_Service SHALL menghitung subtotal setelah diskon dengan formula `subtotal_after_discount = subtotal * (1 - discount / 100)`, dibulatkan ke bilangan bulat terdekat (rupiah).
5. THE POS_Service SHALL menampilkan baris "Potongan Grup: [nama_grup] ([persentase]%)" di bawah baris subtotal dan sebelum baris total akhir pada ringkasan transaksi di halaman `/kasir` ketika pelanggan dengan grup berpotongan dipilih.
6. THE POS_Service SHALL menampilkan nilai diskon dalam format nominal rupiah (misalnya "Rp 2.500") pada kolom kanan sejajar dengan label baris potongan grup.
7. WHEN tidak ada pelanggan yang dipilih, atau pelanggan tidak memiliki grup, atau nilai `discount` pada grup adalah 0, THE POS_Service SHALL tidak menampilkan baris potongan dan menghitung total tanpa pengurangan diskon grup.
8. WHEN transaksi dikirim ke backend melalui Sync_Engine, THE Sync_Engine SHALL menyertakan field `customerGroupId` dan `discountAmount` (nilai nominal potongan yang sudah dikalkulasi dalam rupiah) dalam payload transaksi sehingga backend dapat menyimpan rekam jejak diskon yang akurat.
9. IF nilai `discount` pada CustomerGroup berubah setelah pelanggan dipilih tapi sebelum transaksi dikonfirmasi, THEN THE POS_Service SHALL menggunakan nilai `discount` yang diambil pada langkah pertama (saat pelanggan dipilih) untuk kalkulasi transaksi saat ini.

---

### Requirement 10: API Routes untuk CustomerGroup_Service

**User Story:** Sebagai Developer, saya ingin API routes yang aman dan tervalidasi untuk operasi CRUD grup pelanggan, sehingga backend menangani data dengan benar tanpa bergantung pada input klien untuk validasi tenant.

#### Acceptance Criteria

1. THE CustomerGroup_Service SHALL menyediakan endpoint `GET /api/customer-groups` yang mengembalikan HTTP 200 dengan array seluruh record CustomerGroup aktif (`deletedAt IS NULL`) milik tenant yang diidentifikasi dari JWT, terurut ascending berdasarkan `priceLevel` lalu `code`.
2. THE CustomerGroup_Service SHALL menyediakan endpoint `POST /api/customer-groups` yang membuat record baru dan mengembalikan HTTP 201; nilai `tenantId` HARUS diambil dari JWT, bukan dari request body; field yang diterima: `code` (1–20 karakter), `name` (1–100 karakter), `discount` (0.00–100.00), `priceLevel` (1–99 integer).
3. THE CustomerGroup_Service SHALL menyediakan endpoint `PATCH /api/customer-groups/[id]` yang memperbarui record yang ada dan mengembalikan HTTP 200; backend HARUS memverifikasi bahwa record dengan `id` tersebut dimiliki oleh `tenantId` dari JWT sebelum memperbarui; field `code` TIDAK dapat diubah melalui endpoint ini setelah record dibuat.
4. THE CustomerGroup_Service SHALL menyediakan endpoint `DELETE /api/customer-groups/[id]` yang melakukan Soft_Delete dan mengembalikan HTTP 204; backend HARUS memverifikasi kepemilikan tenant dan ketiadaan `customers` aktif yang merujuk sebelum menghapus; jika masih ada pelanggan aktif, mengembalikan HTTP 400 dengan pesan error.
5. IF request ke endpoint manapun tidak menyertakan JWT yang valid, THEN THE CustomerGroup_Service SHALL menolak request dengan HTTP 401.
6. IF request `PATCH` atau `DELETE` menarget `id` yang tidak ditemukan atau bukan milik tenant dari JWT, THEN THE CustomerGroup_Service SHALL mengembalikan HTTP 404.
7. IF request `POST` atau `PATCH` mengandung nilai field yang gagal validasi (rentang, format, keunikan), THEN THE CustomerGroup_Service SHALL mengembalikan HTTP 400 atau HTTP 409 dengan body JSON yang memuat field `error` berisi deskripsi pelanggaran.
8. THE CustomerGroup_Service SHALL memastikan `tenantId` selalu diambil dari JWT payload, bukan dari request body, query string, atau header yang dikontrol klien, pada semua endpoint.
