# features/pos
Point-of-Sale interface.
- Cart: Zustand-backed cart state (transient UI state only)
- Scanner: barcode scanner input handler
- Hardware: WebUSB ESC/POS thermal printer integration with hidden-iframe fallback
- Checkout uses `POST /api/transactions` via `apiFetch`; the server validates stock/expiry, prices, discounts, and totals and applies FEFO atomically.
