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
| 1   | Portions to prepare tomorrow, from the sales of the same weekday, the weather and the matches    | Informes, "Previsión"             |
| 2   | Teams the bar follows. Each of their matches becomes a draft in the agenda, once                 | Informes, "Previsión"             |
| 3   | Proposed description, translation, text for social media and preparation note of a dish          | Carta, a dish, "Textos propuestos" |
| 4   | Cost and margin of each dish without VAT, the worst first. "Sin coste" when a price is missing   | Informes, "Márgenes"              |
| 5   | Purchase price of each stock item and what its pack holds                                        | Compras, "Precios"                |
| 6   | One order per supplier from the shopping list                                                    | Compras, "Pedidos"                |
| 7   | Send the order by mail, by WhatsApp, or copy the text and mark it as sent                        | Compras, "Pedidos"                |
| 8   | Receive all or a part. The stock goes up, and extra goods and a changed price are marked         | Compras, "Pedidos"                |
| 9   | Photo or PDF of an invoice becomes a draft to correct and confirm, and its prices are saved      | Compras, "Facturas"               |
| 10  | Barcode of a stock item, and a box to find it by keyboard, USB scanner or camera                 | Stock                             |

## Test the prep list

1. Open Informes, "Previsión". Write `Celta` under "Equipos que sigue el bar" and save.
2. The jobs run every night. To run them now:

   ```powershell
   docker compose -p bp-platform exec scheduler node /app/scripts/run-job.ts intel weather-sync
   ```

   ```powershell
   docker compose -p bp-platform exec scheduler node /app/scripts/run-job.ts intel forecast
   ```

3. Reload. The page shows tomorrow, the rain, "Partido: Celta - Deportivo" and the portions of each dish. With no sales on that weekday in the last 8 weeks it says so.
4. Open Agenda. The match is there as a draft. Run the second job again: there is still one.

## Test the proposed texts

1. Open Carta, open a dish that has a description and find "Textos propuestos".
2. Choose "Traducción al gallego" and press "Proponer texto". The text appears in a box that you can change.
3. Open the public page in Galician. The dish has not changed.
4. Press "Aceptar texto". The Galician description of the dish has the new text, in the form and on the public page.
5. Propose another text and press "Descartar texto". Nothing changes.

## Test the margins

1. In Carta, give a dish a recipe with one stock item.
2. In Compras, "Precios", write the price of that item and what the pack holds, and save.
3. Open Informes, "Márgenes". The dish has a cost and a margin.
4. Raise the price and reload "Márgenes". The cost goes up and the margin goes down.
5. A dish without a recipe says "Sin coste" and has no margin.

## Test an order to a supplier

1. In Stock, give an item a supplier with a mail and a minimum above what there is.
2. In Compras, press "Crear pedido a" that supplier. The order starts as "Borrador".
3. Press "Enviar por correo" and open the mail at `http://127.0.0.1:8025`.
4. Press "Recibir mercancía", write less than what was ordered and save. The order says "Recibido en parte" and the stock went up.
5. Receive more than what was left, with a new price. The line says "Llegó más de lo pedido" and "Precio distinto".
6. Try to receive `0` or a word. It is refused.
7. Sign in as `sala@example.com`. Compras is not in the menu, and `https://bp.localhost/compras` says "Sin acceso".

## Test an invoice

1. In Compras, "Facturas", choose a photo. The mock always reads the same invoice, of "Proveedor Dev SL" for 121,00 €.
2. Choose the stock item of the line and what one unit holds, and press "Confirmar factura".
3. "Precios" has the price of the invoice. The confirmed invoice opens, but cannot be changed.
4. Choose a text file. It is refused.

## Test a barcode

1. In Stock, edit an item, write `4006381333931` in "Código de barras" and save.
2. Write the same code in "Buscar por código de barras" and press Enter. The movement of that item opens.
3. Write `4006381333932`. It is refused, because its last digit is wrong.
4. "Usar cámara" shows only in browsers that can read barcodes, such as Chrome on Android.

## Rules chosen

- The forecast is the average of the same weekday in the last 8 weeks, 15 percent less when rain is 60 percent or more, 30 percent more when a followed team plays, rounded up.
- A draft of a match that somebody deleted is not made again.
- The margin uses the price without VAT.
- Confirming an invoice saves its prices. It does not add stock, because the order already did.
- When a provider fails, the panel says so and the text, the order or the invoice is done by hand.

## Pending

- The providers need real accounts before they can replace the mocks.
- The feature flags have no screen. Each part is on by default.
- The upload of an invoice works from `https://bp.localhost`, not yet from the address of the local network.
