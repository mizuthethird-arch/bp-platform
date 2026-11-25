# Audit log

Every service records who changed what in its own outbox. `bp-ops` reads those messages and keeps them in one table, `ops.audit_log`, so the owner can read the whole history in one place.

## Write an entry from a service

`@barpraza/service-kit` has `createAudit(outbox)`. Build it once next to the outbox and call it inside the transaction that holds the change:

```ts
const audit = createAudit(createOutbox({ producer: 'venue', venueId }));

await withTransaction(pool, async (tx) => {
  await pauseVenue(tx, venueId);
  await audit(tx, { action: 'venue.pause', actor_kind: 'staff', actor_id: staffId, entity: 'venue', entity_id: venueId, data: { duration: '15m' } });
});
```

- The entry is an `audit.entry` message in the service's `outbox` table, saved or rolled back together with the change. If the audit write fails, the change rolls back.
- `action` is required. Actor, entity, `ip_hash` and `request_id` are optional and stored as `null` when missing. `data` holds string values only.
- Before the entry is saved, `redact` replaces the value of every key that has `password`, `pin`, `token`, `code`, `cookie` or `authorization` in its name (also `refreshToken` or `pin_code`) with `[REDACTED]`. Never put a secret in `data` on purpose; the list is the last safety net.

## What bp-ops stores

The queue `ops.events` is bound to `audit.#`, `staff.signed_in` and `device.revoked`. Each message becomes one row of `ops.audit_log`:

| Message | Row |
| ------- | --- |
| `audit.entry` | The fields of the entry. `service` is the producer of the message. |
| `staff.signed_in` | Actor `staff` / `staff_id`, action `staff.signed_in`, entity `device` / `device_id`, data `method` and `surface`. |
| `device.revoked` | Actor `staff` / `revoked_by`, action `device.revoked`, entity `device` / `device_id`. |

The row id is the message id and `created_at` is `occurred_at`, so a message that arrives twice leaves one row.

## Read the log

`GET /api/v1/audit-log` needs the permission `audit.view` (the owner has it; floor and kitchen get 403). It answers the newest entries of the caller's venue, 50 by default and at most 100 (`limit`). Filters: `actor`, `entity`, `action`, `from` (included) and `to` (excluded). Pass `next_cursor` as `cursor` for the next page; it is `null` on the last page. The `ip_hash` is never returned. The contract is `getAuditLog` in `openapi/ops.yaml` of `@barpraza/contracts`.

Until identity serves the keys (T041), bp-ops cannot verify a token and the route answers 401. `JWKS_URL` and `JWT_ISSUER` in `env/ops.env` name where it will read them.

## Check it in Docker

`make e2e` publishes an `audit.entry` to `bp.events` through the RabbitMQ API and waits for the row in the `ops` database (`e2e/audit-log.spec.ts`).
