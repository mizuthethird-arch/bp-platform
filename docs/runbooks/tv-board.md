# TV board with the ready order numbers

The TV opens `/display` in a browser and shows two lists: the orders in preparation and the orders ready to pick up. It shows numbers only, never a name. The TV must reach the stack: see "Start the stack for the bar Wi-Fi" and "Export the certificate" in `console-tablet.md`.

## Pair the TV

1. On the PC, sign in as the owner and open Ajustes, Dispositivos. Write a name, choose "Pantalla TV" and create the code. It works once and lasts ten minutes.
2. On the TV, open `/pair` and type the six digits, or open the link the panel copies. The TV goes to `/display` by itself.
3. Set the browser to open `/display` at start, in full screen, with the screen always on.

Use a browser of its own for the TV. Pairing a TV in a browser where somebody is signed in to the panel ends that session.

## What it shows

- An order appears under "En preparación" when the kitchen starts it, and moves to "Listo · pasa a por él" when it is marked ready. It leaves the board once collected or cancelled.
- Only today's orders. An online order appears once it is paid.
- Without connection it says "Sin conexión. Reconectando…", keeps the last numbers and catches up by itself.

## Disconnect the TV

On the PC, Ajustes, Dispositivos, choose the TV, Desconectar, confirm with the owner PIN. The board empties at once and asks to be paired again.

## Limits

- The access of a TV lasts 15 minutes and is renewed while it is on. Access copied from a TV that was disconnected can still read the numbers, and nothing else, until those minutes end.
- When there are more numbers than fit on the screen, the last ones are not shown.
