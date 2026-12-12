# Phase 4 — Hardware & Polish — design

> Migrated from Kiro `.kiro/specs/phase-4-hardware-polish` on 2026-12-12. Text below is verbatim; only headings were demoted one level. Implementation plan: [2026-10-19-phase-4-hardware-polish.md](../plans/2026-10-19-phase-4-hardware-polish.md).

**Status:** 40 of 40 tasks complete.

## Requirements

### Introduction

Phase 4 adalah fase terakhir dari sistem Offline POS Inventory. Fase ini mencakup integrasi hardware printer termal via WebUSB, konfigurasi PWA (Progressive Web App) untuk penggunaan offline yang andal, notifikasi stok rendah secara real-time, pemblokiran otomatis produk kedaluwarsa di POS, dasbor anomali stok, serta halaman manajemen tenant dan cabang. Setelah Phase 4 selesai, sistem siap digunakan secara penuh di lingkungan produksi toko ritel multi-cabang.

### Glossary

- **POS_System**: Antarmuka kasir (halaman `/kasir`) yang digunakan untuk memproses transaksi penjualan.
- **Printer_Service**: Modul `src/features/pos/hardware/webusb.ts` yang mengelola koneksi WebUSB ke printer termal.
- **Receipt_Builder**: Modul `src/features/pos/hardware/receipt.ts` yang membangun command buffer ESC/POS untuk struk.
- **ESC/POS**: Protokol standar untuk printer termal yang menggunakan byte command sequence.
- **WebUSB_API**: Browser API (`navigator.usb`) untuk komunikasi langsung dengan perangkat USB dari browser.
- **PWA**: Progressive Web App — aplikasi web yang dapat diinstall dan berfungsi offline seperti aplikasi native.
- **Service_Worker**: Script background browser yang mengintersep request jaringan dan mengaktifkan caching offline.
- **WatermelonDB**: Database relasional offline-first yang tersimpan di browser (IndexedDB).
- **Notification_Service**: Modul `src/features/inventory/notifications.ts` yang memproses dan menampilkan peringatan stok.
- **Expiry_Guard**: Logika pengecekan kedaluwarsa batch saat kasir melakukan scan produk.
- **Anomaly_Dashboard**: Bagian halaman inventaris yang menampilkan batch dengan flag anomali stok negatif.
- **Tenant_Manager**: Halaman pengaturan (`/pengaturan`) untuk manajemen cabang, kasir, dan perangkat.
- **JWT_Payload**: Token yang divalidasi server, berisi `tenantId`, `branchId`, `deviceId`, dan `role`.
- **Device_Token**: JWT long-lived yang disimpan di localStorage, mewakili perangkat terdaftar.
- **reorderPoint**: Ambang batas stok minimum sebuah produk; ketika `currentQty <= reorderPoint`, produk dianggap stok rendah.
- **hasAnomalyFlag**: Flag boolean pada `InventoryBatch` yang di-set `true` oleh backend ketika `currentQty` turun di bawah nol.
- **FEFO**: First Expired First Out — strategi deduction batch berdasarkan tanggal kedaluwarsa terdekat.

---

### Requirements

#### Requirement 1: WebUSB Thermal Printer Connection

**User Story:** As a cashier, I want to connect a thermal printer via USB so that I can print physical receipts for customers without leaving the browser.

##### Acceptance Criteria

1. WHEN a cashier clicks "Hubungkan Printer" for the first time, THE Printer_Service SHALL call `navigator.usb.requestDevice` with `filters: [{ classCode: 7 }]` to prompt the browser device picker.
2. WHEN a USB printer device is selected by the user, THE Printer_Service SHALL open the device, claim its interface, and store the active connection in module state.
3. WHILE a printer is connected, THE POS_System SHALL display a connected indicator on the kasir page.
4. IF the WebUSB connection attempt fails or throws an error, THEN THE Printer_Service SHALL catch the error and set connection state to disconnected without crashing the application.
5. IF `navigator.usb` is not available in the current browser environment, THEN THE Printer_Service SHALL expose `isSupported = false` so the UI can show the fallback print option.
6. WHEN the printer device is disconnected externally, THE Printer_Service SHALL handle the `disconnect` event from `navigator.usb` and update connection state to disconnected.
7. THE `usePrinter()` React hook SHALL expose `{ isConnected, isSupported, connect, print }` to the POS_System component.

---

#### Requirement 2: ESC/POS Receipt Printing

**User Story:** As a cashier, I want the system to print a formatted receipt automatically after a transaction is completed so that customers receive proof of purchase.

