# Demo script of Part 1

For the session with the client, about 40 minutes. The data is an example: the menu, prices, allergens, pictures and orders are not the ones of the bar, and every customer name ends in "(demo)". No money moves and no message leaves this computer.

## Before the session

1. Start the stack, then load the demo data:

```powershell
make up-full
```

```powershell
make seed
```

```powershell
make seed-demo
```

`make seed-demo` can run again: it adds the orders of the days that are missing and changes nothing else. The menu goes back to the demo prices and texts.

2. Open `https://bp.localhost` on the tablet and sign in as the owner, and `https://public.bp.localhost` on a phone. The first time, follow `docs/runbooks/console-tablet.md`.
3. In the panel, open a shift in "Consola en vivo" and check that "Pedidos abiertos" shows in the menu.
4. Check the opening hours in "Horario y pedidos". Outside them the web refuses orders.

## The script

| # | Show | Say | Expected |
| --- | --- | --- | --- |
| 1 | Phone, `/carta` | This is what a customer sees | Four sections, 26 dishes with picture, price and allergens |
| 2 | Phone, allergen filter, "Gluten" | A customer with an allergy | Dishes with gluten go away. A dish with traces stays, marked |
| 3 | Phone, change to Galego | The same menu in Galician | Names and descriptions in Galician |
| 4 | Phone, add two dishes and order, to pay at pickup | An order takes less than a minute | The order page shows "Recibido" |
| 5 | Tablet, "Consola en vivo" | The bar hears it | The order enters by itself, with a sound |
| 6 | Tablet, "Empezar a preparar", then "Marcar listo" | The kitchen moves it on | The phone changes without a reload |
| 7 | Tablet, "Cobrar", cash, then "Entregado" | Payment at the bar | The order is paid and leaves the board |
| 8 | Tablet, "Tomar pedido (móvil)" | A table orders from the waiter | A bill opens, and its lines reach "Pantalla de cocina" |
| 9 | Tablet, "Carta y productos", mark a dish sold out | Something ran out | The phone shows it as sold out in seconds |
| 10 | Tablet, "Horario y pedidos", pause the orders for 15 minutes, then resume | Too much work in the kitchen | The web says that orders are paused, then accepts them again |
| 11 | Tablet, "Informes" | The week in numbers | The last seven days, best on Saturday, with the most sold dishes |
| 12 | Tablet, "Stock" and "Compras" | What is missing and from whom to buy it | Shopping list and an order per supplier |
| 13 | Tablet, "Reservas y mesas" and "Agenda" | Tables and events | A reservation can be confirmed; an event shows on the web |
| 14 | Tablet, "Turnos y jornada" | Working time of the team | Clock-ins and the rota |
| 15 | Tablet, "Personal y ajustes", "Integraciones" | What is simulated today | Every outside service, marked as simulated |

## The menu and the allergens

Go through the dishes with the owner on "Carta y productos". Explain that:

- the allergens on the screen are examples and must not be used to serve anybody;
- the bar writes its own menu in the file described in `seed/real-menu/README.md`;
- the sheet that the bar signs comes from that menu: `make allergen-sheet`.

Write down what the owner says in the remarks of `part1-signoff.md`.

## If something fails

| What you see | What to do |
| --- | --- |
| The web refuses the order | Check the opening hours and that the orders are not paused |
| Nothing enters the console | Reload it. It asks for what it missed |
| A page does not open | `make ps`, and start again the service that is not healthy. More in `docs/playbooks/failures.md` |
