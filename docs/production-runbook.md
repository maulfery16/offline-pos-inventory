# Production Runbook

Panduan operasional production untuk POS & Inventory.

## 1. Environment variables

Wajib:
- `DATABASE_URL` — PostgreSQL connection string (gunakan pooled connection bila serverless).
- `JWT_SECRET` — secret HS256 acak minimal 32 byte; rotasi akan memaksa semua perangkat/sesi login ulang.

Opsional:
- `ALERT_WEBHOOK_URL` — URL webhook (Slack/Discord/ops) untuk alert health DB dan error server.
- `NEXT_PUBLIC_COMMIT_SHA` atau `GIT_COMMIT_SHA` / `VERCEL_GIT_COMMIT_SHA` — ikut tampil di `/api/health`.
- `BACKUP_DIR` (default `./backups`), `BACKUP_RETENTION_DAYS` (default `14`).

Jangan commit `.env`; simpan secret di secret manager platform deploy.

## 2. Urutan deploy & staging

1. Jalankan CI (`.github/workflows/ci.yml`): lint, typecheck, unit test, DB integration test, build, E2E.
2. Deploy ke **staging** dulu dengan database staging; smoke test:
   - `GET /api/health` → 200 `{"status":"ok","db":"ok"}`
   - login kasir + satu transaksi POS via REST
   - buka `/pengaturan/audit` memastikan audit tercatat.
3. Production deploy order: backup DB → `prisma migrate deploy` → `next build/start` (script `npm run build` sudah menjalankan generate + migrate deploy + build).
4. Rollback aplikasi: deploy ulang build sebelumnya. Rollback migrasi hanya lewat backup/restore atau migrasi perbaikan; **jangan** drop kolom saat rollback aplikasi.

## 3. Backup & restore

Script:
```bash
npm run db:backup                    # membuat backups/pos-YYYYMMDDTHHMMSSZ.dump (format custom)
npm run db:restore -- --confirm backups/pos-YYYYMMDDTHHMMSSZ.dump
```
- Jadwalkan `db:backup` harian (cron/platform scheduler) + simpan copy di luar server DB.
- Uji restore berkala di database kosong/staging; catat hasilnya.
- Restore bersifat menimpa objek DB pada `DATABASE_URL`; script menolak jalan tanpa `--confirm`.

## 4. Observability & alert

- **Structured log**: `src/core/observability/logger.ts` mengeluarkan JSON (`time`, `level`, `scope`, `message`, `error`) di production.
- **Error tracking**: hook `onRequestError` di `src/instrumentation.ts` + `process` unhandled rejection/exception otomatis memanggil `reportError`.
- **Webhook alert**: set `ALERT_WEBHOOK_URL`. Alert dikirim untuk kegagalan health DB, error route API, dan error server.
- **Health check**: `GET /api/health` publik (tanpa auth) untuk uptime monitor/load balancer. 503 berarti DB tidak bisa dijangkau.
- Rekomendasi lanjutan: hubungkan output stdout JSON ke Sentry/OpenTelemetry/Datadog collector di platform deploy.

## 5. Rate limit login/PIN

- Bucket disimpan di tabel `rate_limit_buckets` (PostgreSQL), jadi konsisten di banyak instance.
- Batas: 10 kegagalan per 15 menit per `scope + IP + subject`.
- IP diambil HANYA dari header yang di-set reverse proxy (`TRUSTED_PROXY_IP_HEADER`, misal `x-real-ip`). Tanpa env ini, key memakai bucket bersama per subject — batas tetap berlaku, tapi tidak per-IP. JANGAN pernah percaya `x-forwarded-for` dari client.
- Tabel lama dibersihkan oleh `cleanupExpiredRateLimits()` jika diperlukan (bisa dipanggil dari cron).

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

## 6. Rotasi token & revoke perangkat

- Device token berlaku 30 hari di localStorage. Client memanggil `POST /api/auth/refresh-device` otomatis saat masa berlaku < 7 hari (dari dashboard).
- Refresh hanya menerima token dengan role `device`, memeriksa `isRevoked=false`, memperbarui `lastSeenAt`, dan menerbitkan token 30 hari baru.
- Revoke perangkat: menu **Pengaturan → Perangkat → Cabut Akses** (`DELETE /api/devices/[id]`). Perangkat yang dicabut langsung ditolak di semua route API, login/PIN, dan refresh token.
- `lastSeenAt` diperbarui dari request API terautentikasi (throttle 5 menit) dan refresh token, lalu tampil di halaman Perangkat.
- Bila `JWT_SECRET` dirotasi: semua perangkat harus registrasi ulang (gunakan kode toko/cabang + kata sandi admin).

## 7. Audit log

- Tabel `audit_logs` (append-only) + halaman **Pengaturan → Audit Log** (`/api/audit-logs`, admin/owner).
- Tercatat: login password/PIN, verifikasi PIN admin, registrasi perangkat, buat/ubah/reset PIN user, revoke perangkat, ubah/hapus produk (harga/diskon), import produk, ubah tenant, void transaksi, void barang keluar/transfer/saldo awal/opname.
- Metadata tidak menyimpan PIN/password/token.

## 8. Load test

Script: `scripts/load-test.mjs`.
```bash
# Read test: health + katalog produk + katalog POS
LOAD_TEST_BASE_URL=http://localhost:3100 LOAD_TEST_TOKEN="<device-jwt>" \
LOAD_TEST_MODE=read LOAD_TEST_REQUESTS=200 LOAD_TEST_CONCURRENCY=20 npm run load:test

# Push test: checkout via POST /api/transactions (gunakan produk jasa/non-stok atau DB test)
LOAD_TEST_BASE_URL=http://localhost:3100 LOAD_TEST_TOKEN="<device-jwt>" \
LOAD_TEST_MODE=push LOAD_TEST_PRODUCT_ID="<uuid>" LOAD_TEST_REQUESTS=200 \
LOAD_TEST_CONCURRENCY=20 npm run load:test
```
Jalankan sebelum go-live dan setelah perubahan besar pada API checkout/DB. Catat p95/p99 dan failure rate.

## 9. Dependency & security cadence

- Jalankan `npm audit --omit=dev` berkala; high/critical harus ditangani sebelum deploy.
- Review override di `package.json` (`overrides`) dan upgrade dependensi rutin di PR terpisah.
- Jangan menaikkan `JWT_SECRET`/password admin ke repo; gunakan secret manager.


## 10. Hardware: printer thermal & scanner

- Printer thermal memakai WebUSB ESC/POS (Chromium/Edge desktop/Android). Browser lain memakai dialog cetak HTML.
- Profil printer (58/80mm, CP437/CP1252) disimpan per perangkat di localStorage; atur dari tombol **Pengaturan printer** di POS, lalu **Test print**.
- Printer yang izinnya pernah diberikan akan dicoba reconnect otomatis saat halaman dibuka (`navigator.usb.getDevices()`).
- Struk fallback HTML sudah meng-escape input dan memuat diskon, pembulatan, total, referensi bayar.
- Scanner keyboard-emulation bekerja global di halaman POS (tidak wajib fokus ke kolom scan) dan di Barang Masuk/Stok Opname.
- Label produk memakai barcode Code128 (JsBarcode). Tetap lakukan uji cetak fisik untuk kalibrasi kepadatan bar, lebar kertas, dan orientasi printer sebelum go-live.