##### Acceptance Criteria

1. WHEN a transaction is successfully saved to WatermelonDB, THE POS_System SHALL call `print(transaction)` from the `usePrinter()` hook.
2. WHEN `print(transaction)` is called and a printer is connected, THE Receipt_Builder SHALL construct an ESC/POS command buffer containing: store name centered, transaction date and time, a separator line, each item's name, quantity, and price, a separator line, subtotal, payment method, and change amount.
3. WHEN the ESC/POS buffer is ready, THE Printer_Service SHALL send the buffer to the USB device using the `transferOut` method and append a paper cut command at the end.
4. IF the print transfer fails, THEN THE Printer_Service SHALL display a toast notification with an error message and SHALL NOT roll back the completed transaction.
5. WHERE a printer is not connected or WebUSB is not supported, THE POS_System SHALL offer a fallback print action that renders the receipt in a hidden `<iframe>` and calls `window.print()`.
6. THE Receipt_Builder SHALL format all currency values using Indonesian Rupiah format (e.g., `Rp 15.000`).
7. WHEN a receipt is printed via the fallback iframe method, THE POS_System SHALL remove the `<iframe>` from the DOM after `window.print()` completes.

---

#### Requirement 3: PWA Manifest and Installability

**User Story:** As a store admin, I want the POS application to be installable on tablets and smartphones so that cashiers can use it like a native app without needing a browser URL bar.

##### Acceptance Criteria

1. THE PWA SHALL have a valid `public/manifest.json` with `name: "Kasir POS"`, `short_name: "Kasir"`, `display: "standalone"`, `theme_color: "#0f6d5f"`, and `background_color: "#ffffff"`.
2. THE PWA manifest SHALL include icon entries for 192×192 and 512×512 pixel PNG icons located in `/public/icons/`.
3. WHEN a user visits the application on a supported mobile browser, THE PWA SHALL be eligible for the browser's "Add to Home Screen" prompt.
4. THE `next.config.js` SHALL configure `next-pwa` with a runtime caching strategy that caches static assets and API responses for offline use.

---

#### Requirement 4: Offline Fallback Page

**User Story:** As a cashier, I want to see a meaningful page when the app is offline and a cached page is unavailable so that I am not confused by a blank browser error screen.

##### Acceptance Criteria

1. THE Service_Worker SHALL intercept navigation requests and serve `public/offline.html` when the requested page is not in the cache and the network is unavailable.
2. THE offline fallback page SHALL display the application name, a message indicating the device is offline, and instructions to check the network connection.
3. WHEN the network connection is restored, THE offline fallback page SHALL automatically redirect the user to the home page within 5 seconds or provide a manual "Coba Lagi" button.

---

#### Requirement 5: Low Stock Notifications

**User Story:** As a store manager, I want to be alerted when product stock falls below the reorder point so that I can restock before items run out.

##### Acceptance Criteria

1. WHEN the dashboard application loads, THE Notification_Service SHALL query WatermelonDB for all products where `currentQty <= reorderPoint` within the current branch.
2. WHEN low-stock products are found on first load, THE Notification_Service SHALL display a `sonner` toast listing the count of low-stock items and linking to the inventaris page.
3. WHILE low-stock products exist, THE dashboard sidebar SHALL display a numeric badge on the "Inventaris" navigation item showing the count of low-stock products.
4. WHEN WatermelonDB data is updated via sync, THE Notification_Service SHALL re-evaluate low-stock status and update the sidebar badge count reactively.
5. IF no products are below reorder point, THEN THE Notification_Service SHALL display no badge and SHALL NOT show a toast notification.

---

#### Requirement 6: POS Expiry Auto-Block

**User Story:** As a store owner, I want the POS to automatically block the sale of fully expired products so that customers are never sold expired goods.

##### Acceptance Criteria

1. WHEN a barcode is scanned in the POS_System, THE Expiry_Guard SHALL query all `inventory_batches` records for the matching product from WatermelonDB before adding the item to the cart.
2. IF all inventory batches for a scanned product have `expiryDate < today` OR `isBlocked = true`, THEN THE Expiry_Guard SHALL block the item from being added to the cart and SHALL display an error dialog with the message "Produk tidak dapat dijual — semua batch telah kedaluwarsa atau diblokir".
3. IF some but not all inventory batches for a scanned product are expired or blocked, THEN THE Expiry_Guard SHALL add the item to the cart AND display a warning toast indicating that some batches are expired.
4. IF a scanned product has no inventory batches in WatermelonDB, THEN THE Expiry_Guard SHALL block the item and display a warning "Stok tidak ditemukan untuk produk ini".
5. THE Expiry_Guard SHALL use the device's local date (`new Date()`) to evaluate expiry, and SHALL NOT make a network request during the scan check.
6. THE FEFO batch deduction order SHALL remain the responsibility of the backend sync push handler and SHALL NOT be calculated by the Expiry_Guard.

