# iPos 4 Parity Roadmap

Status as of 28 December 2026. Feature reference: `docs/ipos4-reference.md`.
This document records completed work and the remaining roadmap.

## Completed

| Feature | Location | Notes |
|---|---|---|
| Profit report: free date range + sales per customer | `/reports/profit` | `reportRange.ts`, `customerBreakdown` rendered |
| Cash report | `/reports/cash` | API `/api/reports/cash`, DB aggregation, full-range CSV |
| Purchase report | `/reports/purchase` | API `/api/reports/purchase`, per supplier/item/return |
| Master report | `/reports/master` | API `/api/reports/master`, Products/Suppliers/Customers tabs |
| Selling price history | `/reports/price-history` | `price_histories` table, records create/edit/inbound |
| Sales-by-item report | `/reports/sales-by-item` | API `/api/reports/sales-by-item`, server pagination/sort |
| Barcode printing | `/products` (`printLabel`) | 50×30mm label, Code128, per product |
| Sidebar group `Laporan` | `RetailShell.tsx` | Profit, Cash, Purchase, Master, Price History, Sales by Item reports |

## Remaining Priorities

| # | Item | iPos 4 reference | Notes |
|---|---|---|---|
| 1 | POS sales returns | Sales Returns | Stock returns to batch + refund; not implemented yet |
| 2 | Assembly (ASM) | Assembly Item | `ASM` item type exists in master data; component/assembly UI not implemented |
| 3 | Full profit & loss | Profit & Loss Report | Needs operating expense module; currently only gross profit |
| 4 | Cash transfer report | Cash Transfer | Needs a `transfer` type in the cash drawer |
| 5 | Salesperson report + commission | Sales by Salesperson, Sales Commission | Needs sales + commission module |
| 6 | Receivables/payables report | Receivables/Payables Report | Needs AP/AR module (aging, ledger, mutations, payments) |
| 7 | Journal / general ledger / balance sheet | Accounting | Needs full accounting module + year-end close |
| 8 | Bulk barcode printing (optional) | Barcode Printing | Currently per-product printing; could add multi-select |
| 9 | Manual discount approval | Multi Discount / authorization | Currently accepted without approval; see `docs/superpowers/specs/2026-12-29-manual-discount-approval-design.md` |

## Deferred / Not Needed Yet

- **Multi-discount per item** (iPos: Multi Discount) — deferred for now.
  Currently only customer-group discount + manual invoice discount.
- **Product images** — decided not needed for now.
- **Period discounts** — not planned yet.

## Large Modules (Point C, out of scope until explicitly requested)

- Purchase orders (PO) + down payments, receivables/payables, cash & bank
- Full accounting (journal, general ledger, trial balance, balance sheet, year-end close)
- Sales + sales commissions, customer points, deposits, VAT/tax, serial numbers, period discounts, revenue dashboard

## Operational Notes

- `price_histories` migration (`prisma/migrations/20261227010000_add_price_history`) has not been applied to the local DB; run `npm run prisma:migrate:deploy` on deploy/manual verification.
- DB integration tests are opt-in (`npm run test:db`).
- Combined branch: `feat/pos-parity-complete` (not merged to `main` / PR yet).
