# Mock providers

Task: T022. Part 1 reaches every external provider through a port with `PROVIDER_<X>=mock`. `make up` starts the mocks below with the infra. No mock needs an account, and no real key goes into this repo (`docs/credentials.md`). The mock ids and switch names are the ones in `docs/providers.md`.

## Containers and URLs

| Mock id | Container | Inside the compose network | From the host | How e2e reads it | Switch |
| --- | --- | --- | --- | --- | --- |
| mail | `mailpit` (axllent/mailpit) | SMTP `mailpit:1025`, API `http://mailpit:8025` | UI and API `http://127.0.0.1:8025`, SMTP `127.0.0.1:1025` | `GET /api/v1/messages`, `GET /api/v1/message/<id>`, `DELETE /api/v1/messages` to clean up | `PROVIDER_MAIL` (`MAIL_SMTP_HOST=mailpit`) |
| s3 | `seaweedfs` (S3 on 8333) and the one-shot `seaweedfs-init` | `http://seaweedfs:8333`, `forcePathStyle: true` | `http://127.0.0.1:8333` | AWS SDK v3 `GetObject` and `ListObjectsV2` with the key of the service under test | `PROVIDER_S3` (`S3_ENDPOINT`) |
| oauth-google | `oauth` (mock-oauth2-server) | `http://oauth:8080/google` | `http://127.0.0.1:8082/google` | Discovery at `/google/.well-known/openid-configuration`, tokens at `/google/token` | `PROVIDER_OAUTH_GOOGLE` (`GOOGLE_ISSUER`) |
| sms-whatsapp | `wiremock` | `http://wiremock:8080/sms-whatsapp/twilio` and `/sms-whatsapp/whatsapp` | `http://127.0.0.1:8081/sms-whatsapp/...` | `POST /__admin/requests/find` and `GET /__admin/requests` | `PROVIDER_SMS_WHATSAPP` |
| aeat | `wiremock` | `http://wiremock:8080/aeat/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP` | same path on `127.0.0.1:8081` | `/__admin/requests` | `PROVIDER_AEAT` |
| accounting | `wiremock` | `http://wiremock:8080/accounting/{holded,a3,quickbooks}` | `http://127.0.0.1:8081/accounting/...` | `/__admin/requests` | `ACCOUNTING_URL` |
| aggregators | `wiremock` | `http://wiremock:8080/aggregators/{uber-eats,glovo,just-eat}` | `http://127.0.0.1:8081/aggregators/...` | `/__admin/requests` | `PROVIDER_AGGREGATORS` |
| google-business | `wiremock` | `http://wiremock:8080/google-business` | `http://127.0.0.1:8081/google-business/...` | `/__admin/requests` | `PROVIDER_GOOGLE_BUSINESS` |
| instagram | `wiremock` | `http://wiremock:8080/instagram` | `http://127.0.0.1:8081/instagram/...` | `/__admin/requests` | `PROVIDER_INSTAGRAM` |
| weather | `wiremock` (AEMET OpenData shapes) | `http://wiremock:8080/weather` | `http://127.0.0.1:8081/weather/...` | `/__admin/requests` | `PROVIDER_WEATHER` |
| fixtures | `wiremock` | `http://wiremock:8080/fixtures` | `http://127.0.0.1:8081/fixtures/...` | `/__admin/requests` | `PROVIDER_FIXTURES` |
| ocr | `wiremock` | `http://wiremock:8080/ocr` | `http://127.0.0.1:8081/ocr/...` | `/__admin/requests` | `PROVIDER_OCR` |
| claude-api | `wiremock` | `http://wiremock:8080/claude-api` | `http://127.0.0.1:8081/claude-api/...` | `/__admin/requests` | `PROVIDER_CLAUDE_API` |
| webpush | `push-sink` (own Node container, `mocks/push-sink`) | `http://push-sink:4030` | `http://127.0.0.1:4030` | `GET /captured` | `PROVIDER_WEBPUSH` (`PUSH_ENDPOINT_OVERRIDE`, tests only) |
| printer-sim | `printer-sim` (own Node container, `mocks/printer-sim`) | TCP `printer-sim:9100` (bar) and `printer-sim:9101` (kitchen), web `http://printer-sim:4020` | TCP `127.0.0.1:9100` and `9101`, web `https://printer.bp.localhost` | `GET /jobs` | `PROVIDER_PRINTER` (`PRINTER_HOST`) |