---

#### Requirement 7: Anomaly Stock Dashboard

**User Story:** As a store admin, I want to see which products have negative stock anomalies so that I can investigate and manually correct discrepancies caused by offline transactions.

##### Acceptance Criteria

1. WHEN an admin or manager opens the inventaris page, THE Anomaly_Dashboard SHALL fetch a list of batches with `hasAnomalyFlag = true` from `GET /api/inventory/anomalies` using the device JWT for authentication.
2. THE Anomaly_Dashboard SHALL display each anomalous batch showing: product name, SKU, batch number, current quantity (which may be negative), and the date the anomaly was flagged.
3. WHEN an admin clicks "Selesaikan" on an anomaly entry, THE Anomaly_Dashboard SHALL open a modal form for manual quantity adjustment.
4. WHEN the admin submits the adjustment form with a new quantity, THE Anomaly_Dashboard SHALL send a `POST /api/inventory/anomalies/resolve` request with the batch ID and corrected quantity, extracted `tenantId` from the JWT, and SHALL NOT accept `tenantId` from the form body.
5. WHEN an anomaly is successfully resolved, THE Anomaly_Dashboard SHALL remove that entry from the anomaly list and display a success toast.
6. IF the anomaly fetch request fails due to network unavailability, THEN THE Anomaly_Dashboard SHALL display an "Anomali tidak tersedia secara offline" message in the section and SHALL NOT show an error dialog.
7. WHEN a cashier role accesses the inventaris page, THE Anomaly_Dashboard section SHALL NOT be rendered.

---

#### Requirement 8: Tenant and Branch Settings

**User Story:** As a store owner, I want a settings page to manage branches, cashiers, and registered devices so that I can control who and what has access to the system.

##### Acceptance Criteria

1. THE Tenant_Manager page at `/pengaturan` SHALL only be accessible to users with `role = 'owner'` or `role = 'admin'` as determined by the JWT_Payload.
2. WHEN a cashier role attempts to navigate to `/pengaturan`, THE system SHALL redirect the user to the `/kasir` page.
3. THE Tenant_Manager SHALL display a list of all branches belonging to the current tenant, showing branch name, address, and active device count.
4. WHEN an admin clicks "Tambah Cabang", THE Tenant_Manager SHALL display a form and on submit call `POST /api/branches` with `tenantId` extracted from the JWT only.
5. THE Tenant_Manager SHALL display a list of cashier users (role = 'cashier') for the current tenant, showing name, assigned branch, and account status.
6. WHEN an admin creates a new cashier, THE Tenant_Manager SHALL call `POST /api/users` with name, PIN (hashed client-side using bcrypt before sending), branch assignment, and `tenantId` from JWT.
7. WHEN an admin deactivates a cashier, THE Tenant_Manager SHALL call `PATCH /api/users/[id]` to set `isActive = false` using a soft-disable approach.
8. THE Tenant_Manager SHALL display a list of registered devices showing device name, registration date, last sync timestamp, and an active/inactive status.
9. WHEN an admin clicks "Cabut Akses" on a device, THE Tenant_Manager SHALL call `DELETE /api/devices/[id]` to revoke the device token, rendering the device's JWT invalid on next API request.
10. THE Tenant_Manager SHALL allow an admin to update the tenant's store name and address via `PATCH /api/tenants/[id]` with `tenantId` from JWT.

---

#### Requirement 9: Master Product Management

**User Story:** As a store admin, I want to manage master product data from the settings page so that I can add, edit, or deactivate products without going through the inbound goods flow.

##### Acceptance Criteria

1. THE Tenant_Manager SHALL include a "Produk" tab displaying all master products for the current tenant with name, SKU, unit, selling price, and status.
2. WHEN an admin clicks "Tambah Produk", THE Tenant_Manager SHALL display a form and on submit call `POST /api/products` with `tenantId` extracted from the JWT.
3. WHEN an admin edits a product, THE Tenant_Manager SHALL call `PUT /api/products/[id]` with the updated fields and `tenantId` from JWT.
4. WHEN an admin deactivates a product, THE Tenant_Manager SHALL call `DELETE /api/products/[id]` which sets `deletedAt = now()` (soft delete) and SHALL NOT issue a hard SQL DELETE.
5. WHEN a product is soft-deleted, THE system SHALL include its ID in the `deleted` array of the next sync pull response so WatermelonDB clients remove it from local cache.

