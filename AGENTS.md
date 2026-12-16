<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->

---

## Project Overview

**Offline-first POS & inventory system for Indonesian retailers.** Multi-tenant SaaS with WatermelonDB (IndexedDB) for offline writes, PostgreSQL + Prisma for server, FEFO batch accounting on sync. Indonesian UI (`/kasir`, `/masuk`, `/barang-masuk`, `/kedaluwarsa`, `/laporan`).

**Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Shadcn/Radix UI, Zustand, WatermelonDB, PostgreSQL + Prisma, `jose` JWT.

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
- **Never trust client-supplied IDs.** All API routes must read from headers.
- Prisma runs in route handlers (Node runtime); proxy stays Edge-compatible and only verifies JWT with `jose`.

### Offline Sync (WatermelonDB)
- **Pull:** `GET /api/sync?lastPulledAt={timestamp}` — returns created/updated/deleted records.
- **Push:** `POST /api/sync` — client sends locally-created transactions with UUIDs; backend processes with Prisma `$transaction` + row-level locking.
- **FEFO deduction:** Backend only — frontend sends `quantity` + `sellingPrice`; Prisma handles batch deduction and `TransactionItemBatch` ledger.
- **Negative stock:** Allowed during offline sync to prevent queue blockage; anomaly-flagged for admin review.

