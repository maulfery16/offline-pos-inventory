# English Codebase Naming — Design

**Date:** 2026-12-28
**Status:** Approved
**Branch:** `refactor/english-codebase-naming`

## Intent

Make the codebase standard for developers by converting Indonesian code-facing names, routes, comments, and active documentation to English. Keep the product Indonesian for its retail users.

## Goals

- Rename Indonesian code identifiers (functions, components, types, variables, props, form modes) to English.
- Rename Indonesian files and directories in `src/`.
- Rename Indonesian page routes and API routes to English, with legacy redirects for old page URLs.
- Rename Prisma model/field references to English in code while keeping physical database tables/columns unchanged via `@map` / `@@map`.
- Translate Indonesian code comments and active documentation to English.
- Update all callers, tests, fixtures, and e2e paths so lint, typecheck, and unit tests pass.

## Non-Goals

- Do not translate UI copy, toast/error messages shown to users, or accessibility labels. Product UI stays Indonesian.
- Do not translate seed/demo data, Indonesian region names, or the Excel import template headers (`Kode Item`, `Nama Item`, `Jenis`, `Merek`, `Satuan`, `Harga Pokok`, `Harga Jual`, `Keterangan`, `Konversi`).
- Do not rename physical database tables, columns, indexes, or stored enum/string values (`kasir`, `opname`, `return_supplier`, `PER_FAKTUR`).
- Do not rename historical Prisma migration folders.
- Do not translate historical plans/specs/design mockups in `docs/superpowers/**` or `docs/design/**`; treat them as archive.
- Do not add features or change runtime behavior.

## Constraints

- UI is Indonesian (`AGENTS.md`, `DESIGN.md`); user-facing strings remain Indonesian.
- Existing bookmarks should keep working through redirects in `next.config.js`.
- Prisma physical schema must stay compatible with existing databases; verify physical column names before adding `@map`.
- Role value `'kasir'`, stock movement type `'opname'`, and other persisted values stay as stored contracts.

## Approaches Considered

1. **English code, Indonesian product (chosen):** rename code-facing surfaces and routes; preserve UI copy, demo data, persisted values, and physical DB names. Low user impact, safe for existing data.
2. **Minimal:** identifiers/files/comments/routes only; leave Prisma models/fields and active docs. Less complete.
3. **Full:** translate UI copy, migrate DB identifiers, translate historical docs. Rejected: breaks Indonesian UX and data compatibility.

## Route Mapping

### Pages

| Existing | New |
|---|---|
| `/masuk` | `/login` |
| `/kasir` | `/pos` |
| `/barang-masuk` | `/inbound` |
| `/barang-masuk/riwayat` | `/inbound/history` |
| `/inventaris` | `/inventory` |
| `/inventaris/opname` | `/inventory/stock-count` |
| `/inventaris/barang-keluar` | `/inventory/stock-out` |
| `/inventaris/transfer` | `/inventory/transfer` |
| `/inventaris/saldo-awal` | `/inventory/opening-stock` |
| `/inventaris/kartu-stok` | `/inventory/stock-card` |
| `/inventaris/laporan` | `/inventory/report` |
| `/kedaluwarsa` | `/expiry` |
| `/produk` | `/products` |
| `/produk/tambah` | `/products/new` |
| `/produk/[id]/edit` | `/products/[id]/edit` |
| `/merek` | `/brands` |
| `/jenis` | `/categories` |
| `/satuan` | `/units` |
| `/pelanggan` | `/customers` |
| `/pelanggan/tambah` | `/customers/new` |
| `/pelanggan/[id]/ubah` | `/customers/[id]/edit` |
| `/grup-pelanggan` | `/customer-groups` |
| `/supplier` | unchanged |
| `/pengaturan` | `/settings` |
| `/pengaturan/cabang` | `/settings/branches` |
| `/pengaturan/perangkat` | `/settings/devices` |
| `/pengaturan/audit` | `/settings/audit` |
| `/pengaturan/info-toko` | `/settings/store-info` |
| `/pengaturan/kasir` | redirect to `/account/users` |
| `/pengaturan/pengguna` | redirect to `/account/users` |
| `/akun` | `/account` |
| `/akun/pengguna` | `/account/users` |
| `/akun/keamanan` | `/account/security` |
| `/laporan-laba` | `/reports/profit` |
| `/laporan-kas` | `/reports/cash` |
| `/laporan-pembelian` | `/reports/purchase` |
| `/laporan-master` | `/reports/master` |
| `/laporan-harga-jual` | `/reports/price-history` |
| `/laporan-penjualan-item` | `/reports/sales-by-item` |
| `/riwayat-transaksi` | `/reports/transactions` |

