#!/usr/bin/env bash
# Dumps every service database and its binary logs into backups/<UTC time>. Fails when a dump is cut, empty or half the size of the last one.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

ROOT="${BACKUP_DIR:-backups}"
KEEP=7
SYSTEM="'mysql', 'sys', 'information_schema', 'performance_schema', 'monitor'"
partial="$ROOT/partial"

in_mysql() {
  docker compose exec -T mysql sh -c 'MYSQL_PWD="$(cat /run/secrets/mysql_root_password)" "$@"' sh "$@"
}

fail() {
  echo "Backup failed: $1" >&2
  exit 1
}

rm -rf "$partial"
mkdir -p "$partial/binlogs"
last="$(find "$ROOT" -mindepth 1 -maxdepth 1 -name '2*' | sort | tail -1)"

databases="$(in_mysql mysql -uroot -N -e "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ($SYSTEM) ORDER BY schema_name")"
[ -n "$databases" ] || fail "there is no database"

for database in $databases; do
  dump="$partial/$database.sql"
  in_mysql mysqldump -uroot --single-transaction --routines --triggers --events --source-data=2 --skip-dump-date "$database" > "$dump" || fail "mysqldump stopped in $database"
  tail -n 1 "$dump" | grep -q '^-- Dump completed' || fail "the dump of $database is cut"
  grep -q '^CREATE TABLE' "$dump" || fail "the dump of $database is empty"
  size="$(wc -c < "$dump" | tr -d ' ')"
  before="$(sed -n "s/^$database //p" "$last/sizes.txt" 2>/dev/null || true)"
  [ "$((size * 2))" -ge "${before:-0}" ] || fail "the dump of $database has $size bytes and the last one had $before"
  echo "$database $size" >> "$partial/sizes.txt"
  gzip "$dump"
done

in_mysql mysql -uroot -e "FLUSH BINARY LOGS"
for log in $(in_mysql mysql -uroot -N -e "SHOW BINARY LOGS" | cut -f1 | sed '$d'); do
  in_mysql cat "/var/lib/mysql/$log" | gzip > "$partial/binlogs/$log.gz"
done

folder="$ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
mv "$partial" "$folder"
find "$ROOT" -mindepth 1 -maxdepth 1 -name '2*' | sort | head -n "-$KEEP" | while read -r old; do rm -r "$old"; done
echo "Backup of $(wc -l < "$folder/sizes.txt" | tr -d ' ') databases in $folder ($(du -sh "$folder" | cut -f1)), $SECONDS s"
