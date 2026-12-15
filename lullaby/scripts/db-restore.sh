#!/usr/bin/env bash
# Восстановление из бэкапа (ЭТАП 12, MASTER §12). Требует pg_restore в PATH.
# ВНИМАНИЕ: --clean удаляет существующие объекты. Перед восстановлением сделайте
# свежий бэкап и сверьтесь с runbook в docs/performance.md.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL обязателен}"
: "${1:?Укажите файл бэкапа: npm run db:restore -- backups/lullaby-....dump}"
pg_restore "$DATABASE_URL" --clean --if-exists --no-owner --no-privileges "$1"
echo "Восстановлено из $1"
