# Requirements Document

## Introduction

Fitur Wilayah menyediakan data referensi wilayah administratif Indonesia (Provinsi → Kabupaten/Kota → Kecamatan → Kelurahan/Desa) berbasis kode BPS ke dalam sistem POS offline-first. Data bersifat statis dan read-only dari sudut pandang aplikasi — tidak ada create, update, atau delete yang dilakukan pengguna. Fitur ini terdiri dari empat bagian: Prisma models dengan string PK sesuai kode BPS, seed idempotent yang memuat keempat file CSV (termasuk ~83 ribu kelurahan secara ter-batch), empat API endpoint read-only di bawah `src/features/wilayah/`, dan komponen UI `WilayahCascade` dengan empat combobox bertingkat yang digunakan di form Customer dan Supplier.

## Glossary

- **Wilayah_System**: Subsistem yang mengelola data referensi wilayah administratif Indonesia.
- **Provinsi**: Level wilayah tertinggi (38 provinsi), ID berupa kode BPS 2 digit string (contoh: `"32"`).
- **Kabupaten**: Kabupaten atau kota setingkat kabupaten (~514 record), ID kode BPS 4 digit (contoh: `"3201"`).
- **Kecamatan**: Kecamatan atau distrik (~7.230 record), ID kode BPS 6 digit string (contoh: `"110101"`).
- **Kelurahan**: Kelurahan atau desa (~83.000 record), ID kode BPS 10 digit string (contoh: `"1101010001"`).
- **BPS_Code**: Kode identifikasi wilayah dari Badan Pusat Statistik Indonesia, disimpan sebagai string.
- **Wilayah_API**: Kumpulan endpoint Next.js App Router di bawah `/api/wilayah/` yang melayani data referensi.
- **WilayahCascade**: Komponen React dengan empat Shadcn UI combobox bertingkat untuk memilih wilayah.
- **Seed_Script**: Bagian dari `prisma/seed.ts` yang memuat data dari file CSV ke tabel Prisma secara idempotent.
- **Response_Envelope**: Format JSON standar `{ data: [...] }` untuk sukses dan `{ error: "..." }` untuk error.
- **Cascade_Selection**: Mekanisme di mana memilih nilai pada combobox induk mengosongkan dan memuat ulang combobox anak.

## Requirements

### Requirement 1: Prisma Models — Tabel Referensi Wilayah

**User Story:** Sebagai Developer, saya ingin model Prisma untuk keempat level wilayah dengan string PK berbasis kode BPS, sehingga data dapat disimpan dan di-query dengan relasi yang benar.

#### Acceptance Criteria

