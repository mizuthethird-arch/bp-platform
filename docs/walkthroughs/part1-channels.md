# Part 1: T241, T243, T250, T251, T257 and T258

Delivery platforms in the console, WhatsApp and SMS to customers, API keys and webhooks, the hours in Google, the Google review after a good rating, and Instagram posts.

Glovo, Uber Eats, Just Eat, WhatsApp, SMS, Google and Instagram are mocks. Nothing leaves this computer.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
bash scripts/platform.sh secrets
docker compose -p bp-platform --profile core --profile full up -d --build --wait gateway identity ordering notify venue growth content ops channels panel
```

`secrets` only adds the new files. It keeps the ones that exist.

Sign in to `https://bp.localhost` as the owner, `encargado@example.com`. What the mocks received is at `http://127.0.0.1:8081/__admin/requests`, the newest first. Mail is at `http://127.0.0.1:8025`.

## What works

| #   | Feature                                                                                             | Where in the panel                    |
| --- | --------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1   | Connect Glovo, Uber Eats and Just Eat. The key is stored encrypted and never shown again            | Canales, "Delivery"                   |
| 2   | Their orders enter the console with the name of the platform, once each                             | Consola, and Canales, "Delivery"      |
| 3   | The platform hears when the order is accepted, ready, collected or cancelled                        | The console buttons                   |
| 4   | Send the menu with its extra percentage. A sold-out dish reaches the platform in seconds            | Canales, "Delivery", and Carta        |
| 5   | Pause one platform or all of them                                                                   | Canales, "Delivery"                   |
| 6   | WhatsApp conversations, each linked to the last order of the same phone                             | Canales, "WhatsApp"                   |
| 7   | Confirmation and "listo" on WhatsApp to who wrote to the bar there. `BAJA`, `BAIXA` or `STOP` ends it | WireMock                              |
| 8   | SMS when the order is ready and no push reached the customer                                        | WireMock                              |
| 9   | API keys to read the orders, shown once, with an end date, and revoked at once                      | Personal y ajustes, "Claves API"      |
| 10  | Signed webhooks for orders and menu, with retries, their log and a button to send again             | Canales, "Webhooks"                   |
| 11  | Hours and closures sent to Google Business                                                          | Horario y pedidos, "Horario en Google" |
| 12  | State of every outside service, and which ones are simulated                                        | Personal y ajustes, "Integraciones"   |
| 13  | Ratings, and a Google review request after a 4 or a 5                                               | Opiniones                             |
| 14  | Instagram posts with an image, a text and a time                                                    | Anuncios                              |

## Test the delivery platforms

1. Open Canales, "Delivery", and press "Conectar Glovo". Write `praza-1` as the restaurant, `dev-integration-key` as the key, 30 as the commission and 10 as the extra, and save. The card says "Conectado".
2. Press "Sincronizar carta". It says how many products were sent, and names the dishes that need a choice, which are left out.
3. Send an order as Glovo does:

   ```powershell
   bash scripts/platform.sh simulate-aggregator glovo
   ```

   It answers `200`. In a few seconds the order is in Consola as Glovo, and in "Bandeja de pedidos de delivery".
4. Send another with a wrong key: `bash scripts/platform.sh simulate-aggregator glovo praza-1 another-key`. It answers `401` and nothing enters.
5. Start preparing the order and mark it as ready. WireMock has a `PUT` to `/aggregators/glovo/stores/praza-1/orders/.../status`.
6. In Carta, mark a dish as sold out. In less than 30 seconds WireMock has a `PATCH` to `/menu/items/...` with `false`. Put it back on sale.
7. Press "Pausar" and send an order. The list says "Rechazado · canal en pausa". Press "Reanudar".
8. When the platform fails: press "Cambiar datos" and write `down-store` as the restaurant. "Sincronizar carta" says that the channel does not answer, and the card says what to do by hand. Write `praza-1` again.

## Test WhatsApp

1. Write to the bar as a customer:

   ```powershell
   docker compose -p bp-platform --profile core --profile e2e run --rm --no-deps e2e node scripts/run-simulate.ts whatsapp 34600111222 "Hola"
   ```

