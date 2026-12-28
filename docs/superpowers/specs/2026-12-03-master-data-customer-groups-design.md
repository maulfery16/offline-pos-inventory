# Master Data Grup Pelanggan (Customer Group) — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/master-data-grup-pelanggan` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-12-03-master-data-customer-groups.md](../plans/2026-12-03-master-data-customer-groups.md).

**Status:** 41 of 42 tasks complete (1 open).

## Requirements

### Introduction

Fitur Master Data Grup Pelanggan menambahkan manajemen Customer Group ke dalam aplikasi POS retail offline-first. Grup pelanggan digunakan untuk mengklasifikasikan pelanggan ke dalam segmen seperti Silver, Bronze, Gold, dengan dua atribut utama yang mempengaruhi transaksi: persentase potongan harga (discount) dan level harga (price level). Halaman ini ditambahkan ke dalam sidebar grup "Master Data" dan hanya dapat diakses oleh Admin.

Data grup pelanggan disimpan secara offline-first menggunakan WatermelonDB dan disinkronisasi ke PostgreSQL melalui mekanisme sync yang sudah ada. Skema disiapkan untuk mendukung relasi ke tabel `customers` di masa depan (feature tersebut belum termasuk dalam spesifikasi ini). Potongan harga dari grup pelanggan akan mempengaruhi kalkulasi transaksi pada halaman `/kasir`.

### Glossary

- **CustomerGroup**: Satu record grup pelanggan, terdiri dari kode unik, nama grup, persentase potongan, dan level harga, cakupannya per tenant.
- **CustomerGroup_Table**: Tabel UI yang menampilkan daftar CustomerGroup dan mendukung pengeditan inline per baris.
- **Inline_Editor**: Mekanisme edit/tambah langsung di dalam baris tabel tanpa membuka modal atau popup terpisah.
- **CustomerGroup_Service**: Lapisan backend (Next.js API Route) yang menangani operasi CRUD untuk CustomerGroup.
- **Sync_Engine**: Mekanisme WatermelonDB pull/push yang sudah ada untuk sinkronisasi data antara frontend dan backend.
- **Tenant**: Organisasi/toko yang menjadi pemilik data dalam sistem multi-tenant.
- **Soft_Delete**: Penandaan record sebagai dihapus menggunakan kolom `deletedAt` tanpa menghapus baris dari database.
- **Potongan**: Persentase diskon yang diberikan ke grup pelanggan, dinyatakan dalam angka desimal (misalnya, `0.5` berarti potongan 0.5%). Nilai ini digunakan dalam kalkulasi subtotal transaksi di halaman `/kasir`.
- **Level_Harga**: Angka integer positif (misalnya 1, 2, 3) yang merepresentasikan tier harga. Dipersiapkan untuk penggunaan pricing tier di masa depan.

### Requirements

#### Requirement 1: Navigasi Sidebar — Menu Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin melihat menu "Grup Pelanggan" di sidebar dalam grup "Master Data", sehingga saya dapat mengakses manajemen grup pelanggan dengan mudah dari halaman mana pun.

##### Acceptance Criteria

1. THE RetailShell SHALL menampilkan item navigasi berlabel "Grup Pelanggan" di dalam grup "Master Data" pada sidebar, diposisikan setelah item "Merek" dan sebelum grup navigasi "Transaksi".
2. THE RetailShell SHALL menggunakan ikon `Users` dari library Lucide dengan ukuran dan stroke yang sama dengan sibling item navigasi Master Data lainnya, dan href `/grup-pelanggan`.
3. IF pengguna memiliki role `admin`, THE RetailShell SHALL menampilkan item navigasi "Grup Pelanggan" di sidebar.
4. IF pengguna tidak memiliki role `admin`, THE RetailShell SHALL tidak merender elemen DOM untuk item navigasi "Grup Pelanggan" di sidebar.
5. WHEN pengguna berada di halaman `/grup-pelanggan`, THE RetailShell SHALL menerapkan kelas active state yang sama dengan yang digunakan oleh item navigasi aktif lainnya dan menambahkan atribut `aria-current="page"` pada elemen `<a>` navigasi tersebut.
6. WHILE nilai `userRole` belum selesai diresolvasi dari token, THE RetailShell SHALL tidak merender item navigasi berbasis role sehingga tidak ada flash-of-wrong-content.

---

#### Requirement 2: Tampilan Halaman Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin melihat semua grup pelanggan dalam tabel empat kolom, sehingga saya dapat memahami data klasifikasi pelanggan beserta ketentuan diskon dan level harga masing-masing.

##### Acceptance Criteria

1. WHEN CustomerGroup_Table merender baris data, THE CustomerGroup_Table SHALL menampilkan empat kolom: "Kode" (kode unik, maks 20 karakter), "Grup" (nama grup, maks 100 karakter), "Potongan" (persentase diskon, dua desimal, diformat dengan simbol `%`), dan "Level Harga" (integer positif).
2. THE CustomerGroup_Table SHALL menampilkan kolom aksi di ujung kanan setiap baris dengan tombol Edit dan Hapus.
3. WHEN halaman `/grup-pelanggan` dimuat pertama kali, THE CustomerGroup_Table SHALL menampilkan data dari WatermelonDB lokal dalam waktu kurang dari 500ms sejak komponen ter-mount, tanpa menunggu respons jaringan.
4. WHEN WatermelonDB lokal tidak mengandung record CustomerGroup dengan `deletedAt IS NULL` sama sekali, THE CustomerGroup_Table SHALL menampilkan pesan kosong "Belum ada grup pelanggan. Tambahkan grup pertama." beserta tombol "Tambah Grup" yang identik dengan tombol tambah di atas tabel.
5. THE CustomerGroup_Table SHALL menampilkan seluruh record aktif (`deletedAt IS NULL`) terurut secara ascending berdasarkan kolom "Level Harga", kemudian "Kode" sebagai tiebreaker, terlepas dari mekanisme paginasi yang diterapkan.

---

#### Requirement 3: Tambah Grup Pelanggan Baru Secara Inline

**User Story:** Sebagai Admin, saya ingin menambah grup pelanggan baru langsung di dalam tabel tanpa membuka modal, sehingga alur kerja input data saya tetap cepat.

##### Acceptance Criteria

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

#### Requirement 4: Edit Grup Pelanggan Secara Inline

**User Story:** Sebagai Admin, saya ingin mengedit data grup pelanggan langsung di baris tabel, sehingga saya tidak perlu berpindah halaman untuk melakukan koreksi.

##### Acceptance Criteria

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

#### Requirement 5: Hapus Grup Pelanggan (Soft Delete)

