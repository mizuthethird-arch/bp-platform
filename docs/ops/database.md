# Database

One MySQL 8.4 LTS server holds one database per service that stores data, 20 in total: 19 services and `legacy`. The gateway and realtime store nothing.

## Backup

`make backup` writes `backups/<UTC time>/`:

- `<database>.sql.gz`: `mysqldump --single-transaction --routines --triggers --events`, so the services keep working while it runs.
- `sizes.txt`: the size of each dump before it is compressed.
- `binlogs/`: the closed binary logs. MySQL keeps them for 7 days.

It fails and keeps nothing when a dump is cut, has no table, or is under half the size of the last one. If a database really shrank that much, move the last backup out of `backups/` and run it again. The last 7 backups are kept. Git ignores the folder.

It does not save the photos and invoices in SeaweedFS, nor `secrets/`. Copy both apart. Without `secrets/` the services cannot read the encrypted values nor sign in to MySQL.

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
