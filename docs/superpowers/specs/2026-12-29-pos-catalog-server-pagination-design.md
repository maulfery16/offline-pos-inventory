# POS Catalog Server Pagination — Design (Short)

Date: 2026-12-29

## Intent

Stop `/pos` from loading every product, batch, and customer in one payload.
Keep the till fast as the catalog grows, without weakening server-authoritative
checkout.

## Goals

1. `/api/pos/catalog` paginates products (`q`, `page`, `limit`) and returns
   only batches for the products on that page.
2. Add exact lookup modes on the same endpoint: `code` (SKU/barcode/conversion
   barcode for scanning) and `ids` (re-hydrate cart products after reload or a
   stale-price conflict).
3. Remove the full customer list from the catalog response; POS selects
   customers through the existing paginated `AsyncSearchableSelect` and reads
   `customerGroupId`/`discountType` from the selected row.
4. POS keeps a client cache of products/batches it has seen so cart lines,
   coupon/discount recalculation, unit changes, and held carts still work when
   the product is not on the current page.
5. Export CSV and checkout flows stay unchanged.

## Non-goals

- No offline/local database changes.
- No change to checkout pricing/FEFO validation.
- No customer history or product image work.

## Decisions

- Endpoint stays `/api/pos/catalog`; response keeps `products`, `batches`,
  `units`, `customerGroups` and adds `pagination`; `customers` is removed.
- Default product limit 25, max 100 via shared `parsePagination`.
- `code` mode matches SKU (case-insensitive), base barcode, legacy barcode, or
  conversion barcode. `ids` mode accepts up to 100 UUIDs for cart rehydration.
- POS uses debounced server search; Enter/scan calls `code` lookup and adds the
  matched product after resolving its unit. Cart actions read from the local
  known-product map, and missing cart products are fetched by `ids`.
- Catalog API integration test covers pagination, search, lookup by code/ids,
  and removal of the customers payload.

## Files

- `src/app/api/pos/catalog/route.ts`
- `src/features/pos/types.ts`
- `src/features/pos/hooks/usePosCatalog.ts`
- new `src/features/pos/catalogClient.ts`
- `src/app/(dashboard)/pos/page.tsx`
- `src/app/api/pos/__tests__/catalog.integration.test.ts`
