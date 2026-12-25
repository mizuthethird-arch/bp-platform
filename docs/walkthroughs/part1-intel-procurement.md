# Part 1: T244, T252, T253, T254 and T255

Prep list for tomorrow, proposed texts for the menu, cost and margin per dish, orders to suppliers, and supplier invoices read from a photo, with barcodes in Stock.

The weather, the matches, the texts, the invoice reader, the mail and WhatsApp are mocks. Nothing leaves this computer.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core up -d --wait
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`.

## What works

| #   | Feature                                                                                          | Where in the panel                |
| --- | ------------------------------------------------------------------------------------------------ | --------------------------------- |
| 1   | Portions of the week, and what to prepare tomorrow: expected, busy day, what the stock is enough for and what is missing | Inteligencia, "Previsión" |
| 2   | Teams and competition the bar follows. Each match becomes a draft in the agenda, once, unless that is turned off | Inteligencia, "Equipos que seguir" |
| 3   | Proposed description, translation, text for Instagram and preparation note of a dish, with a tone and a history | Inteligencia, "Asistente IA" |
| 4   | Cost and margin of each dish without VAT, the worst first. "Sin coste" when a price is missing | Compras, "Márgenes" |
| 5   | Purchase price of each stock item and what its pack holds | Compras, "Precios de compra" |
| 6   | One order per supplier from the shopping list, with amounts to change | Compras, "Pedidos a proveedores" |
| 7   | Send the order by WhatsApp or mail, or mark it as already sent, with the delivery day | Compras, "Pedidos a proveedores" |
| 8   | Receive all or a part. The stock goes up, and what is missing, extra goods and a changed price are marked | Compras, "Pedidos a proveedores" |
| 9   | Photo or PDF of an invoice beside what was read, how sure each field is, accept or reject, and an inbox | Compras, "Facturas de proveedor" |
| 10  | Barcode of a stock item, and a box to find it by keyboard, USB scanner or camera                 | Stock                             |

## Test the forecast

1. Open Inteligencia, "Previsión", and press "Equipos que seguir". Add `Celta`, leave the agenda switch on and save.
2. The weather comes every night. To bring it now:

   ```powershell
   docker compose -p bp-platform exec scheduler node /app/scripts/run-job.ts intel weather-sync
   ```

3. Press "Recalcular". The page shows the seven days of the week with the peak in orange, the rain, "Partido: Celta - Deportivo" and the prep list of tomorrow. With no sales on that weekday in the last 8 weeks it says so.
4. A dish with a recipe and not enough stock says what is missing, such as "Faltan 2 kg de Pulpo".
5. Open Agenda. The match is there as a draft. Press "Recalcular" again: there is still one.
6. Turn the agenda switch off, delete the draft and recalculate. No draft comes back.

## Test the proposed texts

1. Open Carta, a dish that has a description, and "Abrir el Asistente IA". The dish is already chosen.
2. Choose "Traducción al gallego" and a tone, and press "Generar borrador". The text is the first of the history.
3. Open the public page in Galician. The dish has not changed.
4. Press "Editar", change the text and press "Aceptar". The public page has the new text and the history says who accepted it.
5. Ask for another text and reject it with a reason. Nothing changes in the menu and the history keeps the reason.

## Test the margins

1. In Carta, give a dish a recipe with one stock item.
2. In Compras, "Precios de compra", write the price of that item and what the pack holds, and save.
3. Open Compras, "Márgenes". The dish has a cost and a margin.
4. Raise the price and reload "Márgenes". The cost goes up and the margin goes down.
5. A dish without a recipe says "Sin coste" and has no margin.

## Test an order to a supplier

1. In Stock, give an item a supplier with a mail and a minimum above what there is.
2. In Compras, press "Crear desde lista de la compra", choose the supplier, change an amount and press "Crear borrador".
3. Press "Enviar", choose "Email" and a delivery day, and send. The mail is at `http://127.0.0.1:8025`.
4. Press "Recibir" and write less than what was ordered. The panel says what is missing. The order says "Recibido en parte" and the stock went up.
5. Receive more than what was left, with a new cost. The order says "Recibido con diferencias", and "Ver" shows "Llegó más de lo pedido" and "Precio distinto".
6. Try to receive `0` or a word. It is refused.
7. Sign in as `sala@example.com`. Compras is not in the menu, and `https://bp.localhost/compras` says "Sin acceso".

## Test an invoice

1. In Compras, "Facturas de proveedor", press "Subir factura" and choose a photo. The mock always reads the same invoice, of "Proveedor Dev SL" for 121,00 €.
2. The photo is beside the fields. A field the reader is not sure of is red, until you press "Corregido".
3. Choose the stock item of the line and what one unit holds, link an order if there is one, and press "Aceptar y contabilizar".
4. "Precios de compra" has the price of the invoice. The accepted invoice opens from "Bandeja", but cannot be changed.
5. Upload it again and press "Rechazar". It stays in "Bandeja" as "Rechazada" and no price changes.
6. Choose a text file. It is refused.
7. Open the panel on a phone, from the local network address, and upload a photo from the camera.

## Test a barcode

1. In Stock, edit an item, write `4006381333931` in "Código de barras" and save. "Se usa en" lists its dishes and how much each one takes.
2. Write the same code in "Buscar por código de barras" and press Enter. The movement of that item opens.
3. Write `4006381333932`. It is refused, because its last digit is wrong.
4. "Usar cámara", and the scan button beside "Código de barras", show only in browsers that can read barcodes, such as Chrome on Android.

## Rules chosen

- The forecast is the average of the same weekday in the last 8 weeks, 15 percent less when rain is 60 percent or more, 30 percent more when a followed team plays, rounded up.
- A draft of a match that somebody deleted is not made again.
- The busy day is the number of portions that nine of ten days like it do not reach.
- A field read with less than 80 percent of confidence has to be looked at.
- The margin uses the price without VAT.
- Confirming an invoice saves its prices. It does not add stock, because the order already did.
- When a provider fails, the panel says so and the text, the order or the invoice is done by hand.

## Pending

- The providers need real accounts before they can replace the mocks.
- Each part is on by default. The owner turns it off in Personal y ajustes, "Funciones".
- The upload of a dish photo works from `https://bp.localhost`, not yet from the address of the local network.