**User Story:** Sebagai Admin, saya ingin menghapus grup pelanggan yang tidak digunakan, sehingga daftar tetap bersih tanpa merusak data historis.

##### Acceptance Criteria

1. WHEN Admin mengklik tombol Hapus pada suatu baris, THE CustomerGroup_Table SHALL menampilkan dialog konfirmasi yang memuat nama dan kode grup yang akan dihapus beserta tombol Konfirmasi dan Batal.
2. WHEN Admin mengonfirmasi penghapusan, THE CustomerGroup_Table SHALL menonaktifkan tombol Konfirmasi dan menampilkan indikator loading selama permintaan penghapusan diproses oleh CustomerGroup_Service.
3. IF tidak ada `customers` aktif (`deletedAt IS NULL`) yang merujuk ke CustomerGroup tersebut, THEN THE CustomerGroup_Service SHALL mengisi kolom `deletedAt` dengan timestamp saat ini, menghilangkan baris dari tampilan tabel, menutup dialog, dan menampilkan notifikasi sukses selama 3 detik.
4. IF satu atau lebih `customers` aktif (`deletedAt IS NULL`) masih merujuk ke CustomerGroup tersebut, THEN THE CustomerGroup_Service SHALL menolak penghapusan dan menampilkan pesan error yang menyebutkan bahwa grup tidak dapat dihapus karena masih memiliki pelanggan aktif, tanpa mengubah data.
5. IF CustomerGroup_Service mengembalikan error selain konflik pelanggan aktif (misalnya kegagalan jaringan atau server), THEN THE CustomerGroup_Table SHALL menutup dialog, menampilkan pesan error umum yang mengindikasikan kegagalan operasi, dan mempertahankan baris tersebut di tampilan tanpa perubahan.
6. WHEN Admin membatalkan konfirmasi hapus, THE CustomerGroup_Table SHALL menutup dialog dan tetap menampilkan baris tersebut tanpa perubahan.

---

#### Requirement 6: Validasi Keunikan Kode Grup Pelanggan

**User Story:** Sebagai Admin, saya ingin sistem mencegah duplikasi kode grup dalam tenant yang sama, sehingga data referensi tetap konsisten.

##### Acceptance Criteria

1. IF Admin mencoba menyimpan CustomerGroup dengan kombinasi `tenantId` dan kode yang sudah ada (perbandingan case-insensitive), THEN THE CustomerGroup_Service SHALL menolak operasi, mengecualikan record itu sendiri saat operasi edit.
2. WHEN Admin menyimpan CustomerGroup baru dengan kode yang sudah ada dalam tenant yang sama (perbandingan case-insensitive), THE CustomerGroup_Service SHALL menolak operasi dan mengembalikan HTTP 409 dengan pesan error yang mengindikasikan kode sudah digunakan.
3. WHEN Admin menyimpan perubahan CustomerGroup yang sudah ada dengan kode yang dimiliki grup lain dalam tenant yang sama (perbandingan case-insensitive, mengecualikan record itu sendiri berdasarkan ID), THE CustomerGroup_Service SHALL menolak operasi dan mengembalikan HTTP 409.
4. IF validasi keunikan gagal, THEN THE Inline_Editor SHALL menampilkan pesan error di bawah kolom "Kode" tanpa menutup baris, mempertahankan seluruh nilai field lain di baris yang sama yang sudah diisi oleh Admin.
5. WHEN Admin mengubah nilai pada kolom "Kode" setelah pesan error keunikan ditampilkan, THE Inline_Editor SHALL menghapus pesan error tersebut.

---

#### Requirement 7: Skema Database — Tabel `customer_groups`

**User Story:** Sebagai Developer, saya ingin tabel `customer_groups` di PostgreSQL memiliki struktur yang benar dan terintegrasi dengan model multi-tenant, serta mempersiapkan relasi untuk tabel `customers` di masa depan.

##### Acceptance Criteria

1. THE Migration SHALL membuat tabel `customer_groups` dengan kolom: `id` (UUID, PK), `tenantId` (UUID, NOT NULL, FK ke `tenants` dengan ON DELETE CASCADE), `code` (VarChar 20, NOT NULL), `name` (VarChar 100, NOT NULL), `discount` (Decimal(5,2), DEFAULT 0, NOT NULL), `priceLevel` (Integer, NOT NULL), `createdAt` (TimestampTZ, NOT NULL, DEFAULT NOW()), `updatedAt` (TimestampTZ, NOT NULL, DEFAULT NOW()), `deletedAt` (TimestampTZ, nullable).
2. THE Migration SHALL membuat unique constraint pada kombinasi `(tenantId, code)` di tabel `customer_groups`.
3. THE Migration SHALL membuat composite index pada `(tenantId, deletedAt)` di tabel `customer_groups`.
4. IF tabel `customers` sudah ada pada saat migration dijalankan, THEN THE Migration SHALL menambahkan kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) ke tabel `customers`.
5. IF tabel `customers` belum ada pada saat migration dijalankan, THEN THE Migration SHALL membuat file catatan migrasi yang mendokumentasikan bahwa kolom `customerGroupId` (UUID, nullable, FK ke `customer_groups.id` dengan ON DELETE SET NULL) harus ditambahkan ke tabel `customers` ketika tabel tersebut dibuat.
6. THE Prisma_Schema SHALL mendefinisikan model `CustomerGroup` dengan field: `id` (String, @id), `tenantId` (String), `code` (String, @db.VarChar(20)), `name` (String, @db.VarChar(100)), `discount` (Decimal, @db.Decimal(5,2)), `priceLevel` (Int), `createdAt` (DateTime), `updatedAt` (DateTime), `deletedAt` (DateTime?), dan relasi opsional `customers Customer[]`.
7. IF nilai `discount` yang dikirim ke backend berada di luar rentang 0.00–100.00 (inklusif), THEN THE CustomerGroup_Service SHALL menolak operasi, mengembalikan HTTP 400, dan menyertakan pesan error yang menunjukkan batas nilai yang valid.
8. IF nilai `priceLevel` yang dikirim ke backend bukan bilangan bulat dalam rentang 1–99 (inklusif), THEN THE CustomerGroup_Service SHALL menolak operasi, mengembalikan HTTP 400, dan menyertakan pesan error yang menunjukkan batas nilai yang valid.

---

#### Requirement 8: WatermelonDB Model untuk Offline-First

**User Story:** Sebagai Developer, saya ingin model WatermelonDB untuk `customer_groups` terdefinisi dengan benar agar halaman Grup Pelanggan berfungsi secara offline dan dapat disinkronisasi.

##### Acceptance Criteria