The blueprint text for T022 names `PROVIDER_SMS`, `PROVIDER_WHATSAPP` and `PROVIDER_CLAUDE`. This doc keeps the names of `docs/providers.md` (section 4 lists the conflict); the engineer settles it when T257 and T253 start.

The WireMock folders are named after the mock id, not after the vendor: Twilio and WhatsApp live in `sms-whatsapp`, AEMET in `weather`.

## Mailpit

Services send to `mailpit:1025` with no TLS and no login. Open the UI at `http://127.0.0.1:8025`. In e2e, list messages with `GET /api/v1/messages`, read one with `GET /api/v1/message/<ID>` and empty the inbox with `DELETE /api/v1/messages`.

## SeaweedFS S3

`seaweedfs/s3.json` has one identity per service that stores objects: catalog, content, reports, fiscal, procurement and ops. The access key is `bp-<service>` and the secret is `bp-<service>-dev-only`. These are dev-only values, public in this repo on purpose. The `seaweedfs-init` job creates the buckets `bp-photos`, `bp-exports` and `bp-invoices` on every `make up`, and it is safe to run twice. Real buckets and keys are a Part 2 task (T343).

## mock-oauth2-server (Google)

The issuer id is `google`. The mock builds the issuer URL from the host it is called on: `http://oauth:8080/google` inside the network and `http://127.0.0.1:8082/google` from the host. A service must use one of them for both discovery and token validation. Caddy also serves it at `https://oauth.bp.localhost/google` for the browser sign-in. Identity uses that same URL as `GOOGLE_ISSUER`: Caddy has the network alias `oauth.bp.localhost` and identity trusts the Caddy root certificate through `NODE_EXTRA_CA_CERTS`, so the browser and identity see one issuer.

To sign in with Google in the browser, the mock shows its own login form: type any user name, and in the claims box `{"email":"owner@barpraza.test","email_verified":true}` (or another seeded email).

`mocks/oauth2/config.json` returns a token with `email_verified: true` for two users. The token request picks the user through `scope`:

| Scope | `email` | `sub` |
| --- | --- | --- |
| `owner@barpraza.test` | owner@barpraza.test | owner |
| `cliente@barpraza.test` | cliente@barpraza.test | cliente |

The container has no shell, so it has no compose healthcheck. `make up` returns when it is running; it answers in a few seconds.

## WireMock

One WireMock serves nine providers. Each provider has its own folder, `mocks/wiremock/<mock id>/mappings`, mounted at `/home/wiremock/mappings/<mock id>`, and every stub path starts with `/<mock id>/`. A service points its base URL at `http://wiremock:8080/<mock id>/<vendor path>`.

Every provider has one happy and one error stub. A GET error stub answers on a path whose id is `error-case` (or on the location, order or competition named `error-case`). A POST error stub answers when the body contains `error-case`. Everything else on a POST gets the happy answer.

e2e reads what a service sent with `GET http://127.0.0.1:8081/__admin/requests` and filters with `POST /__admin/requests/find`. `DELETE /__admin/requests` empties the journal between tests. The inspector is the same admin API.

### Where the shapes come from

