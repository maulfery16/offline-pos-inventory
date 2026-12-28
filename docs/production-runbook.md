# Production Runbook

Operational guide for the production POS & Inventory deployment.

## 1. Environment variables

Required:
- `DATABASE_URL` — PostgreSQL connection string (use a pooled connection when serverless).
- `JWT_SECRET` — random HS256 secret, at least 32 bytes; rotating it forces every device/session to log in again.

Optional:
- `ALERT_WEBHOOK_URL` — webhook URL (Slack/Discord/ops) for DB health and server error alerts.
- `NEXT_PUBLIC_COMMIT_SHA` or `GIT_COMMIT_SHA` / `VERCEL_GIT_COMMIT_SHA` — shown in `/api/health`.
- `BACKUP_DIR` (default `./backups`), `BACKUP_RETENTION_DAYS` (default `14`).

Do not commit `.env`; store secrets in the deploy platform's secret manager.

## 2. Deployment order & staging

1. Run CI (`.github/workflows/ci.yml`): lint, typecheck, unit tests, DB integration tests, build, E2E.
2. Deploy to **staging** first with a staging database; smoke test:
   - `GET /api/health` → 200 `{"status":"ok","db":"ok"}`
   - cashier login + one POS transaction via REST
   - open `/settings/audit` and confirm the audit entry is recorded.
3. Production deploy order: backup DB → `prisma migrate deploy` → `next build/start` (the `npm run build` script runs generate + migrate deploy + build).
4. App rollback: redeploy the previous build. Migration rollback only via backup/restore or a corrective migration; **do not** drop columns when rolling back the app.

## 3. Backup & restore

Scripts:
```bash
npm run db:backup                    # creates backups/pos-YYYYMMDDTHHMMSSZ.dump (custom format)
npm run db:restore -- --confirm backups/pos-YYYYMMDDTHHMMSSZ.dump
```
- Schedule `db:backup` daily (cron/platform scheduler) + keep a copy outside the DB server.
- Test restore periodically into an empty/staging database; record the result.
- Restore overwrites objects in the database at `DATABASE_URL`; the script refuses to run without `--confirm`.

## 4. Observability & alerts

- **Structured logs**: `src/core/observability/logger.ts` emits JSON (`time`, `level`, `scope`, `message`, `error`) in production.
- **Error tracking**: the `onRequestError` hook in `src/instrumentation.ts` + `process` unhandled rejections/exceptions automatically call `reportError`.
- **Webhook alerts**: set `ALERT_WEBHOOK_URL`. Alerts fire for DB health failures, API route errors, and server errors.
- **Health check**: `GET /api/health` is public (no auth) for uptime monitors/load balancers. 503 means the DB is unreachable.
- Suggested follow-up: forward JSON stdout to a Sentry/OpenTelemetry/Datadog collector on the deploy platform.

## 5. Login/PIN rate limit

- Buckets are stored in the `rate_limit_buckets` table (PostgreSQL), so they are consistent across instances.
- Limit: 10 failures per 15 minutes per `scope + IP + subject`.
- IP is read ONLY from the header set by the reverse proxy (`TRUSTED_PROXY_IP_HEADER`, e.g. `x-real-ip`). Without this env var, the key uses a shared bucket per subject — the limit still applies, just not per IP. NEVER trust `x-forwarded-for` from the client.
- Old rows are cleaned up by `cleanupExpiredRateLimits()` when needed (callable from cron).

### `TRUSTED_PROXY_IP_HEADER` — how to pick the value (deploy note)

`TRUSTED_PROXY_IP_HEADER` names the request header your reverse proxy sets to the
real client IP. It must be a header the proxy **overwrites** (or strips the
client-supplied value from) so an attacker can't spoof it. If the app is exposed
directly with no proxy, leave it unset.