1. THE Wilayah_System SHALL mendefinisikan model `Provinsi` dengan field `id` (String, PK, maksimum 2 karakter), `name` (String, maksimum 100 karakter), dan relasi ke banyak `Kabupaten`.
2. THE Wilayah_System SHALL mendefinisikan model `Kabupaten` dengan field `id` (String, PK, maksimum 4 karakter), `provinsiId` (String, FK ke `Provinsi`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Provinsi` dan ke banyak `Kecamatan`.
3. THE Wilayah_System SHALL mendefinisikan model `Kecamatan` dengan field `id` (String, PK, maksimum 6 karakter), `kabupatenId` (String, FK ke `Kabupaten`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Kabupaten` dan ke banyak `Kelurahan`.
4. THE Wilayah_System SHALL mendefinisikan model `Kelurahan` dengan field `id` (String, PK, maksimum 10 karakter), `kecamatanId` (String, FK ke `Kecamatan`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Kecamatan`.
5. THE Wilayah_System SHALL memetakan tabel ke nama `provinsis`, `kabupatens`, `kecamatans`, `kelurahans` menggunakan `@@map`.
6. THE Wilayah_System SHALL membuat `@@index` pada field `provinsiId` di model `Kabupaten`, field `kabupatenId` di model `Kecamatan`, dan field `kecamatanId` di model `Kelurahan`.
7. THE Wilayah_System SHALL menyimpan nilai `name` tanpa transformasi huruf (case-preserving), sehingga nilai yang di-insert identik byte-per-byte dengan nilai yang di-query kembali.
8. THE Wilayah_System SHALL menyimpan `id` sebagai String tanpa `@default(autoincrement())` agar nilai diisi eksplisit sesuai kode BPS.
9. IF sebuah record `Provinsi` dihapus, THEN THE Wilayah_System SHALL menolak operasi delete tersebut (referential action `Restrict`) apabila masih terdapat record `Kabupaten` yang mereferensikannya; begitu pula untuk relasi `Kabupaten`→`Kecamatan` dan `Kecamatan`→`Kelurahan`.

### Requirement 2: Seed — Muat Data JSON ke Database

**User Story:** Sebagai Developer, saya ingin bagian seed yang idempotent untuk memuat keempat file JSON wilayah, sehingga database dapat dipopulasi ulang tanpa duplikasi.

#### Acceptance Criteria

1. WHEN seed dijalankan, THE Seed_Script SHALL memuat data dari `prisma/wilayah/provinces.csv`, `regencies.csv`, `districts.csv`, dan `villages.csv` menggunakan `csv-parse` atau `papaparse`, dalam urutan hierarki (provinces → regencies → districts → villages), di mana setiap level selesai sepenuhnya sebelum level berikutnya dimulai.
2. THE Seed_Script SHALL menggunakan `createMany` dengan opsi `skipDuplicates: true` agar seed dapat dijalankan berulang kali tanpa error duplikat.
3. WHEN memuat `villages.csv`, THE Seed_Script SHALL membagi insert ke dalam batch berukuran maksimal 500 record per operasi.
4. WHEN seed villages berjalan, THE Seed_Script SHALL mencetak progres ke konsol setiap kelipatan 5.000 record yang telah dikirim ke database, dengan format yang menyertakan jumlah record tersebut dan total keseluruhan record dalam file.
5. THE Seed_Script SHALL memetakan kolom CSV (`province_id`, `regency_id`, `district_id`) ke nama field Prisma (`provinsiId`, `kabupatenId`, `kecamatanId`) secara eksplisit.
6. WHEN semua level selesai diseed, THE Seed_Script SHALL mencetak ringkasan yang mencantumkan jumlah record yang dikirim ke operasi `createMany` untuk setiap level (provinsi, kabupaten, kecamatan, kelurahan).
7. IF file CSV tidak ditemukan pada path yang diharapkan, THEN THE Seed_Script SHALL melempar error yang menyertakan path absolut file yang tidak ditemukan.
8. IF seed kabupaten, kecamatan, atau kelurahan dijalankan sementara tabel parent-nya kosong, THEN THE Seed_Script SHALL menghentikan eksekusi dan mencetak pesan yang menyebut level parent yang kosong sebelum melakukan insert apapun pada level tersebut.

### Requirement 3: API — GET /api/wilayah/provinsi

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan semua provinsi, sehingga combobox Provinsi dapat dipopulasi saat form dibuka.

#### Acceptance Criteria

1. WHEN request `GET /api/wilayah/provinsi` diterima, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua record Provinsi diurutkan berdasarkan `name` ascending, termasuk array kosong jika tidak ada record.
2. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
3. THE Wilayah_API SHALL mengembalikan setiap record provinsi dengan field minimal: `id` dan `name`.
4. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 100 concurrent requests.
5. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.
6. IF request diterima tanpa header `Authorization`, THEN THE Wilayah_API SHALL tetap memproses dan mengembalikan data (tidak memerlukan autentikasi).

### Requirement 4: API — GET /api/wilayah/provinsi/[id]/kabupaten

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kabupaten berdasarkan provinsi, sehingga combobox Kabupaten dapat dimuat setelah pengguna memilih Provinsi.

#### Acceptance Criteria

1. WHEN request `GET /api/wilayah/provinsi/[id]/kabupaten` diterima dengan `id` provinsi berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kabupaten dengan `provinsiId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID provinsi tidak valid" }` tanpa melakukan query ke database.
3. IF `id` provinsi adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Provinsi tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kabupaten dengan field minimal: `id` (string), `provinsiId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

### Requirement 5: API — GET /api/wilayah/kabupaten/[id]/kecamatan

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kecamatan berdasarkan kabupaten, sehingga combobox Kecamatan dapat dimuat setelah pengguna memilih Kabupaten.

#### Acceptance Criteria

1. WHEN request `GET /api/wilayah/kabupaten/[id]/kecamatan` diterima dengan `id` kabupaten berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kecamatan dengan `kabupatenId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID kabupaten tidak valid" }` tanpa melakukan query ke database.
3. IF `id` kabupaten adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Kabupaten tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kecamatan dengan field minimal: `id` (string), `kabupatenId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

### Requirement 6: API — GET /api/wilayah/kecamatan/[id]/kelurahan

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kelurahan berdasarkan kecamatan, sehingga combobox Kelurahan dapat dimuat setelah pengguna memilih Kecamatan.

#### Acceptance Criteria

1. WHEN request `GET /api/wilayah/kecamatan/[id]/kelurahan` diterima dengan `id` kecamatan berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kelurahan dengan `kecamatanId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID kecamatan tidak valid" }` tanpa melakukan query ke database.
3. IF `id` kecamatan adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Kecamatan tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kelurahan dengan field minimal: `id` (string), `kecamatanId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

### Requirement 7: Komponen UI — WilayahCascade

**User Story:** Sebagai Admin, saya ingin komponen empat combobox bertingkat untuk memilih alamat lengkap hingga level kelurahan, sehingga form Customer dan Supplier memiliki input wilayah yang konsisten dan terarah.

#### Acceptance Criteria

1. THE WilayahCascade SHALL merender empat Shadcn UI combobox secara berurutan secara vertikal: Provinsi, Kabupaten, Kecamatan, Kelurahan.
2. WHEN WilayahCascade pertama kali di-mount, THE WilayahCascade SHALL memuat semua pilihan Provinsi dari `GET /api/wilayah/provinsi` dan mengisi combobox Provinsi.
3. WHEN pengguna memilih nilai pada combobox Provinsi, THE WilayahCascade SHALL memuat pilihan Kabupaten dari `GET /api/wilayah/provinsi/[id]/kabupaten` dan mengosongkan serta menonaktifkan combobox Kabupaten, Kecamatan, dan Kelurahan hingga data selesai dimuat.
4. WHEN pengguna memilih nilai pada combobox Kabupaten, THE WilayahCascade SHALL memuat pilihan Kecamatan dari `GET /api/wilayah/kabupaten/[id]/kecamatan` dan mengosongkan serta menonaktifkan combobox Kecamatan dan Kelurahan hingga data selesai dimuat.
5. WHEN pengguna memilih nilai pada combobox Kecamatan, THE WilayahCascade SHALL memuat pilihan Kelurahan dari `GET /api/wilayah/kecamatan/[id]/kelurahan` dan mengosongkan serta menonaktifkan combobox Kelurahan hingga data selesai dimuat.
6. WHEN pengguna mengubah pilihan pada level manapun, THE WilayahCascade SHALL mengosongkan semua pilihan pada level-level di bawahnya (Cascade_Selection).
7. THE WilayahCascade SHALL menerima prop `onChange` yang dipanggil dengan objek `{ provinsiId, kabupatenId, kecamatanId, kelurahanId }` — dengan nilai `null` untuk level yang belum dipilih — setiap kali salah satu nilai berubah.
8. THE WilayahCascade SHALL menerima prop `value` untuk controlled state; child combobox hanya aktif jika nilai parent-nya juga hadir dalam `value`.
9. WHILE data sedang dimuat dari API, THE WilayahCascade SHALL menampilkan indikator loading pada combobox yang bersangkutan dan menonaktifkannya agar tidak dapat diklik.
10. IF request API gagal, THEN THE WilayahCascade SHALL menampilkan pesan error maksimal 100 karakter di bawah combobox yang gagal; pengguna dapat memicu ulang load dengan memilih ulang nilai pada combobox parent.
11. IF endpoint API mengembalikan array kosong, THEN THE WilayahCascade SHALL menampilkan teks "Tidak ada data" di dalam combobox yang bersangkutan dan menonaktifkannya.
12. THE WilayahCascade SHALL dapat digunakan sebagai controlled component di dalam React Hook Form melalui prop `register`, `control`, dan `name` yang kompatibel dengan API React Hook Form, tanpa memerlukan komponen wrapper tambahan.