1. THE Sync_Engine SHALL mendefinisikan model `CustomerGroup` di WatermelonDB dengan kolom string: `tenant_id`, `code`, `name`; kolom number: `discount` (nilai 0.00 hingga 100.00), `price_level` (nilai integer 1 hingga 10), `deleted_at`, `created_at`, `updated_at`; di mana `deleted_at`, `created_at`, dan `updated_at` merepresentasikan Unix timestamp dalam milidetik.
2. WHEN Sync_Engine menarik data dari backend (`GET /api/sync`), THE Sync_Engine SHALL menyertakan tabel `customer_groups` dalam respons `created`, `updated`, dan `deleted` records, di mana setiap record hanya dikembalikan jika `tenantId`-nya sesuai dengan nilai `tenantId` dari JWT yang tervalidasi.
3. IF JWT tidak valid atau tidak menyertakan `tenantId` saat Sync_Engine menarik data, THEN THE Sync_Engine SHALL menolak permintaan pull dengan respons error yang mengindikasikan kegagalan autentikasi dan tidak mengembalikan record `customer_groups` apapun.
4. WHEN Sync_Engine mendorong data ke backend (`POST /api/sync`), THE Sync_Engine SHALL mengirimkan perubahan lokal tabel `customer_groups` dalam tiga array: `created`, `updated`, dan `deleted`.
5. WHEN Admin melakukan soft-delete pada record CustomerGroup secara lokal, THE Sync_Engine SHALL memanggil `markAsDeleted()` pada record tersebut di WatermelonDB sehingga record masuk ke array `deleted` pada siklus push berikutnya.
6. IF `markAsDeleted()` gagal dieksekusi pada record CustomerGroup, THEN THE Sync_Engine SHALL mempertahankan record dalam status semula tanpa memodifikasi data lokal dan menampilkan indikasi error kepada pengguna.
7. WHILE perangkat dalam mode offline, THE CustomerGroup_Table SHALL mengizinkan operasi baca, tambah, ubah, dan soft-delete data dari WatermelonDB lokal tanpa memerlukan koneksi jaringan.
8. WHEN koneksi jaringan pulih, THE Sync_Engine SHALL memulai siklus push untuk semua perubahan tabel `customer_groups` yang tertunda dalam waktu maksimal 30 detik setelah koneksi terdeteksi aktif.

---

#### Requirement 9: Integrasi Diskon di Halaman Kasir (/kasir)

**User Story:** Sebagai Kasir, saya ingin sistem secara otomatis menerapkan potongan harga dari grup pelanggan yang dipilih pada transaksi, sehingga harga yang dibayar pelanggan sudah mencerminkan diskon yang berlaku.

##### Acceptance Criteria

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

#### Requirement 10: API Routes untuk CustomerGroup_Service

**User Story:** Sebagai Developer, saya ingin API routes yang aman dan tervalidasi untuk operasi CRUD grup pelanggan, sehingga backend menangani data dengan benar tanpa bergantung pada input klien untuk validasi tenant.

##### Acceptance Criteria

1. THE CustomerGroup_Service SHALL menyediakan endpoint `GET /api/customer-groups` yang mengembalikan HTTP 200 dengan array seluruh record CustomerGroup aktif (`deletedAt IS NULL`) milik tenant yang diidentifikasi dari JWT, terurut ascending berdasarkan `priceLevel` lalu `code`.
2. THE CustomerGroup_Service SHALL menyediakan endpoint `POST /api/customer-groups` yang membuat record baru dan mengembalikan HTTP 201; nilai `tenantId` HARUS diambil dari JWT, bukan dari request body; field yang diterima: `code` (1–20 karakter), `name` (1–100 karakter), `discount` (0.00–100.00), `priceLevel` (1–99 integer).
3. THE CustomerGroup_Service SHALL menyediakan endpoint `PATCH /api/customer-groups/[id]` yang memperbarui record yang ada dan mengembalikan HTTP 200; backend HARUS memverifikasi bahwa record dengan `id` tersebut dimiliki oleh `tenantId` dari JWT sebelum memperbarui; field `code` TIDAK dapat diubah melalui endpoint ini setelah record dibuat.
4. THE CustomerGroup_Service SHALL menyediakan endpoint `DELETE /api/customer-groups/[id]` yang melakukan Soft_Delete dan mengembalikan HTTP 204; backend HARUS memverifikasi kepemilikan tenant dan ketiadaan `customers` aktif yang merujuk sebelum menghapus; jika masih ada pelanggan aktif, mengembalikan HTTP 400 dengan pesan error.
5. IF request ke endpoint manapun tidak menyertakan JWT yang valid, THEN THE CustomerGroup_Service SHALL menolak request dengan HTTP 401.
6. IF request `PATCH` atau `DELETE` menarget `id` yang tidak ditemukan atau bukan milik tenant dari JWT, THEN THE CustomerGroup_Service SHALL mengembalikan HTTP 404.
7. IF request `POST` atau `PATCH` mengandung nilai field yang gagal validasi (rentang, format, keunikan), THEN THE CustomerGroup_Service SHALL mengembalikan HTTP 400 atau HTTP 409 dengan body JSON yang memuat field `error` berisi deskripsi pelanggaran.
8. THE CustomerGroup_Service SHALL memastikan `tenantId` selalu diambil dari JWT payload, bukan dari request body, query string, atau header yang dikontrol klien, pada semua endpoint.

## Design

### Overview

The Customer Group master data feature extends the POS system with a classification mechanism for customer segments (Silver, Bronze, Gold, etc.). Each customer group defines two key attributes that affect transaction calculations: a discount percentage and a price level tier.

This feature follows the established offline-first architecture pattern used for Units, Categories, and Brands. Data resides in WatermelonDB on the client and synchronizes bidirectionally with PostgreSQL on the backend. The UI implements inline table editing with admin-only access, matching the existing master data UX patterns.

The discount percentage directly integrates with the POS transaction flow: when a customer with a group is selected at `/kasir`, the system applies the group's discount to the subtotal before displaying the final total. The price level attribute prepares the system for future tiered pricing features but is not implemented in transaction logic at this stage.

Customer group codes must remain unique per tenant (case-insensitive), enforced at both database and application layers. Soft deletion prevents data loss while maintaining referential integrity with the future `customers` table.

### Architecture

#### Component Hierarchy

```
RetailShell
  └─ /grup-pelanggan page (admin-only)
       ├─ CustomerGroupTable (desktop)
       │    ├─ InlineReadRow (per group)
       │    ├─ InlineEditRow (edit mode)
       │    └─ InlineNewRow (add mode)
       └─ CustomerGroupCardList (mobile)
            └─ CustomerGroupCard (per group)
```

#### Data Flow

