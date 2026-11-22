# ADR-001: One repo, one image, one database per service

Status: approved on 2026-11-22 by Eliuth Bompart (engineer).
Task: T004.01

## Context

Bar Praza is split into 21 services (gateway, identity, venue, realtime, catalog, ordering, reports, payments, inventory, customers, content, notify, ops, fiscal, growth, booking, staffing, hardware, channels, intel, procurement). The old backend is one repo with one database whose tables carry a prefix (`identity_users`, `venue_settings`, `ordering_orders`). If services share a database, a change in one service can break another and none can be deployed alone.

## Decision

Each service owns exactly these things, and nobody else touches them:

| Thing | Rule |
| --- | --- |
| Repo | `bp-<service>`, started from `bp-service-template` |
| Docker image | One per service, runs as non-root, answers `/healthz` and `/readyz` |
| MySQL | One database and one database user per service. The user has grants on its own database only |
| Outbox and inbox | Each service has its own `outbox` and `inbox` tables in its own database |
| OpenAPI | One OpenAPI file per service, kept in `@barpraza/contracts` |

Rules for data that belongs to another service:

- Store only the other row's id (`CHAR(36)`). There is no foreign key and no join across databases.
- Write the reference in the column list as `ref <schema>.<table>`, for example `venue_id char(36) ref venue.venues`. A real foreign key is written `fk <table>` and only points inside the same database.
- To read another service's data, use an event or a typed client from `@barpraza/contracts`. Never open a connection to another database.
- Shared code lives only in `bp-shared` (`@barpraza/service-kit`, `@barpraza/contracts`, `@barpraza/testing`) and is installed as a pinned npm version.

## Consequences

- Each service can be built, tested, deployed and rolled back on its own.
- A report that needs data from two services is built from events (reports keeps its own copy) or from two API calls, not from a SQL join.
- Deleting a venue or a customer does not cascade. Each service cleans its own rows when it receives the event.
- There are 21 repos, 21 images and 21 databases to keep up to date. The shared CI template and Renovate (tasks T030 and T031) carry that cost.
- A data check across services is an e2e test in `bp-platform`, not a database constraint.

## Trigger to revisit

- Two services always change together in the same pull request for three features in a row: consider merging them.
- A service is so small that its database costs more to run than its data is worth: consider merging it into its closest neighbour.
