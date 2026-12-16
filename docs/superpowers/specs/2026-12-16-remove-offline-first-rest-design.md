# Design: Hapus Offline-First, Migrasi Penuh ke REST API

**Tanggal:** 2026-12-16
**Branch:** `chore/remove-offline-first` (dibuat dari `main` commit `6bd0108`)
**Status:** Menunggu persetujuan desain

## 1. Intent dan Alasan

Aplikasi POS/inventaris saat ini memakai arsitektur offline-first: WatermelonDB/IndexedDB sebagai sumber data lokal, sync engine dua arah ke `/api/sync`, service worker/PWA untuk app shell offline, serta UI status sinkron/offline. Arsitektur ini dianggap terlalu berat untuk kebutuhan aplikasi.

Tujuan perubahan ini adalah menghapus seluruh mekanisme offline-first dan menjadikan server PostgreSQL sebagai satu-satunya sumber kebenaran. Semua baca/tulis data dari UI dilakukan melalui REST API yang sudah ada atau endpoint REST baru yang tipis. Aplikasi tetap mempertahankan alur bisnis POS, FEFO, inbound, opname, expiry, laporan, auth/device, dan desain UI yang ada.

## 2. Goals

- Semua data yang sebelumnya dibaca/ditulis lewat WatermelonDB kini dibaca/ditulis lewat REST API.
- Checkout POS menjadi request REST atomik dengan validasi stok/kedaluwarsa di server dan pemotongan batch FEFO di server.
- Hapus seluruh kode, dependensi, aset, konfigurasi, test, dan dokumentasi yang berkaitan dengan offline-first, sync, WatermelonDB, dan service worker/PWA offline.
- Hapus data/skema yang khusus sync: tabel `sync_failures`, kolom `hasAnomalyFlag`, dan fitur anomali hasil oversell offline.
- Tidak ada regresi pada fitur yang sudah ada: master data CRUD, pelanggan, produk, inbound, opname, expiry dashboard, laporan laba/shift, login/registrasi perangkat, printer WebUSB, dan scanner barcode.

## 3. Non-Goals

- Tidak mendesain ulang UI/design system atau mengganti bahasa UI (tetap Bahasa Indonesia).
- Tidak mengubah auth, JWT, registrasi perangkat, atau mekanisme role.
- Tidak mengubah skema/rumus bisnis yang tidak terkait offline: inbound, opname, laporan profit/shift, price resolver, FEFO ledger, atau format struk.
- Tidak menambah offline fallback/cache dalam bentuk apa pun (service worker, IndexedDB, local cache transaksi).
- Tidak mengubah nama repo/package `offline-pos-inventory`; hanya display name/metadata aplikasi yang dibersihkan.
- Tidak menulis ulang migration Prisma historis yang sudah ada.

## 4. Constraints dan Temuan Baseline

- `main` tertinggal 35 commit dari `develop`. Pekerjaan mengikuti `main` sesuai instruksi; jangan menarik perubahan `develop`.
- `src/core/db/prisma.ts` dan `src/core/db/index.ts` adalah Prisma client server yang dipakai banyak route. **Pertahankan**; hanya hapus bagian WatermelonDB di `src/core/db/`.
- Semua route API wajib memakai verifikasi JWT/role yang ada (`requireActiveDevice`/`requireRole`) dan mengambil `tenantId`, `branchId`, `deviceId` dari header hasil verifikasi JWT, bukan dari body/query.
- Client dashboard wajib memakai `apiFetch` agar header Authorization dan redirect 401 konsisten.
- `main` belum memiliki folder `docs/`; design dan plan akan ditambahkan di `docs/superpowers/`.
- Verifikasi referensi sebelum desain:
  - `SyncFailure` hanya dirujuk oleh `prisma/schema.prisma`, migration `20261212130000_add_sync_failures`, dan `src/app/api/sync/route.ts`.
  - `hasAnomalyFlag` hanya dirujuk oleh `prisma/schema.prisma`, `src/app/api/sync/route.ts`, `src/app/api/inventory/anomalies/**`, `src/features/inventory/AnomalySection.tsx`, dan model/schema WatermelonDB.
  - Setelah route sync, endpoint/UI anomali, dan WatermelonDB dihapus, drop keduanya tidak memengaruhi fitur lain. Baris batch yang dulu ditandai anomali **tidak dihapus**; hanya flag-nya yang hilang sehingga riwayat kuantitas batch tetap ada.

