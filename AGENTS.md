# AGENTS.md

## Communication

Caveman mode is always active. Respond in caveman full mode every response. Never revert unless user says "stop caveman" or "normal mode".

## Code Language Standard

All file names, folder names, function names, component names, types, variables, routes (page and API), code comments, JSDoc, test descriptions, and developer documentation MUST use English to match standard engineering practices. Keep user-facing Indonesian UI copy, validation/toast messages, seed/demo data, and persisted data values in Indonesian unless explicitly requested otherwise.

## CodeGraph

Always call `codegraph_codegraph_explore` (or `codegraph explore "<query>"` via shell) first for every task in this project, before grep/find/read or planning. This project is indexed (`.codegraph/` exists); do not skip CodeGraph. Fall back to grep/find/read only if CodeGraph fails or returns nothing relevant.

## Project Overview

**POS & inventory system for Indonesian retailers.** Multi-tenant SaaS with a Next.js 16 App Router frontend, PostgreSQL + Prisma server, REST APIs, and server-side FEFO batch accounting. Routes are English (`/pos`, `/login`, `/inbound`, `/expiry`, `/reports/profit`, `/reports/cash`), while UI copy stays Indonesian.

**Stack:** Next.js 16 (App Router, `src/proxy.ts`), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, PostgreSQL + Prisma, `jose` JWT, Vitest, Playwright.

---

## Key Commands

| Task | Command |
|------|---------|
| Dev server | `npm run dev` |
| Build (includes prisma generate + migrate deploy) | `npm run build` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Tests (all) | `npm run test` |
| Tests (watch) | `npm run test:watch` |
| Tests (DB integration) | `npm run test:db` |
| Tests (browser E2E) | `npm run test:e2e` (needs production server on :3100) |
| Prisma generate | `npm run prisma:generate` |
| Prisma migrate dev | `npm run prisma:migrate` |
| Prisma migrate deploy (prod) | `npm run prisma:migrate:deploy` |
| Prisma studio | `npm run prisma:studio` |
| Seed database | `npx tsx prisma/seed.ts` |
| Seed production | `npm run prisma:seed:prod` |
| Format code | `npm run format` |

**Order that matters:** `prisma:generate` → `prisma:migrate:deploy` → `next build` (handled by `build` script).

---

## Architecture Notes

### Multi-tenancy
- JWT in `src/proxy.ts` (Next 16 proxy convention, formerly middleware) extracts `tenantId`, `branchId`, `deviceId` → injected as `x-tenant-id`, `x-branch-id`, `x-device-id` headers.
- **Never trust client-supplied IDs.** All API routes must read from verified JWT/session context.
- Prisma runs in route handlers (Node runtime); proxy stays Edge-compatible and only verifies JWT with `jose`.
- Device revocation and auth checks happen in route handlers via `src/core/auth/requireRole.ts`; authenticated activity updates `Device.lastSeenAt` (throttled).

### Data & REST API
- All client data reads/writes use REST APIs via `apiFetch`; PostgreSQL is the single source of truth. No local/offline database.
- POS catalog: `GET /api/pos/catalog` (`quick=1` returns only current-branch quick products ordered by `ProductBranch.quickOrder`; `code`/`ids` lookups stay unfiltered); checkout: `POST /api/transactions`; recent sales/receipt history: `GET /api/transactions/recent`.
- Per-branch quick products: `ProductBranch.quickOrder` (`null` = not shown, `1..9999` = order) with auto-shift on conflict and unique partial index per tenant/branch; managed on the product form, default POS grid.
- Inventory reads: `GET /api/inventory/stock` and `GET /api/inventory/summary`; inventory document APIs: inbound, stock-count, stock-out, transfer, opening, batch block, movements, reports.
- Checkout validates stock/expiry, prices, discounts, manual-discount approval, rounding, and total on the server; FEFO deduction and `StockMovement` happen atomically. Stale price/total returns 409; insufficient stock returns 409 without negative/anomaly batches.
- `Device.lastSeenAt` updates from authenticated requests and token refresh; device registration stays required for auth/revocation.

### Auth
- **Device registration:** Long-lived JWT (30d) stored in localStorage.
- **Cashier PIN:** Short-lived session token (8h) stored as HttpOnly cookie.
- **Roles:** persisted values are `kasir`, `admin`, `owner`; `owner` is a superset of `admin`. Enforce roles with `authenticateRole`/`requireRole`; never trust `x-user-role` or body role claims.
- **Proxy** skips `/api/auth/*`, `/api/health`, and `/api/regions/*` (public reference data).

