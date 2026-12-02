#!/usr/bin/env bash
# Backup completo do banco (dados + arquivos enviados, que ficam no próprio banco).
# Uso: bash scripts/backup.sh [pasta_destino]   — agende no cron, ex.: 0 3 * * * cd /app && bash scripts/backup.sh
set -euo pipefail
trap 'rm -f "${FILE:-}.partial"' ERR
cd "$(dirname "$0")/.."
set -a; source .env; set +a
DEST="${1:-backups}"; mkdir -p "$DEST"
FILE="$DEST/agendaflex-$(date +%Y%m%d-%H%M%S).dump"
# As políticas RLS liberam leitura completa apenas com app.bypass_rls=on (não exige BYPASSRLS no provedor)
PGOPTIONS="-c app.bypass_rls=on" pg_dump --enable-row-security --format=custom --no-owner \
  --dbname="${DATABASE_URL_OWNER:-${DATABASE_URL_UNPOOLED:-$DATABASE_URL}}" --file="$FILE.partial"
mv "$FILE.partial" "$FILE"
echo "Backup gerado: $FILE ($(du -h "$FILE" | cut -f1))"
# retenção: mantém os 30 backups mais recentes
ls -1t "$DEST"/agendaflex-*.dump 2>/dev/null | tail -n +31 | xargs -r rm --
