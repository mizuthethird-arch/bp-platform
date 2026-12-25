# Part 1: the functional gaps

Allergens of the extras, dates and translations of the combos, the service of a table, the live order page, archived content and the live carta.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core --profile full up -d --build --wait gateway catalog ordering content realtime panel public-site
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`. The public site is `https://public.bp.localhost`.

## The allergens of an extra

1. Open Carta, "Modificadores", and open a group. Each option has "Alérgenos". Open it and mark "Alérgenos revisados".
2. Set "Lácteos" to "Contiene" on one option and save.
3. Open the dish on the public carta. The option shows its allergen.
4. Choose "Lácteos" in the allergen filter. A dish that already has the allergen hides. A dish that only has it in an extra stays, without that extra.

## The dates and the translations of a combo

1. Open Carta, "Menús y combos", and edit a combo.
2. Set "Primer día" and "Último día". A last day before the first is refused.
3. Open "Traducciones" and fill the texts in galego. Leave the others empty. Save.
4. The list shows the dates beside the days and the hours.
5. Open the public carta in Galego: the texts are in Galego and the card says "Do … ao …". In English the empty texts show in Spanish.
6. Set the last day to yesterday. The combo leaves the public carta. The panel keeps it.
7. Set the first day to tomorrow. The combo shows with its dates and an order with it is refused.

## A table calls the staff and sees its bill

1. Open Reservas, "Mesas y QR", and create the QR of a table. Open its link on a phone.
2. The page shows "Llamar al camarero" and "Pedir la cuenta".
3. Order a dish for the table. "Ya en la mesa" lists it with the total.
4. Open the console on another screen and turn the sound on.
5. Press "Llamar al camarero". The phone says "Aviso enviado" and the console says "Mesa 4: llama al camarero", with a sound.
6. Press "Pedir la cuenta". The phone shows the total and the console says "Mesa 4: pide la cuenta".
7. Press "Atendido". The notice goes away on that screen.
8. Collect part of the bill in the panel. In 30 seconds the phone shows "Pagado" and what is left.
9. Create a new QR for the table. The old link says that it is no longer valid.

## The order page updates by itself

1. Place an order on the public site and stay on its page.
2. Move the order in the console. The page shows each step without a reload.
3. Collect it in the panel. The page shows it as paid.

## Archive an announcement or a post

1. Open Contenido, "Anuncios", and press "Archivar" on an announcement. Confirm.
2. It leaves the list and the public site. "Ver archivados" lists it with its date.
3. Do the same with an Instagram post that is already published. It stays on Instagram: delete it there if needed.
4. Open "Auditoría". Who archived it is there.

## The public carta refreshes by itself

1. Open the public carta and leave it open.
2. Change the price of a combo, or an option of a dish, in the panel.
3. In 30 seconds the page shows the change, without a reload and without building the site. The choices that did not change stay marked.

A new dish, its texts and its photo still need the site to be built again:

```powershell
make public-build
```

## Decisions to know

- A table call is a live notice. It is not saved, so a console that is closed does not see it later.
- "Atendido" clears the notice only on the screen where it is pressed.
- One QR may call 20 times an hour. After that the page says that the team already knows.
- The bill has the orders of today that are not paid in full. A paid order leaves it.
- The last day of a combo ends at midnight for the orders. The carta shows it until 06:00, when the day of the bar ends.
- Archived content cannot be restored from the panel.
