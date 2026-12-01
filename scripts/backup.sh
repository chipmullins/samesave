#!/bin/sh
# Nightly backup: database dump + uploaded saves, into ./backups.
# Keeps the newest 14. Run from the project folder:  ./scripts/backup.sh
#
# Off-site copy: add a line at the end that uploads ./backups to cloud storage
# (e.g. rclone copy ./backups b2:samesave-backups). A backup that lives on the
# same SD card as the server doesn't protect you from the card dying.
set -e
cd "$(dirname "$0")/.."
mkdir -p backups
STAMP=$(date +%Y-%m-%d_%H%M)

# Database: pg_dump runs inside the db container, the output lands here.
docker compose exec -T db pg_dump -U samesave -d samesave | gzip > "backups/db_$STAMP.sql.gz"

# Saves: tar the volume through a throwaway container.
docker compose run --rm --no-deps -v "$(pwd)/backups:/backup" --entrypoint sh server \
  -c "tar czf /backup/saves_$STAMP.tar.gz -C /app/storage-data ."

# Keep the newest 14 of each.
ls -1t backups/db_*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm --
ls -1t backups/saves_*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm --
echo "Backup done: backups/db_$STAMP.sql.gz, backups/saves_$STAMP.tar.gz"
