# Requirements Document

## Introduction

Fitur Master Data Satuan menambahkan manajemen Unit of Measure (UoM) ke dalam aplikasi POS retail offline-first. Saat ini kolom `unit` pada tabel `products` adalah free-text string tanpa validasi. Fitur ini memperkenalkan tabel `units` baru sebagai master data per-tenant, mengubah relasi `products.unit` menjadi foreign key tervalidasi, dan menyediakan halaman CRUD inline di sidebar grup "Master Data" yang dapat diakses oleh Admin.

Data satuan disimpan secara offline-first menggunakan WatermelonDB dan disinkronisasi ke PostgreSQL melalui mekanisme sync yang sudah ada. Migrasi diperlukan untuk memindahkan data free-text `unit` yang sudah ada ke referensi foreign key.

## Glossary

- **Unit**: Satu record satuan pengukuran, terdiri dari kode unik dan keterangan opsional, cakupannya per tenant.
- **Unit_Table**: Tabel UI yang menampilkan daftar Unit dan mendukung pengeditan inline per baris.
- **Inline_Editor**: Mekanisme edit/tambah langsung di dalam baris tabel tanpa membuka modal atau popup terpisah.
- **UoM_Service**: Lapisan backend (Next.js API Route) yang menangani operasi CRUD untuk Unit.
- **Sync_Engine**: Mekanisme WatermelonDB pull/push yang sudah ada untuk sinkronisasi data antara frontend dan backend.
- **Tenant**: Organisasi/toko yang menjadi pemilik data dalam sistem multi-tenant.
- **Soft_Delete**: Penandaan record sebagai dihapus menggunakan kolom `deletedAt` tanpa menghapus baris dari database.
- **Migration**: Skrip Prisma yang mengubah skema database dan memigrasikan data yang sudah ada.
- **Seed_Data**: Data satuan bawaan yang diisi otomatis saat tenant baru dibuat atau saat migrasi awal.

## Requirements

### Requirement 1: Navigasi Sidebar — Grup Master Data

**User Story:** Sebagai Admin, saya ingin melihat menu "Satuan" di sidebar dalam grup "Master Data", sehingga saya dapat mengakses manajemen satuan dengan mudah dari halaman mana pun.

#### Acceptance Criteria

1. THE RetailShell SHALL menampilkan grup navigasi baru bernama "Master Data" setelah grup "Operasional" dan sebelum grup "Analitik".
2. WHEN grup "Master Data" dirender, THE RetailShell SHALL menampilkan tepat satu item navigasi berlabel "Satuan" dengan href `/satuan` dan ikon dari library yang sama dengan item navigasi lainnya.
3. IF pengguna memiliki role `admin`, THE RetailShell SHALL menampilkan item navigasi "Satuan" di sidebar.
4. IF pengguna memiliki role `kasir` atau `owner`, THE RetailShell SHALL tidak merender elemen DOM untuk item navigasi "Satuan" di sidebar.
5. WHEN pengguna berada di halaman `/satuan` atau sub-path-nya, THE RetailShell SHALL menerapkan kelas visual aktif yang identik dengan item navigasi aktif lainnya dan menambahkan atribut `aria-current="page"` pada elemen navigasi tersebut.
6. WHILE nilai `userRole` belum selesai diresolvasi dari token, THE RetailShell SHALL tidak merender item navigasi berbasis role sehingga tidak ada flash-of-wrong-content.

---

### Requirement 2: Tampilan Halaman Satuan

**User Story:** Sebagai Admin, saya ingin melihat semua satuan dalam tabel dua kolom, sehingga saya dapat memahami data satuan yang tersedia sekaligus status setiap entri.

#### Acceptance Criteria