| Provider | Shape | Source |
| --- | --- | --- |
| aeat | `RegFactuSistemaFacturacion` answer and SOAP fault, POST on `/aeat/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP` | The AEAT files `SistemaFacturacion.wsdl` and `RespuestaSuministro.xsd` and `SuministroInformacion.xsd` (tikeV1.0 folder on `www2.agenciatributaria.gob.es`), plus the SOAPFault example in "Veri*Factu Descripción SWeb" 1.0.3. The element names, namespaces and enumerations are copied. The error uses code 4104 from that example. The invoice `S-9001` is accepted with errors, `S-9002` is rejected and `S-9003` gets a 503 |
| sms-whatsapp | Twilio Messages and the error 21211; WhatsApp Cloud API send and the error 131030 | Twilio and Meta public API documentation |
| google-business | Business Profile v4 `reviews` list and the standard Google error | Google public API documentation |
| instagram | Graph API `media` and `media_publish`, error code 100 | Meta public API documentation |
| weather | AEMET OpenData two-step answer (`datos` URL, then the forecast) | AEMET OpenData documentation. The forecast is a hand-written sample, not a recording |
| aggregators, Uber Eats | `GET /v2/eats/order/<id>` | Uber Eats public API documentation |
| claude-api | Messages API answer and `overloaded_error` | Anthropic API documentation |
| payments-sim | `payments-sim` (own Node container, `mocks/payments-sim`) | `http://payments-sim:4010` | API `http://127.0.0.1:4010`, hosted page `https://pay.bp.localhost/s/<id>` | `GET /v1/checkout-sessions/<id>` and the webhooks it sends | `PROVIDER_PAYMENTS` |
| stripe-mock | `stripe-mock` (stripe/stripe-mock, full profile only) | `http://stripe-mock:12111` | `http://127.0.0.1:12111` | Stripe API calls with any test key | `PROVIDER_PAYMENTS` |

Placeholders: Glovo and Just Eat partner APIs are not public, and no provider is chosen yet for fixtures and OCR. Their stubs carry a `metadata.note` saying the shape is a placeholder. The owning task (T250, T252, T255) replaces them from the partner documentation. The AEAT stub does not validate the request against the XSD and does not sign anything.

## Webhook simulator

`make hook p=<provider> e=<event>` posts `mocks/wiremock/<provider>/webhooks/<event>.json` to `HOOK_URL`, signed with HMAC-SHA256 over the raw body in the `X-Bp-Signature: sha256=<hex>` header. The secret is `HOOK_SECRET` (default `dev-hook-secret`).

```bash
HOOK_URL=http://127.0.0.1:9000/hook make hook p=aggregators e=uber-eats-order
```

The gateway does not exist yet, so its hook route does not exist either. `HOOK_URL` has no default for that reason: when the gateway route is built, set it to that route. Samples:

| Provider | Event | Shape |
| --- | --- | --- |
| aggregators | `uber-eats-order` | Uber Eats `orders.notification` |
| sms-whatsapp | `sms-status` | Twilio status callback fields (sent as JSON here, Twilio sends a form) |
| sms-whatsapp | `whatsapp-message` | WhatsApp Cloud API incoming text message |

The signature scheme is one common scheme for the whole stack. Each vendor signs differently (Twilio uses `X-Twilio-Signature`, Meta uses `X-Hub-Signature-256`), and the adapter task for each provider adds its real scheme when it builds the verifier. `make` is not installed on every machine: use `bash scripts/platform.sh hook <provider> <event>`.

## Delivery and WhatsApp simulator

`scripts/run-simulate.ts` plays a customer: it sends a signed order of a delivery platform, or a WhatsApp message, through the gateway. The first dish on sale is used.

```bash
docker compose --profile core --profile e2e run --rm --no-deps e2e node scripts/run-simulate.ts glovo <store id> <key typed in Canales>
bash scripts/platform.sh simulate-aggregator glovo
docker compose --profile core --profile e2e run --rm --no-deps e2e node scripts/run-simulate.ts whatsapp 34600111222 "Ola"
```

The platforms are `glovo`, `uber_eats` and `just_eat`. Their shapes are placeholders, because Glovo and Just Eat do not publish their APIs. All three sign with `t=<seconds>,v1=<HMAC-SHA256 of "<seconds>.<body>">` in `X-Glovo-Signature`, `X-Uber-Signature` or `X-Jet-Signature`, and an order older than five minutes is refused. WireMock answers with an error for the store `down-store`, and for an Instagram text with `error-case`.

Outgoing webhooks may only reach public https addresses. The test stack allows one more: `http://wiremock:8080/aggregators/webhook-receiver`.