2. Canales, "WhatsApp" shows the conversation as `··· 22`. The whole phone is never shown.
3. Order on the public page with the phone `600 111 222`. The conversation shows the number of the order, and WireMock has the confirmation in `/sms-whatsapp/whatsapp/`.
4. Mark the order as ready. The message "está listo" is in WireMock.
5. Send `BAJA` with the command of step 1. The next order sends nothing on WhatsApp, and its "ready" goes by SMS.
6. Press "Cerrar". The conversation stays as closed until the customer writes again.

## Test the SMS

1. Order on the public page as a guest with another phone. Do not allow notifications.
2. Mark the order as ready. WireMock has one message in `/sms-whatsapp/twilio/` with the number of the order.
3. Order again, allow notifications and mark it as ready. The push arrives and no SMS is sent.

## Test the API keys and the webhooks

1. Open Personal y ajustes, "Claves API", and press "Crear clave API". Copy the key. It is shown only once.
2. Read the orders with it. Write your key in place of `KEY`:

   ```powershell
   curl.exe -k -H "X-Api-Key: KEY" https://bp.localhost/api/v1/public/orders
   ```

   The orders come without names, phones or mails. After 60 requests in one minute it answers `429`.
3. Press "Revocar". The same command answers `401`.
4. Open Canales, "Webhooks", press "Añadir endpoint" and write `http://wiremock:8080/aggregators/webhook-receiver`. This one address is allowed without https in the test stack only. Save the secret.
5. Make an order. "Registro de entregas" shows `order.created` with 200, and WireMock has it with the header `X-BarPraza-Signature`.
6. Add `https://127.0.0.1/hook`. It is refused, because private addresses are not allowed.
7. Press "Rotar secreto". The next delivery is signed with the new secret.

## Test the hours in Google

1. Open Horario y pedidos and add a closure. In less than a minute "Horario en Google" says when it was sent.
2. WireMock has a `PATCH` to `/google-business/v1/locations/dev` with the hours and the closure.
3. Press "Sincronizar horario con Google" to send it now.

## Test the reviews

1. On the public page, sign in with an account that accepts commercial messages, order, and take the order to collected.
2. Rate it with 5. In less than a minute the mail with the Google link is in Mailpit, and Opiniones says "Reseña pedida".
3. Rate another order with 4. Opiniones shows "Pedir reseña". For the same customer it says that one was asked in the last 90 days.
4. A guest, or an account without the consent, gets no mail. A 3 or less has no button.

## Test Instagram

1. Open Anuncios, "Publicaciones en Instagram". Choose an image, write a text, choose a time two minutes from now and press "Programar".
2. At that time the post changes to "Publicada" within a minute, and WireMock has `media` and `media_publish`.
3. Write `error-case` in the text of another one. It changes to "Falló", with "Reintentar" and "Cancelar".

## Turn a feature off

Each feature has a flag: `channels.delivery`, `channels.whatsapp`, `channels.sms`, `channels.public_api`, `venue.google_hours`, `growth.review_requests` and `content.instagram`. They are all on. The panel has no screen to change them, so open the database:

```powershell
docker compose -p bp-platform exec mysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysql -uroot ops'
```

and write, for example for the SMS:

```sql
UPDATE feature_flags SET enabled = 0 WHERE feature_flags.key = 'channels.sms';
```

It takes up to 30 seconds, and up to a minute in the panel. Use `enabled = 1` to turn it on again.

## Decisions to know

- The API keys live in bp-channels, next to the only route that uses them.
- Glovo and Just Eat do not publish their APIs, so the three platforms use a simple shape of our own. The real ones come in Part 2.
- WhatsApp answers are written in the WhatsApp app of the bar. The panel shows the conversations and links there.
- The real WhatsApp needs approved templates for messages sent more than 24 hours after the customer wrote.
- The real Instagram only takes JPEG, and our copies are WebP. Part 2 needs a JPEG copy.
- Google does not like asking only happy customers for a review. The task asks for it that way. The owner can turn it off with its flag.
