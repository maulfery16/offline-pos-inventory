# Design Document: Master Pelanggan (Customer Master Data)

## Introduction

Fitur master data pelanggan untuk sistem POS offline-first multi-tenant. Desain ini membentang: Prisma schema + migrasi backfill, WatermelonDB schema v5 + sync pull, API CRUD + auto-generate kode `PL0001`, UI halaman `/pelanggan` (tabel, form, wilayah berjenjang searchable), integrasi menu `RetailShell`, dan register out-of-scope untuk integrasi POS lanjutan.

## Overview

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

## Architecture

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

## Components and Interfaces

### 3.1 Prisma handlers — `src/features/customers/handlers.ts`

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

### 3.2 API Routes

**`GET /api/customers`** — query params: `q` (search), `page` (default 1), `pageSize` (10|25|50, default 25), `sort` (`code`|`name`, default `code`), `order` (`asc`|`desc`, default `asc`). Where: `tenantId` (header), `deletedAt: null`, `q` → `OR: [{code containsInsensitive}, {name}, {phone}, {email}]`. Response 200: `{ data: CustomerRow[], total, page, pageSize, totalPages }`. 401 bila `x-tenant-id` absen/invalid.

**`POST /api/customers`** — Zod server schema (Req. 7.2). Abaikan `tenantId` & `code` di body. Validasi `customerGroupId`: `findFirst({ id, tenantId, deletedAt: null })` — gagal → 400 atomik. Valid `discountType` selain enum → 400 + nilai yang ditolak. Sukses → 201 + body lengkap. P2002 setelah 3 retry → 409 field `code`.

**`GET /api/customers/[id]`** — where `{id, tenantId, deletedAt: null}`; tidak ketemu → 404.

**`PATCH /api/customers/[id]`** — sama, `code` diabaikan (strip dari body). 200 / 404 / 400.

**`DELETE /api/customers/[id]`** — `softDeleteCustomer`; 404 bila tidak ditemukan termasuk sudah soft-deleted; idempotent: row sudah `deletedAt` terisi → filter `deletedAt: null` gagal cocok → 404 (konsisten Req. 8.2, tanpa mengubah record — memenuhi 8.7).

**`GET /api/customers/next-code`** — 200 `{ code: "PL0042" }`.

### 3.3 WatermelonDB schema v5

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

### 3.4 Sync pull customers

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

### 3.5 UI — Halaman `/pelanggan`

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

### 3.6 Navigasi & Role Guard

`RetailShell.tsx` `navigationItems` + entry setelah Grup Pelanggan:

```ts
{ label: 'Pelanggan', href: '/pelanggan', icon: <BookUser />, group: 'Master Data', roles: ['admin'] }
```

Icon `BookUser` dari lucide (`Users` sudah terpakai Grup Pelanggan). Role filter existing menyembunyikan menu untuk kasir. Route guard di `page.tsx`: non-admin → 403/redirect tanpa render data.

## Data Models

### Prisma `Customer` (final)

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

### Migrasi backfill (SQL, satu file `migration.sql`)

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

### Zod schema (server & client, `src/features/customers/schemas.ts`)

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

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Library: **fast-check** (`fast-check` property runner, tambah devDependency).

### Property 1: generateNextCode valid, unik, monotonik, overflow-safe

For any finite set S of existing codes (each matching `^PL\d{1,9}$`, termasuk soft-deleted), `generateNextCode(S)` SHALL produce a string `PL` + digits that (a) is not in S, (b) parses to a numeric suffix strictly greater than every suffix in S, (c) is zero-padded to 4 for values ≤ 9999, (d) has 5+ digits past 9999, and (e) equals `PL0001` when S is empty.
**Validates: Requirements 2.3, 2.5, 8.8**

### Property 2: Form schema round-trip preserves data

For any valid customer form input v (nama valid, phone `08…`/`+62…` 10–13 digit, email valid/empty, wilayah prefix-valid, grup UUID, tipe enum), `parse(serialize(parse(v)))` SHALL equal `parse(v)`, and the serialized phone SHALL preserve the exact digit string including leading zero and any `+` prefix.
**Validates: Requirements 3.13, 3.8**