1. WHEN Unit_Table merender baris data, THE Unit_Table SHALL menampilkan kolom "Satuan" berisi kode satuan (maks 50 karakter) dan kolom "Keterangan" berisi deskripsi opsional (maks 100 karakter); jika kolom "Keterangan" kosong, sel tersebut ditampilkan sebagai teks "-".
2. THE Unit_Table SHALL menampilkan kolom aksi di ujung kanan setiap baris untuk operasi Edit dan Hapus.
3. WHEN halaman `/satuan` dimuat pertama kali, THE Unit_Table SHALL menampilkan data dari WatermelonDB lokal tanpa menunggu respons jaringan.
4. WHEN WatermelonDB lokal mengandung satu atau lebih record Unit aktif, THE Unit_Table SHALL menampilkan seluruh record tersebut termasuk Seed_Data bawaan (pcs, lusin, karton, kg, gram, liter, ml, botol, pak, kodi) yang telah disinkronisasi pada siklus pull pertama.
5. WHEN WatermelonDB lokal tidak mengandung record Unit aktif sama sekali, THE Unit_Table SHALL menampilkan pesan kosong "Belum ada satuan. Tambahkan satuan pertama." beserta tombol "Tambah Satuan" yang identik dengan tombol tambah di atas tabel.

---

### Requirement 3: Tambah Satuan Baru Secara Inline

**User Story:** Sebagai Admin, saya ingin menambah satuan baru langsung di dalam tabel tanpa membuka modal, sehingga alur kerja input data saya tetap cepat dan tidak terganggu.

#### Acceptance Criteria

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

### Requirement 4: Edit Satuan Secara Inline

**User Story:** Sebagai Admin, saya ingin mengedit data satuan langsung di baris tabel, sehingga saya tidak perlu berpindah halaman untuk melakukan koreksi.

#### Acceptance Criteria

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

### Requirement 5: Hapus Satuan (Soft Delete)

**User Story:** Sebagai Admin, saya ingin menghapus satuan yang tidak digunakan lagi, sehingga daftar satuan tetap bersih tanpa merusak data transaksi historis.

#### Acceptance Criteria

1. WHEN Admin mengklik tombol Hapus pada suatu baris, THE Unit_Table SHALL menampilkan dialog konfirmasi yang memuat nama/kode satuan yang akan dihapus beserta tombol Konfirmasi dan Batal.
2. WHEN Admin mengonfirmasi penghapusan, THE UoM_Service SHALL melakukan Soft_Delete dengan mengisi kolom `deletedAt` pada record Unit, menghapus baris tersebut dari tampilan daftar, dan menampilkan notifikasi sukses.
3. WHEN sebuah Unit telah di-soft delete, THE Unit_Table SHALL tidak lagi menampilkan Unit tersebut dalam daftar maupun dalam dropdown selector di formulir lain.
4. IF Unit yang akan dihapus masih digunakan oleh satu atau lebih record `products` aktif (di mana `deletedAt IS NULL`), THEN THE UoM_Service SHALL menolak penghapusan, mempertahankan record Unit tidak berubah, dan menampilkan pesan error yang menyebutkan jumlah produk yang masih menggunakan satuan tersebut.
5. WHEN Admin membatalkan konfirmasi hapus, THE Unit_Table SHALL tetap menampilkan baris tersebut tanpa perubahan.

---

### Requirement 6: Validasi Keunikan Kode Satuan

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode satuan dalam tenant yang sama, sehingga data referensi tetap konsisten.

#### Acceptance Criteria

1. THE UoM_Service SHALL memastikan kombinasi `tenantId` dan kode satuan (case-insensitive) bersifat unik dalam tabel `units`, dengan mengecualikan record Unit itu sendiri saat validasi edit.
2. WHEN Admin menyimpan Unit baru dengan kode yang sudah dimiliki Unit lain dalam tenant yang sama, THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang mengindikasikan kode satuan sudah digunakan.
3. WHEN Admin menyimpan perubahan Unit yang sudah ada dengan kode yang sudah dimiliki Unit lain dalam tenant yang sama, THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang mengindikasikan kode satuan sudah digunakan.
4. IF validasi keunikan gagal, THEN THE Inline_Editor SHALL menampilkan pesan error tersebut di bawah kolom "Satuan" tanpa menutup baris, dengan mempertahankan seluruh data yang telah diisi pada baris tersebut.
5. WHEN Admin mengubah nilai pada kolom "Satuan" setelah pesan error keunikan ditampilkan, THE Inline_Editor SHALL menghapus pesan error tersebut.

