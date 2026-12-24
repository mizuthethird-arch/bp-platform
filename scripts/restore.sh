#!/usr/bin/env bash
# Loads a backup into an empty MySQL volume and compares what MySQL holds with the backup. Usage: restore.sh [folder of the backup]
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

ROOT="${BACKUP_DIR:-backups}"
folder="$ROOT/${1:-$(ls "$ROOT" 2>/dev/null | grep '^2' | tail -1 || true)}"

in_mysql() {
  docker compose exec -T mysql sh -c 'MYSQL_PWD="$(cat /run/secrets/mysql_root_password)" "$@"' sh "$@"
}

fail() {
  echo "Restore failed: $1" >&2
  exit 1
}

without_position() {
  grep -v '^-- CHANGE REPLICATION SOURCE'
}

[ -f "$folder/sizes.txt" ] || fail "there is no backup in $folder"
docker compose up -d --wait mysql
databases="$(cut -d' ' -f1 "$folder/sizes.txt")"

for database in $databases; do
  tables="$(in_mysql mysql -uroot -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$database'")"
  [ "$tables" = 0 ] || fail "$database already has $tables tables. Restore only into an empty volume"
done

for database in $databases; do
  gunzip -c "$folder/$database.sql.gz" | in_mysql mysql -uroot "$database"
  saved="$(gunzip -c "$folder/$database.sql.gz" | without_position | sha256sum)"
  loaded="$(in_mysql mysqldump -uroot --single-transaction --routines --triggers --events --source-data=2 --skip-dump-date "$database" | without_position | sha256sum)"
  [ "$saved" = "$loaded" ] || fail "$database is not equal to its backup"
done

echo "Restored $(wc -l < "$folder/sizes.txt" | tr -d ' ') databases from $folder, each equal to its backup, $SECONDS s"