## 5. Pendekatan

### A. REST per layar/resource terbatas — dipilih

Reuse CRUD REST yang sudah ada. Tambah endpoint agregat tipis untuk kebutuhan layar yang sebelumnya membaca beberapa koleksi WatermelonDB sekaligus.

- Kelebihan: jumlah request dan join data di klien paling kecil; cocok dengan pola hook yang ada; server tetap sumber kebenaran.
- Kekurangan: ada beberapa endpoint baru yang perlu test dan kontrak yang harus dijaga.

### B. REST resource murni tanpa endpoint agregat — ditolak

POS memanggil produk, batch, satuan, pelanggan, grup, konversi, dan harga tier secara terpisah lalu join di klien.

- Kelebihan: endpoint baru lebih sedikit.
- Kekurangan: banyak request per layar, perlu penanganan pagination/parallel fetch, dan logika join pindah ke klien. Lebih rapuh untuk POS.

### C. Pertahankan WatermelonDB sebagai cache baca — ditolak

Tetap membawa beban WatermelonDB/IndexedDB dan bertentangan dengan tujuan menghapus offline-first.

## 6. Desain REST API

### 6.1 Endpoint existing yang dipakai ulang

Tidak diubah kontraknya kecuali pembersihan referensi offline:

- `GET/POST/PATCH/DELETE /api/brands`, `/api/categories`, `/api/units`, `/api/customer-groups`, `/api/customers`, `/api/products`, `/api/customer-groups/[id]`.
- `POST /api/inbound`, `POST /api/inventory/opname`.
- `GET /api/reports/profit`, `GET /api/reports/shift`, `POST /api/reports/shift/close`.
- Auth: `/api/auth/register`, `/api/auth/pin-verify`, `/api/auth/login`.
- `GET /api/products` sudah mengembalikan `unitRef`, `categoryRef`, `brandRef`, dan `defaultPrice`; dipakai untuk lookup barang masuk.

### 6.2 Endpoint baru