## Design

### Overview

Phase 4 melengkapi sistem POS multi-tenant dengan lapisan hardware dan polish akhir. Fase ini menambahkan tujuh kelompok kapabilitas di atas tiga fase sebelumnya yang telah selesai:

1. **WebUSB Thermal Printer** — koneksi langsung ke printer ESC/POS dari browser tanpa dialog cetak.
2. **ESC/POS Receipt Builder** — buffer perintah terformat untuk struk fisik, plus fallback iframe.
3. **PWA Manifest & Offline Page** — konfigurasi installability dan halaman fallback service worker.
4. **Low-Stock Notifications** — badge sidebar + toast berdasarkan data WatermelonDB reaktif.
5. **POS Expiry Auto-Block** — guard scan produk menggunakan batch lokal tanpa network request.
6. **Anomaly Stock Dashboard** — tampilkan dan selesaikan batch stok negatif via API.
7. **Tenant & Branch Settings** — halaman `/pengaturan` CRUD cabang, kasir, perangkat, dan produk.

Semua komponen baru mengikuti constraint teknis yang sudah ditetapkan: `tenantId`/`branchId` hanya dari JWT, transaksi POS hanya tulis ke WatermelonDB, FEFO tetap di backend.

---

### Architecture

#### Layer Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│  Browser (Client)                                                   │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  React / Next.js App Router (App Shell)                      │  │
│  │                                                              │  │
│  │  /kasir          /inventaris       /pengaturan              │  │
│  │  ├ Expiry Guard  ├ Anomaly Section  ├ Branch CRUD            │  │
│  │  └ usePrinter()  └ Low-Stock Badge  ├ Cashier CRUD           │  │
│  │                                    ├ Device Mgmt             │  │
│  │                                    └ Product Master          │  │
│  │                                                              │  │
│  │  ┌───────────────────────────────────────────────────────┐  │  │
│  │  │  Feature Modules (src/features/)                      │  │  │
│  │  │  pos/hardware/webusb.ts   → WebUSB + ESC/POS          │  │  │
│  │  │  pos/hardware/receipt.ts  → Receipt buffer builder    │  │  │
│  │  │  pos/hooks/usePrinter.ts  → React hook facade         │  │  │
│  │  │  inventory/notifications.ts → Low-stock query         │  │  │
│  │  │  inventory/expiryGuard.ts → Batch expiry check        │  │  │
│  │  └───────────────────────────────────────────────────────┘  │  │
│  │                                                              │  │
│  │  ┌──────────────────────────────────────────────────────┐   │  │
│  │  │  Core Layer                                          │   │  │
│  │  │  WatermelonDB (IndexedDB) ←→ Sync Engine ←→ /api   │   │  │
│  │  └──────────────────────────────────────────────────────┘   │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                     │
│  WebUSB API ──→ Thermal Printer (ESC/POS)                          │
│  Service Worker ──→ Cache / Offline Fallback                       │
└─────────────────────────────────────────────────────────────────────┘
                            │ HTTPS (JWT Bearer)
┌─────────────────────────────────────────────────────────────────────┐
│  Next.js API Routes (Node.js runtime)                               │
│  /api/inventory/anomalies  GET  → list hasAnomalyFlag=true batches  │
│  /api/inventory/anomalies/resolve  POST  → manual qty adjustment    │
│  /api/branches             POST  → create branch                    │
│  /api/users                POST/PATCH  → create/disable cashier     │
│  /api/devices/[id]         DELETE  → revoke device token            │
│  /api/products             POST/PUT/DELETE → product master CRUD    │
│  /api/tenants/[id]         PATCH  → update store name/address       │
└─────────────────────────────────────────────────────────────────────┘
                            │ Prisma ORM
┌─────────────────────────────────────────────────────────────────────┐
│  PostgreSQL                                                         │
│  InventoryBatch(hasAnomalyFlag, isBlocked, expiryDate, currentQty)  │
│  Branch / User / Device / Product / Tenant                          │
└─────────────────────────────────────────────────────────────────────┘
```

#### Data Flow: Expiry Guard (Offline-First)

```
Cashier scans barcode
        │
        ▼
