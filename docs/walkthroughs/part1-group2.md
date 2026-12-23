# Part 1, group 2: T235, T262 and the public page

Allergen filter and English and Portuguese pages, prices by time, and the parts of the public page that were missing: opening hours, promo code, a page for each dish and the Historia cards.

T227, T228, T229, T230, T232, T233 and T234 were already built. Payments, push and the printers are mocks. Nothing leaves this computer.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core up -d --wait
```

Build the public pages again after a dish is added, renamed or removed, because each dish has its own page:

```powershell
docker compose -p bp-platform --profile core up -d --force-recreate --wait public-site
```

Prices, sold-out dishes, allergens, prices by time and opening hours do not need a new build.

## What works

| #   | Feature                                                                                                  | Where                                   |
| --- | -------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 1   | Filter of the 14 allergens: dishes that contain one are hidden, dishes with traces are marked            | `/carta`                                |
| 2   | The filter is remembered in the browser, and in the profile of a customer who signed in                  | `/carta`, `/cuenta`                     |
| 3   | Public pages in Spanish, Galician, English and Portuguese                                                | `/`, `/gl/`, `/en/`, `/pt/`             |
| 4   | English and Portuguese names and descriptions of dishes, with the Spanish text when there is none        | panel, Carta                            |
| 5   | Allergens confirmed by a person. Until then the dish says "Sin información de alérgenos"                 | panel, Carta                            |
| 6   | Prices by time: percent, amount or fixed price, by day, hours and channel                                | panel, Carta, "Precios por horario"     |
| 7   | The server charges the price of the moment of the order, on the web, at a table and at the bar           | `/pedir`, panel                         |
| 8   | The normal price struck through next to the price of now                                                 | `/`, `/carta`, `/hoy`, dish page        |
| 9   | Opening hours with today marked, special days and open or closed now                                     | `/visitanos`, footer on a computer      |
| 10  | Promo code at checkout, for pickup and at a table                                                        | `/pedir`                                |
| 11  | A page for each dish: photo, sizes, options, quantity, allergens and what goes well with it              | `/carta/<dish id>`                      |
| 12  | Quote, values and visit cards                                                                            | `/historia`                             |

## Test the allergen filter

1. Open `https://public.bp.localhost/carta` and press "Alérgenos: excluir".
2. Choose "Moluscos" and close the dialog. The dishes with molluscs are gone, a chip says "Sin Moluscos" and the line under it says how many dishes stay.
3. Reload. The filter is still on.
4. Remove the chip. Every dish is back.
5. Repeat at `/en/carta` and `/pt/carta`. The names of the allergens change with the language.
6. Sign in at `/entrar`, choose an allergen in the carta and open `/cuenta`. The profile has it.
7. In the panel, open Carta, open a dish and change its allergens. Its allergens are not confirmed until you press "Confirmar alérgenos".

## Test the prices by time

1. Sign in to `https://bp.localhost` as the owner, open "Carta y productos" and then "Precios por horario".
2. Press "Nueva regla": type "Porcentaje de descuento", value 50, one dish, "Todos los días", "Solo app" and "Todo el día". The preview shows the new price. Press "Crear regla". The rule says "Activa ahora".
3. Open `/carta` on the public page. The dish shows the normal price struck through and the new one. A tab that was already open changes when you go back to it.
4. Add the dish and open `/pedir`. The total uses the new price. Place the order: the panel shows the same total.
5. Create an order at the bar for the same dish. It has the normal price, because the rule is only for the app and the web.
6. Turn the switch of the rule off. It says "Pausada". The struck price leaves the public page and the next order has the normal price.
7. Try a rule that ends before it starts, or of 101 percent. It cannot be saved.
8. Sign in as a kitchen account. "Precios por horario" is not available.

## Test the opening hours

1. Open `/visitanos`. The week, today in bold, and "Abierto" or "Cerrado" are in the hours card.
2. In the panel, change the hours of today and go back to the public tab. The card changes without a new build.
3. Add a special closed day with a note. The card names the day and never shows the note.

## Test a dish page and the promo code

1. In `/carta`, press the name or the photo of a dish.
2. Choose a size and the quantity. The total under them changes. Press "Añadir".
3. Open "Tu pedido". The line has the name of the size.
4. Type `NO-EXISTE` in "Código promocional" and press "Aplicar": "Este código no existe."
5. Create a code in the browser console on `https://bp.localhost/api/v1/menu`, signed in as the owner, with the `api` helper of [part1-group1.md](part1-group1.md): `await api('POST', '/promotions', { code: 'PRAZA10', kind: 'percent', value: 10, max_redemptions: 1 })`.
6. Apply `PRAZA10`. The "Descuento" line and the new total show. Place the order.
7. Use the same code in a second order. It says that the code was used up.

Test all of this at 390 px and at 1440 px wide.

## Rules chosen

- The price is the one of the moment of the order, not of the pickup.
- When two rules reach a dish, the lowest price wins. A rule never raises a price, and combos keep their price.
- A rule cannot cross midnight. Use two rules.
- Allergens show in one list with the traces marked.
- If the promo service is down, the order can be placed without the code and a message says so.

## Pending

- The English and Portuguese texts, the legal pages first (`/en/privacidad`, `/en/aviso-legal`, `/en/cookies` and the same under `/pt/`), are drafts. A person must review them before the site is public.
- The allergens of the real menu must be confirmed by the owner.
- The panel has no screens for promo codes and reviews; they work through the API.
