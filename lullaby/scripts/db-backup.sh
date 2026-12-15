#!/usr/bin/env bash
# Бэкап PostgreSQL (ЭТАП 12, MASTER §12). Операционная процедура:
# требует pg_dump (postgresql-client) в PATH. Формат custom (-Fc) — для pg_restore.
# Расписание/хранение бэкапов — на стороне инфраструктуры провайдера (см. docs/performance.md).
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL обязателен}"
STAMP=$(date -u +%Y%m%d-%H%M%S)
OUT="${1:-backups/lullaby-$STAMP.dump}"
mkdir -p "$(dirname "$OUT")"
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$OUT"
echo "Бэкап создан: $OUT ($(wc -c < "$OUT") байт)"