### Property 3: Schema menerima semua valid, menolak semua invalid

For any string-based form input v: `customerSchema.safeParse(v)` succeeds if and only if v satisfies every field rule (nama non-empty ≤255 char-class, phone prefix+length, email format/empty, alamat ≤500, wilayah prefix-rule, grup/enum required). In particular, every rejection message names the failing field.
**Validates: Requirements 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.9, 3.10, 3.11, 3.12, 3.14, 4.9, 5.4, 5.5**

### Property 4: Wilayah cascade reset

For any wilayah state w and any change of an upper level (provinsi or kabupaten), the resulting state SHALL have all lower-level ids cleared, and for any sequence of user selections the state always satisfies the prefix rule (no lower level set without all upper levels set).
**Validates: Requirements 4.2, 4.3, 4.6, 4.7, 4.9**

### Property 5: Search filter subset & case-insensitive

For any customer list L and any query q, `filterSearch(L, q)` SHALL return exactly the rows where q (case-insensitive) is a substring of code, name, phone, or email — hence always a subset of L; empty q returns L itself.
**Validates: Requirements 6.2, 6.6**

### Property 6: Sync mapper round-trip

For any valid Prisma Customer record c (arbitrary field values incl. nullable wilayah and both enum values), mapping to the WatermelonDB snake_case record and back SHALL produce a record equal to c (dates via ms timestamps; UUID id preserved so upsert is idempotent by id).
**Validates: Requirements 10.1, 10.2**

### Property 7: Sync pull partisi disjoint & lengkap

For any set of customer records and any lastPulledAt t, the pull partitioner SHALL assign each record to at most one of created/updated/deleted (disjoint), every record with any timestamp > t appears in exactly one group, and no record with all timestamps ≤ t appears anywhere.
**Validates: Requirements 10.1**

### Property 8: Soft delete idempotent

For any customer row r, applying `softDelete` twice in sequence SHALL leave `deletedAt`, `updatedAt`, and all other fields identical to the state after the first application (f(f(x)) = f(x)); the second call mutates nothing.
**Validates: Requirements 8.7**

### Property 9: Migrasi backfill mempertahankan data

For any pre-migration dataset D of old Customer rows (arbitrary validity of their group references), post-migration: count(retained) + count(quarantined) = count(D), every retained row has non-null tenantId, unique per-tenant `PL` code, non-null name/phone/discountType, and every quarantined row appears intact in the quarantine table.
**Validates: Requirements 1.3, 1.4**

Refleksi properti (konsolidasi redundansi): Property 1 menggabungkan 2.3/2.5/8.8 (satu property komprehensif sequence). Property 3 menggabungkan seluruh aturan validasi field, menghindari property per-field yang redundan (masing-masing implisit dari iff). Property 5 menggabungkan subset + case-insensitive. Property 4 menggabungkan semua aturan reset berjenjang. Criteria infrastruktur (Prisma constraints, API 404/409, UI dialog, role guard, latensi) diuji integration/example, bukan property.

## Error Handling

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

## Testing Strategy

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

## Out-of-Scope Integration Register (dari Requirements 10.3/10.4)

Pekerjaan lanjutan yang dicatat agar tidak ada pekerjaan tersembunyi:
1. **Pemilih pelanggan di UI POS** — komponen pencarian pelanggan (local WDB) pada antarmuka kasir.
2. **`CartItem` + `customerId`** — model CartItem/transaksi menerima field `customerId` dari pelanggan terpilih.
3. **Kalkulasi diskon pelanggan di backend** — logika penerapan potongan grup per item vs per faktur (server-side, terkait FEFO/COGS pipeline).
4. **Sync push `customers`** — bila pelanggan dibuat offline di kemudian fase (endpoint POST /api/sync menerima `changes.customers`).
5. Wilayah dropdown searchable dipakai ulang untuk fitur master data lain (supplier, cabang).

Infrastruktur yang SUDAH disiapkan fase ini: skema `customers` + indeks `tenantId`, endpoint pull `/api/sync` entitas `customers`, model WatermelonDB lokal `customers`, dan UI master pelanggan (dasar untuk picker POS).