expiryGuard.checkProduct(sku, db)
        │
        ├─ query inventory_batches WHERE product_id = productId
        │                                    (WatermelonDB — no network)
        │
        ├─ no batches found → BLOCK + "Stok tidak ditemukan"
        │
        ├─ all batches expired or isBlocked → BLOCK + error dialog
        │
        └─ some expired → ALLOW + warning toast → addItem(cart)
```

#### Data Flow: WebUSB Print

```
processPayment() → write to WatermelonDB
        │
        ▼
print(transaction)   [usePrinter hook]
        │
        ├─ isConnected=true → Receipt_Builder.build(transaction) → Uint8Array
        │         └─ Printer_Service.send(buffer) via transferOut
        │
        └─ isConnected=false / !isSupported → iframe fallback → window.print()
```

---

### Components and Interfaces

#### 1. `src/features/pos/hardware/webusb.ts`

Modul singleton yang mengelola koneksi WebUSB ke printer termal.

```typescript
export interface PrinterState {
  isConnected: boolean
  isSupported: boolean
  device: USBDevice | null
}

// Singleton state (module-level, tidak perlu Zustand)
let printerState: PrinterState = {
  isConnected: false,
  isSupported: typeof navigator !== 'undefined' && 'usb' in navigator,
  device: null,
}

export async function requestPrinterDevice(): Promise<USBDevice>
// Calls navigator.usb.requestDevice({ filters: [{ classCode: 7 }] })

export async function connectPrinter(device: USBDevice): Promise<void>
// device.open() → device.selectConfiguration(1) → device.claimInterface(0)
// Registers 'disconnect' event handler on navigator.usb

export function disconnectPrinter(): void
// Releases interface, closes device, resets state

export async function sendBuffer(buffer: Uint8Array): Promise<void>
// Finds bulk-out endpoint → device.transferOut(endpointNumber, buffer)
// Throws if not connected

export function getPrinterState(): PrinterState
// Returns current state snapshot (for hook polling)
```

**Endpoint detection**: Iterates `device.configuration.interfaces[0].alternate.endpoints` untuk menemukan endpoint dengan `direction === 'out'` dan `type === 'bulk'`.

**Disconnect handler**: `navigator.usb.addEventListener('disconnect', (event) => { if (event.device === state.device) disconnectPrinter() })`

#### 2. `src/features/pos/hardware/receipt.ts`

Builder untuk command buffer ESC/POS. Semua method mengembalikan `Uint8Array` yang dapat digabung.

```typescript
export interface ReceiptData {
  storeName: string
  branchName: string
  receiptRef: string
  transactionDate: Date
  items: Array<{
    name: string
    quantity: number
    sellingPrice: number
  }>
  subtotal: number
  paymentMethod: string
  cashReceived: number
  change: number
}

export function buildReceipt(data: ReceiptData): Uint8Array
```

**ESC/POS command sequence (dalam urutan)**:

| Command | Bytes | Fungsi |
|---|---|---|
| ESC `@` | `0x1B 0x40` | Initialize printer |
| ESC `a` 1 | `0x1B 0x61 0x01` | Center align |
| Text + LF | UTF-8 bytes + `0x0A` | Store name |
| ESC `a` 0 | `0x1B 0x61 0x00` | Left align |
| Text + LF | — | Date, ref number |
| `-` × 32 + LF | — | Separator |
| Per-item: name + tab + qty + × + price | — | Item lines |
| `-` × 32 + LF | — | Separator |
| `Subtotal:` + price | — | Subtotal |
| Payment method line | — | Metode bayar |
| `Kembalian:` + change | — | Kembalian |
| LF × 3 | `0x0A 0x0A 0x0A` | Paper feed |
| GS `V` 66 3 | `0x1D 0x56 0x42 0x03` | Partial cut |

**Format currency**: `Rp ${value.toLocaleString('id-ID')}` (tanpa desimal untuk nilai bulat).

#### 3. `src/features/pos/hooks/usePrinter.ts`

React hook sebagai facade atas webusb.ts.

```typescript
export interface UsePrinterReturn {
  isConnected: boolean
  isSupported: boolean
  connect: () => Promise<void>
  print: (data: ReceiptData) => Promise<void>
}

