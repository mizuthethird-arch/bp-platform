---
name: extract-service
description: Move a piece of the monolith into its own bp-<service> repo and route its paths to it. Use for every service extraction task.
---

# Extract a service

1. Keep history: clone the monolith and run `git filter-repo --path ...` inside a `python:alpine` container. Push the result to the new repo as `dev`, then add `bp-service-template` on a feature branch and move the files with `git mv`.
2. Serve the paths under `/api/v1`: `checkPermissionMatrix` calls them there, so the upstream in `gateway/routes.yaml` uses `prefix: /api/v1`.
3. Guards read `venue_id`, `role` and `permissions` from the staff token identity signs. The cookie is `__Host-bp_s_at`, not the service-kit default `bp_staff`.
4. Platform: health check and `depends_on` in `compose.yaml`, `env/<service>.env.example`, the clone and Verdaccio loop of `e2e.yml`, an e2e spec. An existing `env/<service>.env` is not rewritten: delete it and run `make secrets`.
5. Keep the new repo public like the other service repos: the e2e workflow clones them without a token.

6. A new core service the gateway depends on must also be cloned and seeded by the `e2e-platform` job of the panel (`.github/workflows/ci.yml` in the frontend repo), or that job cannot start the platform.

## Slow tests on Windows

Tests that read the code through a bind mount take many times longer. Mount the repo read-only, copy it inside the container (without `node_modules`), install there and run the tests.
