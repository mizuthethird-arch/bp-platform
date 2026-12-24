# Messaging: RabbitMQ topology, outbox, inbox and DLQ

Every service publishes events to RabbitMQ and consumes the ones it needs. The code lives in `@barpraza/service-kit` (`src/messaging`); the broker setup lives in `rabbitmq/definitions.json`, which RabbitMQ loads at startup.

## Topology

- Vhost `bp`.
- Exchange `bp.events`: topic, durable. The routing key is the event name (`venue.status`). The message is the AsyncAPI envelope `{ id, type, occurred_at, producer, venue_id, data }`, and the AMQP `message_id` is the envelope `id`.
- Exchanges `bp.retry` and `bp.dlq`: direct, durable. Only the consumers use them.
- Each consumer owns a queue named `<service>.events`. It is a quorum queue bound to `bp.events` with the routing keys the service asked for (for example `order.*`).
- Next to it, the service-kit creates:
  - `<service>.events.retry.1s`, `.10s`, `.60s` and `.5m`: classic queues with a message TTL. When the TTL ends, RabbitMQ sends the message back to `<service>.events` through `bp.retry`.
  - `<service>.events.dlq`: where a message lands after the last failure.
- Users: one per service (`venue`, `ordering`, ...) plus `guest` as the dev administrator. A service user can configure, write and read only its own queues (`<service>.events`, `.retry.*`, `.dlq`) and use the three exchanges. In dev each service's password is its own name. In Part 2 the real passwords come from Secrets Manager.
- `RABBITMQ_URL` is `amqp://<service>:<service>@rabbitmq:5672/bp`.

Regenerate the file after changing the service list: `node scripts/run-gen-rabbit-definitions.ts`.

## How an event travels

1. A state change calls `outbox.enqueue(tx, 'venue.status', data)` inside `withTransaction`. The envelope is checked with the zod schema from `@barpraza/contracts` and saved in the `outbox` table in the same transaction.
2. The relay polls the outbox every 250 ms (`SELECT ... FOR UPDATE SKIP LOCKED`), publishes with publisher confirms and sets `published_at` only after the broker confirmed. A crash or a broker restart repeats a row; it never loses it. Published rows are deleted after 7 days.
3. `consume({ queue, bindings, handler })` saves the message id in the `inbox` table in the same transaction as the handler. A message id that is already there is acked without running the handler.
4. If the handler throws, the transaction rolls back and the message goes to the next retry queue (1 s, 10 s, 60 s, 5 min). The headers `x-attempt` and `x-error` record the try and the error. After the 5th failed try the message goes to `<queue>.dlq`.

Delivery is at least once. The inbox makes each handler run once per message id.

## Replay a message from the DLQ (management UI)

Open http://127.0.0.1:15672 and sign in as `guest` / `guest`. Choose the vhost `bp` in the top right.

1. **Queues and Streams**, open `<service>.events.dlq` (for example `ordering.events.dlq`).
2. Open **Get messages**, set **Ack mode** to `Automatic ack` and **Messages** to `1`, then press **Get Message(s)**. This removes the message from the DLQ. Copy the **Payload** and note the `message_id` property and the `x-error` header, which tells you why it failed.
3. Fix the cause first (a bug, missing data). Replaying a message that still fails sends it through the retries again.
4. **Exchanges**, open `bp.retry`, then **Publish message**:
   - Routing key: the queue name, `ordering.events`.
   - Properties: `message_id` = the copied id, `delivery_mode` = `2`, `content_type` = `application/json`.
   - Payload: the copied payload.
   - Do not copy the `x-attempt` header; leaving it out gives the message a fresh 5 tries.
5. Check the service log and the `inbox` table: the id appears once the handler succeeds.

The message id must stay the same. The inbox only holds ids of messages that succeeded, so a replayed failure runs normally, while a message that already succeeded is skipped as a duplicate.

### Why the demo had 87 messages in its DLQs

54 `order.created` in `customers.events.dlq`, 31 in `reports.events.dlq` and 2 `order.items_sent` in `realtime.events.dlq`, from 2026-12-22 and 2026-12-23. Ordering had new fields in its events (`promotion_id`, `discount_cents`, `tracking_token_hash`) and those services still used older `@barpraza/contracts`, which refuse unknown fields. After their update all 87 were replayed on 2026-12-24 and none failed again.

To avoid it, update the services that read an event before the one that sends it.

## Tests

The service-kit tests start a real RabbitMQ and MySQL with Testcontainers, including a broker restart in the middle of a batch. Run them with `scripts/docker-test.sh` in `bp-shared`.
