# Part 1: T236, T237, T238, T245, T256, T261, and the screens of T227, T228 and T232

Second factor and passkeys, approvals with a PIN, phone alerts, kitchen stations, rota and tips, promo codes, reviews and printers.

Printers, phone pushes and mails are mocks. Nothing leaves this computer.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core up -d --wait
```

```powershell
docker compose -p bp-platform --profile core --profile full up -d --wait growth staffing hardware print-bridge
```

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`. The floor is `sala@example.com` and the kitchen is `cocina@example.com`.

## What works

| #   | Feature                                                                             | Where in the panel                |
| --- | ----------------------------------------------------------------------------------- | --------------------------------- |
| 1   | Authenticator app as a second step of the password sign-in, with ten recovery codes | Personal, "Seguridad y accesos"   |
| 2   | Passkeys: add, sign in without a password, remove                                   | Personal, "Seguridad y accesos"   |
| 3   | Ask to cancel an order or to comp a bill, and approve it with a PIN                 | An order, the bill, "Auditoría"   |
| 4   | Alerts by sound or phone push, their delay, and quiet hours                         | Notificaciones                    |
| 5   | Stations, which dishes go to each one, and the queue of each station                | Hardware, "Pantalla de cocina"    |
| 6   | Weekly rota and the calendar of each person                                         | Turnos, "Cuadrante"; "Mi jornada" |
| 7   | Tip pools shared by hours or in equal parts                                         | Turnos, "Propinas"                |
| 8   | Promo codes                                                                         | Crecimiento, "Códigos promo"      |
| 9   | Reviews of customers                                                                | Menu, "Opiniones"                 |
| 10  | Printers and their state                                                            | Hardware                          |

## Test the second factor

1. Open "Seguridad y accesos" and press "Activar verificación en dos pasos". Scan the code with an authenticator app and write its 6 digits.
2. Save the ten recovery codes. They are shown once.
3. Sign out and sign in with the password. The page asks for the code of the app.
4. Sign out again and use a recovery code instead. It enters. The same code a second time is refused.
5. Turn the second factor off when you finish.

For the floor and the kitchen, the second step is asked only after the password.

## Test the owner who needs a second factor

An owner cannot open the panel without an authenticator app or a passkey. The demo owner, `encargado@example.com`, is left out by `OWNER_FACTOR_EXEMPT` in `env/identity.env`. The setting is for the local demo only and is empty by default.

1. Sign in as `propietaria@security.test`, with the same password as the demo owner. The page asks to set up the app or a passkey. The dashboard does not open.
2. Choose "App de autenticación", scan the code and write its 6 digits. Save the ten recovery codes and press "Terminar". The dashboard opens.
3. Sign out and sign in again. The password, the mail link and Google all ask for the code.
4. In "Seguridad y accesos" try to turn the app off. It is refused, because it is the last factor. Add a passkey first and it works.
5. Lock the tablet and enter with the PIN 8642. The console works, and the pages of the owner alone (team, devices, settings, audit) and the refunds do not.

## Test a passkey

1. In "Seguridad y accesos" press "Añadir llave de acceso", give it a name and follow the browser.
2. Sign out and press "Entrar con llave de acceso".
3. Remove the passkey. It no longer signs in.

A passkey works only on the address that `PANEL_URL` gives to identity. In this stack that is `https://bp.localhost`.

On the demo `PANEL_URL` is the Tailscale address of the computer, and Tailscale is not connected. Passkeys cannot be tested on the demo until it is. The links of "Añadir a mi calendario" use the same address.

## Test an approval

1. As the floor, open an order and press "Pedir cancelación".
2. Choose who approves and write a wrong PIN. It says how many tries are left. Five wrong tries lock the PIN.
3. Write the right PIN. The order is cancelled.
4. As the floor, open a bill and ask for a comp. As the owner, open "Auditoría": the request is under "Aprobaciones pendientes". Approve it there with your PIN.
5. Ask again and wait 10 minutes. The request has expired.
6. "Auditoría" shows who asked and who approved.

A ticket opened by the staff cannot be cancelled whole. Only orders that are new, preparing or ready can. The order says so instead of showing the button, and the API refuses the request with 409 `action_refused`. In "Tomar pedido" you can remove the lines that are not in the kitchen yet.

## Test the phone alerts

1. Open "Notificaciones", turn on the push of "Stock bajo mínimo" and save.
2. Turn on the alerts of this device in the same browser.
3. In Stock, take out more of an item than its minimum allows.
4. The push is at `http://127.0.0.1:4030/captured`.
5. Set quiet hours that include now and repeat with a new item. No push arrives.

Use a new item each time. An item sends one alert when it falls below its minimum, and no other until it goes above it again.

## Test the kitchen stations

1. In Hardware create the stations "Cocina" and "Barra". Send a dish to the first and a drink to the second.
2. As the floor, open a ticket with the dish, the drink and something without a station, and send it to the kitchen.
3. Open "Pantalla de cocina". Each station shows its line, and the line without a station is on both.
4. Press "Listo" on one station. The ticket leaves that station only. "Deshacer" brings it back.

Only tickets sent to the kitchen by the staff appear here. Orders from the web stay in the console.

## Test the rota and the tips

1. In "Cuadrante" add a shift for a person next week and save. Two shifts of the same person at the same time are refused.
2. As that person, open "Mi jornada". The shift is there. Press the calendar button: the address can be added to the calendar of a phone.
3. In "Propinas" write an amount and the dates. The shares add up to the amount, to the cent.
4. Close the pool. It can no longer change, and each person sees their part in "Mi jornada".

## Test promo codes, reviews and printers

1. In "Códigos promo" create a code of 10 % and use it in an order on the public page.
2. Rate a collected order from its tracking page. The review is in "Opiniones".
3. In Hardware add a printer. Its key is shown once.

## Not included

- Alerts by SMS, and changing which roles get an alert.
- Tips by points, a draft of the rota, and editing a promo code.
- History of the print queue and a test print.
- The review of the extended screens with the owner (T245), and the answer of the gestoría about the working-time record (T231).

## Test data on the demo

These entries on the demo come from the checks of 23 and 24 December 2026. They are invented:

- Orders 33 ("Prueba aprobaciones"), 34 ("Prueba estaciones") and 35 ("Prueba cancelar"). Order 34 is still open.
- Clock entries of Iago Pena for 22 and 23 December, with their corrections.
- A closed tip pool of 10,01 € for 22 December.
- Archived stock items: "Prueba alertas", "Prueba silencio 1" and "Prueba silencio 2".
- The promo code PRUEBA534, active, and a rejected supplier invoice of 24 December.