### Database (Prisma)
- **Soft deletes:** `deletedAt` on Products, Branches, etc. — no hard `DELETE`.
- **Regions:** Indonesian administrative regions (Province → Regency → District → Village) seeded from CSV; Prisma models use English names mapped to existing physical tables/columns.
- **Schema mapping contract:** keep English Prisma model/field names mapped to existing physical tables/columns via `@@map`/`@map`; do not casually rename physical DB objects. Persisted values such as `kasir`, `opname`, `return_supplier`, `PER_FAKTUR`, and payment methods `tunai`/`qris`/`kartu` are data contracts.
- **Migrations** in `prisma/migrations/` — run `prisma:migrate:deploy` on deploy. Never edit old migration files; add a new migration.
- Legacy anomaly batch rows may still exist as normal negative/positive batches; historical `StockMovement` rows remain readable.

---

## Directory Structure

```
src/
├── app/
│   ├── (dashboard)/          # Protected pages (RetailShell layout)
│   │   ├── pos/              # POS page (REST cart/checkout)
│   │   ├── inbound/          # Inbound goods receipt + history
│   │   ├── inventory/        # Stock overview, stock-count, stock-out, transfer, opening-stock, stock-card, report
│   │   ├── expiry/           # Expiry dashboard
│   │   ├── reports/          # Reports (profit, cash, purchase, master, price-history, sales-by-item, transactions)
│   │   ├── customers/        # Customers CRUD
│   │   ├── products/         # Products CRUD
│   │   ├── brands/           # Brands CRUD
│   │   ├── categories/       # Categories CRUD
│   │   ├── units/            # Units CRUD
│   │   ├── customer-groups/  # Customer groups CRUD
│   │   ├── supplier/         # Suppliers CRUD
│   │   ├── account/          # Users, account security
│   │   └── settings/         # Settings, audit, devices, branches, store-info
│   ├── login/                # Login / PIN entry
│   └── api/                  # REST API route handlers
│       ├── auth/             # Login, register, PIN verify, refresh, logout
│       ├── transactions/     # Checkout, recent sales, history, void
│       ├── products/         # Products CRUD + import
│       ├── inbound/          # Goods receipt
│       ├── reports/          # Profit, inventory, shift reports
│       ├── inventory/        # Stock snapshot, summary, stock-count, stock-out, transfer, opening, movements
│       ├── pos/catalog/      # POS catalog snapshot
│       ├── customers/        # Customers CRUD
│       ├── customer-groups/  # Customer groups CRUD
│       ├── units/ brands/ categories/ suppliers/ branches/ users/ devices/ tenants/
│       └── regions/          # Public Indonesian regions
├── core/
│   ├── auth/                 # JWT sign/verify, client helpers, auth guards
│   ├── db/                   # Prisma client singleton only
│   ├── observability/        # Structured logging/error reporting
│   ├── audit/                # Audit log writer
│   └── storage/              # One-release legacy offline cleanup shim
├── features/                 # Feature modules (schemas, handlers, hooks, pure logic, tests)
└── shared/                   # UI components, layouts, hooks, styles, utils
```

Feature modules live under `src/features/<domain>/` with `components/`, `hooks/`, `schemas.ts`, `handlers.ts`, `lib/`, and `__tests__/` as needed; keep server logic out of components.

---

## Testing

- **Test file location:** every test file (`*.test.ts`, `*.test.tsx`, `*.spec.ts`, `*.spec.tsx`) MUST live inside a `__tests__/` folder next to the code it tests (Playwright specs in `e2e/__tests__/`). Never place test files directly beside source files.
- **Seed fixtures:** dev seed creates tenant `RBBL`, branch `BGBGN`, admin `siti@rbbl.id` / `admin123`, and cashier `Budi Santoso` PIN `1234` (local/dev only). E2E expects this seeded database and creates test data. `npm run build` runs `prisma migrate deploy` against `DATABASE_URL`, so point it at the intended database.
- **Framework:** Vitest (config in `vitest.config.ts`), Node environment.
- **Aliases:** `@/*` → `./src/*`.
- **Run single test:** `npx vitest run <path/to/test.ts>`
- **DB integration tests:** `npm run test:db` (needs seeded `.env` database; opt-in `RUN_DB_TESTS=1`).
- **Browser E2E:** Playwright in `e2e/`; run `npm run build && npm run start -- -p 3100` then `npm run test:e2e`.

