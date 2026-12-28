# History Harga Jual — Design (Short)

Date: 2026-12-27
Branch: `feat/history-harga-jual`

## Intent

Mirror iPos 4 "History Harga Jual": record every branch selling-price change
(`ProductBranch.basePrice`) automatically and expose an owner-only report page
to audit old vs new price, source, user, and time.

## Goals

1. New table `price_histories` (Prisma model `PriceHistory`) + migration.
2. Automatic recording on:
   - `POST /api/products` (initial price, source `create`),
   - `PATCH /api/products/[id]` (source `edit`),
   - `POST /api/inbound` when `autoUpdatePrice` recalculates the branch price
     (source `inbound`, stores receipt id + invoice number as reference).
3. New API `GET /api/reports/price-history` (owner-only, date range, branch
   scope, product search, pagination).
4. New owner-only page `/laporan-harga-jual` with filters, table, and CSV
   export; sidebar group "Laporan" gets a "History Harga Jual" item.

## Non-goals

- No tracking of `PriceTier` rows or `UnitConversion.unitCost` (only
  `ProductBranch.basePrice` / fallback product price).
- No rollback/restore price action, no editing history rows.
- No changes to checkout pricing or FEFO logic.

## Constraints

- Only insert a history row when the rounded price actually changes
  (`roundMoney(old) !== roundMoney(new)`), so no-op edits stay quiet.
- Recording happens inside the existing product/inbound transactions (atomic
  with the price write).
- Owner-only report: API `authenticateRole(request, ['owner'])`, page
  `useRequireAuth(['owner'])`. Branch scope logic same as other reports.
- Reuse `parseProfitRange` / `wibDate`, `defaultReportRange` /
  `applyDateChange`, `parsePagination`, `escapeCsvCell`.
- Keep Indonesian labels, DESIGN.md tokens, `tabular-nums` on money/percent.
- No new dependencies.

## Approaches

1. **Chosen** — dedicated `PriceHistory` table written at the three existing
   price-write points + `/laporan-harga-jual` report page/API.
2. Rejected — derive history from `updatedAt` snapshots: no old value, loses
   inbound-source context.
3. Rejected — product-detail-only timeline: owner cannot audit across products.

## Decisions

### Schema (migration `add_price_history`)

```prisma
model PriceHistory {
  id             String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId       String   @db.Uuid
  branchId       String?  @db.Uuid
  productId      String   @db.Uuid
  oldPrice       Decimal  @db.Decimal(12, 2)
  newPrice       Decimal  @db.Decimal(12, 2)
  /// create | edit | inbound
  source         String   @db.VarChar(20)
  referenceId    String?  @db.Uuid
  referenceLabel String?  @db.VarChar(100)
  changedBy      String?  @db.VarChar(255)
  changedAt      DateTime @default(now())
  tenant         Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  branch         Branch?  @relation(fields: [branchId], references: [id], onDelete: Restrict)
  product        Product  @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@index([tenantId, productId, changedAt(sort: Desc)])
  @@index([tenantId, branchId, changedAt(sort: Desc)])
  @@index([tenantId, changedAt(sort: Desc)])
  @@map("price_histories")
}
```

Add `priceHistories PriceHistory[]` relations on `Tenant`, `Branch`, `Product`.
Migration SQL creates the table with FKs + indexes (matching camelCase quoted
column names used by existing migrations).

### Recording helper

`src/features/produk/priceHistory.ts`:

- `shouldRecordPriceChange(oldPrice: number, newPrice: number): boolean` —
  `roundMoney(old) !== roundMoney(new)` (unit-tested).
- `recordPriceChange(tx, input)` — inserts only when `shouldRecordPriceChange`
  is true. Input: `{ tenantId, branchId, productId, oldPrice, newPrice, source,
  referenceId?, referenceLabel?, changedBy? }`.
- `POST /api/products`: after branch upsert, `oldPrice = 0`, `newPrice =
  basePrice`, `source: 'create'`, `changedBy: auth.payload.userName`.
- `PATCH /api/products/[id]`: read current `productBranch` before upsert
  (fallback `Number(existing.basePrice ?? existing.defaultPrice ?? 0)`), then
  record old → `data.basePrice`, `source: 'edit'`, `changedBy: userName`.
- `POST /api/inbound`: when `updatedPrice !== undefined`, read existing
  `productBranch` basePrice before upsert and record old → `updatedPrice`,
  `source: 'inbound'`, `referenceId: receiptId`, `referenceLabel: invoiceNumber`,
  `changedBy: auth.payload.userName`.

### API `GET /api/reports/price-history`

Query: `from`, `to` (WIB via `parseProfitRange`), `branchId` (`all` or validated
tenant branch, owner only), `q` (product name/sku contains insensitive),
`page`, `limit` (`parsePagination` default 10, max 100).

Response:

```json
{
  "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "branchId": "uuid|null",
  "data": [
    { "id": "uuid", "changedAt": "ISO", "productId": "uuid",
      "productName": "string", "productSku": "string",
      "branchName": "string|null", "oldPrice": 0, "newPrice": 0,
      "source": "create|edit|inbound", "referenceLabel": "string|null",
      "changedBy": "string|null" }
  ],
  "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 1 }
}
```

Rows ordered `changedAt desc, id desc`, filtered by tenant, branch scope,
`changedAt` within range, and product `q` (relation filter on `product` where
`deletedAt: null`? Keep all products including soft-deleted so history stays
auditable, filter `q` on `product.name`/`sku` without deletedAt restriction).
Branch names resolved via `branch.findMany`; null branch shows "Global".

### Page `/laporan-harga-jual`

- Owner guard; header actions: branch scope toggle (Cabang ini / Semua cabang),
  Dari/Sampai date inputs, search product (debounced 350 ms), Ekspor CSV.
- Table columns: Tanggal (WIB), Produk (nama + mono SKU), Cabang, Harga Lama,
  Harga Baru, Selisih (Rp + % bila harga lama > 0), Sumber badge
  (Awal/Edit/Inbound), Oleh, Referensi. Server pagination via `TablePagination`.
- Loading skeleton, empty state, error banner `role="alert"` + retry,
  `aria-busy`, CSV button disabled while loading/error/exporting.
- CSV: full-range loop all pages (`limit=100`) via tested helper
  `src/features/reports/priceHistoryCsv.ts` using `escapeCsvCell`; filename
  `history-harga-jual-YYYY-MM-DD.csv`; errors toast.

### Navigation

- `RetailShell.tsx`: add `History Harga Jual` (`/laporan-harga-jual`, group
  `'Laporan'`, roles `['owner']`) with lucide `History` icon.

## What's left to the builder

- Exact JSX/Tailwind matches `/laporan-pembelian`.
- Migration SQL timestamp/name follows existing folder convention.
