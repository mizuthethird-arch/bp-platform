#!/bin/sh
# Rebuilds monitor.outbox_lag over the outbox of every service: the only thing of a service that otel_monitor can read.
set -eu
MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"
export MYSQL_PWD

selects="$(mysql -uroot -N -e "SET SESSION group_concat_max_len = 100000;
SELECT GROUP_CONCAT(CONCAT('SELECT ''', table_schema, ''' AS service, COALESCE(TIMESTAMPDIFF(SECOND, MIN(occurred_at), NOW()), 0) AS lag_seconds FROM \`',
  table_schema, '\`.outbox WHERE published_at IS NULL') ORDER BY table_schema SEPARATOR ' UNION ALL ')
  FROM information_schema.tables WHERE table_name = 'outbox'" < /dev/null)"

if [ "$selects" = NULL ]; then
  echo "No service has an outbox yet"
  exit 0
fi

mysql -uroot -e "CREATE DATABASE IF NOT EXISTS monitor;
CREATE OR REPLACE VIEW monitor.outbox_lag AS $selects;
GRANT SELECT ON monitor.* TO 'otel_monitor'@'%';" < /dev/null
