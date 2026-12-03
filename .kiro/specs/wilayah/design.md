# Design Document — Fitur Wilayah

## Overview

Fitur Wilayah menyediakan data referensi administratif Indonesia (Provinsi → Kabupaten → Kecamatan → Kelurahan) berbasis kode BPS ke dalam sistem POS. Data bersifat **statis dan read-only** dari sudut pandang aplikasi — tidak ada create, update, atau delete yang dilakukan pengguna.

Implementasi dibagi menjadi empat lapisan:

1. **Prisma Models** — empat tabel dengan string PK berbasis kode BPS
2. **Seed Script** — memuat 4 file CSV ke database secara idempotent, termasuk batch insert untuk ~83 ribu kelurahan
3. **API Routes** — empat endpoint read-only di bawah `/api/wilayah/`
4. **WilayahCascade** — komponen React dengan empat Shadcn UI combobox bertingkat

Desain ini tidak menggunakan property-based testing karena semua acceptance criteria berbentuk schema definitions, integration behavior, dan UI example tests — tidak ada fungsi murni dengan input space luas yang membutuhkan 100+ iterasi pengujian.

---

## Architecture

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

## Components and Interfaces

### 1. Seed Function: `seedWilayah()`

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

### 2. API Route Handlers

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

### 3. WilayahCascade Component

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

## Data Models

### Prisma Schema — 4 Model Baru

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

### Skema Tabel Database

| Tabel | PK | FK | Rows |
|---|---|---|---|
| `provinsis` | `id VARCHAR(2)` | — | ~38 |
| `kabupatens` | `id VARCHAR(4)` | `provinsi_id` | ~514 |
| `kecamatans` | `id VARCHAR(6)` | `kabupaten_id` | ~7.230 |
| `kelurahans` | `id VARCHAR(10)` | `kecamatan_id` | ~83.000 |

---

## Error Handling

### API Errors

| Kondisi | HTTP | Response body |
|---|---|---|
| DB error (semua endpoint) | 500 | `{ error: "Internal server error" }` |
| Path param kosong/whitespace | 400 | `{ error: "ID {level} tidak valid" }` |
| Parent tidak ditemukan di DB | 404 | `{ error: "{Level} tidak ditemukan" }` |
| Sukses, data ada | 200 | `{ data: [...] }` + `Cache-Control` header |
| Sukses, data kosong | 200 | `{ data: [] }` + `Cache-Control` header |

Endpoint `/api/wilayah/provinsi` tidak memerlukan autentikasi (Requirement 3.6). Endpoint lain juga tidak memerlukan autentikasi karena data bersifat publik.

Semua handler membungkus logika dalam `try/catch` dan log error ke `console.error` dengan prefix `[GET /api/wilayah/...]`.

### Seed Errors

| Kondisi | Perilaku |
|---|---|
| File CSV tidak ada | `throw new Error(\`File tidak ditemukan: \${absolutePath}\`)` |
| Parent level kosong | `throw new Error(\`Tabel {parent} kosong, jalankan seed {parent} dulu\`)` |
| Duplikasi record | Diabaikan via `skipDuplicates: true` |

### WilayahCascade Errors

| Kondisi | Tampilan |
|---|---|
| Fetch API gagal | Pesan error ≤ 100 karakter di bawah combobox |
| API return array kosong | Teks "Tidak ada data" di dalam combobox, combobox disabled |
| Sedang loading | Indikator loading, combobox disabled |
| Parent belum dipilih | Combobox child disabled (tidak ada fetch) |

Error message dikosongkan saat user memilih ulang nilai parent (retry otomatis via re-fetch).

---

## Testing Strategy

Fitur ini tidak menggunakan property-based testing karena semua acceptance criteria berbentuk:
- **Schema definitions** — diverifikasi via migrasi Prisma
- **Integration behaviors** — API endpoint dan seed script yang bergantung pada DB
- **UI example tests** — komponen React dengan mocked fetch

Pendekatan yang digunakan: **unit tests berbasis contoh** dan **integration tests**.

### Unit Tests — Seed Script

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

### Unit Tests — API Handlers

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

### Unit Tests — WilayahCascade Component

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

### Integration Tests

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

## Directory Structure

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