export function usePrinter(): UsePrinterReturn
```

- State disimpan lokal di hook menggunakan `useState` yang disinkronkan ke module state `webusb.ts`.
- `connect()` memanggil `requestPrinterDevice()` lalu `connectPrinter(device)` dan memperbarui state lokal.
- `print(data)` jika `isConnected`: build buffer lalu `sendBuffer()`. Jika gagal atau tidak connected: render iframe fallback.
- Fallback iframe: buat `<iframe>` tersembunyi, set `srcdoc` ke HTML receipt, call `contentWindow.print()`, hapus iframe dari DOM dalam `onload` handler.

#### 4. `src/features/inventory/notifications.ts`

Modul untuk menghitung dan mengekspos low-stock state.

```typescript
export interface LowStockSummary {
  count: number
  productNames: string[]  // max 3 untuk toast preview
}

export async function getLowStockSummary(
  db: Database,
  branchId: string
): Promise<LowStockSummary>
// Query: products JOIN inventory_batches WHERE currentQty <= reorderPoint
// WatermelonDB: products.query() lalu filter di memory (reorderPoint dari product)
```

**React integration**: Hook `useLowStockBadge()` di `src/features/inventory/hooks/useLowStockBadge.ts` menggunakan `useEffect` dengan WatermelonDB observable untuk update reaktif saat sync selesai.

```typescript
export function useLowStockBadge(): { count: number }
```

Badge count diexpose ke sidebar via context atau prop drilling dari layout.

#### 5. `src/features/inventory/expiryGuard.ts`

Pure function untuk pengecekan expiry sebelum item masuk cart.

```typescript
export type ExpiryCheckResult =
  | { status: 'ok' }
  | { status: 'warning'; message: string }
  | { status: 'blocked'; message: string }

