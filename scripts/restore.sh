#!/usr/bin/env bash
# Loads a backup into empty MySQL and SeaweedFS volumes and compares what they hold with the backup. Usage: restore.sh [folder of the backup]
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

ROOT="${BACKUP_DIR:-backups}"
folder="$ROOT/${1:-$(ls "$ROOT" 2>/dev/null | grep '^2' | tail -1 || true)}"

in_mysql() {
  docker compose exec -T mysql sh -c 'MYSQL_PWD="$(cat /run/secrets/mysql_root_password)" "$@"' sh "$@"
}

files() {
  docker compose run --rm --no-deps -T --user "$(id -u):$(id -g)" -v "$(cd "$ROOT" && (pwd -W 2>/dev/null || pwd)):/backups" files "$@"
}

fail() {
  echo "Restore failed: $1" >&2
  exit 1
}

# Leaves out the position in the binary log and the CHARACTER SET that MySQL repeats next to the COLLATE of a loaded column.
comparable() {
  grep -v '^-- CHANGE REPLICATION SOURCE' | sed -E '/^  `/s/ CHARACTER SET [a-z0-9]+//'
}

[ -f "$folder/sizes.txt" ] || fail "there is no backup in $folder"
docker compose up -d --wait mysql seaweedfs
docker compose up seaweedfs-init
databases="$(cut -d' ' -f1 "$folder/sizes.txt")"

for database in $databases; do
  tables="$(in_mysql mysql -uroot -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$database'")"
  [ "$tables" = 0 ] || fail "$database already has $tables tables. Restore only into an empty volume"
done

if [ -f "$folder/files.json" ]; then
  files restore "/backups/$(basename "$folder")" || fail "the photos and invoice files were not restored"
else
  echo "This backup has no photos nor invoice files. It was made before they were saved."
fi

for database in $databases; do
  gunzip -c "$folder/$database.sql.gz" | in_mysql mysql -uroot "$database"
  saved="$(gunzip -c "$folder/$database.sql.gz" | comparable | sha256sum)"
  loaded="$(in_mysql mysqldump -uroot --single-transaction --routines --triggers --events --source-data=2 --skip-dump-date "$database" | comparable | sha256sum)"
  [ "$saved" = "$loaded" ] || fail "$database is not equal to its backup"
done

echo "Restored $(wc -l < "$folder/sizes.txt" | tr -d ' ') databases from $folder, each equal to its backup, $SECONDS s"
