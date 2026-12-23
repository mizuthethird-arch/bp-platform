#!/bin/sh
# Leaves the fiscal service without UPDATE or DELETE on the invoices and their Veri*factu records.
set -eu

MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"
export MYSQL_PWD
sql() { mysql -h mysql -uroot -N "$@"; }

sql -e "SELECT CONCAT('GRANT UPDATE, DELETE ON fiscal.\`', table_name, '\` TO ''fiscal''@''%'';')
  FROM information_schema.tables
 WHERE table_schema = 'fiscal' AND table_name NOT IN ('invoices', 'verifactu_records')" | sql

sql -e "GRANT SELECT, INSERT, LOCK TABLES ON fiscal.* TO 'fiscal'@'%';
REVOKE IF EXISTS UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES, TRIGGER, EVENT, EXECUTE, CREATE VIEW, SHOW VIEW,
  CREATE ROUTINE, ALTER ROUTINE, CREATE TEMPORARY TABLES ON fiscal.* FROM 'fiscal'@'%';"
