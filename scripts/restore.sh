#!/usr/bin/env bash
# Restaura um backup gerado por backup.sh. ATENÇÃO: substitui os dados atuais.
# Uso: bash scripts/restore.sh backups/agendaflex-AAAAMMDD-HHMMSS.dump
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
[ -f "${1:-}" ] || { echo "Informe o arquivo de backup."; exit 1; }
read -r -p "Isto substituirá TODOS os dados atuais. Digite RESTAURAR para continuar: " ok
[ "$ok" = "RESTAURAR" ] || { echo "Cancelado."; exit 1; }
OWNER_URL="${DATABASE_URL_OWNER:-${DATABASE_URL_UNPOOLED:-$DATABASE_URL}}"
PGOPTIONS="-c app.bypass_rls=on" pg_restore --clean --if-exists --no-owner --dbname="$OWNER_URL" "$1"
npm run --silent migrate >/dev/null   # reaplica privilégios do papel da aplicação
echo "Restauração concluída."
