# iPos 4 Feature Reference

iPos 4 (a desktop POS program for retail/wholesale) and iPos 4 Mobile are used as
behavioral references for future feature development. Use them as a reference for
functions, terminology, and flows — not as a source of code or assets.

**Scope rule:** complete and improve features already in this app first
(POS, product/customer/supplier master data, inbound goods, FEFO inventory, reports).
New modules such as accounting, purchase/sales orders, receivables/payables, and
cash/bank are out of scope until explicitly requested. Each new feature should
point to the relevant iPos 4 module in this table and be written in
`docs/superpowers/specs/` before implementation.

## App Feature Map ↔ iPos 4

| Current app feature | iPos 4 reference | Parity notes |
|---------------------|------------------|--------------|
| Auth: device JWT, cashier PIN, admin/owner roles | User, Multi-Access User, Warehouse/Department restrictions | Role/branch access, PIN reset, audit sensitive actions |
| POS (`/pos`): cart, cash/QRIS/card, multi-unit, price tiers, hold, per-branch quick products grid | Cashier (POS): multi-discount, cash drawer, rounding, e-money, sales commissions, 4 sales | Discounts, transaction returns/voids, cashier shift in POS, cash drawer/float; quick grid curated per branch via product form |
| Product master: item type, units + conversions, price tiers, barcode, rack | Item Master: multi-unit conversions, multi selling prices (unit/qty/level), tiered discounts, barcode printing, product images, minimum stock | Tenant reference validation, barcode printing, product images |
| Customers & customer groups | Customer Master, Customer Groups, Customer Points | Group discounts at POS, customer transaction history |
| Suppliers & inbound goods (batch, expiry, COGS, freight/discount) | Supplier Master, Purchasing, Purchase Returns, Purchase Price History | Purchase returns via stock-out + supplier credit; no PO/down payment/payables yet |
| Inventory: stock count, stock-out, transfer, opening stock, stock card, inventory report | Inventory: Stock In/Out, Stock Opname, Warehouse Transfer, Opening Stock, Minimum Stock, Movement Control | Closest to parity; keep ledger and document void behavior |
| Expiry & FEFO, batch blocking | Batch/expiry + monthly process/stock card | Main differentiator; do not relax server-side FEFO |
| Gross profit report & cashier shift close | Sales Report, Inventory Report, Cash Report, Profit & Loss Report | Improve cash/shift reconciliation and branch filters |
| Settings: branches, cashiers, devices, store info | Company Data, User, Multi-Access User | Actual branch scope, PIN reset, user/device management |

## Reference Sources (checked 2026-12-15)

- https://iposmobile.com/produk/program-toko-ipos-4-0 — iPos 4.0 module list
- https://ipos4mobile.com/fitur — iPos 4 Mobile features and packages
- https://www.softwarekreatif.net/product/ipos-4-mobile — mobile/offline features
- https://salmakomputer.com/dokumentasi/integrasi-user-dan-hak-akses-user-antara-ipos-4-dan-ipos-4-mobile — user access mapping
- https://dibalikpanggung.wordpress.com/tag/ipos-4 — monthly process and stock card