---

## Engineering Rules

- **File responsibility header:** Add a short `/** */` header with responsibility and trigger where relevant to files whose role is not obvious (core services, complex feature logic, guards, non-obvious config). Do not add boilerplate headers to trivial pages, components, schemas, types, tests, or barrels.
- **Comments explain why:** Comment non-obvious branches, retries, loops, data reshaping, and external calls; keep each comment short and in English. Do not restate code or document the obvious.
- **JSDoc selectively:** Add concise JSDoc to exported functions and complex/risky helpers whose contract is not obvious (parameters, return value, side effects, auth/tenant scope). Skip JSDoc that restates code, trivial getters, internal callbacks, and test helpers.
- **Use the installed stack:** Use npm and the dependencies already in `package.json`; do not add another library for something an existing dependency or platform feature already does.
- **Test first:** Add or update a Vitest test before implementing new behavior or a bug fix. Use Vitest only. Stub external services/boundaries, never the code under test. Watch the new test fail for the intended reason, implement the fix, then run the suite green.
- **Integration tests are real:** DB integration tests run via `npm run test:db` (`RUN_DB_TESTS=1`); do not treat skipped integration tests as proof.
- **Specs are inputs, code is truth:** Before acting on a spec or plan under `docs/superpowers/`, check its real status against the code; do not trust filenames, folder order, or checkboxes alone. Update the spec/plan status when work lands.
- **Docs stay current:** Update active docs (`AGENTS.md`, `DESIGN.md`, `PRODUCT.md`, `docs/production-runbook.md`, feature READMEs) in the same change when routes, schema, behavior, or commands change. Leave historical `docs/superpowers/**` and `docs/design/**` archive content untouched unless creating a new record.

## Design System (Non-Negotiable)

Full spec: `DESIGN.md`; tokens: `tailwind.config.ts`, `src/app/globals.css`, `components.json`.

- **Semantic color only:** teal (`#0f6d5f`) = act/current, blue (`#12507f`) = info, danger (`#a52b22`) = destructive/error/expired, warning (`#8a5300`) = caution, success (`#136b3f`) = confirmed.
- **Typography:** system UI sans-serif; `tabular-nums` on every price, quantity, and barcode; title weight `600/15px` ceiling (Display `700` only page `<h1>`).
- **Surface/layout:** navy sidebar `#101828` + off-white content `#f2f4f7`; cards use `border border-[#e2e6ec]` with no resting shadow; radii `14px` outer panels, `10px` inputs/buttons, `6px` small controls, `pill` badges only.
- **Component rules:** primary on the right in action rows; dialog widths only `440px` / `460px` / `520px`.

---

## Environment Variables

Required (`.env`):
- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — HS256 secret for JWT signing

---

## Common Gotchas

1. **Indonesian locale** — `date-fns` locale `id` used for formatting; routes/identifiers use English while user-facing copy stays Indonesian.
2. **WebUSB** for thermal printers — types in `@types/w3c-web-usb`; fallback iframe print.
3. **Product import** — `/api/products/import` reads `.xlsx` with `read-excel-file` (`readSheet`); max 5 MB / 5000 rows; downloadable template at `public/templates/template-import-produk.xlsx` (linked as "Unduh Template" on `/products`).
4. **Legacy cleanup** — `LegacyServiceWorkerCleanup` runs once on app load to unregister old service workers/caches/IndexedDB; `clearLegacyOfflineState({ clearHeldCart: true })` runs on device eject/re-register.

## iPos 4 Reference (Feature Benchmark)

The app feature map ↔ iPos 4, scope rules, and reference sources live in
`docs/ipos4-reference.md`. Read that file before designing new features; do not
copy its contents into AGENTS.md.

## References

- `PRODUCT.md` — Product strategy, users, capabilities, principles
- `DESIGN.md` — Full design system specification
- `docs/superpowers/specs/` — design specs (requirements + design)
- `docs/superpowers/plans/` — implementation plans; check `**Status:**` for open tasks
- `docs/production-runbook.md` — CI/CD, backup/restore, observability, rate limit, token rotation, load test
- `components.json` — Shadcn config (CSS variables, aliases)
- `prisma/schema.prisma` — Complete data model

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
