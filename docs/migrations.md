# Database migrations

Every service owns its numbered SQL migrations in `migrations/` and a down script for each in `migrations/down/<name>.down.sql`. Never edit a migration that has run: add a new one.

## Rules

- Files are named `0001_what_it_does.sql` and applied in name order, once each. The runner records a checksum and refuses to run when an applied file changed.
- Every `up` has a matching `down` that removes only what the `up` created, in reverse order.
- A migration touches only its own service database.

## Change a table without downtime: three migrations

Deploys roll out one service at a time, so the old and the new code run side by side for a while. A breaking change is therefore split in three steps, each its own migration with its own down script, shipped in order and in separate releases.

### Expand

Add the new column or table next to the old one, nullable or with a default. The old code keeps working. Down: drop what was added.

### Migrate the data

Copy or rebuild the data into the new shape, in batches when the table is large. Release the code that writes both shapes and reads the new one. Down: put the data back if the old shape is still there, or document that the step cannot lose data because the old column is still filled.

### Contract

Once no running code uses the old column or table, drop it. Down: recreate it empty (the data is restored from the backup or from the new column, never guessed).

## Run a migration

```bash
make migrate s=<service>          # pnpm migrate up as <service>_migrator
pnpm migrate status               # inside a service repo
pnpm migrate down 1               # revert the newest migration
```

`make up` starts a `<service>-migrate` job before each service that has a database, and the service waits for it to finish. The job runs `pnpm migrate up` as the `<service>_migrator` database user, which is the only user that may change the schema.

## Check in CI

- `bp-migrate check` fails when a migration has no down script, or a down script has no migration.
- `migrationRoundTrip("migrations")` from `@barpraza/testing` runs up, dumps `SHOW CREATE TABLE`, goes down to nothing, runs up again and compares the dumps. Every service has this test.

## Deploy

In Part 2 (P19) the same `bp-migrate up` runs as a one-off task before the new service version starts, with the same migrator user. A service never changes its own schema at startup.
