#!/usr/bin/env bash
# ==============================================================================
# Script de Backup Automatizado do PostgreSQL — Sistema Jovens PSP
# Uso: ./scripts/backup-db.sh
# Variáveis opcionais: CONTAINER_NAME, DB_USER, DB_NAME, BACKUP_DIR, RETENTION_DAYS
#
# Para restaurar um backup:
#   cat backups/jpsp_YYYYMMDD_HHMMSS.dump | docker exec -i jpsp_postgres_prod \
#     pg_restore -U jpsp_admin -d sistema_jovens_psp --clean --if-exists
# ==============================================================================
set -euo pipefail

CONTAINER_NAME="${CONTAINER_NAME:-jpsp_postgres}"
DB_USER="${DB_USER:-jpsp_admin}"
DB_NAME="${DB_NAME:-sistema_jovens_psp}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "${BACKUP_DIR}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/jpsp_${TIMESTAMP}.dump"

echo "[backup-db] Iniciando backup de ${DB_NAME} (container: ${CONTAINER_NAME})..."
docker exec -t "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" --format=custom --compress=9 > "${BACKUP_FILE}"

echo "[backup-db] Backup gerado em: ${BACKUP_FILE}"
find "${BACKUP_DIR}" -type f -name "jpsp_*.dump" -mtime "+${RETENTION_DAYS}" -delete
echo "[backup-db] Limpeza de backups com mais de ${RETENTION_DAYS} dias concluída."
