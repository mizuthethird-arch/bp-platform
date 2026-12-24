# Restore the databases, photos and invoice files

Use it when the MySQL or the SeaweedFS volume is lost or broken. Needs a folder in `backups/` and the same `secrets/`. On a new machine, put back the [copy of the secrets](../secrets.md#keep-a-copy-apart) first.

1. Stop everything: `make down`.
2. Keep a copy of the broken volume if there is space, because it may hold orders newer than the backup. Then delete both: `docker volume rm bp-platform_mysql-data bp-platform_seaweedfs-data`. The databases name the photos, so both go back to the same moment.
3. Delete the messages and the reports, which belong to the lost data: `docker volume rm bp-platform_rabbitmq-data bp-platform_clickhouse-data`.
4. `make restore`, or `make restore b=<folder>` for an older backup. It starts MySQL and SeaweedFS, stops if one of them already has data, loads the files and the dumps, and compares each one with the backup. A backup made before 2026-12-24 has no files: the command says so and restores the databases.
5. `make up-full`.
6. `make reports-rebuild` fills the reports again from the orders.
7. `make smoke`.
8. Repeat the erasures of customers that were made after the backup. The daily clean-up removes again what is too old.

What happened after the backup is not in it. The binary logs in `binlogs/` reach up to the moment of the backup. If the old volume can still be read, copy its newer `binlog.*` files, find the position in the line `CHANGE REPLICATION SOURCE` at the top of each dump, and replay from there with `mysqlbinlog --start-position=<position> --database=<database> <files>`.

The `restore` job of the `system` workflow rehearses these steps on every run and writes the time in its summary. On 2026-12-24, with the 20 databases of the seed: backup 6 seconds, restore and comparison 16 seconds, and 99 seconds from losing the data to a green smoke run.
