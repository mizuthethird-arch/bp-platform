# T124 / T125 Live console: Resumen and Pedidos de hoy

Panel: https://bp.localhost (core profile). Services involved: gateway, identity, venue, ordering, catalog, reports, realtime.

## Start

1. In `bp-platform`: `make up`. Check `docker compose ps`: `realtime`, `ordering`, `reports`, `catalog`, `venue`, `gateway`, `identity`, `caddy`, `panel` are healthy.
2. Open https://bp.localhost/login.

Owner: `encargado@example.com`. Staff: `sala@example.com`. Password for both: `Str0ng!Pass#1`.

## T124 Resumen

1. Sign in with "Continuar con correo". You land on `/dashboard` after the sign-in animation (about 4 s).
2. Check the cards: "Pedidos hoy", "Ventas por la app", "Ticket medio", "App vs WhatsApp", the open/paused badge and the hours card.
3. Keep the tab open. In another browser profile open https://bp.localhost, order one dish for a pickup slot as a guest.
4. Without reloading, "Pedidos hoy" goes up by one and "Ventas por la app" grows by the order total. Measured: under 600 ms including the order request.
5. "Pausar pedidos" shows the paused badge; "Reanudar pedidos" returns to open.

## T125 Pedidos de hoy and Carta

1. In the "Pedidos de hoy" table the new order appears at the top without reload, with number, name, pickup time, items, total and status "NUEVO".
2. In the Carta card untick "Disponible: <dish>". Reload: it stays unticked. Tick it again and reload: it is back.
3. The unticked dish shows as sold out in the public menu until it is ticked again.

## Checks against the data

- `GET /api/v1/reports/today` must equal the ordering database: total, per status and `revenue_cents` of the day; `average_ticket_cents` is revenue divided by total, rounded.
- `GET /api/v1/customers` (owner): a customer with phone and email shows `phone_masked` as `··· ··· 678` and `email_masked` as `a···@example.com`. Guests without phone or email show null. Full values never appear.

## Edge cases

- Realtime started before Valkey is reachable: it waits and becomes healthy when Valkey answers, it no longer exits.
- A second order placed while the first is still being read: the console shows both, newest first.
- Venue paused: new orders are refused and the Resumen badge reads paused.
