# When a service, RabbitMQ or MySQL stops

`tests/chaos.test.ts` breaks the local stack while an order comes in every 2 seconds, and fails if an event is lost, an order is taken twice, a status differs in reports or a message ends in a DLQ. The `chaos` job of the `system` workflow runs it. By hand, on a stack without data you want to keep:

```bash
make up-full && make seed
pnpm exec vitest run --config vitest.platform.config.ts chaos
```

## Measured on 2026-12-24

| Drill | Result |
| --- | --- |
| ordering killed for 10 s | Next order 5 s after it started |
| RabbitMQ stopped for 2 minutes | 62 orders taken, 226 events waited, all left 5 s after it started |
| MySQL stopped for 1 minute | Next order 5 s after it started |
| Whole run | 68 orders, 37 calls repeated by the client, 0 events lost, 0 orders twice, DLQs empty |

## What a customer sees

- **A service is down:** the call fails and the app sends it again with the same `Idempotency-Key`, so the order is placed once.
- **RabbitMQ is down:** an order is taken, but the stock does not answer. After 10 seconds ordering cancels it with the reason `saga_failed`, and 57 of the 68 orders of the drill ended like that. Nothing is lost, but the customer has to order again. If RabbitMQ does not start at once, pause the orders in the panel and take them on paper.
- **MySQL is down:** nothing works until it is back. The services connect again by themselves. The messages wait in RabbitMQ: the policy `keep-messages` of `rabbitmq/definitions.json` stops it from dropping a message after 20 deliveries.

## What to do

1. `docker compose ps` shows what is not healthy.
2. `docker compose --profile core --profile full start <service>` starts it. `docker compose logs --tail 100 <service>` says why it stopped.
3. **Health** in Grafana shows the events that wait. They must go down to 0 within a minute.
4. A message in a DLQ does not leave by itself. Look at it in RabbitMQ (`http://localhost:15672`), fix the cause and move it back to its queue.

The drill uses its own client instead of k6, because it has to follow every order into the database of each service.
