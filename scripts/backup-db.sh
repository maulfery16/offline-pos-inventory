#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
OUT_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/pos-${STAMP}.dump"

pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$FILE"

if [ ! -s "$FILE" ]; then
  echo "Backup gagal: file kosong" >&2
  exit 1
fi

find "$OUT_DIR" -maxdepth 1 -name 'pos-*.dump' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup dibuat: $FILE"