### Auth
- **Device registration:** Long-lived JWT (30d) stored in localStorage.
- **Cashier PIN:** Short-lived session token (8h) per shift.
- **Middleware** skips `/api/auth/*` and `/api/wilayah/*` (public reference data).
- **Device revocation** enforced in API route handlers via `x-device-id` header (Prisma can't run in Edge).

### Database (Prisma)
- **Soft deletes:** `deletedAt` on Products, Branches, etc. — no hard `DELETE`.
- **Wilayah:** Indonesian administrative regions (Provinsi → Kabupaten → Kecamatan → Kelurahan) seeded from CSV.
- **Migrations** in `prisma/migrations/` — run `prisma:migrate:deploy` on deploy.

---

## Directory Structure

```
src/
├── app/
│   ├── (dashboard)/          # Protected pages (RetailShell layout)
│   │   ├── kasir/            # POS page (offline cart)
│   │   ├── barang-masuk/     # Inbound goods receipt
│   │   ├── kedaluwarsa/      # Expiry dashboard
│   │   ├── laporan/          # Reports (profit, shift)
│   │   ├── pelanggan/        # Customers CRUD
│   │   ├── produk/           # Products CRUD
│   │   ├── merek/            # Brands CRUD
│   │   ├── kategori/         # Categories CRUD
│   │   ├── satuan/           # Units CRUD
│   │   ├── customer-groups/  # Customer groups CRUD
│   │   └── pengaturan/       # Settings
│   ├── masuk/                # Login / PIN entry
│   └── api/                  # API routes (Next.js route handlers)
│       ├── auth/             # Login, register, PIN verify
│       ├── sync/             # WatermelonDB sync endpoint
│       ├── products/         # Products CRUD + import
│       ├── inbound/          # Goods receipt
│       ├── reports/          # Profit, shift reports
│       ├── inventory/        # Anomalies, stock
│       ├── customers/        # Customers CRUD
│       ├── customer-groups/  # Customer groups CRUD
│       ├── units/            # Units CRUD
│       ├── brands/           # Brands CRUD
│       ├── categories/       # Categories CRUD
│       ├── branches/         # Branches CRUD
│       ├── users/            # Users CRUD
│       ├── devices/          # Devices CRUD
│       ├── tenants/          # Tenants CRUD
│       └── wilayah/          # Public Indonesian regions
├── core/
│   ├── auth/                 # JWT sign/verify, client helpers
│   └── sync/                 # WatermelonDB sync context/hooks
├── features/                 # Feature-specific code (schemas, utils, tests)
│   ├── customers/
│   ├── customer-groups/
│   ├── units/
│   ├── inventory/
│   ├── pos/
│   └── tenants/
├── shared/
│   ├── components/           # UI components (Button, Table, Modal, etc.)
│   │   ├── ui/               # Shadcn/Radix wrapped components
│   │   └── forms/            # Form-specific components
│   ├── hooks/                # Shared hooks (useToast)
│   ├── layouts/              # RetailShell, PageHeader
│   ├── styles/tokens.ts      # Design tokens
│   └── utils/                # cn, currency, date, diff, env
└── middleware.ts             # JWT verification, header injection
```

---

## Testing

- **Framework:** Vitest (config in `vitest.config.ts`).
- **Environment:** Node (not jsdom) — tests use OXC for TSX transforms.
- **Aliases:** `@/*` → `./src/*` (same as tsconfig).
- **Run single test:** `npx vitest run <path/to/test.ts>`
- **Watch mode:** `npm run test:watch`
- **DB integration tests:** `npm run test:db` (needs seeded `.env` database; opt-in `RUN_DB_TESTS=1`).
- **Browser E2E:** Playwright in `e2e/`; run `npm run build && npm run start -- -p 3100` then `npm run test:e2e`.

---

## Design System (Non-Negotiable)

Defined in `DESIGN.md`, `tailwind.config.ts`, `src/app/globals.css`, `components.json`.

### Colors (Semantic Purity)
- **Teal (`#0f6d5f`)**: Active nav, primary CTA, focus rings — **"act" or "here" only**.
- **Blue (`#12507f`)**: Informational only — never actions.
- **Danger (`#a52b22`)**: Destructive, errored, expired — never decorative.
- **Warning (`#8a5300`)**: Caution (low stock, offline, expiring soon).
- **Success (`#136b3f`)**: Confirmed, OK.

### Typography
- **System UI sans-serif** throughout (no custom font).
- **Tabular numerals** (`tabular-nums`) on **every** price, quantity, barcode.
- **Title weight (600, 15px)** ceiling for in-panel text; Display (700) only for page `<h1>`.

### Layout
- **Two-surface:** Dark navy sidebar (`#101828`) + cool off-white content (`#f2f4f7`).
- **Sidebar:** 248px fixed (desktop ≥900px), `<dialog>` drawer below.
- **Cards:** `border border-[#e2e6ec]` on `#f2f4f7` — **no resting shadow**.

### Radius Hierarchy
- `14px` — outer panels, modals
- `10px` — inputs, buttons, inner cards
- `6px` — quantity steppers, small inline controls
- `pill (999px)` — badges, status chips only

### Component Rules
- **Primary + Secondary button pairs** in action rows (primary on right).
- **Dialog widths:** 440px / 460px / 520px — no custom widths.
- **Status banner pattern** (connectivity): gray online / amber offline — reuse on any page needing connectivity state.

---

## Environment Variables

Required (`.env`):
- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — HS256 secret for JWT signing

---

## Common Gotchas

1. **Auth proxy (`src/proxy.ts`)** — Next 16 renamed middleware to proxy. Keep Prisma out of proxy; device revocation check happens in route handlers.
2. **WatermelonDB schema** in `src/core/sync/` must match Prisma schema for synced models.
3. **Soft deletes** — always filter `deletedAt: null` in queries unless explicitly including deleted.
4. **Indonesian locale** — `date-fns` locale `id` used for formatting; routes use Indonesian paths.
5. **PWA/Service Worker** — `next-pwa` generates `public/sw.js` at build; custom app-shell caching lives in `worker/index.js`. Build uses `--webpack` (next-pwa needs webpack, not Turbopack). Register SW via `PwaRegister.tsx`.
6. **WebUSB** for thermal printers — types in `@types/w3c-web-usb`; fallback iframe print.
7. **Product import** — `/api/products/import` reads `.xlsx` with `read-excel-file`; max 5 MB / 5000 rows.
8. **Offline login** — PIN/password verifier is cached per device in localStorage after a successful online login; app shell is cached for `/`, `/masuk`, `/kasir`.
9. **Reset local state** — call `resetLocalDeviceState()` when ejecting/re-registering a device so old tenant data is not left in IndexedDB.

---

## Referensi iPos 4 (Benchmark Fitur)

Detail peta fitur aplikasi ↔ iPos 4, aturan scope, dan sumber referensi ada di
`docs/ipos4-reference.md`. Baca file itu sebelum merancang fitur baru; jangan
salin isinya ke AGENTS.md.

## References

- `PRODUCT.md` — Product strategy, users, capabilities, principles
- `DESIGN.md` — Full design system specification
- `docs/superpowers/specs/` — design specs (requirements + design), migrated from Kiro on 2026-12-12
- `docs/superpowers/plans/` — implementation plans; check `**Status:**` for open tasks
- `src/core/sync/README.md` — Sync engine details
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
