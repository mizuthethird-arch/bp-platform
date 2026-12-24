# Part 1: T239, T240, T242, T259, T260 and T263

Gift cards, reservations, event sign-up, waitlist, mails through one service, the console without network, page counter and error dashboards.

Payments, SMS and mail are mocks. Nothing leaves this computer and no money moves.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core up -d --wait
```

```powershell
docker compose -p bp-platform --profile core --profile full up -d --wait growth booking
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`. The public page is `https://public.bp.localhost`.

| Mock | What it stands for | Where to look |
| --- | --- | --- |
| payments-sim | Card and Bizum payments | `https://pay.bp.localhost`, opens by itself |
| Mailpit | Every mail | `http://127.0.0.1:8025` |
| WireMock | SMS | `http://127.0.0.1:8081/__admin/requests` |

## What works

| # | Feature | Where |
| --- | --- | --- |
| 1 | Buy a gift card, see its balance, pay with it | Public page, "Tarjeta regalo", and the order page |
| 2 | Issue gift cards, their movements and redemptions | Panel, Crecimiento, "Tarjetas regalo" |
| 3 | Pay a bill at the bar with a gift card | Panel, the bill, "Tarjeta regalo" |
| 4 | Ask for a table on the web | Public page, "Reservar" |
| 5 | Confirm, seat, no-show, move or write down a reservation | Panel, "Reservas y mesas" |
| 6 | Agenda with filters, and "¿Vienes?" on each event | Public page, "Agenda" |
| 7 | Who comes to each event, and the waitlist | Panel, Reservas y mesas, "Eventos y lista de espera" |
| 8 | "Avísame cuando vuelvan los pedidos" while the orders are paused | Public page, home |
| 9 | Console that keeps the taps without network | Panel, "Consola en vivo" |
| 10 | Take a dish off the bill when it is already in the kitchen | Panel, "Tomar pedido" |
| 11 | Upload the photo of a dish from a phone | Panel, "Carta y productos" |
| 12 | Page counter without cookies, and errors by service | Grafana |

## Test a gift card

1. In Ajustes turn on online payments. On the public page open "Tarjeta regalo", choose an amount, write a mail address and pay. On the payment page choose "3-D Secure" and "Autenticar", then "Volver".
2. The mail with the code is in Mailpit. The code is not kept anywhere else: the database has only a fingerprint of it.
3. Make an order, write the code on the order page and press "Usar". The total goes down.
4. In the panel open "Tarjetas regalo". The card is there with its last four characters, its balance and the redemption.
5. Press "Emitir tarjeta", choose 50 € and "Efectivo en barra". The code is shown once. A shift must be open.
6. In the console press "Cobrar" on an order, then "Tarjeta regalo", and write the code. If the card has less than the bill, the rest is still to pay.
7. Write a wrong code. It says that the code is not valid, and nothing about other cards. After many tries it asks to wait.

## Test a reservation

1. On the public page open "Reservar", choose people, day and time, and send it. It says "Petición recibida".
2. In the panel open "Reservas y mesas" and that day. Press "Confirmar". The SMS is in WireMock.
3. Press "Sentar", or press the name for the other actions: change table or time, no-show and cancel.
4. Press "Nueva reserva" and write one down for a time when the bar is closed. It is refused.
5. Ask on the web for more people than there is room for. That time is not free.

## Test the agenda and the waitlist

1. In Contenido, Agenda, create an event with "¿Vienes?" and room for 3 people, and publish it. It is on the public page in less than a minute.
2. On the public page press "¿Vienes?" and sign up 2 people. Two more do not fit.
3. In the panel, "Eventos y lista de espera" shows them.
4. Pause the online orders. On the home page of the public site write a mail address and press "Avisarme".
5. Turn the orders on again. One mail arrives, and the panel says "Avisado". It never arrives twice.

## Test the console without network

1. Make an order on the public page and open the console in Chrome.
2. Press F12, open "Network" and choose "Offline". A red line says since when there is no connection.
3. Press "Empezar a preparar" and "Marcar listo". The card moves and the list at the side shows both changes waiting.
4. Choose "No throttling". It says "Sincronizado" and how many changes were sent.
5. Repeat it, and move the same order in another browser before you go back online. The console says which state stays.

Only changes of state wait in the tablet. Payments, tickets and new orders need network. The tablet keeps the number of the order and who pressed, never the data of a customer.

## Test the mails

1. Sign out and press "¿Olvidaste la contraseña?", or ask for a link to sign in. The mail is in Mailpit.
2. Write an address that does not exist. The answer is the same and no mail is sent.

All mails leave through bp-notify. bp-identity has no mail client any more, and the logs never have the link or the code.

## Test the page counter and the errors

1. Open some public pages. The browser keeps no cookie from it.
2. The services send nothing to Grafana by default, to save memory. Turn it on in two of them:

```powershell
docker compose -p bp-platform -f compose.yaml -f compose.telemetry.yaml --profile core --profile full up -d --no-deps lgtm gateway reports
```

3. Open some public pages again, put a dish in the cart and wait two minutes.
4. Open `http://127.0.0.1:3001`. "Funnel" counts the pages, the cart and the orders. "Errors by service" lists the errors with a link to their trace.

## A second venue

`docs/multi-venue.md` says what each service needs for a second bar. The end-to-end workflow has the input `venue_id`: it starts the whole stack as another venue and runs the smoke suite on it. Both runs are separate stacks, because a service works for one venue.

## Not included

- The agreement with the client about a second venue (T263_03). It is a decision of the client.
- Two venues in the same stack. `docs/multi-venue.md` lists what has to change first.
- The week view of the reservations and the export of the guests of an event.
- Payments, new tickets and sold-out dishes without network.
- The texts of the new public pages in English and Portuguese need a review by a person.