### API

| Existing | New |
|---|---|
| `/api/wilayah/provinsi` | `/api/regions/provinces` |
| `/api/wilayah/provinsi/[id]/kabupaten` | `/api/regions/provinces/[id]/regencies` |
| `/api/wilayah/kabupaten/[id]/kecamatan` | `/api/regions/regencies/[id]/districts` |
| `/api/wilayah/kecamatan/[id]/kelurahan` | `/api/regions/districts/[id]/villages` |
| `/api/inventory/opname` | `/api/inventory/stock-count` |
| `/api/inventory/opname/[id]` | `/api/inventory/stock-count/[id]` |
| `/api/inventory/opname/[id]/void` | `/api/inventory/stock-count/[id]/void` |

`/api/wilayah/` public-auth skip in `src/proxy.ts` becomes `/api/regions/`.

## Domain Renames

- `src/features/produk` → `src/features/products`
  - `TabDataUmum` → `GeneralTab`, `TabSatuan` → `UnitsTab`, `TabHargaJual` → `PricingTab`
  - `productDataUmumSchema` → `productGeneralSchema`, `productSatuanSchema` → `productUnitsSchema`, `productHargaJualSchema` → `productPricingSchema`
- `src/features/wilayah` → `src/features/regions`
  - `WilayahCascade` → `RegionCascade`, `WilayahCascadeSearchable` → `RegionCascadeSearchable`
  - `Provinsi/Kabupaten/Kecamatan/Kelurahan` types → `Province/Regency/District/Village`
  - `provinsiId/kabupatenId/kecamatanId/kelurahanId` → `provinceId/regencyId/districtId/villageId`
  - handlers `provinsi/kabupaten/kecamatan/kelurahan` → `province/regency/district/village`
- Prisma model names (physical names preserved with `@map`/`@@map`):
  - `Provinsi` → `Province`, `Kabupaten` → `Regency`, `Kecamatan` → `District`, `Kelurahan` → `Village`
  - `StockOpname` → `StockCount`, `StockOpnameItem` → `StockCountItem`
  - relation/field names updated accordingly, including `opnameId` → `stockCountId`
- Page component names → English (`MasukPage` → `LoginPage`, `KasirPage` → `PosPage`, `InventarisPage` → `InventoryPage`, etc.).
- Auth/form identifiers: `kasirLoginSchema` → `cashierLoginSchema`, `KasirLoginForm` → `CashierLoginForm`, `onKasirSubmit` → `onCashierSubmit`; form mode `'tambah'` → `'create'`.
- Internal product tab ids `data-umum`/`satuan`/`harga-jual` → `general`/`units`/`pricing`.
- `TambahButton` → `AddButton`.
- Translate code comments in `src`, `prisma`, `scripts`, `e2e` to English.

## Docs

Translate active docs to English and update renamed paths:
- `AGENTS.md`, `DESIGN.md`, `PRODUCT.md` where Indonesian text/routes appear
- `docs/ipos4-reference.md`, `docs/roadmap-ipos4.md`, `docs/production-runbook.md`
- `prisma/docs/notes/customer-group-fk.md`
- Any `README.md` with Indonesian prose

Leave `docs/superpowers/**`, `docs/design/**`, `.impeccable/**` archive content untouched.

## Validation

1. `npm run typecheck`
2. `npm run lint`
3. `npm run test`
4. Search for remaining Indonesian code identifiers/routes/comments outside allowed UI/data/examples/archive.
5. Verify no Indonesian route directories remain under `src/app` except none; `next.config.js` redirects cover old page paths.
