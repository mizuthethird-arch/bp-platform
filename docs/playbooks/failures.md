# When a part fails

What to do for each failure that a night at the bar can bring. `e2e/playbooks.spec.ts` rehearses all of them on the running stack and writes the times to `e2e/artifacts/playbooks.md`. For a service, RabbitMQ or MySQL that stops with orders coming in, see [chaos.md](chaos.md). To get the data back, see [restore.md](restore.md). The page for the staff is [sin-sistema.md](sin-sistema.md).

Measured on 2026-12-24, from the repair until the system works again:

| Failure | Works again after |
| --- | --- |
| Console offline | At once, and the taps kept without Wi-Fi are sent in 1 s |
| Printer off | 11 s |
| Payments provider down | 11 s |
| Mail down | 15 s |
| Service that keeps stopping | 4 s |

Grafana shows **Service down** about a minute after a service stops, and **Message in a DLQ** when a message could not be processed.

## The console is offline

**You see:** "Sin conexión desde las …" on the console. The taps are kept.

1. Keep working. The taps are sent in order when the network is back.
2. Look at the Wi-Fi of the tablet, then at the router.
3. If other devices have network, run `docker compose ps caddy gateway realtime` and start what is stopped.
4. New orders from the web do not reach an offline console. Pause the orders in **Horario** from a phone with mobile data if it lasts more than 5 minutes.

## The printer is down

**You see:** "Impresora de cocina sin conexión" or "sin papel" on the console.

1. Put paper in, or turn the printer off and on.
2. The comandas wait and print by themselves. Do not send the order again.
3. Until then the kitchen reads the orders on its screen.

## The payments provider is down

**You see:** customers say that the page to pay does not open.

1. Orders to pay at the bar go on. Tell the customers to choose that.
2. Look at the status page of the provider.
3. The page to pay opens by itself when the provider is back. An order that is not paid in time is cancelled, and a payment that arrives late is refunded in full.

## Mail is down

**You see:** no mails arrive, and notify writes failed deliveries to its log.

1. Orders go on. The customer sees the state of the order on its page.
2. The mails about an order are tried again after 1, 5 and 30 minutes. A sign-in code is not: the customer asks for a new one.
3. After the third try the mail is given up and `notification.failed` is published.

## A service keeps stopping

**You see:** **Service down** again and again, and one part of the panel answers with an error.

1. `docker compose ps` says which one. The other parts keep working.
2. `docker compose logs --tail 100 <service>` says why. The last lines before it stops have the cause.
3. A setting that is missing or wrong is the usual cause after an update. Put back the last version that worked and start it with `docker compose --profile core --profile full up -d <service>`.
4. When it is back, look at **Health** in Grafana: the waiting events go down to 0.
