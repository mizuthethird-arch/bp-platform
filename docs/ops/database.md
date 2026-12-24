# Database

One MySQL 8.4 LTS server holds one database per service that stores data, 19 in total. The gateway and realtime store nothing.

## Backup

`make backup` writes `backups/<UTC time>/`:

- `<database>.sql.gz`: `mysqldump --single-transaction --routines --triggers --events`, so the services keep working while it runs.
- `sizes.txt`: the size of each dump before it is compressed.
- `binlogs/`: the closed binary logs. MySQL keeps them for 7 days.
- `files/`: the photos (`bp-media`, `bp-photos`) and the supplier invoices (`bp-invoices`) of SeaweedFS.
- `files.json`: the type, size and SHA-256 of each of those files.

It fails and keeps nothing when a dump is cut, has no table, or is under half the size of the last one, or when there are under half the files of the last backup. If the data really shrank that much, move the last backup out of `backups/` and run it again. The last 7 backups are kept. Git ignores the folder.

It leaves out `bp-exports`: those files are downloads that a service can make again, and some hold the data of a customer.

It does not save `secrets/`, on purpose: a backup is not encrypted. [Keep a copy of the secrets apart](../secrets.md#keep-a-copy-apart).

Restore: [docs/playbooks/restore.md](../playbooks/restore.md).

## Version

`compose.yaml` pins `mysql:8.4.13` by digest, so every machine runs the same server. A patch of 8.4 is a new tag and digest in both places of `compose.yaml` (`mysql` and `fiscal-grants`).

## Upgrade to the next LTS

The next LTS is 9.7. MySQL supports going from one LTS to the next (8.4 to 9.7), and not skipping one ([upgrade paths](https://dev.mysql.com/doc/refman/9.7/en/upgrade-paths.html)).

1. Read "Changes in MySQL 9.7" and run the upgrade checker of MySQL Shell against the running server: `util.checkForServerUpgrade()`. Fix what it reports.
2. `make backup`.
3. On a branch, change the tag and digest in both places and run the `system` workflow. Its `restore` job loads a dump into an empty volume of the new version.
4. `make down`, then `make up-full` with the new image. MySQL upgrades the volume when it starts. Run `make smoke`.
5. To go back, do not start the old image on the upgraded volume: delete the volume and restore the backup of step 2 with the old image.
