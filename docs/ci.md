# CI for every service repo

Every `bp-<service>` repo calls one reusable workflow, `.github/workflows/service-ci.yml` in this repo. A PR fails when any job fails.

```yaml
jobs:
  service-ci:
    uses: mizuthethird-arch/bp-platform/.github/workflows/service-ci.yml@dev
    secrets: inherit
```

No secret is needed: the shared repos are public, so the jobs read `bp-platform` and the `bp-shared` releases with the token GitHub gives every run. Keep new service repos public.

## What the gate checks

| Job | Fails on |
| --- | --- |
| `check` | `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm audit --audit-level moderate` (a moderate advisory), `pnpm test:ci` (Testcontainers, coverage under 98%), the suite gate (a skipped or todo test, or a test file that did not run) |
| `contract` | Pull requests only. oasdiff of the service contract in the `@barpraza/contracts` version of the base branch against the head: a breaking change without a major bump in `info.version` |
| `image` | `docker buildx build` of the `runtime` target (no push in Part 1), Trivy with a high or critical finding, a `.env` file in the image, or a root user |

The coverage table goes to the job summary and the `coverage` folder is kept 14 days as the artifact `coverage-report`.

## Where the @barpraza packages come from

GitHub runners cannot reach the Verdaccio on your PC. Each job starts its own empty Verdaccio as a job service and `scripts/ci/seed-verdaccio.sh` fills it: for every `@barpraza/*` version in the service lockfile, it downloads the tarball attached to the `bp-shared` release of that tag (for example `@barpraza/testing@0.5.0`) and publishes it unchanged to the job's Verdaccio. A rebuild is not byte-identical, so it would fail the lockfile integrity check. The `verdaccio` host of `.npmrc` points at `127.0.0.1` in the job, so the repo `.npmrc` stays the same. A package version needs its release in `bp-shared` with the published tarball attached (`pnpm release` in bp-shared does it).

## Nightly e2e

`.github/workflows/nightly.yml` starts `e2e.yml` and `system.yml` on `dev` every night at 02:30 UTC. GitHub reads schedules only from `main`, so the same file is there too.

`.github/workflows/e2e.yml` also runs by hand and on pull requests that have the label `e2e`:

| Job | What it runs |
| --- | --- |
| `e2e` | `make up-full` and `make e2e-full`: every spec, with the routes of the gateway they used in `e2e/artifacts/routes.md`. At night the suite runs 3 times, each on its own empty machine, because a second pass on the same stack meets the limits of the product (sign-ups per address, one review mail per customer). One failure of the three fails the run. No spec is retried |
| `core` | `make up` and `make e2e`: the specs that need only the core profile. Not on pull requests |

A spec that needs a service of the full profile is in the list `FULL` of `e2e/playwright.config.ts`. Traces of failed specs and all artifacts are kept 14 days.

## Unit tests of this repo

`.github/workflows/unit.yml` runs on every pull request, on every push to `dev` and by hand, on Linux and Windows: the type check and the unit tests of this repo and its simulators, with a coverage of 98% or more. It starts no containers.

On a Windows PC run `pnpm test` from Git Bash. PowerShell finds no `sh`, and its `bash` can be the one of WSL.

## The whole system on an empty machine

`.github/workflows/system.yml` runs every night, by hand and on pull requests with the label `system`:

| Job | What it proves |
| --- | --- |
| `smoke` | `make up-full`, `make seed`, `make smoke` and `make memory` on a machine with nothing on it. Then a customer asks for the export and the erasure, and no database keeps the name or the email |
| `restore` | `make backup`, then the volumes of MySQL, RabbitMQ, Valkey and ClickHouse are deleted, then `make restore`, `make up-full`, `make reports-rebuild` and `make smoke` |
| `alerts` | A stopped service and a message in a DLQ fire their alert within 2 minutes, and an order is found by its trace |
| `chaos` | No order event is lost while ordering is killed, RabbitMQ stops for 2 minutes and MySQL stops for a minute ([docs/playbooks/chaos.md](playbooks/chaos.md)) |
| `load` | `make load` and `make load x=3`: the traffic of a Saturday night and three times that ([docs/acceptance/load-local.md](acceptance/load-local.md)) |
| `scan` | `make scan`: known holes in the packages and the images ([docs/security/asvs-l1.md](security/asvs-l1.md)) |
| `zap` | `make zap`: the panel, the public site and the API seen from outside |
| `contracts` | `make contracts`: the contract suite of every mocked provider |

`smoke` and `contracts` keep their reports 14 days as artifacts. `.github/actions/prepare` clones the repos, writes the secrets and fills Verdaccio for all of them.

## Run the GitHub workflows locally

`make ci-local` runs the real workflow files of a repo in Docker with [act](https://nektosact.com), before you push. It runs every workflow that starts on `pull_request` (`ci.yml`, `gitleaks.yml`, and `e2e.yml` in this repo), on the `ubuntu-24.04` based image `catthehacker/ubuntu:act-24.04`. The reusable `service-ci.yml` comes from your local `bp-platform` checkout, so a change to it is tested too. Nothing is a smaller copy of CI, so a green local run and a green GitHub run check the same steps.

Needs: Docker running, `act` installed (`winget install nektos.act`), and `gh` signed in (or `GITHUB_TOKEN` set). On Windows run it from WSL2 with Docker Desktop, so the checkout path is the same for Docker and for the job.

```bash
make ci-local REPO=../bp-ops              # every pull_request workflow of bp-ops
make ci-local REPO=.                      # the workflows of bp-platform, including e2e
```

Each job runs one at a time and every job container is capped at 8 GB. The `contract` job compares against `dev` on GitHub. Set `BP_ACT_IMAGE` to use another runner image.

## Run the same steps by hand

```bash
sh scripts/docker-test.sh "pnpm test:ci"   # in a service repo
bash scripts/platform.sh up && bash scripts/platform.sh e2e   # in bp-platform
```
