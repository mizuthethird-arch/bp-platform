# Nightly jobs

The `scheduler` container (core profile) runs [supercronic](https://github.com/aptible/supercronic) v0.2.50, pinned by checksum, with `TZ=Europe/Madrid`. Its table is `scheduler/crontab`.

| Time (Madrid) | Job                  | What it does                                                                                                                   |
| ------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 03:00 daily   | `cleanup-unconfirmed-photos` | `scripts/run-cleanup-unconfirmed-photos.ts` calls `POST /internal/jobs/cleanup-unconfirmed-photos` on catalog, which deletes photos uploaded but never confirmed. |
| 04:00 daily   | `weather-sync` | `scripts/run-job.ts intel weather-sync` stores the weather and the matches of the next days. |
| 04:15 daily   | `forecast` | `scripts/run-job.ts intel forecast` makes the prep list of tomorrow and drafts an agenda event for each match of a followed team. |
| 05:00 daily   | `cost-refresh` | `scripts/run-job.ts procurement cost-refresh` works out the cost of every dish again. |
| 06:00 daily   | `close-business-day` | `scripts/run-close-business-day.ts` gets a `jobs.run` service token from identity and calls `POST /internal/jobs/close-business-day` on ops. |

After each job of another service, the scheduler tells ops how it went (`POST /internal/job-runs`), and the panel shows the last run of every job in "Funciones y tareas". When that report fails, the scheduler only logs it. The times are also in `src/application/schedule.ts` of bp-ops: change both. `e2e/scheduled-tasks.spec.ts` compares them.

Ops closes the calendar day before today in Madrid, so the run at 06:00 on 29 March or 25 October (DST changes) still closes 28 March or 24 October. It records the run in `ops.jobs` with the key (name, run_key) and writes `business_day.closed` to its outbox in the same transaction, so a second call for the same day changes nothing. Ordering, reports, payments and fiscal consume that event once they exist.

`/internal/*` is not routed by Caddy or the gateway; only containers on the compose network reach it, with a service token. A request with a cookie gets 403.

The scheduler's client secret is the Docker secret `service_client_secret_scheduler`, created by `bash scripts/secrets.sh`. Until identity serves `/internal/oauth/token` (T041) the token request fails and the scheduler logs the failure.

Run the job by hand:

```bash
docker compose exec scheduler node /app/scripts/run-close-business-day.ts
```

Run one of the forecast or cost jobs (needs intel or procurement running; without them the scheduler logs the failure):

```bash
docker compose exec scheduler node /app/scripts/run-job.ts intel weather-sync
docker compose exec scheduler node /app/scripts/run-job.ts intel forecast
docker compose exec scheduler node /app/scripts/run-job.ts procurement cost-refresh
```

Check the chain of the invoices (needs fiscal running):

```bash
docker compose exec scheduler node /app/scripts/run-verify-chain.ts
```
