# Fitur Wilayah — design

> **Catatan historis:** Dokumen ini ditulis saat arsitektur offline-first/WatermelonDB masih ada. Arsitektur tersebut sudah dihapus; implementasi aktif memakai REST API dan PostgreSQL sebagai sumber kebenaran.

> Migrated from Kiro `.kiro/specs/wilayah` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-12-03-wilayah.md](../plans/2026-12-03-wilayah.md).

**Status:** 32 of 35 tasks complete (3 open).

## Requirements

### Introduction

Fitur Wilayah menyediakan data referensi wilayah administratif Indonesia (Provinsi → Kabupaten/Kota → Kecamatan → Kelurahan/Desa) berbasis kode BPS ke dalam sistem POS offline-first. Data bersifat statis dan read-only dari sudut pandang aplikasi — tidak ada create, update, atau delete yang dilakukan pengguna. Fitur ini terdiri dari empat bagian: Prisma models dengan string PK sesuai kode BPS, seed idempotent yang memuat keempat file CSV (termasuk ~83 ribu kelurahan secara ter-batch), empat API endpoint read-only di bawah `src/features/wilayah/`, dan komponen UI `WilayahCascade` dengan empat combobox bertingkat yang digunakan di form Customer dan Supplier.

### Glossary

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

### Requirements

#### Requirement 1: Prisma Models — Tabel Referensi Wilayah

**User Story:** Sebagai Developer, saya ingin model Prisma untuk keempat level wilayah dengan string PK berbasis kode BPS, sehingga data dapat disimpan dan di-query dengan relasi yang benar.

##### Acceptance Criteria