## Payments simulator

Task: T023. `payments-sim` starts with `make up`. It keeps sessions in memory, so a restart forgets them. Card payments, Bizum and the wallets are parked for v1, and this is how `bp-payments` is tested without a provider.

| Call | What it does |
| --- | --- |
| `POST /v1/checkout-sessions` | Body `{ "amount_cents": 1250, "currency": "EUR", "method": "card", "return_url": "https://..." }`. `method` is `card`, `bizum`, `apple_pay` or `google_pay`; `return_url` is optional. Answers 201 with the session and its hosted `url` |
| `GET /v1/checkout-sessions/<id>` | The session, with status `open`, `paid` or `failed` |
| `POST /v1/refunds` | Body `{ "session_id": "...", "amount_cents": 250 }`. Without `amount_cents` it refunds what is left. Only a paid session can be refunded. Send an `Idempotency-Key` header and a repeated key returns the first result without refunding again |
| `GET /v1/webhook-samples` | A `valid`, a `replayed` and a `tampered` signed sample, to test that a receiver rejects the last two |

The hosted page at `https://pay.bp.localhost/s/<id>` has three buttons. Pagar sends `payment.succeeded`, Fallar sends `payment.failed`, and Pagar con 3DS shows a challenge first; Autenticar then pays and Rechazar fails. A refund sends `refund.succeeded`. A session takes one result only.

Webhooks go to `WEBHOOK_URL`, set in the shell as `PAYMENTS_SIM_WEBHOOK_URL`. It has no default because the gateway route that receives them does not exist yet: when it does, point it there. With no url nothing is sent. The body is JSON `{ id, type, created, data }` and the header is:

```
Signature: t=<unix seconds>,v1=<hex HMAC-SHA-256 of "<t>.<raw body>" with PAYMENTS_SIM_WEBHOOK_SECRET>
```

A receiver must recompute the HMAC over the raw body, compare in constant time and reject a timestamp older than five minutes. `PAYMENTS_SIM_WEBHOOK_SECRET` is a dev-only value in `compose.yaml`. The `replayed` sample has a correct signature with a timestamp one hour old, and the `tampered` sample changes the amount after signing.

`stripe-mock` is in the full profile (`make up-full`) at `http://stripe-mock:12111`. It validates requests against the Stripe OpenAPI spec and answers with fixed objects, for an optional Stripe adapter.

The image builds from `@barpraza/service-kit` on Verdaccio, so Verdaccio must be running before the first `make up`: run `docker compose up -d verdaccio` once. Run the tests of the simulator with `pnpm --dir mocks/payments-sim install` once and then `pnpm test`.

## Web Push simulator

Task: T024. Web Push is the real protocol. The VAPID keys are generated locally by `bash scripts/secrets.sh` (`make secrets`) into `secrets/vapid_public_key.txt` and `secrets/vapid_private_key.txt`, which are git-ignored. They are declared as the Docker secrets `vapid_public_key` and `vapid_private_key`. `push-sink` mounts only the public one, because it only checks the signature. The service that sends pushes (bp-notify, T212) mounts both. Running `make secrets` again keeps the keys.

`push-sink` stands in for the push service of a browser (FCM, Mozilla autopush), so tests need no browser.

| Call | What it does |
| --- | --- |
| `POST /subscriptions` | Creates a test subscription. The sink makes the key pair and the auth secret a browser would make. Answers 201 with `{ id, endpoint, keys: { p256dh, auth } }`, the shape a service stores |
| `POST /push/<id>` | The endpoint of that subscription. It checks `Authorization: vapid t=<jwt>,k=<public key>` (the key must be the local public key, the ES256 signature must verify and the token must not be expired), decrypts the `aes128gcm` body (RFC 8291) with the subscription keys and answers 201. A bad VAPID header is 401, an unknown subscription is 404 and a body that does not decrypt is 400 |
| `GET /captured` | Every request it accepted, oldest first, as `{ id, subscription_id, received_at, payload, ttl, topic, urgency, vapid_subject }`. `payload` is the decrypted text. Add `?subscription_id=<id>` to filter |
| `DELETE /captured` | Empties the list between tests |
| `GET /vapid-public-key` | `{ public_key }`, the key a browser needs as `applicationServerKey` |