**Offline-First Read Path:**
1. Component mounts → `useCustomerGroups` hook queries WatermelonDB
2. WatermelonDB returns observable result set (filtered by `deletedAt IS NULL`, ordered by `priceLevel ASC, code ASC`)
3. Hook updates React state → UI renders table/cards within 500ms

**Create/Update Path:**
1. User saves inline edit → Frontend validates with Zod schema
2. POST/PATCH to `/api/customer-groups` → Backend validates tenantId from JWT
3. Backend writes to PostgreSQL → Returns created/updated record
4. Frontend writes same record to WatermelonDB (`db.write`)
5. Observable subscription triggers re-render

**Soft Delete Path:**
1. User confirms deletion → DELETE `/api/customer-groups/[id]`
2. Backend checks for active customers referencing this group
3. If none exist → Update `deletedAt` timestamp in PostgreSQL
4. Frontend calls `record.markAsDeleted()` in WatermelonDB
5. Record disappears from UI (filtered by query)

**Sync Path:**
1. Device reconnects → Sync engine calls `GET /api/sync?lastPulledAt={ts}`
2. Backend returns `customer_groups` changes (created/updated/deleted arrays)
3. Sync engine applies changes to local WatermelonDB
4. Device pushes local changes via `POST /api/sync`
5. Backend processes queued customer group operations

**POS Integration (Future):**
When customer selection is implemented:
1. POS selects customer → Retrieves `customerGroupId`
2. Query local `customer_groups` table for discount percentage
3. Calculate: `discountedSubtotal = subtotal * (1 - discount/100)`
4. Display discount line item in cart summary
5. Store `customerGroupId` and `discountAmount` in transaction record

#### Multi-Tenant Isolation

**JWT-Based Tenant Extraction:**
- All `/api/customer-groups/*` routes extract `tenantId` from validated JWT header
- Request bodies NEVER contain `tenantId` (client cannot forge tenant context)
- Prisma queries always include `WHERE tenantId = {jwtTenantId}`

**Row-Level Security:**
- Unique constraint on `(tenantId, code)` prevents cross-tenant collisions
- Composite index on `(tenantId, deletedAt)` accelerates filtered queries
- Foreign key `customers.customerGroupId` uses `ON DELETE SET NULL` to preserve historical data

### Components and Interfaces

#### Frontend Components

##### 1. Page Component: `/app/(dashboard)/grup-pelanggan/page.tsx`

**Responsibility:** Orchestrates CRUD operations and UI state machine for customer group management.

**State Shape:**
```typescript
interface InlineRowState {
  editingId: string | null;        // UUID of row in edit mode
  isAddingNew: boolean;             // True when new row is active
  draftCode: string;                // Draft input for code field
  draftName: string;                // Draft input for name field
  draftDiscount: string;            // Draft input for discount (string to allow partial decimals during typing)
  draftPriceLevel: string;          // Draft input for price level (string to allow partial numbers)
  codeError: string | null;         // Validation error for code field
  nameError: string | null;         // Validation error for name field
  discountError: string | null;     // Validation error for discount field
  priceLevelError: string | null;   // Validation error for price level field
}
```

**Key Methods:**
```typescript
handleStartAdd() // Sets isAddingNew=true, clears drafts
handleSaveNew(code, name, discount, priceLevel) // Validates → POST /api/customer-groups → Write to WDB
handleStartEdit(group) // Sets editingId, populates drafts
handleSaveEdit(group, code, name, discount, priceLevel) // Validates → PATCH /api/customer-groups/[id] → Update WDB
handleDelete(group) // Shows confirmation dialog
handleDeleteConfirm() // DELETE /api/customer-groups/[id] → markAsDeleted() in WDB
handleCancel() // Resets state to IDLE
```

**Validation Rules:**
- `code`: Required, 1-20 alphanumeric + underscore, case-insensitive uniqueness per tenant
- `name`: Required, 1-100 characters
- `discount`: Required, Decimal 0.00–100.00 (two decimal places)
- `priceLevel`: Required, Integer 1–999

**Desktop Table Structure:**
| Kode (20ch) | Grup (100ch) | Potongan (Decimal) | Level Harga (Integer) | Actions |

**Mobile Card Structure:**
```
┌─────────────────────────────────┐
│ SILVER_1                        │
│ Pelanggan Silver                │
│ Potongan: 2.50%                 │
│ Level Harga: 1                  │
│ [Edit] [Hapus]                  │
└─────────────────────────────────┘
```

##### 2. Hook: `useCustomerGroups.ts`

**Responsibility:** Provides reactive WatermelonDB query for customer groups.

```typescript
export function useCustomerGroups(): {
  groups: CustomerGroup[];
  isLoading: boolean;
} {
  const db = useDatabase();
  const [groups, setGroups] = useState<CustomerGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!db) return;
    const subscription = db.collections
      .get<CustomerGroup>('customer_groups')
      .query(
        Q.where('deleted_at', Q.eq(null)),
        Q.sortBy('price_level', Q.asc),
        Q.sortBy('code', Q.asc) // Tiebreaker
      )
      .observe()
      .subscribe(result => {
        setGroups(result);
        setIsLoading(false);
      });
    return () => subscription.unsubscribe();
  }, [db]);

  return { groups, isLoading };
}
```

##### 3. WatermelonDB Model: `CustomerGroup.ts`

```typescript
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export default class CustomerGroup extends Model {
  static table = 'customer_groups';

  @field('tenant_id') tenantId!: string;
  @field('code') code!: string;
  @field('name') name!: string;
  @field('discount') discount!: number;        // 0.00–100.00
  @field('price_level') priceLevel!: number;   // 1–999
  @date('created_at') createdAt!: Date;
  @date('updated_at') updatedAt!: Date;
  @date('deleted_at') deletedAt!: Date | null;
}
```

#### Backend API Routes

##### 1. `GET /api/customer-groups`

**Purpose:** Returns all active customer groups for the authenticated tenant.

**Request:**
- Headers: JWT containing `tenantId`
- Query params: None

**Response (200):**
```json
{
  "data": [
    {
      "id": "uuid",
      "code": "SILVER_1",
      "name": "Pelanggan Silver",
      "discount": "2.50",
      "priceLevel": 1,
      "createdAt": "2024-01-15T10:30:00Z",
      "updatedAt": "2024-01-15T10:30:00Z"
    }
  ]
}
```

**Implementation:**
```typescript
export async function GET(request: NextRequest) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });

  const groups = await prisma.customerGroup.findMany({
    where: { tenantId, deletedAt: null },
    orderBy: [{ priceLevel: 'asc' }, { code: 'asc' }],
    select: {
      id: true,
      code: true,
      name: true,
      discount: true,
      priceLevel: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ data: groups });
}
```

