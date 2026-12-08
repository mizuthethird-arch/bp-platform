#!/usr/bin/env bash
# Copies the orders of the monolith database into the ordering database. Dev data only. Rows that already exist are kept.
set -euo pipefail
cd "$(dirname "$0")/.."

COLUMNS="id, venue_id, number, business_date, channel, status, customer_name, pickup_at, is_asap, notes, subtotal_cents, discount_cents, total_cents, payment_mode, is_demo, taken_by, placed_at, ready_at, collected_at, cancelled_at, cancel_reason, cancelled_by, created_at, updated_at"

sql="INSERT IGNORE INTO ordering.orders ($COLUMNS) SELECT $COLUMNS FROM legacy.ordering_orders;"

if [ -n "${PLATFORM_DRY_RUN:-}" ]; then
  echo "$sql"
  exit 0
fi
docker compose exec -T mysql sh -c 'mysql -uroot -p"$(cat /run/secrets/mysql_root_password)" -e "$0"' "$sql"