`PUSH_ENDPOINT_OVERRIDE` is for tests only. When a service has it set, it sends every push to that url instead of the endpoint stored in the subscription, for example `PUSH_ENDPOINT_OVERRIDE=http://push-sink:4030/push/<id>`. Leave it empty in normal development.

The browser-side rule: real browsers still receive real pushes from the local VAPID keys in dev. A browser that opens the PWA subscribes with the local public key and gets its own endpoint from its real push service, and the service signs with the local private key. Nothing is mocked on that path. `push-sink` is only for automated tests and for services that are not talking to a browser.

The sink keeps everything in memory, so a restart forgets subscriptions and captures. To send to it, use `web-push` (npm) or any client that does RFC 8291 and RFC 8292. Run the tests of the sink with `pnpm --dir mocks/push-sink install` once, then `pnpm --dir mocks/push-sink test`.

## Printer simulator

Task: T024. `printer-sim` replaces the ESC/POS receipt printers and starts with `make up`. Each printer is a TCP port that takes the raw bytes a real printer takes. `PRINTERS=bar:9100,kitchen:9101` (in `compose.yaml`) lists the printer names and ports. The `print-bridge` container prints the comandas of the kitchen on port 9101. It is the program of `bridge/` in bp-hardware that will run in the bar: it asks bp-hardware for the next comanda through the gateway, with the token in `secrets/print_token_kitchen.txt`. `make seed` adds the kitchen printer with that token. The bar printer on port 9100 has no bridge yet.

One connection is one print job: the sink reads the bytes until the client closes the connection. It understands ESC @ (reset), ESC E (bold), ESC a (alignment), ESC d (feed), GS ! (size), GS ( k (QR code) and GS V (cut). Other commands are skipped. Text is read as UTF-8.

```bash
printf '\x1b@\x1bE\x01BAR PRAZA\n\x1bE\x001 x Pulpo\n\x1dV\x42\x00' | nc 127.0.0.1 9100
```

Open `https://printer.bp.localhost` to see the last 50 tickets of each printer, newest first, as text and as the PNG (384 pixels wide, like 58 mm paper). The page reloads every 5 seconds.

| Call | What it does |
| --- | --- |
| `GET /jobs` | The kept tickets as `{ id, printer, received_at, text, cut, lines, png_url }`, newest first. Add `?printer=<name>` for one printer (404 if it does not exist). `text` has one line per printed line, `[QR] <data>` for a QR code and `[cut]` at the end |
| `GET /jobs/<id>.png` | The ticket as a PNG |
| `DELETE /jobs` | Empties every printer between tests |
| `GET /printers` | `[{ name, state }]` |
| `POST /printers/<name>/state` | Body `{ "state": "online" }`, `"offline"` or `"paper_out"`. Answers 200 with the printer, 404 for an unknown name and 400 for another state |

A printer that is `offline` drops the connection as soon as it opens and prints nothing. A printer that is `paper_out` answers the status byte `0x72` (paper end) and prints nothing. `e2e/print-comanda.spec.ts` sets the state, sends an order, expects the warning on the console, sets `online` again and expects the comanda. Tickets already printed are kept. The simulator keeps tickets in memory, so a restart forgets them.

The image builds from `@barpraza/service-kit` on Verdaccio, like `payments-sim`. Run the tests with `pnpm --dir mocks/printer-sim install` once, then `pnpm --dir mocks/printer-sim test`.

## Tests

`make test-platform` runs `tests/mocks.test.ts` against the running containers: SMTP in and read back through the Mailpit API, put and get on each bucket with the AWS SDK, the Google discovery document and a token per user, one happy stub per provider, error stubs, and the AEMET two-step chain. `pnpm test` checks the files without Docker: compose, `s3.json`, every mapping folder, the hook simulator against a local receiver and this document.