##### 2. `POST /api/customer-groups`

**Purpose:** Creates a new customer group.

**Request:**
```json
{
  "code": "GOLD_2",
  "name": "Pelanggan Gold VIP",
  "discount": 5.00,
  "priceLevel": 2
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "code": "GOLD_2",
  "name": "Pelanggan Gold VIP",
  "discount": "5.00",
  "priceLevel": 2,
  "createdAt": "2024-01-15T10:35:00Z",
  "updatedAt": "2024-01-15T10:35:00Z"
}
```

**Validation:**
- `code`: Required, 1-20 chars, alphanumeric + underscore
- `name`: Required, 1-100 chars
- `discount`: Required, Decimal 0.00–100.00
- `priceLevel`: Required, Integer 1–999
- Uniqueness check: `(tenantId, code)` case-insensitive

**Error Responses:**
- 400: Invalid field format
- 409: Code already exists
- 401: Missing/invalid JWT

##### 3. `PATCH /api/customer-groups/[id]`

**Purpose:** Updates an existing customer group.

**Request:**
```json
{
  "name": "Pelanggan Gold Plus",
  "discount": 7.50,
  "priceLevel": 3
}
```

**Notes:**
- `code` field is **immutable** after creation (cannot be updated)
- Only provided fields are updated (partial update)
- Must verify `tenantId` from JWT matches record owner
- Uniqueness check excludes self by ID

**Error Responses:**
- 404: Group not found or not owned by tenant
- 409: Name conflict (if name uniqueness is enforced)
- 400: Invalid field value

##### 4. `DELETE /api/customer-groups/[id]`

**Purpose:** Soft-deletes a customer group if no active customers reference it.

**Response (204):** No content on success

**Error Responses:**
- 400: Active customers still reference this group
- 404: Group not found

**Implementation:**
```typescript
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });

  const { id } = params;

  const existing = await prisma.customerGroup.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
  }

  // Check for active customer references (future-proofing for customers table)
  const activeCustomerCount = await prisma.customer.count({
    where: { customerGroupId: id, deletedAt: null },
  });
  if (activeCustomerCount > 0) {
    return NextResponse.json(
      { error: `Grup masih digunakan oleh ${activeCustomerCount} pelanggan aktif` },
      { status: 400 },
    );
  }

  await prisma.customerGroup.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ success: true });
}
```

#### Database Schema

##### PostgreSQL Migration

**Table: `customer_groups`**

```sql
CREATE TABLE customer_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  discount DECIMAL(5,2) NOT NULL DEFAULT 0,
  price_level INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  
  CONSTRAINT uq_customer_groups_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT chk_discount_range CHECK (discount >= 0 AND discount <= 100),
  CONSTRAINT chk_price_level_range CHECK (price_level >= 1 AND price_level <= 999)
);

CREATE INDEX idx_customer_groups_tenant_deleted ON customer_groups(tenant_id, deleted_at);
```

**Future `customers` Table Column:**
```sql
ALTER TABLE customers ADD COLUMN customer_group_id UUID REFERENCES customer_groups(id) ON DELETE SET NULL;
```

**Prisma Schema:**

```prisma
model CustomerGroup {
  id          String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId    String    @db.Uuid
  code        String    @db.VarChar(20)
  name        String    @db.VarChar(100)
  discount    Decimal   @default(0) @db.Decimal(5,2)
  priceLevel  Int
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt
  deletedAt   DateTime?
  tenant      Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  customers   Customer[] @relation("CustomerToCustomerGroup")
  
  @@unique([tenantId, code])
  @@index([tenantId, deletedAt])
  @@map("customer_groups")
}
```

##### WatermelonDB Schema

**Table Definition:**

```typescript
tableSchema({
  name: 'customer_groups',
  columns: [
    { name: 'tenant_id', type: 'string' },
    { name: 'code', type: 'string' },
    { name: 'name', type: 'string' },
    { name: 'discount', type: 'number' },        // 0.00–100.00
    { name: 'price_level', type: 'number' },     // 1–999 integer
    { name: 'created_at', type: 'number' },      // Unix timestamp (ms)
    { name: 'updated_at', type: 'number' },      // Unix timestamp (ms)
    { name: 'deleted_at', type: 'number', isOptional: true },
  ],
})
```

### Data Models

#### CustomerGroup Entity

**PostgreSQL Columns:**
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, default gen_random_uuid() | Unique identifier |
| tenant_id | UUID | NOT NULL, FK → tenants | Multi-tenant isolation |
| code | VARCHAR(20) | NOT NULL | Unique code per tenant (case-insensitive) |
| name | VARCHAR(100) | NOT NULL | Display name for the group |
| discount | DECIMAL(5,2) | NOT NULL, DEFAULT 0, CHECK (0–100) | Discount percentage (e.g., 2.50 for 2.5%) |
| price_level | INTEGER | NOT NULL, CHECK (1–999) | Pricing tier (future use) |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Record creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Last modification timestamp |
| deleted_at | TIMESTAMPTZ | NULL | Soft delete timestamp |

**WatermelonDB Fields:**
| Field | Type | Optional | Description |
|-------|------|----------|-------------|
| tenant_id | string | No | Multi-tenant isolation |
| code | string | No | Unique code |
| name | string | No | Display name |
| discount | number | No | Discount percentage (0–100) |
| price_level | number | No | Pricing tier (1–999) |
| created_at | number | No | Unix timestamp (ms) |
| updated_at | number | No | Unix timestamp (ms) |
| deleted_at | number | Yes | Unix timestamp (ms) or null |

#### Validation Schemas

**Zod Schema:**

```typescript
// File: src/features/customer-groups/schemas.ts
import { z } from 'zod';

export const newCustomerGroupSchema = z.object({
  code: z
    .string()
    .min(1, 'Kode wajib diisi')
    .max(20, 'Kode maksimal 20 karakter')
    .regex(/^[A-Z0-9_]+$/, 'Kode hanya boleh huruf besar, angka, dan underscore'),
  name: z
    .string()
    .min(1, 'Nama grup wajib diisi')
    .max(100, 'Nama maksimal 100 karakter'),
  discount: z
    .number()
    .min(0, 'Potongan minimal 0')
    .max(100, 'Potongan maksimal 100')
    .refine(val => Number(val.toFixed(2)) === val, 'Potongan maksimal 2 desimal'),
  priceLevel: z
    .number()
    .int('Level harga harus bilangan bulat')
    .min(1, 'Level harga minimal 1')
    .max(999, 'Level harga maksimal 999'),
});

export const editCustomerGroupSchema = z.object({
  // Note: code is immutable, not included in edit schema
  name: z
    .string()
    .min(1, 'Nama grup wajib diisi')
    .max(100, 'Nama maksimal 100 karakter'),
  discount: z
    .number()
    .min(0, 'Potongan minimal 0')
    .max(100, 'Potongan maksimal 100')
    .refine(val => Number(val.toFixed(2)) === val, 'Potongan maksimal 2 desimal'),
  priceLevel: z
    .number()
    .int('Level harga harus bilangan bulat')
    .min(1, 'Level harga minimal 1')
    .max(999, 'Level harga maksimal 999'),
});

export type NewCustomerGroupInput = z.infer<typeof newCustomerGroupSchema>;
export type EditCustomerGroupInput = z.infer<typeof editCustomerGroupSchema>;
```