Semua endpoint baru: `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, response JSON, error konsisten `{ error: string }` (plus detail bila perlu), dan memakai verifikasi auth yang ada.

#### `GET /api/pos/catalog`

Auth: `requireActiveDevice` (semua role aktif boleh membaca; branch dari JWT).

Response:

```json
{
  "products": [{
    "id": "uuid",
    "sku": "string",
    "name": "string",
    "itemType": "INV|SRV|NON-INV",
    "basePrice": 10000,
    "defaultPrice": 10000,
    "priceScheme": "SINGLE|BY_UNIT|BY_QTY|BY_LEVEL",
    "baseUnitId": "uuid|null",
    "baseBarcode": "string|null",
    "reorderPoint": 0,
    "unitConversions": [{ "unitId": "uuid", "conversionFactor": 12, "barcode": "string|null", "unitCost": 1000 }],
    "priceTiers": [{ "unitId": "uuid", "priceScheme": "string", "qtyFrom": 1, "qtyTo": 5, "customerGroupId": "uuid|null", "price": 9000 }]
  }],
  "batches": [{
    "id": "uuid", "productId": "uuid", "batchNumber": "string|null",
    "expiryDate": "ISO-8601|null", "receivedDate": "ISO-8601",
    "currentQty": 10, "unitCost": 1000, "isBlocked": false
  }],
  "units": [{ "id": "uuid", "code": "PCS", "name": "string|null" }],
  "customers": [{ "id": "uuid", "name": "string", "customerGroupId": "uuid" }],
  "customerGroups": [{ "id": "uuid", "code": "string", "name": "string", "discount": 0, "priceLevel": 1 }]
}
```

Aturan query:
- Produk aktif (`deletedAt: null`) untuk tenant, beserta konversi dan price tier aktif; urut nama/SKU stabil.
- Batch hanya untuk `tenantId` dan `branchId` dari JWT, `deletedAt: null`; urut FEFO (`expiryDate ASC NULLS LAST`, `receivedDate ASC`).
- Unit, pelanggan, dan grup aktif untuk tenant; urutan deterministik.
- Decimal dikonversi ke number; Date ke ISO string/null.

#### `POST /api/transactions`

Auth: `requireActiveDevice` (kasir/admin/owner boleh membuat transaksi; context tenant/branch/device dari JWT).

Body:

```json
{
  "id": "uuid-client-idempotency-key",
  "paymentMethod": "tunai|qris|kartu",
  "cashReceived": 50000,
  "items": [{
    "productId": "uuid",
    "unitId": "uuid|null",
    "quantity": 2,
    "sellingPrice": 10000
  }]
}
```

Validasi:
- `id` wajib UUID valid; dipakai sebagai ID transaksi dan idempotency key.
- `items` minimal 1; tiap `quantity` integer > 0; `sellingPrice` angka finite >= 0; `productId` wajib; `unitId` opsional string.
- `paymentMethod` salah satu dari tiga nilai (case-insensitive dinormalisasi ke lowercase).
- `cashReceived` opsional secara tipe, tetapi wajib untuk `paymentMethod = tunai`; harus angka finite >= 0. Setelah total server dihitung, `tunai` dengan `cashReceived < totalAmount` ditolak 400 `{ error: 'Uang tunai kurang', code: 'INSUFFICIENT_CASH' }`.
- Semua produk dicari dalam tenant yang sama dan aktif (`deletedAt: null`); produk tidak ditemukan → 404/400.
- Satuan jual: jika `unitId` sama dengan `baseUnitId`, faktor 1; selain itu harus ada `UnitConversion` aktif untuk produk+unit tersebut; faktor diambil dari DB, bukan payload. `unitId` yang tidak valid ditolak 400 agar tidak menyimpan referensi palsu.
- Total dihitung server dari `sum(quantity * sellingPrice)` dibulatkan 2 desimal; harga tier/diskon tetap dihitung klien seperti perilaku sync saat ini.
- Validasi stok di dalam transaksi DB:
  - Untuk item stok (`itemType` bukan `SRV`/`NON-INV`), ambil batch aktif branch dengan `isBlocked = false`, `currentQty > 0`, dan belum kedaluwarsa (`expiryDate IS NULL OR expiryDate >= now`), urut FEFO, lock `FOR UPDATE`.
  - Kebutuhan stok = `quantity * unitFactor` dalam satuan dasar.
  - Jika total batch layak < kebutuhan → 409 `{ error: 'Stok tidak cukup', code: 'INSUFFICIENT_STOCK', productId }`; tidak membuat batch negatif/anomali.
  - Jika semua batch kedaluwarsa/diblokir → 409 `{ error: 'Produk tidak dapat dijual — batch kedaluwarsa atau diblokir', code: 'EXPIRED_OR_BLOCKED', productId }`.
  - Kurangi batch FEFO dan buat `TransactionItemBatch` dengan `qtyDeducted`/`costApplied` seperti implementasi sync saat ini. Batch kedaluwarsa/diblokir tidak dipotong.
  - Untuk `SRV`/`NON-INV`: tidak ada pengecekan/deduction batch.
- Idempotensi: jika transaksi dengan `id` sudah ada, kembalikan transaksi existing (200) tanpa memotong stok dua kali. Jika `id` milik tenant/branch lain → 409.
- Persistensi dalam satu `prisma.$transaction`: `Transaction` (tenant/branch/device dari JWT, `receiptNumber = RCP-<8 karakter pertama id uppercase>`, `totalAmount`, `paymentMethod`, `transactionDate = now`), `TransactionItem`, `TransactionItemBatch`, update batch. Tidak mengisi `cashierPinUsed` (tetap null).
- Response sukses 201:

```json
{
  "id": "uuid",
  "receiptNumber": "RCP-XXXXXXXX",
  "totalAmount": 20000,
  "paymentMethod": "tunai",
  "cashReceived": 50000,
  "change": 30000,
  "transactionDate": "ISO-8601"
}
```

`cashReceived` dan `change` tidak disimpan sebagai kolom baru; keduanya diturunkan dari request yang tervalidasi dan total server (`change = tunai ? cashReceived - totalAmount : 0`) agar struk/dialog memakai angka yang sama dengan yang tercatat.

#### `GET /api/transactions`

Auth: `requireActiveDevice`. Query: `from`, `to` (ISO date, opsional; default hari ini menurut waktu server), `limit` (default 50, max 100). Filter tenant+branch dari JWT dan `transactionDate` di rentang. Response:

```json
{
  "data": [{
    "id": "uuid", "receiptNumber": "string", "totalAmount": 20000,
    "paymentMethod": "tunai", "transactionDate": "ISO-8601"
  }],
  "total": 12
}
```

Dipakai POS untuk menghitung transaksi hari ini; tidak perlu endpoint terpisah.

#### `GET /api/inventory`

Auth: `requireActiveDevice` (read-only; halaman admin/owner dan badge sidebar). Context tenant+branch dari JWT. Response:

```json
{
  "products": [{ "id": "uuid", "sku": "string", "name": "string", "categoryName": "string|null", "reorderPoint": 0 }],
  "batches": [{
    "id": "uuid", "productId": "uuid", "productName": "string", "productSku": "string",
    "batchNumber": "string|null", "receivedDate": "ISO-8601", "expiryDate": "ISO-8601|null",
    "currentQty": 10, "unitCost": 1000, "isBlocked": false
  }],
  "summary": { "totalProducts": 1, "lowStockCount": 0, "expiringCount": 0, "totalInventoryValue": 10000 }
}
```

Definisi summary (dipertahankan dari perilaku UI WDB):
- Available per produk = jumlah `currentQty` batch aktif yang tidak diblokir.
- `lowStockCount` = jumlah produk aktif dengan available <= `reorderPoint`.
- `expiringCount` = jumlah batch branch dengan `currentQty > 0` dan `expiryDate <= now + 30 hari` (termasuk yang diblokir, sama seperti badge expiry saat ini).
- `totalInventoryValue` = sum(max(0, currentQty) * unitCost) untuk batch aktif yang tidak diblokir.
- Produk aktif tenant; batch hanya branch JWT; urutan deterministik.

#### `GET /api/inventory/summary`

Auth: `requireActiveDevice`. Hanya mengembalikan `{ lowStockCount, expiringCount }` dengan definisi sama seperti di atas, untuk badge sidebar tanpa memuat seluruh daftar batch/produk.

#### `PATCH /api/inventory/batches/[id]`

Auth: `requireRole(request, ['admin'])` (owner superset). Body `{ "isBlocked": true|false }`. Validasi boolean; cari batch dengan `id`, `tenantId`, `branchId` dari JWT, `deletedAt: null`; 404 jika tidak ada. Update `isBlocked`; response `{ id, isBlocked }`. Dipakai halaman kedaluwarsa untuk blokir/buka blokir.

### 6.3 File server yang baru/dihapus

- Baru:
  - `src/app/api/pos/catalog/route.ts`
  - `src/app/api/transactions/route.ts` (GET + POST)
  - `src/app/api/inventory/route.ts`
  - `src/app/api/inventory/summary/route.ts`
  - `src/app/api/inventory/batches/[id]/route.ts`
  - service checkout server (mis. `src/features/transactions/checkout.ts`) berisi validasi + FEFO + persistensi; route memanggil service ini.
  - helper pure stok (mis. `src/features/inventory/stock.ts`) untuk klasifikasi batch layak/expired/blocked dan perhitungan summary, dipakai route checkout dan inventory.
- Dihapus:
  - `src/app/api/sync/**`
  - `src/app/api/inventory/anomalies/**`
  - `src/features/inventory/AnomalySection.tsx`
  - `src/core/sync/**`
  - seluruh bagian WatermelonDB di `src/core/db/` (`DatabaseProvider.tsx`, `hooks.ts`, `migrations.ts`, `models/`, `schema.ts`, `watermelon.ts`), sambil mempertahankan `prisma.ts`, `index.ts`, dan README Prisma yang diperbarui.
  - hook/helper WDB-only: `useLowStockBadge.ts`, `useExpiryBadge.ts`, `deviceBranch.ts`, `notifications.ts`, test badge WDB; diganti hook REST.
- `src/features/inventory/expiryGuard.ts` dan testnya ditulis ulang menjadi fungsi pure atas array batch (dipakai pre-check kasir); aturan stok/expired server adalah sumber kebenaran akhir.

## 7. Perubahan Client/UI

### 7.1 Data layer

- Semua fetch REST dashboard lewat `apiFetch`.
- Hook master data (`useBrands`, `useCategories`, `useUnits`, `useCustomerGroups`) diubah dari query WatermelonDB menjadi fetch REST ke endpoint GET masing-masing, mengembalikan tipe plain object dan `refetch`. Halaman memanggil `refetch()` setelah create/update/delete sukses.
- Hook baru `usePosCatalog` mengambil `/api/pos/catalog` (loading, error, refetch).
- Hook baru `useInventory` mengambil `/api/inventory` (loading, error, refetch), dipakai inventaris dan kedaluwarsa.
- Hook badge sidebar mengambil `/api/inventory/summary` (satu fetch, toast stok rendah sekali setelah load; refresh saat pathname berubah bila perlu).
- Hapus semua import/use `@nozbe/watermelondb`, `@/core/db` non-Prisma, `@/core/sync`, `syncDatabase`, `useSyncContext`, `useSyncManager`, `DatabaseProvider`.

### 7.2 Halaman

- **Layout root & dashboard**: hapus `DatabaseProvider`; hapus metadata manifest dan title/description offline; dashboard layout tidak lagi memantau `online`/`offline` atau mengirim `isOffline` ke `RetailShell`.
- **RetailShell**: hapus `SyncContext`, status sync/pending/error, prop `isOffline`, badge Offline, dan catatan transaksi belum terkirim di dialog eject. Store card tetap menampilkan cabang aktif; badge low stock/expiry memakai REST summary. Hapus `formatSyncLabel` dari `navPaths.ts` dan testnya.
- **Login (`/masuk`)**: hapus `usePendingSyncCount`, `isOffline`, `lastSyncDisplay`, banner konektivitas, catatan halaman bisa dibuka offline, dan tombol simulasi offline. Form login/registrasi tidak berubah.
- **Kasir (`/kasir`)**:
  - Ganti hook WDB dengan `usePosCatalog`; mapping produk/batch dari response REST, termasuk unit/conversion/price tier/customer/group.
  - Hapus banner online/offline, tombol simulasi, status `isSyncing`, dan indikator transaksi tersimpan lokal/tersinkron.
  - Checkout memanggil `POST /api/transactions` dengan id UUID, paymentMethod, cashReceived, dan item cart; cegah double submit; tombol/status menampilkan loading.
  - Sukses: gunakan `receiptNumber`, total, metode, `cashReceived`, `change`, dan waktu dari response server untuk dialog/struk; cetak struk setelah checkout sukses; kosongkan cart; perbarui hitungan transaksi hari ini.
  - Gagal (stok kurang/expired/validasi/jaringan): tampilkan toast error, pertahankan cart, dan refetch katalog untuk stok terbaru.
  - Hitungan transaksi hari ini diambil dari `GET /api/transactions?from=<awal hari lokal>&to=<akhir hari lokal>&limit=1` memakai field `total`.
  - Pre-check expiry saat scan memakai fungsi pure atas batch dari catalog; server tetap validasi final.
- **Barang masuk (`/barang-masuk`)**: hapus lookup WDB, state `isOnline`/listener, cek koneksi khusus offline, dan `triggerSync`; lookup produk hanya lewat `GET /api/products?search=...` dan cocokkan SKU; setelah `POST /api/inbound` sukses, reset form dan toast (data halaman inventaris akan refetch saat dibuka).
- **Inventaris (`/inventaris`)**: ganti WDB hooks dengan `useInventory`; derive item dari products+batches REST; hapus `AnomalySection`, `role` state khusus anomali, `triggerSync`, dan copy "stok lokal diperbarui setelah sinkronisasi". Setelah opname sukses, panggil `refetch()` dan tampilkan ringkasan.
- **Kedaluwarsa (`/kedaluwarsa`)**: ganti WDB hooks dengan `useInventory`; blokir/buka blokir memanggil `PATCH /api/inventory/batches/[id]` dengan optimistic update + rollback/toast error + refetch; hapus komentar WatermelonDB.
- **Laporan (`/laporan`)**: hapus state `isOnline`, listener online/offline, banner offline, dan gate koneksi pada fetch/tutup shift. Error jaringan cukup memakai error state/toast yang sudah ada.
- **Pelanggan/produk/quick-add**: hapus semua `useDatabase`/`syncDatabase`/non-blocking sync dari `CustomerFormDialog`, halaman tambah/ubah pelanggan, dan `QuickAddOption`; REST API sudah menjadi jalur simpan.
- **Komponen/design token**: hapus varian `offline` dari `Badge`/UI badge (jika tidak ada pemakaian), update README komponen; copy UI yang menyebut offline/sinkron dihapus.

## 8. Database dan Migration

- Ubah `prisma/schema.prisma`:
  - Hapus model `SyncFailure`.
  - Hapus field `hasAnomalyFlag` dari `InventoryBatch`.
- Tambahkan satu migration baru (timestamp setelah migration terakhir `20261212150000`, misalnya `20261216000000_remove_offline_sync`):
  - `DROP TABLE IF EXISTS "sync_failures";`
  - `ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "hasAnomalyFlag";`
- Migration historis tidak diubah.
- Tidak menghapus baris `inventory_batches`; batch yang dulu anomali tetap ada sebagai catatan stok.
- Rollback/backup: sebelum deploy produksi, backup DB seperti biasa. Rollback kode memungkinkan, tetapi rollback data `sync_failures`/flag anomali hanya dari backup. Ini diterima karena data tersebut hanya artefak sync dan tidak dipakai fitur lain.

## 9. Dependensi, PWA, dan Pembersihan Aset

- `package.json`: hapus `@nozbe/watermelondb`, `@nozbe/with-observables`, `next-pwa`, dan plugin Babel khusus decorator WatermelonDB (`@babel/plugin-proposal-decorators`, `@babel/plugin-proposal-class-properties`) setelah memastikan tidak ada pemakaian lain; perbarui `package-lock.json`.
- Hapus `babel.config.js`; hapus opsi `experimentalDecorators`/`emitDecoratorMetadata` dari `tsconfig.json` jika tidak ada decorator tersisa.
- `next.config.js`: jadikan konfigurasi Next biasa tanpa wrapper `next-pwa`/runtime caching/fallback offline.
- Hapus aset PWA/offline: `public/sw.js`, `public/workbox-*.js`, `public/worker-*.js`, `public/fallback-*.js`, `public/offline.html`, `public/manifest.json`, dan ikon PWA di `public/icons/` jika hanya dirujuk manifest.
- `src/app/layout.tsx`: hapus import manifest/PWA dan `DatabaseProvider`.
- Tambahkan pembersihan transisi sekali jalan di root layout (komponen client kecil, mis. `LegacyServiceWorkerCleanup`): saat mount, unregister semua service worker lama (`navigator.serviceWorker.getRegistrations()`) dan hapus cache lama (`caches.keys()` → `caches.delete`), tanpa menghapus localStorage/token/tenant. Ini mencegah service worker lama tetap menyajikan app shell/chunk offline setelah aset PWA dihapus; komponen ini murni pembersihan migrasi dan bisa dihapus pada rilis berikutnya setelah perangkat lama ter-update.
- `src/shared/utils/env.ts` dan `.env.example`: ganti default nama aplikasi menjadi nama non-offline (mis. `POS Inventory`), hapus `NEXT_PUBLIC_SYNC_INTERVAL_MS`; nama package/repo dipertahankan.
- Hapus file/dokumentasi offline: `src/core/sync/README.md` (ikut folder sync), `src/core/db/README.md` ditulis ulang untuk Prisma, `src/features/pos/README.md` diperbarui (checkout lewat REST, bukan WatermelonDB), dan referensi offline di `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, `overview.txt`, `principles.txt`, `patterns.txt`, `components.txt`, `src/shared/components/README.md`, `src/core/auth/types.ts`, `src/features/inventory/README.md`, `src/features/tenants/README.md`, `src/core/auth/README.md` bila ada.

## 10. Test Plan

Test yang dihapus/ditulis ulang:
- Hapus test sync push/pull dan test WDB: bagian sync pull shape di `src/features/customers/__tests__/smoke-full-flow.test.ts`; Property 5 sync push di `src/features/units/__tests__/property.test.ts`; test WDB schema/backfill bila ada; `formatSyncLabel` di `navPaths.test.ts`; test `useExpiryBadge` berbasis WatermelonDB.
- Tulis ulang `src/features/inventory/expiryGuard.test.ts` agar menguji fungsi pure atas batch tanpa mock `@nozbe/watermelondb`.
- Pertahankan test fitur non-offline yang sudah ada (CRUD customer/unit/group/produk, auth, laporan, dll.).

Test baru yang wajib:
- Checkout POS (`POST /api/transactions`):
  - sukses memotong batch FEFO dan mencatat `TransactionItemBatch`, total dihitung server;
  - idempotensi: request dengan `id` sama tidak memotong stok dua kali;
  - stok kurang → 409 tanpa batch negatif;
  - produk dengan semua batch expired/blocked → 409;
  - unit conversion dipakai untuk menghitung qty satuan dasar; unit tidak valid ditolak;
  - isolasi tenant/branch.
- Inventory:
  - `GET /api/inventory` dan `/summary` menghitung low stock/expiring/value sesuai definisi dan hanya branch JWT;
  - `PATCH /api/inventory/batches/[id]` mengubah `isBlocked` hanya untuk tenant/branch yang benar.
- Verifikasi akhir: `npm run typecheck`, `npm run test`, `npm run lint` (atau `next lint` sesuai script), `npx prisma validate`, dan pencarian sisa referensi `watermelondb`, `core/sync`, `syncDatabase`, `/api/sync`, `next-pwa`, `offline.html`, `pendingSync`/`lastSyncAt`.

## 11. Yang Diserahkan ke Builder

- Urutan implementasi yang disarankan: (1) schema + service/endpoint REST + test baru; (2) migrasi hook master data dan halaman CRUD; (3) migrasi POS/inventaris/kedaluwarsa/barang-masuk/laporan/login/shell; (4) hapus sync/WDB/PWA/dependensi/aset/dokumen; (5) jalankan verifikasi penuh dan sapu sisa referensi.
- Kontrak response/error endpoint baru di atas adalah acuan; detail kecil nama field helper/format internal boleh diputuskan builder selama kontrak REST dan perilaku yang dijelaskan tetap terpenuhi.
- Jangan mengubah fitur non-offline di luar yang disebutkan; jika menemukan ketergantungan tersembunyi pada WatermelonDB, migrasikan ke REST dengan pola yang sama dan tambahkan test yang relevan.
