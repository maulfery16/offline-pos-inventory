# Design: Hapus Offline-First, Migrasi Penuh ke REST API

**Tanggal:** 2026-12-16
**Branch:** `chore/remove-offline-first` (di-rebase ke `main` `9d28b7d`, merge PR #20 dari `develop`)
**Status:** Menunggu persetujuan desain

## 1. Intent dan Alasan

Aplikasi POS/inventaris saat ini memakai arsitektur offline-first: WatermelonDB/IndexedDB sebagai sumber data lokal, sync engine dua arah ke `/api/sync`, service worker/PWA untuk app shell dan login offline, serta UI status sinkron/offline. Arsitektur ini dianggap terlalu berat untuk kebutuhan aplikasi.

Tujuan perubahan ini adalah menghapus seluruh mekanisme offline-first dan menjadikan server PostgreSQL sebagai satu-satunya sumber kebenaran. Semua baca/tulis data dari UI dilakukan melalui REST API yang sudah ada atau endpoint REST baru yang tipis. Alur bisnis POS, FEFO, diskon, pembulatan, approval PIN, shift/kas laci, inbound, opname, barang keluar, transfer, saldo awal, kartu stok, laporan, dan desain UI tetap dipertahankan.

## 2. Goals

- Semua data yang sebelumnya dibaca/ditulis lewat WatermelonDB kini dibaca/ditulis lewat REST API.
- Checkout POS menjadi request REST atomik dengan validasi stok/kedaluwarsa, harga, diskon, dan FEFO di server.
- Hapus seluruh kode, dependensi, aset, konfigurasi, test, dan dokumentasi yang berkaitan dengan offline-first, sync, WatermelonDB, offline login, dan service worker/PWA offline.
- Hapus artefak khusus sync: `sync_failures`, `hasAnomalyFlag`, fitur anomali stok, halaman/endpoint sinkronisasi, dan audit anomali harga (diganti validasi harga server saat checkout).
- Tidak ada regresi pada fitur yang sudah ada: master data, pelanggan, produk, supplier, inbound, inventaris (opname/barang keluar/transfer/saldo awal/kartu stok/laporan), kedaluwarsa, laporan laba/shift/kas laci, riwayat/void transaksi, auth/device, printer WebUSB, dan scanner barcode.

## 3. Non-Goals

- Tidak mendesain ulang UI/design system atau mengganti bahasa UI (tetap Bahasa Indonesia).
- Tidak mengubah auth/role/JWT, registrasi perangkat, atau HttpOnly cookie session.
- Tidak mengubah rumus bisnis yang tidak terkait offline: FEFO, diskon grup/manual, pembulatan, approval PIN admin, laporan, ledger mutasi, idempotensi dokumen inventaris.
- Tidak menambah offline fallback/cache dalam bentuk apa pun.
- Tidak mengubah nama repo/package `offline-pos-inventory`; hanya display name/metadata aplikasi yang dibersihkan.
- Tidak menulis ulang migration Prisma historis yang sudah ada.
- Tidak menghapus fitur local-storage non-offline seperti keranjang ditahan (`pos.heldTransactions`), profil printer, atau info sesi/tenant.

## 4. Constraints dan Temuan Baseline (`main` `9d28b7d`)

- Next.js 16 dengan `src/proxy.ts` (bukan `src/middleware.ts`), verifikasi JWT cookie HttpOnly `pos_session` + fallback Bearer device. Prisma hanya di route handler; proxy tetap Edge-compatible.
- `src/core/db/prisma.ts` dan `src/core/db/index.ts` adalah Prisma client server yang dipakai banyak route. **Pertahankan**; hapus hanya bagian WatermelonDB di `src/core/db/`.
- Semua route API wajib memakai verifikasi auth yang ada (`authenticateRequest`/`authenticateRole`/`authenticateSession`/`requireActiveDevice`) dan mengambil `tenantId`, `branchId`, `deviceId`, `userId`, `role` dari token terverifikasi, bukan body/query.
- Client dashboard wajib memakai `apiFetch` agar cookie/legacy token dan redirect 401 konsisten.
- Baseline sudah memiliki REST yang bisa dipakai ulang:
  - CRUD master data: `/api/products`, `/api/categories`, `/api/brands`, `/api/units`, `/api/customers`, `/api/customer-groups`, `/api/suppliers`, `/api/branches`, `/api/users`, `/api/devices`, `/api/tenants`.
  - Inventaris: `POST /api/inbound`, `GET /api/inbound/receipts`, `POST /api/inventory/opname`, `POST /api/inventory/stock-out`, `POST /api/inventory/transfer`, `POST /api/inventory/opening`, `POST /api/inventory/batches/[id]/block`, `GET /api/inventory/movements`, `GET /api/reports/inventory`.
  - Transaksi: `GET /api/transactions` (riwayat admin/owner), `POST /api/transactions/[id]/void`.
  - Laporan/shift: `/api/reports/profit`, `/api/reports/shift/*`, `/api/reports/shift/cash`, `/api/reports/shift/open`, `/api/reports/shift/close`.
  - Auth/ops: `/api/auth/*`, `/api/audit-logs`, `/api/health`.
- Yang belum punya REST:
  - Checkout POS (`POST /api/transactions`) dan data POS (katalog produk/konversi/harga tier/pelanggan/grup/batch/unit).
  - Riwayat struk & jumlah transaksi hari ini untuk kasir (butuh scope device/branch + role kasir).
  - Snapshot stok/batch/unit/konversi untuk halaman inventaris.
  - Ringkasan badge sidebar (stok rendah/kedaluwarsa).
- Logika transaksi server sudah diekstrak di `src/features/sync/processTransaction.ts` (`applyTransaction`): validasi, resolusi harga tier, diskon grup, approval diskon manual via JWT `approval`, pembulatan, FEFO lock, `StockMovement`, idempotensi UUID, price anomaly, dan oversell anomaly. Logika ini akan dipindah/diadaptasi ke layanan transaksi online.
- Artefak offline-first tambahan di baseline ini:
  - `src/core/auth/offlineCache.ts` (PIN/password verifier & cache cabang di localStorage) dan fallback login offline di `/masuk`.
  - `src/core/db/reset.ts` (reset WatermelonDB + offline credentials).
  - `PwaRegister.tsx`, `worker/index.js` (app-shell cache `/`, `/masuk`, `/kasir`), `public/sw.js`, `manifest.json`, ikon PWA.
  - `/pengaturan/sinkronisasi` + `/api/sync/failures*` + `/api/sync/price-anomalies/*` + alert sinkron di `RetailShell`.
  - `useOnlineStatus` dipakai banyak halaman inventaris untuk banner/gate offline.
  - `Device.lastSeenAt` saat ini hanya diperbarui oleh `/api/sync` dan refresh-device/register. Setelah sync dihapus, pembaruan `lastSeenAt` harus dipindahkan ke auth helper agar halaman Perangkat tidak kehilangan info "terakhir aktif".
- Data yang di-drop:
  - `SyncFailure` hanya dirujuk oleh route sync/failures, replay, migration `20261212130000_add_sync_failures`, dan test integrasi sync.
  - `hasAnomalyFlag` hanya dirujuk sync/anomaly endpoints, `AnomalySection`, model WDB, dan query halaman inventaris/opname.
  - `Transaction.hasPriceAnomaly` + `priceAnomalyResolvedAt/By/Note` hanya dipakai `processTransaction`, route price-anomalies, filter sinkronisasi, dan test.
  - Verifikasi ini memastikan drop tidak memengaruhi fitur lain setelah route sync/anomali/halaman sinkronisasi dihapus.

## 5. Pendekatan

### A. REST per layar/resource terbatas — dipilih

Reuse CRUD REST yang sudah ada. Tambah endpoint baca agregat tipis dan endpoint checkout untuk kebutuhan layar yang sebelumnya membaca beberapa koleksi WatermelonDB sekaligus.

- Kelebihan: jumlah request/join di klien paling kecil; cocok dengan hook yang ada; server tetap sumber kebenaran.
- Kekurangan: ada beberapa endpoint baru yang perlu test dan kontrak yang harus dijaga.

### B. REST resource murni tanpa endpoint agregat — ditolak

POS dan halaman inventaris memanggil produk, batch, satuan, konversi, harga tier, pelanggan, dan grup terpisah lalu join di klien.

- Kelebihan: endpoint baru lebih sedikit.
- Kekurangan: banyak request, perlu menangani pagination/parallel fetch, dan logika join pindah ke klien. Lebih rapuh untuk POS dan halaman inventaris.

### C. Pertahankan WatermelonDB sebagai cache baca — ditolak

Tetap membawa beban WatermelonDB/IndexedDB dan bertentangan dengan tujuan menghapus offline-first.

## 6. Desain REST API

### 6.1 Endpoint existing yang dipakai ulang

Tidak diubah kontraknya kecuali pembersihan referensi offline/anomali:

- Master data: `/api/brands`, `/api/categories`, `/api/units`, `/api/customer-groups`, `/api/customers`, `/api/products`, `/api/suppliers`, `/api/branches`, `/api/users`, `/api/devices`, `/api/tenants`.
- Inventaris: `POST /api/inbound`, `GET /api/inbound/receipts`, `POST /api/inventory/opname`, `POST /api/inventory/stock-out`, `POST /api/inventory/transfer`, `POST /api/inventory/opening`, `GET /api/inventory/movements`, `GET /api/reports/inventory`, `POST /api/inventory/batches/[id]/block` (body `{ blocked: boolean, reason?: string }`).
- Transaksi/laporan: `GET /api/transactions` (riwayat admin/owner), `POST /api/transactions/[id]/void`, `/api/reports/*`, `/api/reports/shift/*`.
- Auth/ops: `/api/auth/*`, `/api/audit-logs`, `/api/health`.

Catatan: `POST /api/inventory/batches/[id]/block` sudah ada dan menjadi kontrak final blokir/buka batch; tidak menambah endpoint PATCH baru.

### 6.2 Endpoint baru/perubahan

Semua endpoint baru: `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, response JSON, error konsisten `{ error: string }` (plus `code`/detail bila perlu), dan memakai verifikasi auth yang ada.

#### `GET /api/pos/catalog`

Auth: `requireActiveDevice` (semua role aktif; branch dari JWT). Response:

```json
{
  "products": [{
    "id": "uuid", "sku": "string", "name": "string",
    "itemType": "INV|SRV|NON-INV", "basePrice": 10000, "defaultPrice": 10000,
    "baseCost": 8000, "priceScheme": "SINGLE|BY_UNIT|BY_QTY|BY_LEVEL",
    "baseUnitId": "uuid|null", "baseBarcode": "string|null", "reorderPoint": 0,
    "trackExpiry": false,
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

Aturan:
- Produk aktif (`deletedAt: null`) tenant + konversi & price tier aktif; urutan deterministik.
- Batch hanya `tenantId` + `branchId` JWT, `deletedAt: null`, urut FEFO.
- Unit, pelanggan, grup aktif untuk tenant.
- Decimal → number; Date → ISO string/null.

#### `POST /api/transactions`

Ditambahkan ke route `src/app/api/transactions/route.ts` (GET riwayat tetap ada). Auth: `authenticateRole(request, ['kasir', 'admin', 'owner'])`; `cashierId` diambil dari `auth.payload.userId` (bukan body), tenant/branch/device dari JWT.

Body:

```json
{
  "id": "uuid-client-idempotency-key",
  "customerId": "uuid|null",
  "paymentMethod": "tunai|qris|kartu",
  "paymentReference": "string|null",
  "manualDiscountAmount": 0,
  "roundingAmount": 0,
  "discountApproval": "jwt-approval-token|null",
  "cashReceived": 50000,
  "expectedTotal": 20000,
  "items": [{
    "productId": "uuid",
    "unitId": "uuid|null",
    "quantity": 2,
    "sellingPrice": 10000
  }]
}
```

Validasi dan perilaku server:
- `id` wajib UUID valid; idempotency key. Jika transaksi dengan `id` sudah ada di tenant+branch yang sama → kembalikan transaksi existing (200) tanpa memotong stok lagi. Jika `id` milik tenant/branch lain → 409.
- `items` minimal 1; `quantity` integer > 0; `sellingPrice` finite >= 0; `paymentMethod` salah satu dari tiga nilai (dinormalisasi lowercase); `customerId` opsional harus customer aktif tenant; `unitId` jika diisi harus `baseUnitId` atau `UnitConversion` aktif produk; selain itu 400.
- `cashReceived`: wajib untuk `tunai`, finite >= 0; setelah total server dihitung, `tunai` dengan `cashReceived < total` ditolak 400 `{ code: 'INSUFFICIENT_CASH' }`.
- `expectedTotal`: wajib angka finite >= 0 — total akhir yang dilihat kasir di layar sebelum bayar.
- Total **dihitung server**: harga per baris di-resolve dari master (`resolveSellingPrice` dengan price tier + customer group), diskon grup dihitung `calculateDiscount`, diskon manual divalidasi token approval admin (sama seperti `applyTransaction` saat ini), diskon manual tidak boleh melebihi subtotal setelah diskon grup, pembulatan maksimal Rp100, total akhir = `subtotal - diskon - manual + rounding`.
- Jika `sellingPrice` klien berbeda > 0.01 dari harga hasil resolve server → 409 `{ code: 'PRICE_CHANGED', productId, expected }`; transaksi tidak dicatat.
- Jika `expectedTotal` klien berbeda > 0.01 dari total hasil hitung server (mis. diskon grup berubah setelah katalog dimuat) → 409 `{ code: 'TOTAL_MISMATCH', expected }`; transaksi tidak dicatat. **Keputusan desain:** audit anomali harga setelah transaksi dihapus; server menolak harga/total basi dan klien refetch katalog lalu hitung ulang keranjang.
- Stok (item `INV`, bukan `SRV`/`NON-INV`):
  - Ambil batch aktif branch dengan `isBlocked=false`, `currentQty > 0`, belum kedaluwarsa (`expiryDate IS NULL OR expiryDate::date >= hari ini WIB`), urut FEFO, lock `FOR UPDATE`.
  - Kebutuhan = `quantity * unitFactor` satuan dasar.
  - Jika stok layak kurang → rollback seluruh transaksi, 409 `{ code: 'INSUFFICIENT_STOCK', productId }`. Tidak membuat batch negatif/anomali.
  - Kurangi batch FEFO dan buat `TransactionItemBatch` + `StockMovement` (`type: 'sale'`) seperti logika sync saat ini.
  - `SRV`/`NON-INV` tidak butuh/ memotong batch.
- Transaksi DB membuat `Transaction` (id, tenant/branch/device, `receiptNumber = RCP-<8 id uppercase>`, `totalAmount` server, `discountAmount`, `manualDiscountAmount`, `discountApprovedBy`, `roundingAmount`, `paymentMethod`, `paymentReference`, `customerId`, `cashierId`, `cashReceived`, `transactionDate = now`, `status: posted`), `TransactionItem` (dengan alokasi diskon per baris seperti saat ini), `TransactionItemBatch`, update batch, dan `StockMovement`.
- Response sukses 201 (replay 200):

```json
{
  "id": "uuid", "receiptNumber": "RCP-XXXXXXXX",
  "totalAmount": 20000, "discountAmount": 0, "roundingAmount": 0,
  "paymentMethod": "tunai", "cashReceived": 50000, "change": 30000,
  "transactionDate": "ISO-8601", "status": "posted", "replayed": false
}
```

`cashReceived` disimpan di kolom baru nullable `Transaction.cashReceived`; `change` diturunkan (`tunai ? cashReceived - totalAmount : 0`). Untuk non-tunai simpan `cashReceived = totalAmount`.

#### `GET /api/transactions/recent`

Auth: `authenticateRole(request, ['kasir', 'admin', 'owner'])`. Scope tenant+branch+device dari JWT (till saat ini). Query `limit` (default 20, max 100). Mengembalikan transaksi terbaru device ini yang **hanya berstatus `posted`** (urut `transactionDate desc`; transaksi void tetap tersedia di Riwayat Transaksi admin/owner) beserta `todayCount` transaksi posted hari ini (WIB) untuk device ini:

```json
{
  "data": [{
    "id": "uuid", "receiptNumber": "string", "transactionDate": "ISO-8601",
    "totalAmount": 20000, "discountAmount": 0, "roundingAmount": 0,
    "paymentMethod": "tunai", "paymentReference": null,
    "cashReceived": 50000, "status": "posted",
    "items": [{ "name": "string", "quantity": 2, "sellingPrice": 10000 }]
  }],
  "todayCount": 12
}
```

Dipakai POS untuk dialog riwayat struk/cetak ulang dan hitungan transaksi hari ini; transaksi lama dengan `cashReceived = null` fallback ke `totalAmount`.

#### `GET /api/inventory/stock`

Auth: `requireActiveDevice` (halaman admin/owner; read-only). Context tenant+branch dari JWT. Response:

```json
{
  "products": [{
    "id": "uuid", "sku": "string", "name": "string", "itemType": "string",
    "trackExpiry": false, "categoryId": "uuid|null", "rack": "string|null",
    "reorderPoint": 0, "baseUnitId": "uuid|null", "baseBarcode": "string|null",
    "priceScheme": "string", "basePrice": 10000, "defaultPrice": 10000, "baseCost": 8000
  }],
  "batches": [{
    "id": "uuid", "productId": "uuid", "batchNumber": "string|null",
    "expiryDate": "ISO-8601|null", "receivedDate": "ISO-8601",
    "currentQty": 10, "unitCost": 1000, "isBlocked": false
  }],
  "units": [{ "id": "uuid", "code": "string", "name": "string|null" }],
  "unitConversions": [{ "id": "uuid", "productId": "uuid", "unitId": "uuid", "conversionFactor": 12, "barcode": "string|null" }],
  "summary": { "lowStockCount": 0, "expiringCount": 0 }
}
```

Aturan: produk aktif tenant; batch hanya branch JWT `deletedAt: null`; unit/konversi aktif; urutan deterministik. `summary` memakai definisi yang sama dengan badge:
- `lowStockCount` = jumlah produk stok (`itemType` bukan `SRV`/`NON-INV`) aktif yang total `currentQty` batch non-blocked-nya <= `reorderPoint`.
- `expiringCount` = jumlah batch branch dengan `currentQty > 0` dan `expiryDate <= now + 30 hari`.
Halaman inventaris/kedaluwarsa/opname/barang-keluar/transfer/saldo-awal/kartu-stok memakai snapshot ini (kategori dari `GET /api/categories`).

#### `GET /api/inventory/summary`

Auth: `requireActiveDevice`. Hanya mengembalikan `{ lowStockCount, expiringCount }` dengan definisi sama, untuk badge sidebar tanpa memuat seluruh snapshot.

### 6.3 Server service dan auth

- Pindahkan/refactor `src/features/sync/processTransaction.ts` → `src/features/transactions/processTransaction.ts` (hapus folder `features/sync`). Fungsi menerima payload REST, tidak lagi tipe WDB `*_id`/`*_amount`, dan mode online:
  - Idempotensi UUID, validasi produk/unit, resolusi harga/diskon, approval token, pembulatan, FEFO batch lock, `TransactionItemBatch`, `StockMovement`.
  - Tidak membuat `SyncFailure`, tidak membuat batch anomali/`hasAnomalyFlag`, tidak menandai `hasPriceAnomaly`; kelebihan stok → rollback/409; mismatch harga/diskon → 409.
  - `cashReceived` divalidasi dan disimpan.
- Helper pure `src/features/inventory/stock.ts` untuk klasifikasi batch layak/expired/blocked dan perhitungan summary; dipakai route checkout + inventory stock/summary.
- `src/core/auth/requireRole.ts`: tambahkan throttle update `Device.lastSeenAt` (mis. in-memory map per device 5 menit, fire-and-forget) di jalur auth yang memverifikasi device aktif, sehingga aktivitas API biasa tetap memperbarui "Terakhir aktif" setelah `/api/sync` hilang. Update test integrasi untuk memverifikasi ini.

### 6.4 File server baru/hapus

- Baru:
  - `src/app/api/pos/catalog/route.ts`
  - `src/app/api/transactions/recent/route.ts`
  - `src/app/api/inventory/stock/route.ts`
  - `src/app/api/inventory/summary/route.ts`
  - `src/features/transactions/processTransaction.ts` (hasil pindah/refactor)
  - `src/features/inventory/stock.ts`
- Diubah:
  - `src/app/api/transactions/route.ts`: tambah `POST`; `GET` riwayat admin/owner tetap.
  - `src/app/api/inventory/opname`, stock-out, transfer, opening, movements, reports/inventory: pastikan tidak ada referensi `hasAnomalyFlag`/`sync` dan tetap berjalan dengan schema baru.
- Dihapus:
  - `src/app/api/sync/**` (route, failures, replay, price-anomalies)
  - `src/app/(dashboard)/pengaturan/sinkronisasi/page.tsx` (dan item nav)
  - `src/features/sync/**`
  - `src/features/pos/checkout.ts` (`persistSale`) dan test WDB-nya
  - `src/features/inventory/AnomalySection.tsx`, `src/app/api/inventory/anomalies/**`
  - `src/core/auth/offlineCache.ts`
  - `src/core/sync/**`
  - seluruh bagian WatermelonDB di `src/core/db/` (`DatabaseProvider.tsx`, `hooks.ts`, `migrations.ts`, `models/`, `schema.ts`, `watermelon.ts`, `reset.ts`), sementara `prisma.ts`, `index.ts`, README Prisma dipertahankan.
  - hook/helper WDB-only: `useLowStockBadge.ts`, `useExpiryBadge.ts`, `deviceBranch.ts`, `notifications.ts`, test badge WDB; diganti hook REST.
  - `src/features/inventory/expiryGuard.ts` ditulis ulang menjadi fungsi pure atas array batch dari katalog POS; test-nya tanpa mock WatermelonDB.

## 7. Perubahan Client/UI

### 7.1 Data layer

- Semua fetch REST dashboard lewat `apiFetch`.
- Hook master data (`useBrands`, `useCategories`, `useUnits`, `useCustomerGroups`) diubah dari query WatermelonDB ke GET REST, mengembalikan tipe plain object + `refetch`; halaman memanggil `refetch()` setelah create/update/delete.
- Hook baru:
  - `usePosCatalog` → `/api/pos/catalog` (loading, error, refetch).
  - `useInventoryStock` → `/api/inventory/stock` (loading, error, refetch), untuk semua halaman inventaris/kedaluwarsa/kartu stok.
  - `useInventorySummary` → `/api/inventory/summary`, dipakai `RetailShell` untuk badge low-stock/expiry + toast sekali.
  - `usePosTransactions` → `/api/transactions/recent` (riwayat struk + todayCount).
- Hapus `useOnlineStatus` dan export-nya; halaman memakai error state/toast API biasa saat request gagal.

### 7.2 Layout, auth, dan login

- `src/app/layout.tsx`: hapus `DatabaseProvider`, `PwaRegister`, metadata `manifest`; update title/description menjadi non-offline; mount komponen client baru `LegacyServiceWorkerCleanup` (lihat §9).
- `src/app/(dashboard)/layout.tsx`: hapus state/listener `online`/`offline` dan prop `isOffline` ke `RetailShell`; auth guard + `refreshDeviceTokenIfNeeded` tetap.
- `RetailShell`:
  - Hapus `SyncContext`, `useSyncManager`, status sync/pending/error, prop `isOffline`, badge Offline, item nav `/pengaturan/sinkronisasi`, dan fetch alert `/api/sync/failures` + toast-nya.
  - Badge stok menipis/kedaluwarsa memakai `useInventorySummary`; store card tetap menampilkan cabang aktif (tanpa baris status sinkron).
  - Dialog eject: hapus copy transaksi belum terkirim; panggil cleanup legacy (unregister SW/cache/IndexedDB/localStorage offline) saat eject; `pos.heldTransactions` dibersihkan saat eject/re-register.
- `src/app/masuk/page.tsx`:
  - Hapus import `offlineCache`, `resetLocalDeviceState`, `usePendingSyncCount`; hapus cache cabang/kasir, fallback login offline, banner konektivitas, `lastSyncDisplay`, `isOffline`, tombol simulasi, catatan "bisa dibuka walau internet putus".
  - Daftar kasir/cabang hanya dari API; error jaringan menampilkan pesan error biasa. Setelah registrasi berhasil panggil cleanup legacy (bukan reset WatermelonDB).
  - Login PIN/password hanya memanggil API; tidak menyimpan verifier di localStorage.

### 7.3 Halaman

- **Kasir (`/kasir`)**:
  - Ganti hook WDB + `persistSale` + `useSyncContext` dengan `usePosCatalog`, `usePosTransactions`, dan `apiFetch('/api/transactions')`.
  - Mapping produk/batch dari response REST (termasuk `Date` ISO string); pre-check expiry memakai fungsi pure atas batch katalog; unit/konversi/harga tier/pelanggan/grup dari katalog.
  - Hapus banner online/offline, tombol simulasi, status `isSyncing`, dan indikator `syncedOnline`/tersimpan lokal; status simpan memakai `isPaying` (sudah ada).
  - Checkout mengirim payload REST (`id` UUID, customerId, paymentMethod, paymentReference, manualDiscountAmount, roundingAmount, discountApproval, cashReceived, expectedTotal, items). Cegah double submit. Sukses: gunakan `receiptNumber`, total, diskon, pembulatan, `cashReceived`, `change`, tanggal dari response untuk struk/dialog; cetak setelah sukses; kosongkan cart; perbarui todayCount/riwayat.
  - Gagal (409 `PRICE_CHANGED`/`TOTAL_MISMATCH`/`INSUFFICIENT_STOCK`/`INSUFFICIENT_CASH`, 400, 500, network): toast error, pertahankan cart; untuk `PRICE_CHANGED`/`TOTAL_MISMATCH`/`INSUFFICIENT_STOCK` refetch katalog, hitung ulang harga/diskon keranjang dari data baru, dan tampilkan pesan agar kasir memeriksa ulang.
  - Riwayat struk & todayCount dari `GET /api/transactions/recent` (bukan WDB query); reprint memakai item dari response; `cashReceived` null fallback total.
  - Keranjang ditahan tetap memakai Zustand/localStorage (`pos.heldTransactions`) karena fitur POS, bukan offline-first.
- **Barang masuk (`/barang-masuk`)**: hapus lookup WDB, `useSyncContext`/`triggerSync`, state `isOnline`/listener, cek koneksi offline; lookup produk hanya `/api/products?search=...&limit=10` lalu `/api/products/[id]`; setelah sukses POST inbound reset form + toast. Halaman riwayat barang masuk sudah REST.
- **Inventaris (`/inventaris`)**: ganti WDB hooks dengan `useInventoryStock` + kategori REST; hapus `AnomalySection`, state role khusus anomali, filter `hasAnomalyFlag`; loading/error state dari hook.
- **Kedaluwarsa (`/kedaluwarsa`)**: ganti WDB hooks dengan `useInventoryStock`; blokir/buka memakai `POST /api/inventory/batches/[id]/block` (hapus mirror WDB dan `isOnline` guard/banner); setelah sukses refetch atau update state; error toast.
- **Opname (`/inventaris/opname`)**: ganti WDB hooks dengan `useInventoryStock` + kategori REST; hapus `useSyncContext`/`triggerSync`, `useOnlineStatus`, banner/pending sync, komentar WatermelonDB, dan gate `pendingCount/isSyncing`; tetap pakai `POST /api/inventory/opname` + idempotency `requestId` + penanganan konflik 409; setelah posting/void refetch stock dan history; snapshot diambil dari data REST.
- **Barang keluar (`/inventaris/barang-keluar`)**: sama — data stok dari `useInventoryStock`, hapus WDB/sync/offline gates, tetap `POST /api/inventory/stock-out` dan void REST + refetch.
- **Transfer (`/inventaris/transfer`)**: data stok/unit dari `useInventoryStock`; hapus WDB/sync/offline gates; tetap POST/void REST + refetch; tombol "Muat ulang" memanggil refetch stock/history (bukan `triggerSync`).
- **Saldo awal (`/inventaris/saldo-awal`)**: produk/unit dari `useInventoryStock`; hapus WDB/sync/offline gates; tetap POST/void REST + refetch.
- **Kartu stok (`/inventaris/kartu-stok`)**: opsi produk/kategori dari REST (bukan `useProducts` WDB); hapus `useOnlineStatus`; error message generic; endpoint movements tetap.
- **Laporan persediaan (`/inventaris/laporan`)**: hapus `useOnlineStatus`, banner/gate offline; fetch error state biasa.
- **Laporan laba (`/laporan`)**: hapus state/listener online/offline, banner offline, gate koneksi; error state/toast biasa.
- **Master data/pelanggan/produk**: `merek`, `jenis`, `satuan`, `grup-pelanggan` memakai hook REST dengan `refetch`, hapus `useDatabase`/`syncDatabase`/`markAsDeleted` lokal; `CustomerFormDialog`, halaman tambah/ubah pelanggan, `QuickAddOption` hapus semua sync/non-blocking sync; `ProductForm`/produk sudah REST.
- **Komponen**: hapus varian `offline` dari `Badge`/UI badge (jika tak terpakai), update README komponen; copy UI yang menyebut offline/sinkron dihapus.
- **`scripts/load-test.mjs`**: update mode read (health + `/api/products` + `/api/pos/catalog` atau `/api/inventory/stock`) dan mode push (POST `/api/transactions`, body REST) — bukan `/api/sync`.

## 8. Database dan Migration

- Ubah `prisma/schema.prisma`:
  - Hapus model `SyncFailure`.
  - Hapus `InventoryBatch.hasAnomalyFlag`.
  - Hapus `Transaction.hasPriceAnomaly`, `priceAnomalyResolvedAt`, `priceAnomalyResolvedBy`, `priceAnomalyNote` (audit anomali harga diganti validasi harga saat checkout).
  - Tambah `Transaction.cashReceived Decimal? @db.Decimal(12, 2)` (nullable untuk baris lama).
  - Update komentar `StockMovement.type`/`Transaction.deviceId` agar tidak menyebut sync (nilai lama `anomaly` tetap dibiarkan terbaca di riwayat).
- Tambahkan satu migration baru (timestamp setelah migration terakhir, mis. `20261216000000_remove_offline_sync`):
  - `DROP TABLE IF EXISTS "sync_failures";`
  - `ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "hasAnomalyFlag";`
  - `ALTER TABLE "transactions" DROP COLUMN IF EXISTS "hasPriceAnomaly", DROP COLUMN IF EXISTS "priceAnomalyResolvedAt", DROP COLUMN IF EXISTS "priceAnomalyResolvedBy", DROP COLUMN IF EXISTS "priceAnomalyNote";`
  - `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "cashReceived" DECIMAL(12,2);`
- Migration historis tidak diubah.
- Batch yang dulu anomali **tidak dihapus**; setelah flag hilang, baris batch negatif tersebut tampil sebagai batch biasa dan dapat dikoreksi lewat opname/penyesuaian. Catat sebagai risiko data lama yang perlu diketahui operator.
- Backup DB sebelum deploy produksi; rollback data kolom/tabel yang di-drop hanya dari backup.

## 9. PWA, Offline Auth, dan Pembersihan Aset

- `package.json`: hapus `@nozbe/watermelondb`, `@nozbe/with-observables`, `next-pwa`, plugin Babel decorator/class-properties khusus WatermelonDB; perbarui `package-lock.json`. `bcryptjs` tetap karena dipakai auth server. `uuid` tetap dipakai POS/dokumen.
- Hapus `babel.config.js`; hapus `experimentalDecorators`/`emitDecoratorMetadata` dari `tsconfig.json` jika tidak ada decorator tersisa. Script `--webpack` boleh dipertahankan selama build Next 16 stabil; tidak wajib diubah untuk menghapus PWA.
- `next.config.js`: jadikan konfigurasi Next biasa tanpa wrapper `next-pwa`/runtime caching/fallback; pertahankan security headers/CSP (hapus direktif worker/manifest bila tidak dipakai).
- Hapus aset PWA/offline: `public/sw.js`, `public/workbox-*.js`, `public/worker-*.js`, `public/fallback-*.js`, `public/offline.html`, `public/manifest.json`, `public/icons/*` (hanya dirujuk manifest), `worker/index.js`, `src/shared/components/PwaRegister.tsx`; bersihkan `.gitignore` bagian PWA.
- Tambahkan `src/core/storage/legacyCleanup.ts` + komponen client `LegacyServiceWorkerCleanup` di root layout:
  - Saat mount: unregister semua service worker (`navigator.serviceWorker.getRegistrations()`), hapus semua Cache Storage (`caches.keys()`), hapus localStorage key legacy offline (`offlineCredentials`, `offlineBranches`, `lastSyncAt`, `pendingSyncCount`, `syncBackfillVersion`), dan hapus IndexedDB lama `offline-pos-db` (best-effort, tanpa error bila tidak ada).
  - Jangan hapus `deviceToken`, `sessionToken`, `sessionInfo`, `tenantInfo`, `nav.expanded`, `pos.heldTransactions` saat cleanup normal; `clearLegacyOfflineState({ clearHeldCart: true })` dipanggil saat eject/re-register.
  - Komponen ini murni pembersihan migrasi; dapat dihapus pada rilis berikutnya setelah perangkat lama ter-update.
- `src/shared/utils/env.ts` & `.env.example`: default nama aplikasi non-offline (mis. `POS Inventory`), hapus `NEXT_PUBLIC_SYNC_INTERVAL_MS`/bagian Sync. Nama package/repo dipertahankan.

## 10. Pembersihan Dokumentasi

- Dokumen aktif diperbarui agar menggambarkan REST/online-only: `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, `docs/production-runbook.md`, `docs/ipos4-reference.md`, `overview.txt`, `principles.txt`, `patterns.txt`, `components.txt`, `src/core/auth/README.md`, `src/core/db/README.md`, `src/features/pos/README.md`, `src/features/inventory/README.md`, `src/features/tenants/README.md`, `src/shared/components/README.md`.
  - Hapus klaim offline-first, WatermelonDB, sync engine, negative-stock/anomaly, offline login, PWA offline, status banner offline, contoh "Simulasikan offline", dan referensi `src/core/sync/README.md`.
  - Runbook: update smoke test (transaksi POS REST, bukan offline/online), observability alert (hapus error sync), rotasi device (`lastSeenAt` dari auth helper/refresh), load test REST, hardware tetap.
- Hapus dokumen/plan yang khusus offline-first/WatermelonDB: minimal `docs/superpowers/plans/2026-10-19-phase-2-watermelondb.md`; audit dan hapus bagian/spec/plan lain yang seluruhnya mengatur arsitektur offline-first/WatermelonDB (mis. phase-3 feature integration bila isinya offline-only). Spec fitur campuran yang masih berguna sebagai arsip fitur harus dibersihkan dari klaim WatermelonDB/sync atau diberi status historis yang jelas; jangan biarkan dokumen aktif menyuruh memakai `core/sync`.
- Design doc ini boleh dipertahankan sebagai catatan keputusan penghapusan.

## 11. Test Plan

Test yang dihapus/ditulis ulang:
- Hapus test WDB/sync: `src/features/pos/checkout.test.ts` (persistSale WDB), test WDB `useExpiryBadge`, sync pull/push property tests bila ada (`features/customers/__tests__/smoke-full-flow.test.ts` bagian mapCustomer/sync, `features/units/__tests__/property.test.ts` sync push), `formatSyncLabel` di `navPaths.test.ts`.
- Tulis ulang `src/features/inventory/expiryGuard.test.ts` agar menguji fungsi pure atas batch tanpa `@nozbe/watermelondb`.
- `e2e/must-fix.spec.ts`:
  - Test kasir: hapus `waitForResponse('/api/sync')`, service worker ready/controller, offline reload, offline login; ganti dengan menunggu `POST /api/transactions` sukses, verifikasi dialog struk dan shift close; held cart reload tetap diuji (fitur lokal POS), bukan offline.
  - Test admin: hapus kunjungan `/pengaturan/sinkronisasi`; pertahankan laporan, opname (data dari REST), audit, health.
  - Test diskon grup/manual: ganti assertion sync menjadi response REST (`/api/transactions`) sukses/total sesuai; tidak ada `priceAnomalies`.
  - Test hardware: tetap, katalog produk kini dari REST.
- `src/app/api/inventory/__tests__/must-fix.integration.test.ts`:
  - Ganti test sync failure quarantine/replay dengan test `POST /api/transactions` error validasi/stok → 4xx dan tidak ada `SyncFailure` (tabel sudah drop).
  - Hapus test anomaly resolve lock dan price anomaly resolve.
  - Update test diskon grup, approval diskon manual, rounding/reference, void sale, shift/cash, device token rotation (`lastSeenAt`) memakai `POST /api/transactions` dan schema baru; tambah test mismatch harga → 409 tanpa transaksi.
- `src/app/masuk/__tests__/preservation-property.test.ts` disesuaikan bila fallback cache offline dihapus (perilaku fetch/error tidak crash tetap diuji).
- Pertahankan test non-offline yang ada (produk/API, customer/unit/group schema & constraints, auth, laporan, inventory idempotency/documents).

Test baru yang wajib:
- `POST /api/transactions`:
  - sukses memotong batch FEFO, mencatat `TransactionItemBatch` + `StockMovement`, menyimpan `cashReceived`, total/diskon/pembulatan server;
  - idempotensi UUID tidak memotong stok dua kali;
  - stok kurang → 409 rollback tanpa batch negatif;
  - semua batch expired/blocked → 409;
  - `sellingPrice` tidak sesuai master → 409 `PRICE_CHANGED`, tidak ada transaksi; `expectedTotal` tidak sesuai total server → 409 `TOTAL_MISMATCH`;
  - unit conversion dipakai untuk qty satuan dasar; unit tidak valid → 400;
  - tunai kurang → 400 `INSUFFICIENT_CASH`; non-tunai tanpa cashReceived OK;
  - approval manual discount valid/invalid; diskon grup; isolasi tenant/branch.
- `GET /api/transactions/recent`: scope device/branch, hanya transaksi posted (void tidak ikut), `todayCount`, item struk, fallback cashReceived null.
- `GET /api/pos/catalog` & `GET /api/inventory/stock`/`summary`: data branch/tenant benar, summary low-stock/expiring sesuai definisi, exclude deleted/inactive.
- Auth `lastSeenAt`: request API terautentikasi memperbarui lastSeenAt (throttled) walau `/api/sync` hilang.
- Unit test helper pure `stock.ts` untuk klasifikasi batch layak/expired/blocked dan summary.
- Verification akhir: `npm run typecheck`, `npm run test`, `npm run test:db` (jika DB tersedia), `npm run lint`, `npx prisma validate`, `npm run build`, `npm run test:e2e` (jika server + seed tersedia), plus sapu referensi `watermelondb`, `core/sync`, `syncDatabase`, `/api/sync`, `offlineCache`, `next-pwa`, `offline.html`, `pendingSync`, `lastSyncAt`, `hasAnomalyFlag`, `hasPriceAnomaly`, `SyncFailure`.

## 12. Rollout dan Kompatibilitas Perangkat Lama

- Rilis ini menghapus `/api/sync` dan aset PWA. Perangkat lama yang masih punya service worker akan dibersihkan oleh `LegacyServiceWorkerCleanup` saat memuat build baru (unregister SW + hapus cache + hapus data offline lama).
- **Keputusan rollout yang perlu konfirmasi sebelum implementasi/deploy:** apakah sudah ada perangkat produksi dengan transaksi lokal WatermelonDB yang belum tersinkron?
  - Jika belum/tidak ada antrean penting: hapus langsung di rilis ini (paling sederhana).
  - Jika ada: perlu rilis bridge dulu (pertahankan `/api/sync` dan kolom terkait sementara sampai semua antrean lokal tersinkron), baru rilis penghapusan.
- Operasional: backup DB sebelum `prisma migrate deploy`; minta semua perangkat sinkron penuh sebelum deploy bila memilih direct removal.

## 13. Yang Diserahkan ke Builder

- Urutan implementasi disarankan: (1) schema + migration + service checkout/inventory/endpoint REST + test; (2) hook REST + migrasi halaman POS/inventaris/kedaluwarsa/barang masuk/master data/login/shell; (3) hapus sync/WDB/PWA/offline auth/dependensi/aset/dokumen; (4) update test E2E/integrasi/load-test; (5) verifikasi penuh dan sapu referensi.
- Kontrak response/error endpoint di atas adalah acuan; detail kecil nama field helper internal boleh diputuskan builder selama kontrak REST dan perilaku yang dijelaskan terpenuhi.
- Jangan mengubah fitur non-offline di luar yang disebutkan. Jika menemukan ketergantungan tersembunyi pada WatermelonDB/sync, migrasikan ke REST dengan pola yang sama dan tambahkan test yang relevan.
- Pastikan tidak ada route/page yang masih memanggil `/api/sync`, `syncDatabase`, `triggerSync`, `usePendingSyncCount`, `SyncContext`, `offlineCache`, atau `@nozbe/watermelondb` setelah selesai.
