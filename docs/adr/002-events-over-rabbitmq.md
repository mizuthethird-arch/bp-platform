# ADR-002: Events over RabbitMQ with outbox and inbox

Status: approved on 2026-11-22 by Eliuth Bompart (engineer).
Task: T004.02

## Context

Services have separate databases (ADR-001), so a state change in one service must reach the others without a shared transaction. Writing to the database and then publishing to a broker in two steps can lose the event if the service stops between them. A consumer can also receive the same message twice.

## Decision

Producers:

- A state change and its event are written in the same database transaction: the event goes into the service's `outbox` table.
- A relay inside the service reads the outbox and publishes to RabbitMQ with publisher confirms. It marks a row as sent only after the broker confirms.

Broker (RabbitMQ 4):

- One topic exchange named `bp.events`. The routing key is the event name, for example `order.created`.
- Each consumer service has its own quorum queue bound to the events it needs. Two services never share a queue.
- Each queue has a retry queue with backoff (a message that fails goes to the retry queue and comes back after a delay) and a dead-letter queue (DLQ) after the last attempt. The DLQ is visible to ops.

Consumers:

- Before running the handler, the consumer inserts the event id into its own `inbox` table. If the id is already there, it skips the message. This makes every handler safe to run twice.
- The handler and the inbox insert share one transaction.

Event shape: event name, event id (UUID), venue id, occurred-at time, and the payload described in `@barpraza/contracts` (AsyncAPI). The payload carries ids and the few fields consumers need, not whole rows.

Synchronous calls between services are rare. When one is needed (for example ordering asking inventory to reserve stock inside the order saga):

- The caller uses a typed client from `@barpraza/contracts`.
- The caller gets a short-lived service token from identity (OAuth client credentials) and sends it as a bearer token.
- The callee verifies the token and the permission or scope on it.

The order is an orchestrated saga in `ordering`: it sends commands as events (`inventory.reserve_stock`) and waits for the answer events (`stock.reserved`).

## Consequences

- Delivery is at least once, so consumers must be idempotent. The inbox gives that.
- Events can arrive a few seconds late. Screens that need the latest state read from the owning service.
- Every producer carries an outbox relay and every consumer an inbox table. This code lives once in `@barpraza/service-kit` (task T021).
- Changing an event payload is a contract change: add fields only, and update AsyncAPI in the same pull request. Providers land first, then consumers.
- A stuck DLQ is an operational alert, not a silent loss.

## Trigger to revisit

- Sustained broker traffic above what one RabbitMQ node handles in the Part 2 sizing, or a need for event replay from history: consider a log-based broker.
- More than two synchronous calls on the order path: consider moving that logic into the saga or merging the two services.
