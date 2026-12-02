#!/usr/bin/env bash
# Restaura um backup gerado por backup.sh. ATENÇÃO: substitui os dados atuais.
# Uso: bash scripts/restore.sh backups/agendaflex-AAAAMMDD-HHMMSS.dump
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
[ -f "${1:-}" ] || { echo "Informe o arquivo de backup."; exit 1; }
read -r -p "Isto substituirá TODOS os dados atuais. Digite RESTAURAR para continuar: " ok
[ "$ok" = "RESTAURAR" ] || { echo "Cancelado."; exit 1; }
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL_OWNER" "$1"
psql "$DATABASE_URL_OWNER" -c "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agenda_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO agenda_app; REVOKE UPDATE, DELETE ON audit_logs FROM agenda_app;" >/dev/null
echo "Restauração concluída."