| In front of the app | Set it to | Notes |
|---------------------|-----------|-------|
| Vercel | `x-vercel-forwarded-for` | Vercel strips client `x-forwarded-for` |
| Nginx (self-host) | `x-real-ip` | requires `proxy_set_header X-Real-IP $remote_addr;` |
| Cloudflare | `cf-connecting-ip` | Cloudflare sets and strips this header |
| AWS ALB / CloudFront | verify yourself (below) | ALB appends `x-forwarded-for`; rightmost is the client IP |
| No proxy (direct) | leave unset | fallback `shared` bucket is safe |

Avoid `x-forwarded-for` unless your proxy overwrites it entirely: if it only
appends (`$proxy_add_x_forwarded_for`), the leftmost value is client-supplied and
spoofable.

How to verify: temporarily log `request.headers` (or add a throwaway debug route),
send a request while also sending a spoofed `x-forwarded-for: 1.2.3.4`, and check
which header holds your real public IP and ignores the spoof. That header is your
value.

Leaving it unset is always safe: rate limits still apply, just per subject
globally rather than per IP.

## 6. Token rotation & device revocation

- Device token is valid for 30 days in localStorage. The client calls `POST /api/auth/refresh-device` automatically when fewer than 7 days remain (from the dashboard).
- Refresh only accepts tokens with role `device`, checks `isRevoked=false`, updates `lastSeenAt`, and issues a new 30-day token.
- Revoke a device: **Pengaturan → Perangkat → Cabut Akses** (Settings → Devices → Revoke Access) (`DELETE /api/devices/[id]`). A revoked device is immediately rejected on all API routes, login/PIN, and token refresh.
- `lastSeenAt` is updated from authenticated API requests (5-minute throttle) and token refresh, and shown on the Devices page.
- If `JWT_SECRET` is rotated: every device must re-register (use tenant/branch code + admin password).

## 7. Audit log

- `audit_logs` table (append-only) + **Pengaturan → Audit Log** (Settings → Audit Log) page (`/api/audit-logs`, admin/owner).
- Recorded: password/PIN login, admin PIN verification, device registration, user create/update/PIN reset, device revoke, product update/delete (price/discount), product import, tenant update, transaction void, stock-out/transfer/opening-stock/stock-count void.
- Metadata never stores PINs/passwords/tokens.

## 8. Load test

Script: `scripts/load-test.mjs`.
```bash
# Read test: health + product catalog + POS catalog
LOAD_TEST_BASE_URL=http://localhost:3100 LOAD_TEST_TOKEN="<device-jwt>" \
LOAD_TEST_MODE=read LOAD_TEST_REQUESTS=200 LOAD_TEST_CONCURRENCY=20 npm run load:test

# Push test: checkout via POST /api/transactions (use a service/non-stock product or test DB)
LOAD_TEST_BASE_URL=http://localhost:3100 LOAD_TEST_TOKEN="<device-jwt>" \
LOAD_TEST_MODE=push LOAD_TEST_PRODUCT_ID="<uuid>" LOAD_TEST_REQUESTS=200 \
LOAD_TEST_CONCURRENCY=20 npm run load:test
```
Run before go-live and after major changes to the checkout API/DB. Record p95/p99 and failure rate.

## 9. Dependency & security cadence

- Run `npm audit --omit=dev` periodically; high/critical findings must be resolved before deploy.
- Review `overrides` in `package.json` and upgrade dependencies regularly in separate PRs.
- Do not commit `JWT_SECRET`/admin passwords to the repo; use a secret manager.

## 10. Hardware: thermal printer & scanner

- Thermal printers use WebUSB ESC/POS (Chromium/Edge desktop/Android). Other browsers use an HTML print dialog.
- Printer profiles (58/80mm, CP437/CP1252) are stored per device in localStorage; configure them via the **Pengaturan printer** (Printer settings) button in POS, then **Test print**.
- Printers with granted permission are reconnected automatically when the page opens (`navigator.usb.getDevices()`).
- The HTML receipt fallback escapes input and includes discount, rounding, total, and payment reference.
- Keyboard-emulation scanners work globally on the POS page (no need to focus the scan field) and on Inbound Goods/Stock Count pages.
- Product labels use Code128 barcodes (JsBarcode). Always do a physical test print to calibrate bar density, paper width, and printer orientation before go-live.
