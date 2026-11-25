#!/usr/bin/env bash
# Copies the identity rows of the monolith database (legacy.identity_*) into the identity database. Dev data only.
# Run on an empty identity database, after the identity migrations and before make seed. Rows that already exist are kept.
set -euo pipefail
cd "$(dirname "$0")/.."

TABLES="roles users staff_members sessions refresh_tokens devices auth_attempts permissions role_permissions staff_pins device_tokens magic_links magic_link_codes password_resets"

sql="INSERT IGNORE INTO identity.venues (id, name, created_at) SELECT id, name, created_at FROM legacy.venue_venues;"
for table in $TABLES; do
  sql="$sql INSERT IGNORE INTO identity.$table SELECT * FROM legacy.identity_$table;"
done

if [ -n "${PLATFORM_DRY_RUN:-}" ]; then
  echo "$sql"
  exit 0
fi
docker compose exec -T mysql sh -c 'mysql -uroot -p"$(cat /run/secrets/mysql_root_password)" -e "SET FOREIGN_KEY_CHECKS=0; $0"' "$sql"