1. THE Wilayah_System SHALL mendefinisikan model `Provinsi` dengan field `id` (String, PK, maksimum 2 karakter), `name` (String, maksimum 100 karakter), dan relasi ke banyak `Kabupaten`.
2. THE Wilayah_System SHALL mendefinisikan model `Kabupaten` dengan field `id` (String, PK, maksimum 4 karakter), `provinsiId` (String, FK ke `Provinsi`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Provinsi` dan ke banyak `Kecamatan`.
3. THE Wilayah_System SHALL mendefinisikan model `Kecamatan` dengan field `id` (String, PK, maksimum 6 karakter), `kabupatenId` (String, FK ke `Kabupaten`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Kabupaten` dan ke banyak `Kelurahan`.
4. THE Wilayah_System SHALL mendefinisikan model `Kelurahan` dengan field `id` (String, PK, maksimum 10 karakter), `kecamatanId` (String, FK ke `Kecamatan`), `name` (String, maksimum 100 karakter), serta relasi ke induk `Kecamatan`.
5. THE Wilayah_System SHALL memetakan tabel ke nama `provinsis`, `kabupatens`, `kecamatans`, `kelurahans` menggunakan `@@map`.
6. THE Wilayah_System SHALL membuat `@@index` pada field `provinsiId` di model `Kabupaten`, field `kabupatenId` di model `Kecamatan`, dan field `kecamatanId` di model `Kelurahan`.
7. THE Wilayah_System SHALL menyimpan nilai `name` tanpa transformasi huruf (case-preserving), sehingga nilai yang di-insert identik byte-per-byte dengan nilai yang di-query kembali.
8. THE Wilayah_System SHALL menyimpan `id` sebagai String tanpa `@default(autoincrement())` agar nilai diisi eksplisit sesuai kode BPS.
9. IF sebuah record `Provinsi` dihapus, THEN THE Wilayah_System SHALL menolak operasi delete tersebut (referential action `Restrict`) apabila masih terdapat record `Kabupaten` yang mereferensikannya; begitu pula untuk relasi `Kabupaten`→`Kecamatan` dan `Kecamatan`→`Kelurahan`.

#### Requirement 2: Seed — Muat Data JSON ke Database

**User Story:** Sebagai Developer, saya ingin bagian seed yang idempotent untuk memuat keempat file JSON wilayah, sehingga database dapat dipopulasi ulang tanpa duplikasi.

##### Acceptance Criteria

1. WHEN seed dijalankan, THE Seed_Script SHALL memuat data dari `prisma/wilayah/provinces.csv`, `regencies.csv`, `districts.csv`, dan `villages.csv` menggunakan `csv-parse` atau `papaparse`, dalam urutan hierarki (provinces → regencies → districts → villages), di mana setiap level selesai sepenuhnya sebelum level berikutnya dimulai.
2. THE Seed_Script SHALL menggunakan `createMany` dengan opsi `skipDuplicates: true` agar seed dapat dijalankan berulang kali tanpa error duplikat.
3. WHEN memuat `villages.csv`, THE Seed_Script SHALL membagi insert ke dalam batch berukuran maksimal 500 record per operasi.
4. WHEN seed villages berjalan, THE Seed_Script SHALL mencetak progres ke konsol setiap kelipatan 5.000 record yang telah dikirim ke database, dengan format yang menyertakan jumlah record tersebut dan total keseluruhan record dalam file.
5. THE Seed_Script SHALL memetakan kolom CSV (`province_id`, `regency_id`, `district_id`) ke nama field Prisma (`provinsiId`, `kabupatenId`, `kecamatanId`) secara eksplisit.
6. WHEN semua level selesai diseed, THE Seed_Script SHALL mencetak ringkasan yang mencantumkan jumlah record yang dikirim ke operasi `createMany` untuk setiap level (provinsi, kabupaten, kecamatan, kelurahan).
7. IF file CSV tidak ditemukan pada path yang diharapkan, THEN THE Seed_Script SHALL melempar error yang menyertakan path absolut file yang tidak ditemukan.
8. IF seed kabupaten, kecamatan, atau kelurahan dijalankan sementara tabel parent-nya kosong, THEN THE Seed_Script SHALL menghentikan eksekusi dan mencetak pesan yang menyebut level parent yang kosong sebelum melakukan insert apapun pada level tersebut.

#### Requirement 3: API — GET /api/wilayah/provinsi

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan semua provinsi, sehingga combobox Provinsi dapat dipopulasi saat form dibuka.

##### Acceptance Criteria

1. WHEN request `GET /api/wilayah/provinsi` diterima, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua record Provinsi diurutkan berdasarkan `name` ascending, termasuk array kosong jika tidak ada record.
2. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
3. THE Wilayah_API SHALL mengembalikan setiap record provinsi dengan field minimal: `id` dan `name`.
4. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 100 concurrent requests.
5. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.
6. IF request diterima tanpa header `Authorization`, THEN THE Wilayah_API SHALL tetap memproses dan mengembalikan data (tidak memerlukan autentikasi).

#### Requirement 4: API — GET /api/wilayah/provinsi/[id]/kabupaten

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kabupaten berdasarkan provinsi, sehingga combobox Kabupaten dapat dimuat setelah pengguna memilih Provinsi.

##### Acceptance Criteria

1. WHEN request `GET /api/wilayah/provinsi/[id]/kabupaten` diterima dengan `id` provinsi berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kabupaten dengan `provinsiId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID provinsi tidak valid" }` tanpa melakukan query ke database.
3. IF `id` provinsi adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Provinsi tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kabupaten dengan field minimal: `id` (string), `provinsiId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

#### Requirement 5: API — GET /api/wilayah/kabupaten/[id]/kecamatan

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kecamatan berdasarkan kabupaten, sehingga combobox Kecamatan dapat dimuat setelah pengguna memilih Kabupaten.

##### Acceptance Criteria

1. WHEN request `GET /api/wilayah/kabupaten/[id]/kecamatan` diterima dengan `id` kabupaten berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kecamatan dengan `kabupatenId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID kabupaten tidak valid" }` tanpa melakukan query ke database.
3. IF `id` kabupaten adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Kabupaten tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kecamatan dengan field minimal: `id` (string), `kabupatenId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

#### Requirement 6: API — GET /api/wilayah/kecamatan/[id]/kelurahan

**User Story:** Sebagai Aplikasi Frontend, saya ingin endpoint yang mengembalikan kelurahan berdasarkan kecamatan, sehingga combobox Kelurahan dapat dimuat setelah pengguna memilih Kecamatan.

##### Acceptance Criteria

1. WHEN request `GET /api/wilayah/kecamatan/[id]/kelurahan` diterima dengan `id` kecamatan berupa string BPS valid yang ditemukan di database, THE Wilayah_API SHALL mengembalikan HTTP 200 dengan body `{ data: [...] }` berisi semua Kelurahan dengan `kecamatanId` yang cocok, diurutkan berdasarkan `name` ascending.
2. IF path parameter `id` bukan string non-kosong (misalnya string kosong atau hanya whitespace), THEN THE Wilayah_API SHALL mengembalikan HTTP 400 dengan body `{ error: "ID kecamatan tidak valid" }` tanpa melakukan query ke database.
3. IF `id` kecamatan adalah string valid namun tidak ditemukan di database, THEN THE Wilayah_API SHALL mengembalikan HTTP 404 dengan body `{ error: "Kecamatan tidak ditemukan" }`.
4. IF response sukses dikembalikan, THEN THE Wilayah_API SHALL menyertakan header `Cache-Control: public, max-age=86400`.
5. THE Wilayah_API SHALL mengembalikan setiap record kelurahan dengan field minimal: `id` (string), `kecamatanId` (string), dan `name` (string).
6. THE Wilayah_API SHALL merespons dalam waktu maksimal 500ms diukur dari penerimaan request hingga pengiriman response pertama, dengan jumlah koneksi database aktif tidak melebihi 10.
7. IF terjadi error database, THEN THE Wilayah_API SHALL mengembalikan HTTP 500 dengan body `{ error: "Internal server error" }`.

#### Requirement 7: Komponen UI — WilayahCascade

**User Story:** Sebagai Admin, saya ingin komponen empat combobox bertingkat untuk memilih alamat lengkap hingga level kelurahan, sehingga form Customer dan Supplier memiliki input wilayah yang konsisten dan terarah.

##### Acceptance Criteria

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

## Design

### Overview

Fitur Wilayah menyediakan data referensi administratif Indonesia (Provinsi → Kabupaten → Kecamatan → Kelurahan) berbasis kode BPS ke dalam sistem POS. Data bersifat **statis dan read-only** dari sudut pandang aplikasi — tidak ada create, update, atau delete yang dilakukan pengguna.

Implementasi dibagi menjadi empat lapisan:

1. **Prisma Models** — empat tabel dengan string PK berbasis kode BPS
2. **Seed Script** — memuat 4 file CSV ke database secara idempotent, termasuk batch insert untuk ~83 ribu kelurahan
3. **API Routes** — empat endpoint read-only di bawah `/api/wilayah/`
4. **WilayahCascade** — komponen React dengan empat Shadcn UI combobox bertingkat

Desain ini tidak menggunakan property-based testing karena semua acceptance criteria berbentuk schema definitions, integration behavior, dan UI example tests — tidak ada fungsi murni dengan input space luas yang membutuhkan 100+ iterasi pengujian.

---

### Architecture

```mermaid
flowchart TD
    subgraph Client
        WC[WilayahCascade\n4x Shadcn Combobox]
    end

    subgraph Next.js App Router
        R1[GET /api/wilayah/provinsi]
        R2[GET /api/wilayah/provinsi/\[id\]/kabupaten]
        R3[GET /api/wilayah/kabupaten/\[id\]/kecamatan]
        R4[GET /api/wilayah/kecamatan/\[id\]/kelurahan]
    end

    subgraph Features Layer
        H1[wilayah/handlers/provinsi.ts]
        H2[wilayah/handlers/kabupaten.ts]
        H3[wilayah/handlers/kecamatan.ts]
        H4[wilayah/handlers/kelurahan.ts]
    end

    subgraph Database
        DB[(PostgreSQL\nvia Prisma)]
        T1[provinsis]
        T2[kabupatens]
        T3[kecamatans]
        T4[kelurahans]
    end

    subgraph Seed
        CSV1[provinces.csv]
        CSV2[regencies.csv]
        CSV3[districts.csv]
        CSV4[villages.csv]
        S[prisma/seed.ts\nseedWilayah\(\)]
    end

    WC -->|fetch on mount| R1
    WC -->|fetch on select| R2
    WC -->|fetch on select| R3
    WC -->|fetch on select| R4

    R1 --> H1
    R2 --> H2
    R3 --> H3
    R4 --> H4

    H1 --> DB
    H2 --> DB
    H3 --> DB
    H4 --> DB

    DB --- T1
    DB --- T2
    DB --- T3
    DB --- T4

    CSV1 --> S
    CSV2 --> S
    CSV3 --> S
    CSV4 --> S
    S --> DB
```

**Keputusan desain utama:**

- **Tidak ada tenantId** di tabel wilayah — data wilayah adalah referensi global, bukan per-tenant. Ini menghindari duplikasi ~83k baris per tenant.
- **String PK** (bukan UUID) — menggunakan kode BPS langsung sebagai PK memungkinkan FK lookup tanpa join tambahan dan membuat debug lebih mudah.
- **Referential action Restrict** — mencegah penghapusan parent yang masih memiliki child, menjaga integritas hierarki.
- **Cache-Control: public, max-age=86400** — data statis, aman di-cache 24 jam di CDN maupun browser.
- **Seed terpisah dari data tenant** — fungsi `seedWilayah()` berdiri sendiri dan dipanggil dari `main()` di `seed.ts`, sehingga dapat di-skip jika sudah ada data.

---

### Components and Interfaces

#### 1. Seed Function: `seedWilayah()`

Diekstrak sebagai fungsi terpisah di `prisma/seed.ts` dan dipanggil dari `main()`.

**Alur eksekusi:**

```
1. Cek apakah file CSV ada → lempar error jika tidak
2. Cek apakah provinces sudah ada (idempotency guard) → skip jika ada
3. Parse + insert provinces (38 record, createMany skipDuplicates)
4. Cek kabupaten parent (provinces) tidak kosong
5. Parse + insert regencies (~514 record, createMany skipDuplicates)
6. Cek kecamatan parent (regencies) tidak kosong
7. Parse + insert districts (~7.230 record, createMany skipDuplicates)
8. Cek kelurahan parent (districts) tidak kosong
9. Parse + batch insert villages (~83.000 record):
   - Chunk array per 500 record
   - createMany skipDuplicates per chunk
   - Log progress tiap 5.000 record dikirim
10. Print summary: jumlah record per level
```

**Signature:**

```typescript
// prisma/seed.ts
async function seedWilayah(prisma: PrismaClient): Promise<void>
```

**Parsing CSV dengan `csv-parse`:**

```typescript
import { parse } from 'csv-parse/sync';
import { readFileSync } from 'fs';
import path from 'path';

function parseCsv<T>(filename: string): T[] {
  const filePath = path.join(process.cwd(), 'prisma', 'wilayah', filename);
  const content = readFileSync(filePath, 'utf-8');
  return parse(content, { columns: true, skip_empty_lines: true }) as T[];
}
```

**Tipe CSV row:**

```typescript
interface ProvinceRow  { id: string; name: string }
interface RegencyRow   { id: string; province_id: string; name: string }
interface DistrictRow  { id: string; regency_id: string;  name: string }
interface VillageRow   { id: string; district_id: string; name: string }
```

**Batch insert villages:**

```typescript
const BATCH_SIZE = 500;
const LOG_INTERVAL = 5_000;
let sent = 0;

for (let i = 0; i < villages.length; i += BATCH_SIZE) {
  const chunk = villages.slice(i, i + BATCH_SIZE);
  await prisma.kelurahan.createMany({
    data: chunk.map((v) => ({
      id:           v.id,
      kecamatanId:  v.district_id,
      name:         v.name,
    })),
    skipDuplicates: true,
  });
  sent += chunk.length;
  if (sent % LOG_INTERVAL < BATCH_SIZE || sent >= villages.length) {
    console.log(`  ⏳  Villages: ${sent.toLocaleString()} / ${villages.length.toLocaleString()} dikirim`);
  }
}
```

---

#### 2. API Route Handlers

Setiap endpoint mengikuti pola yang sama dengan route handlers yang ada (lihat `/api/brands/route.ts`):
- `export const runtime = 'nodejs'`
- Handler di `src/app/api/wilayah/...`
- Logika query dipisah ke `src/features/wilayah/handlers/`
- Response envelope `{ data: [...] }` atau `{ error: "..." }`
- Header `Cache-Control` ditambahkan via `NextResponse` headers

**Interface response standar:**

```typescript
// src/features/wilayah/types.ts
export interface ProvinsiItem  { id: string; name: string }
export interface KabupatenItem { id: string; provinsiId: string; name: string }
export interface KecamatanItem { id: string; kabupatenId: string; name: string }
export interface KelurahanItem { id: string; kecamatanId: string; name: string }

export type WilayahResponse<T> =
  | { data: T[] }
  | { error: string }
```

**Validasi path parameter (untuk R2, R3, R4):**

```typescript
function validateId(id: string | undefined, levelName: string):
  | { valid: true; id: string }
  | { valid: false; response: NextResponse } {
  if (!id || id.trim().length === 0) {
    return {
      valid: false,
      response: NextResponse.json(
        { error: `ID ${levelName} tidak valid` },
        { status: 400 }
      ),
    };
  }
  return { valid: true, id: id.trim() };
}
```

---

#### 3. WilayahCascade Component

**Props interface:**

```typescript
// src/features/wilayah/components/WilayahCascade.tsx
export interface WilayahValue {
  provinsiId:  string | null;
  kabupatenId: string | null;
  kecamatanId: string | null;
  kelurahanId: string | null;
}

export interface WilayahCascadeProps {
  value:    WilayahValue;
  onChange: (val: WilayahValue) => void;
  // React Hook Form integration
  name?:     string;
  control?:  Control<FieldValues>;
  register?: UseFormRegister<FieldValues>;
}
```

**State internal:**

```typescript
const [provinsiOptions,  setProvinsiOptions]  = useState<ProvinsiItem[]>([]);
const [kabupatenOptions, setKabupatenOptions] = useState<KabupatenItem[]>([]);
const [kecamatanOptions, setKecamatanOptions] = useState<KecamatanItem[]>([]);
const [kelurahanOptions, setKelurahanOptions] = useState<KelurahanItem[]>([]);

type LoadState = 'idle' | 'loading' | 'error' | 'empty';
const [provinsiLoad,  setProvinsiLoad]  = useState<LoadState>('idle');
const [kabupatenLoad, setKabupatenLoad] = useState<LoadState>('idle');
const [kecamatanLoad, setKecamatanLoad] = useState<LoadState>('idle');
const [kelurahanLoad, setKelurahanLoad] = useState<LoadState>('idle');

const [errors, setErrors] = useState<Partial<Record<keyof WilayahValue, string>>>({});
```

**Cascade logic (saat user memilih Provinsi):**

```typescript
function handleProvinsiChange(id: string) {
  // Reset semua child
  onChange({ provinsiId: id, kabupatenId: null, kecamatanId: null, kelurahanId: null });
  setKabupatenOptions([]);
  setKecamatanOptions([]);
  setKelurahanOptions([]);
  setKabupatenLoad('loading');
  // Fetch kabupaten
  fetch(`/api/wilayah/provinsi/${id}/kabupaten`)
    .then(r => r.json())
    .then(json => {
      if (!json.data || json.data.length === 0) setKabupatenLoad('empty');
      else { setKabupatenOptions(json.data); setKabupatenLoad('idle'); }
    })
    .catch(() => {
      setKabupatenLoad('error');
      setErrors(prev => ({ ...prev, kabupatenId: 'Gagal memuat kabupaten' }));
    });
}
```

**React Hook Form integration:**

Komponen didesain sebagai controlled component yang kompatibel dengan RHF `Controller`:

```tsx
// Penggunaan di form:
<Controller
  name="wilayah"
  control={control}
  render={({ field }) => (
    <WilayahCascade
      value={field.value ?? { provinsiId: null, kabupatenId: null, kecamatanId: null, kelurahanId: null }}
      onChange={field.onChange}
    />
  )}
/>
```

Komponen tidak memerlukan prop `register` karena menggunakan `Controller` pattern — lebih sesuai untuk controlled multi-field component di RHF.

---

### Data Models

#### Prisma Schema — 4 Model Baru

```prisma
// Tambahkan ke prisma/schema.prisma setelah section 2 (AUTH)
// atau sebelum section 3 (MASTER DATA)

// -----------------------------------------------------------------------------
// 2b. WILAYAH (STATIC REFERENCE DATA — Indonesian Administrative Regions)
// -----------------------------------------------------------------------------

model Provinsi {
  id         String      @id @db.VarChar(2)
  name       String      @db.VarChar(100)
  kabupatens Kabupaten[]

  @@map("provinsis")
}

model Kabupaten {
  id          String      @id @db.VarChar(4)
  provinsiId  String      @db.VarChar(2)
  name        String      @db.VarChar(100)
  provinsi    Provinsi    @relation(fields: [provinsiId], references: [id], onDelete: Restrict)
  kecamatans  Kecamatan[]

  @@index([provinsiId])
  @@map("kabupatens")
}

model Kecamatan {
  id           String      @id @db.VarChar(6)
  kabupatenId  String      @db.VarChar(4)
  name         String      @db.VarChar(100)
  kabupaten    Kabupaten   @relation(fields: [kabupatenId], references: [id], onDelete: Restrict)
  kelurahans   Kelurahan[]

  @@index([kabupatenId])
  @@map("kecamatans")
}

model Kelurahan {
  id           String    @id @db.VarChar(10)
  kecamatanId  String    @db.VarChar(6)
  name         String    @db.VarChar(100)
  kecamatan    Kecamatan @relation(fields: [kecamatanId], references: [id], onDelete: Restrict)

  @@index([kecamatanId])
  @@map("kelurahans")
}
```

**Catatan desain:**

- Tidak ada `createdAt`/`updatedAt`/`deletedAt` — data statis, tidak pernah dimodifikasi aplikasi.
- Tidak ada `tenantId` — referensi global.
- `@db.VarChar(N)` sesuai panjang kode BPS: Provinsi 2, Kabupaten 4, Kecamatan 6, Kelurahan 10.
- `onDelete: Restrict` di semua relasi child → parent sesuai Requirement 1.9.

#### Skema Tabel Database

| Tabel | PK | FK | Rows |
|---|---|---|---|
| `provinsis` | `id VARCHAR(2)` | — | ~38 |
| `kabupatens` | `id VARCHAR(4)` | `provinsi_id` | ~514 |
| `kecamatans` | `id VARCHAR(6)` | `kabupaten_id` | ~7.230 |
| `kelurahans` | `id VARCHAR(10)` | `kecamatan_id` | ~83.000 |

---

### Error Handling

#### API Errors

| Kondisi | HTTP | Response body |
|---|---|---|
| DB error (semua endpoint) | 500 | `{ error: "Internal server error" }` |
| Path param kosong/whitespace | 400 | `{ error: "ID {level} tidak valid" }` |
| Parent tidak ditemukan di DB | 404 | `{ error: "{Level} tidak ditemukan" }` |
| Sukses, data ada | 200 | `{ data: [...] }` + `Cache-Control` header |
| Sukses, data kosong | 200 | `{ data: [] }` + `Cache-Control` header |

Endpoint `/api/wilayah/provinsi` tidak memerlukan autentikasi (Requirement 3.6). Endpoint lain juga tidak memerlukan autentikasi karena data bersifat publik.

Semua handler membungkus logika dalam `try/catch` dan log error ke `console.error` dengan prefix `[GET /api/wilayah/...]`.

#### Seed Errors

| Kondisi | Perilaku |
|---|---|
| File CSV tidak ada | `throw new Error(\`File tidak ditemukan: \${absolutePath}\`)` |
| Parent level kosong | `throw new Error(\`Tabel {parent} kosong, jalankan seed {parent} dulu\`)` |
| Duplikasi record | Diabaikan via `skipDuplicates: true` |

#### WilayahCascade Errors

| Kondisi | Tampilan |
|---|---|
| Fetch API gagal | Pesan error ≤ 100 karakter di bawah combobox |
| API return array kosong | Teks "Tidak ada data" di dalam combobox, combobox disabled |
| Sedang loading | Indikator loading, combobox disabled |
| Parent belum dipilih | Combobox child disabled (tidak ada fetch) |

Error message dikosongkan saat user memilih ulang nilai parent (retry otomatis via re-fetch).

---

### Testing Strategy

Fitur ini tidak menggunakan property-based testing karena semua acceptance criteria berbentuk:
- **Schema definitions** — diverifikasi via migrasi Prisma
- **Integration behaviors** — API endpoint dan seed script yang bergantung pada DB
- **UI example tests** — komponen React dengan mocked fetch

Pendekatan yang digunakan: **unit tests berbasis contoh** dan **integration tests**.

#### Unit Tests — Seed Script

**File:** `prisma/__tests__/seedWilayah.test.ts`

| Test | Verifikasi |
|---|---|
| `parseCsv` dengan file valid | Returns array dengan kolom yang benar |
| `parseCsv` dengan file tidak ada | Throws error dengan absolute path |
| Idempotency guard | Jika provinces sudah ada, skip semua insert |
| Parent empty guard — kabupaten | Throw jika provinces kosong |
| Parent empty guard — kecamatan | Throw jika kabupatens kosong |
| Parent empty guard — kelurahan | Throw jika kecamatans kosong |
| Batch size villages | createMany dipanggil dengan max 500 record per call |
| Progress log | console.log dipanggil tiap 5.000 record |
| Column mapping | `province_id` → `provinsiId`, dst. |
| Summary output | console.log mencetak jumlah per level setelah selesai |

#### Unit Tests — API Handlers

**File:** `src/features/wilayah/__tests__/handlers.test.ts`

| Test | Endpoint | Verifikasi |
|---|---|---|
| Happy path | GET /provinsi | 200 + `{ data: [...] }` diurutkan ascending |
| Cache header | GET /provinsi | `Cache-Control: public, max-age=86400` ada |
| Happy path | GET /provinsi/[id]/kabupaten | 200 + data terfilter |
| ID kosong | GET /provinsi/ /kabupaten | 400 + `{ error: "ID provinsi tidak valid" }` |
| ID whitespace | GET /provinsi/%20/kabupaten | 400 (sama) |
| ID tidak ada di DB | GET /provinsi/99/kabupaten | 404 + `{ error: "Provinsi tidak ditemukan" }` |
| DB error | Semua endpoint | 500 + `{ error: "Internal server error" }` |
| Happy path | GET /kabupaten/[id]/kecamatan | 200 + data terfilter |
| Happy path | GET /kecamatan/[id]/kelurahan | 200 + data terfilter |
| Response kosong | Semua child endpoint | 200 + `{ data: [] }` |

#### Unit Tests — WilayahCascade Component

**File:** `src/features/wilayah/__tests__/WilayahCascade.test.tsx`
**Library:** React Testing Library + jest + msw (mock service worker)

| Test | Verifikasi |
|---|---|
| Initial render | 4 combobox ter-render, Kabupaten/Kecamatan/Kelurahan disabled |
| Mount → fetch provinsi | Provinsi options diisi setelah mount |
| Select provinsi | Kabupaten options dimuat, Kecamatan + Kelurahan dikosongkan |
| Select kabupaten | Kecamatan options dimuat, Kelurahan dikosongkan |
| Select kecamatan | Kelurahan options dimuat |
| onChange callback | Dipanggil dengan `{ provinsiId, kabupatenId: null, ... }` saat select provinsi |
| onChange saat cascade reset | Dipanggil dengan semua child `null` saat ubah provinsi setelah chain lengkap |
| Loading state | Combobox disabled + loading indicator saat fetch |
| Fetch error | Pesan error ≤ 100 karakter muncul di bawah combobox |
| Empty response | "Tidak ada data" muncul, combobox disabled |
| Controlled value | Combobox menampilkan nilai sesuai `value` prop |
| RHF Controller pattern | onChange + value bekerja via `<Controller />` |

#### Integration Tests

Dijalankan terhadap database test (PostgreSQL lokal atau Docker):

| Test | Verifikasi |
|---|---|
| Seed end-to-end | Row count sesuai: 38 / ~514 / ~7230 / ~83000 |
| Seed idempotent | Jalankan 2x, row count tetap sama |
| GET /provinsi | Response termasuk "Jawa Barat", diurutkan ascending |
| GET /provinsi/32/kabupaten | Mengembalikan kabupaten dalam Jawa Barat |
| GET /kabupaten/3201/kecamatan | Mengembalikan kecamatan dalam Bogor |
| GET /kecamatan/320101/kelurahan | Mengembalikan kelurahan dalam kecamatan tersebut |
| Restrict delete — Provinsi | Delete provinsi yang punya kabupaten → error |

---

### Directory Structure

```
prisma/
├── schema.prisma                        ← Tambah 4 model Wilayah
├── seed.ts                              ← Tambah seedWilayah()
├── wilayah/
│   ├── provinces.csv
│   ├── regencies.csv
│   ├── districts.csv
│   └── villages.csv
└── __tests__/
    └── seedWilayah.test.ts

src/
├── app/
│   └── api/
│       └── wilayah/
│           ├── provinsi/
│           │   ├── route.ts                           ← GET /api/wilayah/provinsi
│           │   └── [id]/
│           │       └── kabupaten/
│           │           └── route.ts                   ← GET /api/wilayah/provinsi/[id]/kabupaten
│           ├── kabupaten/
│           │   └── [id]/
│           │       └── kecamatan/
│           │           └── route.ts                   ← GET /api/wilayah/kabupaten/[id]/kecamatan
│           └── kecamatan/
│               └── [id]/
│                   └── kelurahan/
│                       └── route.ts                   ← GET /api/wilayah/kecamatan/[id]/kelurahan
└── features/
    └── wilayah/
        ├── types.ts                     ← ProvinsiItem, KabupatenItem, dsb. + WilayahResponse<T>
        ├── handlers/
        │   ├── provinsi.ts              ← queryAllProvinsi()
        │   ├── kabupaten.ts             ← queryKabupatenByProvinsi()
        │   ├── kecamatan.ts             ← queryKecamatanByKabupaten()
        │   └── kelurahan.ts             ← queryKelurahanByKecamatan()
        ├── components/
        │   └── WilayahCascade.tsx       ← Komponen 4 combobox bertingkat
        └── __tests__/
            ├── handlers.test.ts
            └── WilayahCascade.test.tsx
```

**Pemisahan handler dari route:** Mengikuti pola yang sudah ada di project — logika query Prisma ada di `src/features/`, bukan di `src/app/api/`. Route handler hanya memanggil fungsi dari features layer dan menangani HTTP concerns (headers, status codes).
