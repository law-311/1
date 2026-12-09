#!/usr/bin/env bash
# PostgreSQL backup for law3r. Uses DATABASE_URL from the environment only.
# Usage:  DATABASE_URL=... ./scripts/backup-db.sh [output-dir]
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set in the environment (never hard-code it)}"
OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/law3r-${STAMP}.sql.gz"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip > "$FILE"
echo "Backup written to $FILE"