---

### Requirement 7: Skema Database — Tabel `units` Baru

**User Story:** Sebagai Developer, saya ingin tabel `units` di PostgreSQL memiliki struktur yang benar dan terintegrasi dengan model multi-tenant yang sudah ada, sehingga data satuan tersimpan dengan konsisten.

#### Acceptance Criteria

1. THE Migration SHALL membuat tabel `units` dengan kolom: `id` (UUID, PK), `tenantId` (UUID, FK ke `tenants`), `code` (VarChar 50), `name` (VarChar 100, opsional), `createdAt`, `updatedAt`, `deletedAt`.
2. THE Migration SHALL membuat unique constraint pada kombinasi `(tenantId, code)` di tabel `units`.
3. THE Migration SHALL membuat composite index pada kolom `(tenantId, deletedAt)` di tabel `units`.
4. THE Migration SHALL menambahkan kolom `unitId` (UUID, nullable, FK ke `units`) ke tabel `products` sebagai kolom transisi sebelum migrasi data selesai.
5. WHEN Migration dijalankan pada database dengan data produk yang sudah ada, THE Migration SHALL mengisi kolom `unitId` pada setiap produk yang belum memiliki `unitId` dengan mencocokkan nilai kolom `unit` (case-insensitive) terhadap kolom `code` di tabel `units` dalam tenant yang sama, mengutamakan record `units` yang sudah ada dari Seed_Data sebelum membuat record baru.
6. WHEN pencocokan case-insensitive tidak ditemukan untuk suatu produk, THE Migration SHALL membuat record `units` baru dengan `code` berisi nilai `unit` yang dinormalisasi menjadi huruf kecil (lowercase), `name` bernilai NULL, dan `tenantId` yang sesuai, lalu mengisi `unitId` produk dengan `id` record baru tersebut.
7. IF kolom `unit` pada suatu record `products` bernilai NULL atau string kosong, THEN THE Migration SHALL membiarkan kolom `unitId` pada produk tersebut tetap NULL tanpa membuat record `units` baru.

---

### Requirement 8: Migrasi Kolom `unit` di Tabel `products`

**User Story:** Sebagai Developer, saya ingin kolom `unit` pada tabel `products` bermigrasi dari free-text menjadi foreign key ke tabel `units`, sehingga integritas referensial terjaga.

#### Acceptance Criteria

1. WHEN semua record `products` telah memiliki nilai `unitId` yang tidak NULL dan merujuk ke record yang ada di tabel `units`, THE Migration SHALL membuat foreign key constraint dari `products.unitId` ke `units.id`.
2. IF satu atau lebih record `products` masih memiliki nilai `unitId` NULL atau tidak valid saat langkah penghapusan kolom dieksekusi, THEN THE Migration SHALL membatalkan langkah tersebut dan mengembalikan error yang menunjukkan jumlah record yang belum termigrasi.
3. WHEN semua record `products` telah terverifikasi memiliki `unitId` valid sesuai Kriteria 1, THE Migration SHALL menghapus kolom `unit` (free-text) dari tabel `products` dalam migration step yang terpisah dari langkah pembuatan FK constraint.
4. THE Prisma_Schema SHALL memperbarui model `Product` dengan mengganti field `unit String` menjadi field `unitId String @db.Uuid` (non-nullable) dan relasi `unit Unit @relation(...)`, setelah migration step penghapusan kolom `unit` selesai dieksekusi.
5. IF `unitId` yang dikirim saat membuat atau memperbarui produk tidak ditemukan di tabel `units`, atau merujuk ke record `units` yang telah di-soft delete, atau merujuk ke record `units` milik tenant lain, THEN THE UoM_Service SHALL menolak operasi dan mengembalikan pesan error yang menunjukkan bahwa satuan tidak valid, tanpa menyimpan perubahan pada record produk.
6. WHEN produk dikirim ke frontend melalui API atau sync, THE Sync_Engine SHALL menyertakan nilai `unitCode` (kolom `code` dari record `units` yang dirujuk) dan `unitName` (kolom `name` dari record `units` yang dirujuk) dalam payload produk.

