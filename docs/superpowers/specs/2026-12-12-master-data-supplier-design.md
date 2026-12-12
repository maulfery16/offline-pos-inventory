# Master Data Supplier — Design

**Status:** Approved 2026-12-12
**Surfaces:** `/supplier` (master data), `/barang-masuk` (supplier picker)

## Intent

Indonesian retailers need to record who they buy stock from, and pick that
supplier when receiving goods — instead of typing a name that is thrown away.
Suppliers mirror customers closely enough that the customer module is the
pattern, without customer-group/discount concerns.

## Goals

- CRUD supplier scoped per tenant: auto code (`SP####`), name, address, phone,
  email, wilayah (provinsi → kelurahan).
- Supplier picker in barang-masuk sourced from master data, with a `+` quick-add
  popup that selects the new supplier immediately.
- Same visual system, components, and behaviour as the pelanggan module.

## Non-goals

- Supplier is not synced to WatermelonDB: receiving goods already requires an
  online connection (`POST /api/inbound`).
- `POST /api/inbound` stores `supplierId` on every inventory batch it creates.
  Receipt header data (invoice number) remains unmodeled — a pre-existing gap,
  out of scope here.
- No supplier portal, purchase orders, or payable tracking.

## Constraints

- Multi-tenant: every read/write filters `tenantId` from request headers, never
  from the client body. Writes require the `admin` role.
- Soft delete only (`deletedAt`), code immutable after create.
- Telepon and email are optional. Phone is free-form (landline `021…` allowed),
  unlike the customer mobile-only rule, so the quick-add can save a name alone.
- Wilayah remains optional with the existing cascade-prefix rule.

## Approaches considered

1. **Single `/supplier` page + responsive form dialog (chosen).** Cheapest path
   that reuses the customer field set; the dialog becomes a full-screen panel
   below 640px so eight controls do not crowd a phone.
2. Full `tambah` + `[id]/ubah` pages like pelanggan. Consistent navigation, but
   duplicates ~1,100 lines of customer form code for a simpler form.
3. Generic contacts table for customers + suppliers. Rewrites a working module;
   risk is not repaid.

## Design

- **Data:** new `Supplier` model (tenant, code, name, address, phone, email,
  four wilayah columns, timestamps, deletedAt; unique `(tenantId, code)`).
  `Tenant.suppliers` back-relation.
- **Code:** `parseCodeSuffix(code, prefix)` / `generateNextCode(codes, prefix)`
  gain an optional prefix (default `PL`), so `SP` reuses the same generator and
  existing tests.
- **Feature module:** `src/features/suppliers/{schemas,handlers,types,index}.ts`;
  wilayah prefix rule moves to `src/features/wilayah` and is shared with
  customers.
- **API:** `GET/POST /api/suppliers`, `GET/PATCH/DELETE /api/suppliers/[id]`,
  `GET /api/suppliers/next-code`. Write routes require `admin`; GET requires an
  active device. List supports page/pageSize/q/sort.
- **UI:** `/supplier` page = searchable paginated table + add/edit dialog
  (`SupplierFormDialog`) + delete confirmation. Dialog: 520px on desktop,
  full-screen `100dvh` below 640px with fixed header/footer and a scrolling
  body. `WilayahCascadeSearchable` moves to `features/wilayah/components`.
- **Barang masuk:** supplier text input → `SearchableSelect` reading
  `/api/suppliers`, with `QuickAddOption` (kind `supplier`: name required, phone
  optional) on its right. After save the list refreshes and the new supplier is
  selected. `inboundHeaderSchema.supplier` becomes `supplierId` (required), and
  the API validates the supplier belongs to the tenant and stores it on each
  created `InventoryBatch`.
- **Navigation:** Mitra → Supplier.

## Inbound receipt history

A batch list alone cannot reconstruct a receipt: invoice numbers are not stored
and two receipts from the same supplier on the same day are indistinguishable.
Add a minimal receipt header:

- `GoodsReceipt`: `tenantId`, `branchId`, `supplierId`, `invoiceNumber`,
  `receivedDate`, timestamps; relations to tenant/branch/supplier; index on
  `(tenantId, receivedDate desc)`.
- `InventoryBatch.receiptId` (nullable, `ON DELETE SET NULL`). The earlier
  `InventoryBatch.supplierId` is removed — the receipt owns the supplier, so
  there is one source of truth.
- `POST /api/inbound` creates one receipt per submission inside the same
  transaction and links every batch to it.
- `GET /api/inbound/receipts` lists receipts for the tenant with supplier,
  branch, line count, total qty and total HPP; each row carries its batch lines
  so the detail dialog needs no second request.
- `/barang-masuk/riwayat` shows the list (search invoice/supplier, pagination,
  mobile cards) and a read-only line detail dialog. Link from the Barang Masuk
  page.
- Existing batches without a receipt stay out of history (legacy data).

## Verification

- Unit: `generateNextCode` prefix cases, supplier schema validation.
- `npm run typecheck`, `npm test`.
- Render check at desktop and 375px with `impeccable shot` / `first-viewport`;
  drive the dialog and picking states.
