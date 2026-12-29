# Per-Branch Quick Products (Manual Curation) — Design (Short)

Date: 2026-12-29

## Intent

Let admins/owners curate a per-branch ordered "Produk cepat" grid on POS, so the
default counter grid shows only intentionally quick items instead of every
product. Keep multi-tenant and multi-branch isolation strict.

## Model

- Add `quickOrder Int?` to `ProductBranch`. `NULL` = not quick; `1..9999` = quick
  order for that branch.
- Sort quick products by `quickOrder ASC`, then product name.
- Unique partial index on `(tenantId, branchId, quickOrder) WHERE quickOrder IS NOT NULL`.
  Same number is allowed in another branch/tenant; multiple NULLs are allowed.
- Same product can have different quick orders in different branches.

## Auto-insert rule

- Setting order `N` on product P in branch B:
  1. Advisory xact lock per `tenantId + branchId`.
  2. If P already had an order, clear it first to free its old slot.
  3. Shift other branch rows with `quickOrder >= N` up by 1 in descending order.
  4. Set P to `N`.
- Re-submitting P's current order is a no-op.
- Clearing (`null`) removes P from quick list; other orders stay unchanged.
- Soft-deleting a product clears its quickOrder rows so no ghost slot blocks
  other products.

## API

- `GET /api/products/[id]` returns `quickOrder` for current JWT branch.
- `GET /api/products` returns current branch `quickOrder` per product.
- `POST /api/products` and `PATCH /api/products/[id]` accept optional
  `quickOrder`; omitted PATCH preserves existing value.
- `GET /api/pos/catalog?quick=1&q=&page=&limit=` returns only quick products for
  the current JWT branch ordered by quickOrder. `code`/`ids` lookup modes remain
  unfiltered (scan any product). Normal catalog mode remains for "Semua produk".

## UI

- Product form (Pricing tab): field "Urutan Produk Cepat POS (cabang ini)" with
  helper copy explaining auto-shift; empty = not shown.
- Product list: `Cepat #N` badge on quick products.
- POS: segmented toggle `Produk cepat | Semua produk` in product panel; default
  quick; empty state with link to `/products` for admin/owner; typing a search
  switches to all products.

## Tests

- Unit/integration: auto-shift order (insert/update/clear/no-op), branch and
  tenant isolation, soft-delete clears quickOrder, catalog quick mode ordering,
  filtering, pagination, and non-quick exclusion.
- E2E smoke: POS quick tab shows only curated products; Semua produk shows rest.
