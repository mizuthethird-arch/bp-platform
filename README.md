# bp-platform

Bar Praza platform.

Scope: read [docs/scope.md](docs/scope.md) before any task. Part 1 runs only in Docker with mocks.

Decisions: read the ADRs in [docs/adr](docs/adr) before any task.

- [ADR-001 One repo, image and database per service](docs/adr/001-one-repo-one-database-per-service.md)
- [ADR-002 Events over RabbitMQ with outbox and inbox](docs/adr/002-events-over-rabbitmq.md)
- [ADR-003 Edge, sessions and defense in depth](docs/adr/003-edge-and-sessions.md)
- [ADR-004 Data rules](docs/adr/004-data-rules.md)
- [ADR-005 Providers behind ports](docs/adr/005-providers-behind-ports.md)
- [ADR-006 Valkey for shared short-lived state](docs/adr/006-valkey.md)

Conversion plan: [docs/conversion-plan.md](docs/conversion-plan.md) lists every service with its repo, database, tables, events and extraction order.

Observability: [docs/observability.md](docs/observability.md) (Grafana on http://127.0.0.1:3001, traces, logs, dashboards).

Migrations: [docs/migrations.md](docs/migrations.md) (up and down scripts, expand, migrate data, contract, the `<svc>-migrate` jobs).

Nightly jobs: [docs/jobs.md](docs/jobs.md) (the `scheduler` container and the close-business-day job of bp-ops).

Secrets in dev: [docs/secrets.md](docs/secrets.md) (`bash scripts/secrets.sh` or `make secrets`).

## Run the platform (T020)

Everything runs in Docker. You need Docker Desktop (or Docker Engine with Compose v2), Git, Node 22 and pnpm only for `make test-platform`.

```bash
make secrets   # once: generates secrets/, env/*.env and mysql/init/01-databases.sql
make up        # infra + every core service whose repo is checked out
make trust-ca  # once: trust Caddy's local CA so https://bp.localhost and __Host- cookies work
```

`make` is not installed on every machine (Windows has none by default). Every target is a thin call to `scripts/platform.sh`, so this works without make:

```bash
bash scripts/platform.sh up
bash scripts/platform.sh logs ops
```

| Target | What it does |
| --- | --- |
| `make up` | Adds new settings to `env/*.env`, rebuilds the images and starts the infra and the core services whose `../bp-<svc>` folder exists, and waits until they are healthy. A missing repo is skipped with a message, never an error |
| `make up-full` | Same, plus the full services |
| `make down` | Stops everything and keeps the data |
| `make reset` | Stops everything and deletes every volume (MySQL, RabbitMQ, ClickHouse, SeaweedFS, Verdaccio packages). Run `make secrets` and republish the `@barpraza` packages afterwards |
| `make ps` | Lists the containers |
| `make logs s=<svc>` | Follows the logs of one container |
| `make migrate s=<svc>` | Runs `pnpm migrate up` in that service as its `<svc>_migrator` database user |
| `make secrets` | Generates the dev secrets (T025) |
| `make trust-ca` | Copies Caddy's root CA out of the container and installs it in the OS trust store |
| `make test-platform` | Runs `tests/platform.test.ts` against the running stack: every infra container healthy and each service user denied on every other service's database. `tests/catalog-outage.test.ts` stops RabbitMQ for 30 s and checks that availability changes arrive once. `contracts/pacts` holds what each consumer reads from the catalog, verified by the bp-catalog tests |
| `make seed`, `make e2e` | Load the sample data, and run the browser tests that need only the core profile |
| `make seed-demo` | Loads the demo menu, its pictures and a week of orders ([docs/acceptance/demo-script.md](docs/acceptance/demo-script.md)) |
| `make allergen-sheet` | Writes the allergen sheet of the menu as `e2e/artifacts/allergens.pdf` ([seed/real-menu/README.md](seed/real-menu/README.md)) |
| `make e2e-full r=3` | Runs every browser test on the full profile, 3 times each, and lists the routes they used |
| `make smoke` | After `make up-full` and `make seed`: `/readyz` of the 21 services and one route of each through the gateway |
| `make memory` | Writes the memory of every container to `e2e/artifacts/memory.md` |
| `make backup` | Dumps every database and its binary logs into `backups/` ([docs/ops/database.md](docs/ops/database.md)) |
| `make restore b=<folder>` | Loads a backup, the last one by default, into an empty MySQL volume ([docs/playbooks/restore.md](docs/playbooks/restore.md)) |
| `make contracts` | Runs the contract suite of every provider with `CONTRACT_TARGET=mock` and writes `e2e/artifacts/contracts.md` |
| `make handover` | Writes [docs/handover.md](docs/handover.md) again from the env examples, the secrets and the providers |

### Containers and profiles

| Group | Containers | Starts with |
| --- | --- | --- |
| Infra (no profile) | caddy, mysql 8.4, rabbitmq 4, valkey 8, clickhouse, seaweedfs, lgtm, verdaccio | `up` and `up-full` |
| `core` | gateway, identity, venue, realtime, catalog, ordering, payments, reports, notify, customers, content, ops | `up` and `up-full` |
| `full` | inventory, fiscal, growth, booking, staffing, hardware, channels, intel, procurement | `up-full` |

Every published port is bound to `127.0.0.1`. RabbitMQ UI: http://127.0.0.1:15672 (user `guest`, password `guest`, dev only). Grafana: http://127.0.0.1:3001 (dashboards Services, RabbitMQ and MySQL). Caddy serves `https://bp.localhost` and `https://pedir.bp.localhost`; `/api/v1/*` on `bp.localhost` goes to the legacy monolith and `/` to the panel (T027), until the gateway takes over (T040); `pedir.bp.localhost` serves the public app and its `/api/v1/*`; start it with `docker compose --profile core up -d public-pwa` (built from `../bp-public-pwa`).

The monolith runs as `legacy` (its own database `legacy`, started after the one-off `legacy-migrate` job) and the panel as `panel`. They build from `../dasboard-backend-bar-praza-project` and `../dashboard-frontend-bar-praza-project`; set `LEGACY_BACKEND_DIR` or `PANEL_DIR` in `.env` if your folders are named differently. The panel runs the Vite dev server with HMR by default; `PANEL_MODE=static` builds it and serves `dist/` from Caddy with the Content-Security-Policy on (`PANEL_MODE=static make up`, then `PANEL_MODE=static make e2e`). HSTS, nosniff, Referrer-Policy and Permissions-Policy are sent in both modes. `make seed` loads the monolith's reference data and one staff account per role. The `legacy` database exists only on a fresh MySQL volume, so run `make reset` once after pulling T027.

Each service builds from its own repo (`../bp-<svc>`, Dockerfile target `dev`) and bind-mounts `../bp-<svc>/src` for hot reload. Each service has its own MySQL database, a user and a `<svc>_migrator` user, both with `ALL` on that database only. `mysql/init/01-databases.sql` is generated by `make secrets` (it holds the passwords, so git ignores it) and MySQL runs it only on an empty data volume: after you rotate a password, run `make reset`.

## Checkout layout

All repos side by side in one folder, because compose reaches the services as `../bp-<svc>`:

```text
bar-praza/
  bp-platform/              this repo
  bp-shared/
  bp-service-template/
  bp-gateway/ bp-identity/ bp-venue/ ... bp-procurement/   one per service, as they are created
  bp-public-pwa/
  dashboard-frontend-bar-praza-project/
  dashboard-backend-bar-praza-project/    the monolith, until it is archived
```

## RAM

Measured with the infra running (idle): about 1.5 GB (MySQL 0.5, ClickHouse 0.4, Grafana LGTM 0.3, RabbitMQ 0.2, the rest under 0.1). Estimate for the services: about 0.3 GB per Node service in dev mode. The full stack was estimated at 12 to 16 GB. Measured after `make up-full`, `make seed` and `make smoke` it uses 5.9 GB in 39 containers: about 0.15 GB per service ([docs/acceptance/T264.md](docs/acceptance/T264.md)). Give Docker Desktop 8 GB (Settings, Resources, or `memory=` in `.wslconfig`).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `make: command not found` | make is not installed. Use `bash scripts/platform.sh <target>` |
| `up` prints `skipping <svc>: ../bp-<svc> does not exist yet` | The repo is not checked out next to bp-platform. Clone it, or ignore it: the rest still starts |
| `secret file not found: secrets/...` | Run `make secrets` |
| MySQL users or passwords are wrong after `make secrets` | The init script runs only on an empty volume. Run `make reset`, then `make up` |
| `port is already allocated` on 80, 443, 3001, 3306, 5672 or 6379 | Another program uses the port. Stop it (a local MySQL or a web server is the usual one) |
| Browser says the certificate is not trusted | Run `make trust-ca` and restart the browser. Firefox needs `caddy/root.crt` imported by hand |
| `__Host-` cookie is not stored | The page must be `https://bp.localhost`, not `http://` or `localhost:<port>` |
| A service build fails to install `@barpraza/*` | Verdaccio is empty (after `make reset`) or not healthy. Check `make ps` and republish the packages |
| `up` times out waiting for lgtm or mysql | First start pulls images and initialises databases. Run `make up` again; check `make logs s=mysql` |
| Containers are killed or very slow | Docker has too little RAM. See the RAM section |

## Seed and e2e (T026)

`make seed` loads the monolith reference data and then rebuilds and runs `pnpm seed` in each service whose `bp-<service>` repo exists, in dependency order, so a new seed script is picked up without a manual build. Every seed is idempotent and refuses `NODE_ENV=production`. `seed/fixtures.json` holds the Bar Praza venue, the roles owner, floor and kitchen and the test users owner@, sala@ and cocina@barpraza.test, with fixed ids, for the services that load it. The monolith still seeds its own accounts (encargado@, sala@, cocina@example.com), and the smoke spec signs in with those.

`make e2e` runs the Playwright suite in `e2e/` headless inside a container (`mcr.microsoft.com/playwright`, pinned in `e2e/Dockerfile`) that trusts the Caddy CA. The stack must be up. On failure, traces are kept in `e2e/artifacts/traces` and the logs of every service in `e2e/artifacts/service-logs.log`. `e2e/helpers` reads Mailpit, WireMock, push-sink and printer-sim, publishes to RabbitMQ and reads the `ops` database. Without `make`: `bash scripts/platform.sh e2e`.

The smoke spec requests and verifies the 6-digit code through fetch calls from the page, because the panel reads the CSRF cookie as `bp_csrf` and the monolith sets `__Host-bp_csrf` (T027), so the panel's own code form gets a 403.
