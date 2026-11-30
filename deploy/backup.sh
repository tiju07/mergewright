#!/usr/bin/env bash
# Nightly Postgres backup (installed as a cron job by provision.sh). Keeps 14 days locally and,
# when BACKUP_S3_BUCKET is set in .env, also uploads to that bucket (off-site copy).
set -euo pipefail
cd "$(dirname "$0")/.."
DEST=/var/backups/mergewright
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$DEST/mergewright-$STAMP.dump"
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U mergewright --format=custom mergewright > "$FILE"
test -s "$FILE"
find "$DEST" -name 'mergewright-*.dump' -mtime +14 -delete
if grep -q '^BACKUP_S3_BUCKET=.\+' .env 2>/dev/null; then
  docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm --no-deps \
    -v "$DEST:/backups:ro" api python -m devtools.upload_backup "/backups/$(basename "$FILE")"
fi
echo "Backup written: $FILE"
