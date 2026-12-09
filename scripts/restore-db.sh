#!/usr/bin/env bash
# Restore a law3r PostgreSQL backup. DESTRUCTIVE for the target database.
# Usage:  DATABASE_URL=... ./scripts/restore-db.sh <backup.sql.gz>
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set in the environment (never hard-code it)}"
SRC="${1:?backup file is required}"
[ -f "$SRC" ] || { echo "Backup file not found: $SRC" >&2; exit 1; }
echo "WARNING: this will replace all data in the target database with $SRC"
read -r -p "Type RESTORE to continue: " CONFIRM
[ "$CONFIRM" = "RESTORE" ] || { echo "Aborted."; exit 1; }
gunzip -c "$SRC" | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
echo "Restore finished from $SRC"