### Error Handling

#### Client-Side Errors

**Validation Errors (Inline Display):**
- Display error message below the offending input field
- Error persists until user modifies field value
- Multiple errors can display simultaneously
- Focus moves to first invalid field on submit attempt

**Network Errors:**
- Toast notification with retry option
- Keep inline editor open with user's draft data
- Do not clear form on transient failure

**Conflict Errors (409):**
- Display "Kode sudah digunakan" below code input
- Keep row in edit mode
- Clear error when user modifies code field

#### Backend Errors

**Missing JWT (401):**
```json
{ "error": "Missing tenant context" }
```

**Record Not Found (404):**
```json
{ "error": "Grup tidak ditemukan" }
```

**Validation Failure (400):**
```json
{
  "error": "Potongan harus antara 0 dan 100",
  "field": "discount"
}
```

**Referential Integrity Violation (400):**
```json
{
  "error": "Grup masih digunakan oleh 5 pelanggan aktif"
}
```

**Uniqueness Violation (409):**
```json
{ "error": "Kode sudah digunakan" }
```

**Database Constraint Violation:**
- Log full error server-side
- Return generic 500 to client: `{ "error": "Internal server error" }`

#### Sync Errors

**Offline Queue Accumulation:**
- Changes accumulate in WatermelonDB `_changes` table
- No user-visible error during offline period
- Sync attempts resume automatically on reconnection

**Sync Conflict Resolution:**
- Server-side timestamp wins (last-write-wins strategy)
- Client receives updated record in next pull
- No manual conflict resolution UI required

**Pull Failure:**
- Retry with exponential backoff (1s, 2s, 4s, max 30s)
- Display persistent banner: "Sinkronisasi gagal · Mencoba lagi..."
- Manual retry button available

**Push Failure:**
- Keep changes in local queue
- Display banner: "Ada perubahan belum tersinkron"
- Retry on next sync cycle (30s interval)

### Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

#### Property 1: Role-based navigation visibility

*For any* authenticated user role, the "Grup Pelanggan" navigation item SHALL be visible in the sidebar if and only if the user's role is `admin`. For any non-admin role string, the item must not appear in the DOM.

**Validates: Requirements 1.3, 1.4**

#### Property 2: Active route highlight

*For any* navigation item, when the current pathname starts with that item's `href`, the item SHALL receive the active CSS class and `aria-current="page"` attribute; otherwise it SHALL not receive either.

**Validates: Requirements 1.5**

#### Property 3: Table sort order

*For any* set of customer groups with `deletedAt IS NULL`, the rows rendered in the table SHALL appear in ascending order of `priceLevel`, with `code` as the lexicographic tiebreaker.

**Validates: Requirements 2.5**

#### Property 4: Rendered row completeness

*For any* customer group record loaded from WatermelonDB, the rendered table row SHALL display: the `code` value in column 1, the `name` value in column 2, the `discount` formatted to two decimal places with a `%` symbol in column 3, and the `priceLevel` integer in column 4.

**Validates: Requirements 2.1**

#### Property 5: Exclusive edit mode

*For any* state in which a row is in edit mode or a new row is being added, the "Tambah Grup" button SHALL be disabled and all Edit/Hapus buttons on other rows SHALL be non-interactive.

**Validates: Requirements 3.12, 4.9**

#### Property 6: Validation rejects all invalid inputs

*For any* combination of field values that violates the validation rules (empty code, code with disallowed characters, discount outside 0–100, non-integer price level, price level outside 1–999), attempting to save SHALL be rejected with at least one inline error message, and the editor SHALL remain open with the user's current input preserved.

**Validates: Requirements 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.4, 4.5**

#### Property 7: Duplicate code rejection

*For any* existing customer group code within a tenant, attempting to create or update a different group with the same code (case-insensitive comparison) SHALL fail: the backend returns HTTP 409, and the inline editor displays "Kode sudah digunakan" beneath the code field without closing the row.

**Validates: Requirements 3.13, 6.1, 6.2, 6.3**

#### Property 8: Error clears on field change

*For any* validation error state displayed for a field, modifying the value in that field SHALL immediately remove the error message for that field.

**Validates: Requirements 6.5**

#### Property 9: Soft delete prerequisite check

*For any* customer group that has one or more active customers (`deletedAt IS NULL`) referencing it, the DELETE endpoint SHALL return HTTP 400 and the group's `deletedAt` column SHALL remain null. For any group with no active customer references, the DELETE endpoint SHALL succeed, setting `deletedAt` to the current timestamp.

**Validates: Requirements 5.3, 5.4**

#### Property 10: Discount calculation formula

*For any* subtotal amount and any valid discount percentage in [0.00, 100.00], the POS service SHALL compute the discounted subtotal as `round(subtotal × (1 − discount/100))`, where rounding is to the nearest integer (rupiah), and the displayed discount amount SHALL equal `subtotal − discountedSubtotal`.

**Validates: Requirements 9.4, 9.6**

#### Property 11: Backend range validation

*For any* discount value outside the range [0.00, 100.00] submitted to the POST or PATCH endpoint, the server SHALL return HTTP 400. For any `priceLevel` value that is not an integer in [1, 999], the server SHALL return HTTP 400.

**Validates: Requirements 7.7, 7.8**

---

### Testing Strategy

#### Unit Tests

**Component Tests (Vitest + React Testing Library):**

1. **Page Load State**
   - Renders loading spinner while `isLoading === true`
   - Renders table with data when groups load
   - Renders empty state when `groups.length === 0`

2. **Inline Add Flow**
   - Clicking "Tambah Grup" opens new row
   - Saving with valid data closes row and shows success toast
   - Saving with invalid code shows error below input
   - Canceling clears row without API call

3. **Inline Edit Flow**
   - Clicking Edit populates fields with current values
   - Code field is read-only during edit
   - Saving updates WatermelonDB and closes row
   - Canceling restores original values

