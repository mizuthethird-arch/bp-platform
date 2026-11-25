# ADR-006: Valkey for shared short-lived state

Status: approved on 2026-11-24 by Eliuth Bompart (engineer).
Task: T037

## Context

Several pieces of state must be shared by every instance of a service and by the gateway, but are short-lived and can be lost on a restart: rate-limit counters, cached permissions, revoked sessions and locks. MySQL is the source of truth for business data and is too slow and too busy for a counter on every auth request. Redis 8 is licensed RSALv2, SSPLv1 or AGPLv3, which the client does not want in a product it may sell.

## Decision

- Use Valkey 8 (BSD licence, a fork of Redis 7.2 with the same protocol) as the one key-value store of the platform. It runs as the `valkey` container in `bp-platform`; services reach it at `redis://valkey:6379` through `VALKEY_URL` and the `ioredis` client.
- Valkey holds only data that may be lost. A restart can reset a counter or empty a cache, never lose an order, a payment or an audit entry.
- Uses:
  - rate limits: `rateLimit()` of service-kit with `createValkeyStore()`, keys `rl:<rule>:<sha256 of the IP or email>` (T037). No raw IP or email is stored.
  - permission cache: `perm:<venue>:<role>`, refreshed by `permissions.changed` (T015).
  - session denylist: revoked session ids until their access token expires (identity and gateway, P04).
  - job locks: short locks for jobs that must not run twice at once. The close-business-day job uses a MySQL unique key instead, because it must survive a restart (T036).
- A service without `VALKEY_URL` keeps its limits in memory. That is only valid with one instance.

## Consequences

- Every instance and the gateway see the same limits, so adding instances does not multiply the allowed attempts.
- Valkey is one more container in the core profile; when it is down, routes behind a limiter answer 500 instead of skipping the limit.
- Part 2 needs a managed Valkey (or a Valkey container) with no public address.

## Trigger to revisit

- Valkey changes its licence or stops being maintained.
- A use needs durability: move it to MySQL.