export async function checkProductExpiry(
  productId: string,
  db: Database
): Promise<ExpiryCheckResult>
```

**Logika**:
1. Query `inventory_batches WHERE product_id = productId` dari WatermelonDB.
2. Jika hasilnya kosong → `{ status: 'blocked', message: 'Stok tidak ditemukan untuk produk ini' }`.
3. Filter batch: `expiryDate < new Date()` atau `isBlocked === true` → expired.
4. Jika semua batch expired → `{ status: 'blocked', message: 'Produk tidak dapat dijual — semua batch telah kedaluwarsa atau diblokir' }`.
5. Jika sebagian batch expired → `{ status: 'warning', message: 'Beberapa batch telah kedaluwarsa. FEFO otomatis diterapkan.' }`.
6. Sinon → `{ status: 'ok' }`.

**Constraint**: Tidak ada network request. `new Date()` digunakan langsung.

#### 6. Anomaly Dashboard Section (`src/app/(dashboard)/inventaris/page.tsx` — update)

Ditambahkan sebagai section terpisah di bawah tabel inventaris utama. Hanya dirender jika `role !== 'cashier'`.

```typescript
// Component baru: src/features/inventory/AnomalySection.tsx
interface AnomalyBatch {
  id: string
  productName: string
  sku: string
  batchNumber: string
  currentQty: number   // bisa negatif
  flaggedAt: string    // ISO date string
}
```

**API calls**:
- `GET /api/inventory/anomalies` — menggunakan device JWT dari localStorage.
- `POST /api/inventory/anomalies/resolve` — body `{ batchId, correctedQty }`. `tenantId` diextract backend dari JWT.

#### 7. Tenant Manager (`src/app/(dashboard)/pengaturan/`)

Halaman baru dengan tab navigation: Cabang | Kasir | Perangkat | Produk | Info Toko.

```
/pengaturan/page.tsx           → tab shell + role guard
/pengaturan/tabs/BranchTab.tsx → CRUD cabang
/pengaturan/tabs/CashierTab.tsx → CRUD kasir
/pengaturan/tabs/DeviceTab.tsx  → device list + revoke
/pengaturan/tabs/ProductTab.tsx → product master CRUD
/pengaturan/tabs/StoreTab.tsx   → tenant name/address
```

**Role guard**: Di `page.tsx`, baca role dari decoded JWT (`src/core/auth/client.ts`). Jika `role === 'cashier'` → `router.replace('/kasir')`.

#### 8. New API Routes

| Method | Path | Handler file | Fungsi |
|---|---|---|---|
| GET | `/api/inventory/anomalies` | `src/app/api/inventory/anomalies/route.ts` | List batches hasAnomalyFlag=true |
| POST | `/api/inventory/anomalies/resolve` | `src/app/api/inventory/anomalies/resolve/route.ts` | Update currentQty, clear flag |
| POST | `/api/branches` | `src/app/api/branches/route.ts` | Create branch |
| POST | `/api/users` | `src/app/api/users/route.ts` | Create cashier user |
| PATCH | `/api/users/[id]` | `src/app/api/users/[id]/route.ts` | Deactivate cashier (soft) |
| DELETE | `/api/devices/[id]` | `src/app/api/devices/[id]/route.ts` | Revoke device (isRevoked=true) |
| PATCH | `/api/tenants/[id]` | `src/app/api/tenants/[id]/route.ts` | Update store name/address |

Semua route menggunakan `export const runtime = 'nodejs'` dan mengambil `tenantId` dari header yang diinject middleware (`x-tenant-id`).

---

### Data Models

#### WatermelonDB (Frontend — sudah ada, tidak berubah)

Schema yang ada sudah mencakup semua kolom yang dibutuhkan Phase 4:
- `inventory_batches.has_anomaly_flag` (boolean)
- `inventory_batches.is_blocked` (boolean)
- `inventory_batches.expiry_date` (number/timestamp)
- `inventory_batches.current_qty` (number, bisa negatif)
- `products.reorder_point` (number)

Tidak ada perubahan schema WatermelonDB.

#### PostgreSQL via Prisma (sudah ada, tidak berubah)

Schema Prisma sudah lengkap mencakup:
- `InventoryBatch.hasAnomalyFlag`, `isBlocked`, `expiryDate`, `currentQty`
- `Branch`, `User` (dengan `isActive`), `Device` (dengan `isRevoked`), `Tenant`

Tidak ada migrasi Prisma baru yang dibutuhkan.

#### PWA: `public/manifest.json`

```json
{
  "name": "Kasir POS",
  "short_name": "Kasir",
  "description": "Sistem POS offline-first multi-cabang",
  "start_url": "/kasir",
  "display": "standalone",
  "theme_color": "#0f6d5f",
  "background_color": "#ffffff",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

#### `public/offline.html`

Static HTML dengan meta refresh dan tombol manual. Tidak menggunakan Next.js — harus standalone HTML untuk dapat diserve service worker tanpa bundler.

---

### Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

#### Property 1: Expiry guard blocks fully-expired products

*For any* product where all inventory batches have `expiryDate < now` or `isBlocked = true`, calling `checkProductExpiry` SHALL return `status: 'blocked'`, never `status: 'ok'` or `status: 'warning'`.

**Validates: Requirements 6.2**

#### Property 2: Expiry guard allows products with at least one valid batch

*For any* product where at least one batch has `expiryDate >= now` AND `isBlocked = false`, calling `checkProductExpiry` SHALL return either `status: 'ok'` or `status: 'warning'`, never `status: 'blocked'`.

**Validates: Requirements 6.3**

#### Property 3: Expiry guard blocks products with no batches

*For any* product ID that has zero matching records in `inventory_batches`, calling `checkProductExpiry` SHALL return `status: 'blocked'`.

**Validates: Requirements 6.4**

#### Property 4: Receipt builder includes all required fields

*For any* valid `ReceiptData` input, the output of `buildReceipt` decoded as Latin-1/UTF-8 SHALL contain the store name, each item name, each item quantity, subtotal value, payment method string, and change amount.

**Validates: Requirements 2.2, 2.6**

#### Property 5: Receipt currency format is Indonesian Rupiah

*For any* non-negative numeric amount passed through the currency formatter in `receipt.ts`, the resulting string SHALL start with `"Rp"` and the numeric part SHALL match the Indonesian locale format (period as thousands separator, no decimal for whole numbers).

**Validates: Requirements 2.6**

#### Property 6: Low-stock query is monotone with threshold

*For any* set of products in WatermelonDB, the count returned by `getLowStockSummary` SHALL be less than or equal to the total product count, and SHALL equal the count of products where `currentQty <= reorderPoint`.

**Validates: Requirements 5.1, 5.3**

---

### Error Handling

#### WebUSB Errors

| Scenario | Handling |
|---|---|
| `navigator.usb` undefined (non-Chrome/Edge) | `isSupported = false`; UI hides connect button, shows fallback print only |
| User cancels device picker | `DOMException: NotFoundError` caught silently; state remains disconnected |
| `claimInterface` fails (device in use) | Catch error; show toast "Printer sedang digunakan oleh aplikasi lain" |
| `transferOut` fails (print error) | Catch error; show toast "Gagal mencetak — coba lagi"; do NOT roll back transaction |
| Device disconnected mid-session | `disconnect` event handler calls `disconnectPrinter()`; UI updates indicator |

#### Expiry Guard Errors

| Scenario | Handling |
|---|---|
| WatermelonDB query fails | Catch → treat as `status: 'blocked'` (fail-safe, prevent sale) |
| `expiryDate` is null/undefined on batch | Treat batch as non-expired (batch without expiry = non-perishable) |

#### Anomaly API Errors

| Scenario | Handling |
|---|---|
| Network unavailable (GET anomalies) | Display "Anomali tidak tersedia secara offline" in section placeholder |
| POST resolve returns non-200 | Show error toast "Gagal menyelesaikan anomali"; keep entry in list |
| 401 Unauthorized | Redirect to `/masuk` via middleware (existing behavior) |

#### Low-Stock Notification Errors

| Scenario | Handling |
|---|---|
| WatermelonDB not initialized | Return `count: 0`; no badge, no toast |
| `useProducts` returns empty list | Return `count: 0` (not an error, just no products) |

#### Tenant Manager Errors

| Scenario | Handling |
|---|---|
| POST /api/branches fails validation | Show field-level error from API response |
| PIN is empty on cashier create | Client-side validation before submit |
| Device revoke fails | Show error toast; keep device in list |
| Role is cashier accessing `/pengaturan` | `router.replace('/kasir')` before page renders |

---

### Testing Strategy

Phase 4 terdiri dari kombinasi logika bisnis murni (expiry guard, receipt builder, currency formatter) dan UI/integrasi (WebUSB, API routes, anomaly dashboard). Strategi testing dibagi sesuai jenis komponen.

#### Unit Tests (Vitest)

Fokus pada module yang bisa ditest tanpa DOM dan tanpa network:

- **`expiryGuard.ts`**: Test semua cabang — no batches, all blocked, all expired, mix, all valid. Mock `Database` dengan factory data.
- **`receipt.ts`**: Test `buildReceipt` dengan berbagai `ReceiptData`. Assert buffer berisi byte ESC `@`, store name bytes, item count, cut command. Test `formatRupiah` untuk edge cases (0, nilai bulat, nilai besar).
- **`notifications.ts`**: Test `getLowStockSummary` dengan mock WatermelonDB collection. Assert count dan productNames correct untuk berbagai kombinasi qty vs reorderPoint.

#### Property-Based Tests (fast-check)

Digunakan untuk `expiryGuard.ts` dan `receipt.ts` yang memiliki logika universal dan input space besar:

- **Property 1–3**: Generate arbitrary arrays of `InventoryBatch` objects dengan kombinasi `expiryDate` dan `isBlocked`. Verify guard result sesuai komposisi batch.
  - Tag: `Feature: phase-4-hardware-polish, Property 1-3: expiry guard classification`
  - Min 100 iterations per property.

- **Property 4–5**: Generate arbitrary `ReceiptData` (random items, amounts, payment methods). Verify output buffer berisi semua required strings dan format Rupiah valid.
  - Tag: `Feature: phase-4-hardware-polish, Property 4-5: receipt builder completeness`
  - Min 100 iterations per property.

- **Property 6**: Generate arbitrary array of `{ currentQty, reorderPoint }` pairs. Verify count returned matches manual filter.
  - Tag: `Feature: phase-4-hardware-polish, Property 6: low-stock count correctness`
  - Min 100 iterations.

#### Integration Tests

- **`/api/inventory/anomalies` (GET)**: Test dengan mock Prisma — assert only `hasAnomalyFlag=true` batches returned, filtered by `tenantId` dari JWT (tidak dari query param).
- **`/api/inventory/anomalies/resolve` (POST)**: Assert `tenantId` dari JWT digunakan, bukan dari body. Assert batch `currentQty` di-update, `hasAnomalyFlag` di-set false.
- **`/api/branches` (POST)**, **`/api/users` (POST/PATCH)**, **`/api/devices/[id]` (DELETE)**: Test happy path dan 401 jika JWT missing.
- **`/api/products` soft-delete**: Assert `deletedAt` set dan record muncul di deleted array sync response berikutnya.

#### E2E / Manual Checks

- **WebUSB**: Harus ditest secara manual dengan printer fisik (WebUSB tidak bisa di-mock di Jest/Vitest karena browser API). Dokumen test case: connect → print → disconnect → reconnect.
- **PWA installability**: Verify via Chrome DevTools Application → Manifest. Check Lighthouse PWA audit.
- **Offline fallback page**: Buka DevTools → Network → Offline → navigate ke halaman baru. Verify `offline.html` ditampilkan.
- **Service worker caching**: Audit cache storage via DevTools Application → Cache Storage.