4. **Delete Flow**
   - Clicking Hapus shows confirmation dialog
   - Confirming calls DELETE endpoint
   - Error displays if customers reference the group
   - Success removes row from table

5. **Validation Display**
   - Invalid code format shows "Kode hanya boleh huruf besar, angka, dan underscore"
   - Discount > 100 shows "Potongan maksimal 100"
   - Price level 0 shows "Level harga minimal 1"
   - Multiple errors display simultaneously

**Hook Tests:**

```typescript
// useCustomerGroups.test.ts
describe('useCustomerGroups', () => {
  it('returns empty array before WDB loads', () => {
    const { result } = renderHook(() => useCustomerGroups());
    expect(result.current.groups).toEqual([]);
    expect(result.current.isLoading).toBe(true);
  });

  it('returns groups sorted by price level then code', async () => {
    // Mock WDB with groups: GOLD_2 (level 2), SILVER_1 (level 1), BRONZE_1 (level 1)
    const { result } = renderHook(() => useCustomerGroups());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.groups.map(g => g.code)).toEqual(['BRONZE_1', 'SILVER_1', 'GOLD_2']);
  });

  it('filters out deleted groups', async () => {
    // Mock WDB with one deleted group (deletedAt !== null)
    const { result } = renderHook(() => useCustomerGroups());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.groups.every(g => g.deletedAt === null)).toBe(true);
  });
});
```

**API Route Tests:**

```typescript
// api/customer-groups/route.test.ts
describe('POST /api/customer-groups', () => {
  it('creates group with valid data', async () => {
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'SILVER_1', name: 'Silver', discount: 2.5, priceLevel: 1 },
    }));
    expect(response.status).toBe(201);
    const data = await response.json();
    expect(data.code).toBe('SILVER_1');
  });

  it('returns 409 when code already exists', async () => {
    // Create group with code 'SILVER_1' first
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'silver_1', name: 'Duplicate', discount: 0, priceLevel: 1 },
    }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain('sudah digunakan');
  });

  it('returns 400 when discount > 100', async () => {
    const response = await POST(mockRequest({
      headers: { 'x-tenant-id': 'tenant-uuid' },
      body: { code: 'INVALID', name: 'Test', discount: 150, priceLevel: 1 },
    }));
    expect(response.status).toBe(400);
  });

  it('returns 401 when tenant header missing', async () => {
    const response = await POST(mockRequest({ body: {} }));
    expect(response.status).toBe(401);
  });
});
```

**Validation Schema Tests:**

```typescript
// schemas.test.ts
describe('newCustomerGroupSchema', () => {
  it('accepts valid input', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'GOLD_1',
      name: 'Pelanggan Gold',
      discount: 5.00,
      priceLevel: 2,
    });
    expect(result.success).toBe(true);
  });

  it('rejects code with lowercase letters', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'gold_1',
      name: 'Test',
      discount: 0,
      priceLevel: 1,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('huruf besar');
  });

  it('rejects discount with more than 2 decimals', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'TEST',
      name: 'Test',
      discount: 2.555,
      priceLevel: 1,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('2 desimal');
  });

  it('rejects price level = 0', () => {
    const result = newCustomerGroupSchema.safeParse({
      code: 'TEST',
      name: 'Test',
      discount: 0,
      priceLevel: 0,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain('minimal 1');
  });
});
```

#### Integration Tests

**End-to-End Offline Flow:**

1. **Create customer group online**
   - POST succeeds, record appears in table
   - Verify record exists in both PostgreSQL and WatermelonDB

2. **Go offline and edit locally**
   - Disconnect network
   - Edit group discount from 2.5% to 3.0%
   - Change saves to WatermelonDB successfully
   - Change enters sync queue

3. **Reconnect and verify sync**
   - Reconnect network
   - Sync pushes edit to backend
   - Verify PostgreSQL record matches edited value
   - Verify no conflicts or anomalies

4. **Multi-device conflict**
   - Device A edits name to "Gold Plus"
   - Device B edits name to "Gold Premium" (offline)
   - Both push to server
   - Last-write-wins: verify final name matches most recent updatedAt

**POS Discount Integration:**

1. **Select customer with group**
   - Create customer group with 5% discount
   - Assign customer to this group
   - Add items to cart (subtotal = Rp 100,000)
   - Verify discount line shows "Rp 5,000"
   - Verify total = Rp 95,000

2. **Customer without group**
   - Add items to cart
   - No discount line appears
   - Total equals subtotal

3. **Group deleted after selection**
   - Select customer with group A
   - Admin deletes group A (soft delete)
   - POS uses cached discount value for current transaction
   - New transactions cannot select deleted group

**Delete Referential Integrity:**

```typescript
it('prevents deletion when customers reference the group', async () => {
  // Create group
  const group = await createCustomerGroup({ code: 'SILVER', tenantId: 'tenant-1' });
  
  // Create customer referencing group
  await createCustomer({ name: 'John', customerGroupId: group.id, tenantId: 'tenant-1' });
  
  // Attempt deletion
  const response = await DELETE(mockRequest({
    headers: { 'x-tenant-id': 'tenant-1' },
    params: { id: group.id },
  }));
  
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain('masih digunakan oleh');
  
  // Verify group still exists
  const existing = await prisma.customerGroup.findUnique({ where: { id: group.id } });
  expect(existing?.deletedAt).toBeNull();
});
```

#### Manual Testing Checklist

**UI Responsiveness:**
- [ ] Table layout on desktop (1920px, 1440px, 1024px)
- [ ] Card layout on mobile (375px, 428px)
- [ ] Inline edit transitions smoothly
- [ ] Loading spinner displays during fetch
- [ ] Empty state displays correctly

**Keyboard Navigation:**
- [ ] Tab moves between input fields
- [ ] Enter saves current row
- [ ] Escape cancels edit/add
- [ ] Focus outline visible on all interactive elements

**Error States:**
- [ ] Validation errors display inline below field
- [ ] Multiple errors visible simultaneously
- [ ] Network error shows toast with retry
- [ ] 409 conflict shows "Kode sudah digunakan"

**Offline Behavior:**
- [ ] Can create/edit/delete while offline
- [ ] Changes queue in WatermelonDB
- [ ] Banner shows "Ada perubahan belum tersinkron"
- [ ] Sync succeeds after reconnection

**Admin Role Enforcement:**
- [ ] Menu item visible for admin
- [ ] Menu item hidden for kasir
- [ ] Direct URL access redirected for kasir

#### Property-Based Tests

Property-based tests validate universal properties across many generated inputs using **fast-check** (already in `package.json`). Each property test must run a minimum of 100 iterations to ensure adequate coverage of the input space.

**Library:** fast-check v4.10.2

