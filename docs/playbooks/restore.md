# Restore the databases

Use it when the MySQL volume is lost or broken. Needs a folder in `backups/` and the same `secrets/` and `mysql/init` files.

1. Stop everything: `make down`.
2. Keep the broken volume if there is space, because it may hold orders newer than the backup. Then delete it: `docker volume rm bp-platform_mysql-data`.
3. Delete the messages and the reports, which belong to the lost data: `docker volume rm bp-platform_rabbitmq-data bp-platform_clickhouse-data`.
4. `make restore`, or `make restore b=<folder>` for an older backup. It starts MySQL, stops if a database already has tables, loads each dump and compares the result with the backup.
5. `make up-full`.
6. `make reports-rebuild` fills the reports again from the orders.
7. `make smoke`.

What happened after the backup is not in it. The binary logs in `binlogs/` reach up to the moment of the backup. If the old volume can still be read, copy its newer `binlog.*` files, find the position in the line `CHANGE REPLICATION SOURCE` at the top of each dump, and replay from there with `mysqlbinlog --start-position=<position> --database=<database> <files>`.

The `restore` job of the `system` workflow rehearses these steps on every run and writes the time in its summary. On 2026-12-24, with the 20 databases of the seed: backup 6 seconds, restore and comparison 16 seconds, and 99 seconds from losing the data to a green smoke run.