---

### Requirement 9: WatermelonDB Model untuk Offline-First

**User Story:** Sebagai Developer, saya ingin model WatermelonDB untuk `units` terdefinisi dengan benar agar halaman Satuan berfungsi secara offline dan dapat disinkronisasi.

#### Acceptance Criteria

1. THE Sync_Engine SHALL mendefinisikan model `Unit` di WatermelonDB dengan kolom string: `tenant_id`, `code`, `name`; dan kolom number: `deleted_at`, `created_at`, `updated_at` — sehingga sync engine dapat membandingkan timestamp perubahan antar perangkat.
2. WHEN Sync_Engine menarik data dari backend (`GET /api/sync`), THE Sync_Engine SHALL menyertakan tabel `units` dalam respons `created`, `updated`, dan `deleted` records, di mana setiap record hanya dikembalikan jika `tenantId`-nya sesuai dengan nilai `tenantId` dari JWT yang tervalidasi.
3. WHEN Sync_Engine mendorong data ke backend (`POST /api/sync`), THE Sync_Engine SHALL mengirimkan perubahan lokal tabel `units` dalam tiga array terpisah: `created` (record baru belum pernah disinkronkan), `updated` (record yang diubah sejak pull terakhir), dan `deleted` (array ID record yang dihapus secara lokal).
4. WHEN Admin melakukan soft-delete pada record Unit secara lokal, THE Sync_Engine SHALL memanggil `markAsDeleted()` pada record tersebut di WatermelonDB sehingga record masuk ke array `deleted` pada siklus push berikutnya — dan THE UoM_Service SHALL mengisi kolom `deletedAt` pada record yang sesuai di PostgreSQL saat menerima push.
5. WHILE perangkat dalam mode offline, THE Unit_Table SHALL menampilkan dan mengizinkan perubahan data satuan dari WatermelonDB lokal tanpa memerlukan koneksi jaringan.
6. WHEN koneksi jaringan pulih, THE Sync_Engine SHALL mendorong semua perubahan tabel `units` yang tertunda ke backend dalam satu siklus push berikutnya.

---

### Requirement 10: Seed Data Satuan Bawaan

**User Story:** Sebagai Admin yang baru mendaftarkan tenant, saya ingin satuan-satuan umum sudah tersedia sejak awal, sehingga saya tidak perlu menginput data dasar secara manual.

#### Acceptance Criteria

1. WHEN tenant baru dibuat, THE UoM_Service SHALL otomatis membuat Seed_Data berisi 10 satuan bawaan di tabel `units` untuk tenant tersebut, dengan pasangan `code`/`name` berikut: `pcs`/`Pieces / Satuan`, `lusin`/`Lusin (12 pcs)`, `karton`/`Karton`, `kg`/`Kilogram`, `gram`/`Gram`, `liter`/`Liter`, `ml`/`Mililiter`, `botol`/`Botol`, `pak`/`Pak / Paket`, `kodi`/`Kodi (20 pcs)`.
2. WHEN Admin menghapus salah satu Seed_Data, THE UoM_Service SHALL memproses penghapusan sesuai aturan Requirement 5 — tidak dapat dihapus jika `deletedAt IS NULL` pada produk yang merujuknya.
3. WHEN seed data dijalankan, THE UoM_Service SHALL melewati pembuatan record untuk `code` yang sudah ada dalam tenant tersebut sehingga operasi bersifat idempotent dan aman dijalankan ulang.
4. IF proses seed gagal saat pembuatan tenant baru, THEN THE UoM_Service SHALL membatalkan seluruh transaksi pembuatan tenant dan mengembalikan error yang mengindikasikan kegagalan inisialisasi data satuan.
5. WHEN database diinisialisasi untuk tenant yang sudah ada (migrasi), THE Migration SHALL menjalankan Seed_Data untuk memastikan satuan bawaan tersedia sebelum pencocokan data produk lama.