**Test Configuration:**
```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
```

**Property Test Examples:**

```typescript
// File: src/features/customer-groups/__tests__/properties.test.ts
import { test } from 'vitest';
import * as fc from 'fast-check';

// Generator for valid customer group data
const customerGroupArbitrary = fc.record({
  code: fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
  name: fc.string({ minLength: 1, maxLength: 100 }),
  discount: fc.double({ min: 0, max: 100, noNaN: true }).map(n => Math.round(n * 100) / 100),
  priceLevel: fc.integer({ min: 1, max: 999 }),
});

// Property 3: Table sort order
test('Property 3: Sorted customer groups maintain price level then code order', () => {
  fc.assert(
    fc.property(
      fc.array(customerGroupArbitrary, { minLength: 2, maxLength: 50 }),
      (groups) => {
        const sorted = sortCustomerGroups(groups); // Function under test
        
        for (let i = 0; i < sorted.length - 1; i++) {
          const current = sorted[i];
          const next = sorted[i + 1];
          
          // Price level must be ascending
          if (current.priceLevel !== next.priceLevel) {
            expect(current.priceLevel).toBeLessThan(next.priceLevel);
          } else {
            // If price levels equal, code must be lexicographically ascending
            expect(current.code.localeCompare(next.code)).toBeLessThanOrEqual(0);
          }
        }
      }
    ),
    { numRuns: 100 } // Minimum 100 iterations
  );
  
  /* Feature: master-data-grup-pelanggan, Property 3: Table sort order */
});

// Property 6: Validation rejects all invalid inputs
test('Property 6: Validation rejects invalid inputs', () => {
  // Generator for invalid codes
  const invalidCodeArbitrary = fc.oneof(
    fc.constant(''),                                    // Empty
    fc.string({ minLength: 21 }),                       // Too long
    fc.stringOf(fc.char().filter(c => !/[A-Z0-9_]/.test(c))), // Invalid chars
    fc.stringMatching(/[a-z]+/)                         // Lowercase
  );
  
  fc.assert(
    fc.property(invalidCodeArbitrary, (invalidCode) => {
      const result = newCustomerGroupSchema.safeParse({
        code: invalidCode,
        name: 'Test',
        discount: 5.00,
        priceLevel: 1,
      });
      
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
      }
    }),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 6: Validation rejects all invalid inputs */
});

// Property 7: Duplicate code rejection
test('Property 7: Case-insensitive duplicate code detection', () => {
  fc.assert(
    fc.property(
      fc.stringMatching(/^[A-Z0-9_]{1,20}$/),
      fc.constantFrom('LOWER', 'UPPER', 'MIXED'),
      async (baseCode, caseVariation) => {
        const tenantId = 'test-tenant-1';
        
        // Create first group with original code
        await createCustomerGroup({ code: baseCode, name: 'Original', tenantId });
        
        // Generate case variation
        let duplicateCode: string;
        switch (caseVariation) {
          case 'LOWER': duplicateCode = baseCode.toLowerCase(); break;
          case 'UPPER': duplicateCode = baseCode.toUpperCase(); break;
          case 'MIXED': 
            duplicateCode = baseCode
              .split('')
              .map((c, i) => (i % 2 === 0 ? c.toLowerCase() : c))
              .join('');
            break;
          default: duplicateCode = baseCode;
        }
        
        // Attempt to create duplicate
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': tenantId, 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            code: duplicateCode, 
            name: 'Duplicate', 
            discount: 0, 
            priceLevel: 1 
          }),
        });
        
        expect(response.status).toBe(409);
        const data = await response.json();
        expect(data.error).toContain('sudah digunakan');
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 7: Duplicate code rejection */
});

// Property 10: Discount calculation formula
test('Property 10: Discount calculation produces correct result', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1000, max: 10000000 }), // Subtotal in rupiah
      fc.double({ min: 0, max: 100, noNaN: true }).map(n => Math.round(n * 100) / 100), // Discount %
      (subtotal, discount) => {
        const expectedDiscounted = Math.round(subtotal * (1 - discount / 100));
        const expectedDiscountAmount = subtotal - expectedDiscounted;
        
        const result = calculateDiscount(subtotal, discount); // Function under test
        
        expect(result.discountedSubtotal).toBe(expectedDiscounted);
        expect(result.discountAmount).toBe(expectedDiscountAmount);
        
        // Additional invariants
        expect(result.discountedSubtotal).toBeGreaterThanOrEqual(0);
        expect(result.discountedSubtotal).toBeLessThanOrEqual(subtotal);
        expect(result.discountAmount).toBeGreaterThanOrEqual(0);
        expect(result.discountAmount).toBeLessThanOrEqual(subtotal);
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 10: Discount calculation formula */
});

// Property 11: Backend range validation
test('Property 11: Backend rejects out-of-range values', () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.double({ min: -1000, max: -0.01 }), // Negative discount
        fc.double({ min: 100.01, max: 1000 })  // Excessive discount
      ),
      async (invalidDiscount) => {
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': 'test-tenant', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'TEST',
            name: 'Test',
            discount: invalidDiscount,
            priceLevel: 1,
          }),
        });
        
        expect(response.status).toBe(400);
      }
    ),
    { numRuns: 100 }
  );
  
  fc.assert(
    fc.property(
      fc.oneof(
        fc.integer({ min: -1000, max: 0 }),      // Too low
        fc.integer({ min: 1000, max: 10000 })    // Too high
      ),
      async (invalidPriceLevel) => {
        const response = await fetch('/api/customer-groups', {
          method: 'POST',
          headers: { 'x-tenant-id': 'test-tenant', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'TEST',
            name: 'Test',
            discount: 5.00,
            priceLevel: invalidPriceLevel,
          }),
        });
        
        expect(response.status).toBe(400);
      }
    ),
    { numRuns: 100 }
  );
  
  /* Feature: master-data-grup-pelanggan, Property 11: Backend range validation */
});
```

**Property Testing Guidelines:**
- Each property test MUST run minimum 100 iterations (configured via `numRuns`)
- Each test MUST include a comment tag: `/* Feature: master-data-grup-pelanggan, Property N: [title] */`
- Use `fc.assert()` with explicit `numRuns` configuration
- Create custom arbitraries for domain-specific data (customer groups, valid codes, etc.)
- Test both valid and invalid input spaces to ensure boundaries are correct
- Verify not just success/failure but also error messages and side effects

**When NOT to use property-based testing:**
- Database schema validation (use schema inspection tests)
- Performance benchmarks (use dedicated performance tests)
- External service integration (use integration tests with 1-3 examples)
- UI-only checks without logic (use snapshot or example-based tests)
