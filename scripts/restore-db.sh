#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
if [ "${1:-}" != "--confirm" ]; then
  echo "Usage: bash scripts/restore-db.sh --confirm <backup.dump>" >&2
  echo "PERINGATAN: restore menimpa object database pada DATABASE_URL." >&2
  exit 1
fi
FILE="${2:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "File backup tidak ditemukan: ${FILE:-<kosong>}" >&2
  exit 1
fi

pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$FILE"
echo "Restore selesai dari: $FILE"
