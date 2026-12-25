# Handover of Part 1

What the team of Part 2 needs to move the system to the cloud: every setting, every secret and every simulated provider. This file has names and never values.

It is written by `make handover` from `env/*.env.example`, `compose.yaml`, `docs/providers.md` and `scripts/contract-suites.ts`. Do not edit it by hand: a test fails when it is not up to date.

## 1. Simulated providers

One row per mock. In Part 2 the switch of the provider changes from `mock` to `real`, and the real adapter has to pass the same contract suite.

| Mock | Service | Port | Adapter | Runs as | Contract suite | Real provider | Task |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mail | bp-notify (bp-identity sends invitations until T210 takes over) | `bp-notify: src/ports/mail.ts` | `bp-notify/src/adapters/providers/smtp-mail.ts` | Mailpit | `bp-notify/test/mail-contract.test.ts` | Amazon SES in an EU region (T342) | T342 |
| s3 | bp-catalog, bp-content, bp-reports, bp-fiscal, bp-procurement, bp-ops | `ObjectStore`, `src/ports/object-store.ts` | `bp-catalog/src/adapters/storage/s3.ts` | SeaweedFS | `bp-catalog/test/storage.seaweedfs.test.ts` | Amazon S3 in an EU region (T343) | T343 |
| oauth-google | bp-identity | `bp-identity: src/ports/oidc.ts` | `bp-identity/src/auth/google-oidc.ts` | mock-oauth2-server (issuer `google`) | `bp-identity/test/auth/google-oidc.test.ts`, `bp-identity/test/auth/google-oidc-hardening.test.ts` | Google OAuth 2.0 / OIDC (T345) | T345 |
| sms-whatsapp | bp-notify sends both and takes their webhooks, bp-channels keeps the conversations | `SmsSender`, `bp-notify: src/ports/sms.ts`, and `WhatsappSender`, `src/ports/whatsapp.ts` | `bp-notify/src/adapters/providers/twilio-sms.ts`, `bp-notify/src/adapters/providers/whatsapp-cloud.ts` | WireMock `mocks/wiremock/sms-whatsapp` | `bp-notify/test/contract/sms.contract.test.ts`, `bp-notify/test/contract/whatsapp.contract.test.ts` | Twilio or Meta WhatsApp Cloud API (T349) | T349 |
| aeat | bp-fiscal | `AeatClient`, `src/ports/aeat.ts` | `bp-fiscal/src/adapters/aeat-soap.ts` | WireMock `mocks/wiremock/aeat` | `bp-fiscal/test/contract/aeat.contract.test.ts` | AEAT Veri*factu preproduction, then production (T350, T351) | T350, T351 |
| accounting | bp-fiscal | `AccountingExporter`, `src/ports/accounting.ts` | `bp-fiscal/src/adapters/accounting-http.ts` | WireMock `mocks/wiremock/accounting` (a period that starts in 1999 answers 503) | `bp-fiscal/test/unit/accounting-http.test.ts` | Holded, A3 and QuickBooks APIs (to choose in P20) | P20 |
| aggregators | bp-channels | `DeliveryProvider`, `src/ports/delivery-provider.ts` | `bp-channels/src/adapters/delivery-http.ts` | WireMock `mocks/wiremock/aggregators` | `bp-channels/test/contract/aggregators.contract.test.ts` | Glovo, Uber Eats and Just Eat partner APIs (T352) | T352 |
| google-business | bp-venue (dev), bp-growth (P20) | `BusinessListing`, `src/ports/business-listing.ts` | `bp-venue/src/adapters/google-business.ts` | WireMock `mocks/wiremock/google-business` | `bp-venue/test/contract/google-business.contract.test.ts` | Google Business Profile API (T353) | T353 |
| instagram | bp-content (dev), bp-growth (P20) | `SocialNetwork`, `src/ports/social-network.ts` | `bp-content/src/adapters/instagram.ts` | WireMock `mocks/wiremock/instagram` | `bp-content/test/contract/instagram.contract.test.ts` | Instagram Graph API (T354) | T354 |
| weather | bp-intel | `WeatherProvider`, `src/ports/providers.ts` | `bp-intel/src/adapters/weather-http.ts` | WireMock `mocks/wiremock/weather` | `bp-intel/test/contract/weather.contract.test.ts` | AEMET OpenData (T355) | T355 |
| fixtures | bp-intel | `FixturesProvider`, `src/ports/providers.ts` | `bp-intel/src/adapters/fixtures-http.ts` | WireMock `mocks/wiremock/fixtures` | `bp-intel/test/contract/fixtures.contract.test.ts` | To choose in T356; blueprint names none | T356 |
| ocr | bp-procurement | `Ocr`, `src/ports/invoice-files.ts` | `bp-procurement/src/adapters/ocr-http.ts` | WireMock `mocks/wiremock/ocr` | `bp-procurement/test/contract/ocr.contract.test.ts` | To choose in T357; blueprint names none | T357 |
| claude-api | bp-intel | `LlmClient`, `src/ports/providers.ts` | `bp-intel/src/adapters/claude-llm.ts` | WireMock `mocks/wiremock/claude-api` | `bp-intel/test/contract/claude.contract.test.ts` | Anthropic Claude API (T358) | T358 |
| payments-sim | bp-payments | `bp-payments: src/ports/payment-provider.ts` | `bp-payments/src/infrastructure/payments-sim.ts` | payments-sim | `bp-payments/test/unit/payments-sim.test.ts` | Stripe or Redsys, decided in ADR 0103 (T346) | T346, T347 |
| stripe-mock | bp-payments | same port as payments-sim | none | stripe/stripe-mock | none | Stripe (only if Stripe is picked) | T346, T347 |
| webpush | bp-notify | `PushSender`, `src/ports/push.ts` | `bp-notify/src/adapters/providers/web-push-sender.ts` | push-sink (local VAPID keys) | `bp-notify/test/web-push-sender.test.ts` | Real push services with production VAPID keys (T348) | T348 |
| printer-sim | bp-hardware | ESC/POS over TCP, `bp-hardware: bridge/printer.ts` | `bp-hardware/bridge/printer.ts` | printer-sim (TCP 9100) | `bp-hardware/test/bridge-printer.test.ts` | The bar's own ESC/POS printer through a print bridge (T359) | T359 |
| npm-registry | bp-shared, bp-platform | none (`.npmrc` and CI) | none | Verdaccio | none | GitHub Packages (T341) | T341 |
| secrets | bp-platform (`make secrets`), service-kit config | none (service-kit config loader) | none | `.env` files and Docker secrets | none | AWS Secrets Manager (T344) | T344 |

Three rows have no contract suite. `npm-registry` and `secrets` are not called by any service. `stripe-mock` has no adapter: online payments were built against `payments-sim`, so if Stripe is chosen, T346 writes its adapter and runs the suite of `payments-sim` on it.

### Run every contract suite

```powershell
make contracts
```

It runs the 16 suites with `CONTRACT_TARGET=mock`, needs Docker, the package registry that `make up` starts (`verdaccio`) and the repos of the services next to this one, and writes the result in `e2e/artifacts`. A suite that does not run counts as failed. The `contracts` job of the `system` workflow runs it every night.

## 2. Secrets

`make secrets` makes a new value for each one on every computer, in `secrets/`, which git ignores. In Part 2 they move to the secret store of the cloud (T344), with new values. More in `docs/secrets.md`.

| Secret | Used by |
| --- | --- |
| `channels_encryption_key` | channels |
| `db_migrator_password_booking` | booking-migrate, booking |
| `db_migrator_password_catalog` | catalog-migrate, catalog |
| `db_migrator_password_channels` | channels-migrate, channels |
| `db_migrator_password_content` | content-migrate, content |
| `db_migrator_password_customers` | customers-migrate, customers |
| `db_migrator_password_fiscal` | fiscal-migrate, fiscal |
| `db_migrator_password_growth` | growth-migrate, growth |
| `db_migrator_password_hardware` | hardware-migrate, hardware |
| `db_migrator_password_identity` | identity-migrate, identity |
| `db_migrator_password_intel` | intel-migrate, intel |
| `db_migrator_password_inventory` | inventory-migrate, inventory |
| `db_migrator_password_notify` | notify-migrate, notify |
| `db_migrator_password_ops` | ops-migrate, ops |
| `db_migrator_password_ordering` | ordering-migrate, ordering |
| `db_migrator_password_payments` | payments-migrate, payments |
| `db_migrator_password_procurement` | procurement-migrate, procurement |
| `db_migrator_password_reports` | reports-migrate, reports |
| `db_migrator_password_staffing` | staffing-migrate, staffing |
| `db_migrator_password_venue` | venue-migrate, venue |
| `db_password_booking` | booking |
| `db_password_catalog` | catalog |
| `db_password_channels` | channels |
| `db_password_content` | content |
| `db_password_customers` | customers |
| `db_password_fiscal` | fiscal |
| `db_password_growth` | growth |
| `db_password_hardware` | hardware |
| `db_password_identity` | identity |
| `db_password_intel` | intel |
| `db_password_inventory` | inventory |
| `db_password_monitor` | lgtm |
| `db_password_notify` | notify |
| `db_password_ops` | ops |
| `db_password_ordering` | ordering |
| `db_password_payments` | payments |
| `db_password_procurement` | procurement |
| `db_password_reports` | reports |
| `db_password_staffing` | staffing |
| `db_password_venue` | venue |
| `gateway_internal_key` | gateway, identity, venue, realtime, catalog, ordering, payments, reports, notify, customers, content, ops, inventory, fiscal, growth, booking, staffing, hardware, channels, intel, procurement |
| `gift_card_code_secret` | growth |
| `jwt_active_kid` | identity |
| `jwt_public_keys` | gateway |
| `jwt_signing_keys` | identity |
| `magic_link_code_pepper` | identity |
| `mfa_secret_key` | identity |
| `mysql_root_password` | mysql, fiscal-grants |
| `print_token_kitchen` | hardware, print-bridge |
| `service_client_secret_booking` | identity, booking |
| `service_client_secret_channels` | identity, channels |
| `service_client_secret_content` | identity, content |
| `service_client_secret_customers` | identity, customers |
| `service_client_secret_growth` | identity, growth |
| `service_client_secret_identity` | identity |
| `service_client_secret_intel` | identity, intel |
| `service_client_secret_notify` | identity, notify |
| `service_client_secret_ops` | identity, ops |
| `service_client_secret_ordering` | identity, ordering |
| `service_client_secret_payments` | identity, payments |
| `service_client_secret_procurement` | identity, procurement |
| `service_client_secret_reports` | identity, reports-migrate, reports |
| `service_client_secret_scheduler` | identity, scheduler |
| `service_client_secret_staffing` | identity, staffing |
| `service_client_secret_venue` | identity, venue |
| `sms_auth_token` | notify |
| `vapid_private_key` | notify |
| `vapid_public_key` | push-sink, notify |
| `whatsapp_app_secret` | notify |
| `whatsapp_verify_token` | notify |

## 3. Settings

Names that end in `_FILE` hold the path of a secret of section 2, not its value. The example value of each setting is in `env/<service>.env.example`.

| Setting | What it is | Used by |
| --- | --- | --- |
| `A3_COMPANY_CODE` | Five digit company code of the A3 file | fiscal |
| `ACCOUNTING_URL` | Accounting mock (Holded, A3, QuickBooks), used with PROVIDER_ACCOUNTING=api: the export posts to <this address>/<target> | fiscal |
| `AEAT_QR_URL` | AEAT address the QR of a ticket points to | fiscal |
| `AEAT_URL` | AEAT Veri*factu SOAP address: the WireMock mock in Part 1 | fiscal |
| `AGGREGATORS_URL` | Glovo, Uber Eats and Just Eat, answered by WireMock | channels |
| `ANALYTICS_ERRORS_PER_IP_PER_MINUTE` | Browser errors one client address may send per minute; high here for the same reason | reports |
| `ANALYTICS_EVENTS_PER_IP_PER_MINUTE` | Steps of the public web one client address may send per minute; high here because the local stack gets every test from one address | reports |
| `BOOKING_URL` | Booking, which gives the waitlist entries of a customer for the export | customers, ordering |
| `BOOKING_WRITES_PER_IP_PER_MINUTE` | Reservations, sign-ups and waitlist entries one client address may send per minute; high here because the local stack gets every test from one address | booking |
| `CARD_SETUP_RETURN_URL` | Where the setup page sends the customer back after saving a card (Pago guardado in Cuenta) | payments |
| `CATALOG_URL` | Where the menu of the channels comes from | channels, intel, inventory, ordering, procurement |
| `CHANNELS_ENCRYPTION_KEY_FILE` | Key that encrypts the keys of the channels and the secrets of the webhooks (Docker secret) | channels |
| `CHANNELS_URL` | Channels, which gives the WhatsApp conversations of a customer for the export | customers |
| `CLAUDE_API_URL` | Text draft mock | intel |
| `CLAUDE_DAILY_TOKENS` | Tokens a venue may spend on drafts in a day | intel |
| `CLICKHOUSE_PASSWORD` | ClickHouse password, dev only | reports |
| `CLICKHOUSE_URL` | ClickHouse HTTP endpoint with the dev-only reports user set on the clickhouse service | reports |
| `CLICKHOUSE_USER` | ClickHouse user, dev only | reports |
| `CONTENT_URL` | Agenda events, to check the ones a guest signs up for | booking, intel |
| `COOKIE_NAME_PREFIX` | Host-locked cookies, as identity sets them | gateway, identity |
| `COOKIE_SECURE` | Cookies travel over HTTPS only (Caddy terminates TLS) | identity |
| `CORS_ORIGINS` | Browser origins allowed to call the API | identity |
| `CSRF_ALLOWED_ORIGINS` | Origins allowed to send writes with the CSRF token (comma separated) | booking, catalog, channels, content, customers, fiscal, gateway, growth, hardware, identity, intel, inventory, notify, ops, payments, procurement, realtime, staffing, venue |
| `CUSTOMER_PHONE_PEPPER` | Dev-only key for the phone hash; production reads it from the secret store | customers |
| `CUSTOMER_URL` | Where the public site is served, used in customer password-reset emails | identity |
| `CUSTOMERS_URL` | Customers, which opens the erasure of a deleted account | identity |
| `DB_CONNECTION_LIMIT` | Maximum connections in the pool | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `DB_HOST` | MySQL host in the compose network | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `DB_NAME` | This service's own database | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `DB_PASSWORD_FILE` | Database password file (Docker secret db_password_booking) | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `DB_PORT` | MySQL port | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `DB_USER` | This service's own database user | booking, catalog, channels, content, customers, fiscal, growth, hardware, identity, intel, inventory, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `EXPORT_RETENTION_DAYS` | Days that an accounting file is kept. DEMO, pendiente de confirmar | fiscal |
| `FIXTURES_URL` | Football fixtures mock | intel |
| `GATEWAY_INTERNAL_KEY_FILE` | Gateway internal key file, shared by the gateway and every service (Docker secret) | every service |
| `GIFT_CARD_CODE_SECRET_FILE` | Key that encrypts the codes of the gift cards (Docker secret) | growth |
| `GIFT_CARD_CODES_PER_IP_PER_MINUTE` | Codes one client address may try per minute; high here for the same reason | growth |
| `GIFT_CARD_ORDERS_PER_IP_PER_MINUTE` | Gift cards one client address may order per minute; high here because the local stack gets every test from one address | growth |
| `GIFT_MESSAGE_RETENTION_DAYS` | Days that the message of a gift card is kept after it is used up or expires. DEMO, pendiente de confirmar | growth |
| `GOOGLE_BUSINESS_URL` | The bar in Google Business, answered by WireMock | venue |
| `GOOGLE_CLIENT_ID` | Google client id, also the audience of the mock's ID tokens | identity |
| `GOOGLE_CLIENT_SECRET` | Dev-only secret: the mock accepts any value. P20 stores the real one as a cloud secret | identity |
| `GOOGLE_ISSUER` | Google issuer: mock-oauth2-server through Caddy, the same URL the browser uses | identity |
| `GOOGLE_REDIRECT_URI` | Page of the panel that Google sends the person back to. Google refuses the code when it is not the same here | identity |
| `GOOGLE_REVIEW_URL` | Page of Google where a customer writes a review of the bar | growth |
| `GROWTH_URL` | Growth, which gives the stamps, codes and ratings of a customer for the export | customers, ordering |
| `GUEST_RETENTION_MONTHS` | Months that the record of a guest is kept after the last order. DEMO, pendiente de confirmar | customers |
| `IDENTITY_URL` | Where booking gets its service tokens | booking, channels, content, customers, growth, intel, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `INSTAGRAM_URL` | The Instagram account of the bar, answered by WireMock | content |
| `INVENTORY_RESERVE` | Stock step of the order saga: on asks bp-inventory to hold the recipes of the order, off reserves at once | ordering |
| `INVENTORY_URL` | Inventory, for the stock and recipes behind the prep list | intel, procurement |
| `ISSUER_NAME` | Name of the bar on the AEAT records | fiscal |
| `ISSUER_NIF` | Tax id of the bar, the issuer of every invoice | fiscal |
| `JWKS_URL` | Identity's public keys, used to verify staff and service tokens | booking, catalog, channels, content, customers, fiscal, gateway, growth, hardware, intel, inventory, notify, ops, ordering, payments, procurement, realtime, reports, staffing, venue |
| `JWT_ACTIVE_KID_FILE` | Key id used to sign new tokens (Docker secret) | identity |
| `JWT_ISSUER` | Issuer the access tokens must carry | every service |
| `JWT_SIGNING_KEYS_FILE` | JWK set with the ES256 signing keys (Docker secret) | identity |
| `LOG_LEVEL` | fatal, error, warn, info, debug, trace or silent | every service |
| `MAGIC_LINK_CODE_PEPPER_FILE` | Pepper for magic link codes (Docker secret) | identity |
| `MAIL_SMTP_HOST` | Mailpit catches every email | identity |
| `MAIL_SMTP_PORT` | Mailpit SMTP port | identity |
| `MFA_SECRET_KEY_FILE` | Key that encrypts the authenticator secrets (Docker secret) | identity |
| `NODE_ENV` | development, test or production | every service |
| `NOTIFY_URL` | Sends the SMS of a reservation and the notice of the waitlist | booking, customers, growth, identity, procurement |
| `OCR_URL` | Invoice reading mock | procurement |
| `ONLINE_PAYMENT_TIMEOUT_SECONDS` | Seconds an online order waits for its payment before it is cancelled with payment_timeout | ordering |
| `OPS_URL` | Feature flags of the venue | channels, content, growth, intel, inventory, notify, procurement, reports, venue |
| `ORDERING_URL` | Where the orders of the channels go | channels, customers, ops, payments, reports |
| `ORDERS_PER_IP_PER_HOUR` | Orders one client address may place per hour; the local stack gets every test from one address, so it is high | ordering |
| `OWNER_FACTOR_EXEMPT` | Local demo and tests only: owners who sign in without a second factor. Empty everywhere else | identity |
| `PANEL_URL` | Where the panel is served, used in password-reset emails | identity, staffing |
| `PAYMENTS_RETURN_URL` | Where the provider page sends the customer back after paying | payments |
| `PAYMENTS_SIM_URL` | Base URL of the payments simulator API | payments |
| `PAYMENTS_SIM_WEBHOOK_SECRET` | Shared secret of the X-Sim-Signature webhook signature (same value as payments-sim) | payments |
| `PAYMENTS_URL` | Payments, which gives the payments and saved cards of a customer for the export | customers, growth, ops |
| `POLICY_VERSION` | Version of the privacy policy that a consent accepts | customers |
| `PORT` | HTTP port inside the container | every service |
| `PROVIDER_ACCOUNTING` | Accounting export: file (CSV or A3 file in the bucket) or api (posts to the accounting mock) | fiscal |
| `PROVIDER_AEAT` | AEAT provider: mock in Part 1, real only in P20 | fiscal |
| `PROVIDER_AGGREGATORS` | AGGREGATORS provider: mock in Part 1, real only in P20 | channels |
| `PROVIDER_CLAUDE_API` | CLAUDE_API provider: mock in Part 1, real only in P20 | intel |
| `PROVIDER_FIXTURES` | FIXTURES provider: mock in Part 1, real only in P20 | intel |
| `PROVIDER_GOOGLE_BUSINESS` | GOOGLE_BUSINESS provider: mock in Part 1, real only in P20 | growth, venue |
| `PROVIDER_INSTAGRAM` | INSTAGRAM provider: mock in Part 1, real only in P20 | content, growth |
| `PROVIDER_MAIL` | MAIL provider: mock in Part 1, real only in P20 | identity, notify |
| `PROVIDER_OAUTH_GOOGLE` | OAUTH_GOOGLE provider: mock in Part 1, real only in P20 | identity |
| `PROVIDER_OCR` | OCR provider: mock in Part 1, real only in P20 | procurement |
| `PROVIDER_PAYMENTS` | PAYMENTS provider: mock in Part 1, real only in P20 | payments |
| `PROVIDER_PRINTER` | PRINTER provider: mock in Part 1, real only in P20 | hardware |
| `PROVIDER_S3` | S3 provider: mock in Part 1, real only in P20 | catalog, content, fiscal, ops, procurement, reports |
| `PROVIDER_SMS_WHATSAPP` | SMS_WHATSAPP provider: mock in Part 1, real only in P20 | channels, notify |
| `PROVIDER_WEATHER` | WEATHER provider: mock in Part 1, real only in P20 | intel |
| `PROVIDER_WEBPUSH` | WEBPUSH provider: mock in Part 1, real only in P20 | notify |
| `PUBLIC_SITE_URL` | The public site the table QR codes open | booking |
| `PUBLIC_URL` | Base URL of the public site, for the event links in calendar files | content, customers |
| `PUBLIC_WEBHOOKS_URL` | Public address of the webhooks, part of the signature of the SMS receipts | notify |
| `QR_ORDERS_PER_IP_PER_HOUR` | Table orders one client address may place per hour; the tables of a bar can share its wifi | ordering |
| `QR_ORDERS_PER_TOKEN_PER_HOUR` | Orders one table QR may place per hour; high for the tests of the local stack | ordering |
| `QR_READS_PER_IP_PER_MINUTE` | QR reads one client address may do per minute; the local stack gets every test from one address, so it is high | booking |
| `RABBITMQ_URL` | RabbitMQ on vhost bp with this service's dev-only broker user | every service |
| `RATE_LIMIT_PER_MINUTE` | Requests per minute and IP in each route group | gateway |
| `REMOVED_CARD_RETENTION_DAYS` | Days that a removed card is kept after the provider deletes it. DEMO, pendiente de confirmar | payments |
| `REPORTS_URL` | Reports, for the units sold | intel |
| `RESERVATION_CAPACITY` | People the bar takes in reservations at the same time | booking |
| `RETENTION` | Daily clean-up of old personal data: on or off (docs/privacy/retention.md) | customers, fiscal, growth, identity, notify, ops, ordering, payments |
| `ROUTE_OVERRIDES` | Prefixes moved to another upstream without editing the table, such as /venue=venue | gateway |
| `ROUTE_TABLE` | Route table mounted from gateway/routes.yaml | gateway |
| `S3_ACCESS_KEY` | Dev-only key of the fiscal identity in seaweedfs/s3.json | fiscal, ops, procurement |
| `S3_ACCESS_KEY_ID` | Dev-only key of the catalog identity in seaweedfs/s3.json | catalog, content, customers |
| `S3_BUCKET` | Bucket of the dish photos | catalog, content, customers, fiscal, ops, procurement |
| `S3_ENDPOINT` | Object storage the service reads and writes inside the compose network | catalog, content, customers, fiscal, ops, procurement |
| `S3_PUBLIC_ENDPOINT` | Address the browser uploads to with the signed URL, served by Caddy | catalog, content, fiscal, ops, procurement |
| `S3_SECRET_ACCESS_KEY` | Dev-only secret of the catalog identity in seaweedfs/s3.json | catalog, content, customers |
| `S3_SECRET_KEY` | Dev-only secret of the fiscal identity | fiscal, ops, procurement |
| `SAGA_SWEEP_MS` | How often the saga sweeper fails sagas whose step passed its 10 s deadline, in ms | ordering |
| `SECRETS_SOURCE` | Where secrets come from: file (Docker secrets in /run/secrets) or aws (Part 2) | every service |
| `SEED_PRINT_TOKEN_FILE` | Token of the kitchen print bridge, which make seed gives to the kitchen printer (Docker secret) | hardware |
| `SERVICE_CLIENT_SCOPES` | Service clients allowed to ask for tokens, with their scopes | identity |
| `SERVICE_CLIENT_SECRET_FILE` | Client secret of booking (Docker secret) | booking, channels, content, customers, growth, intel, notify, ops, ordering, payments, procurement, reports, staffing, venue |
| `SERVICE_CLIENT_SECRETS_DIR` | Folder of the service_client_secret_<client> Docker secrets | identity |
| `SERVICE_NAME` | Service name used in logs and traces | every service |
| `SMS_AUTH_TOKEN_FILE` | Key that signs the SMS receipts (Docker secret) | notify |
| `SMS_URL` | Twilio Messages, answered by WireMock | notify |
| `STAFF_NAME_RETENTION_YEARS` | Years that the name of former staff is kept, for the working-time record. DEMO, pendiente de confirmar | identity |
| `SUBMIT_POLL_MS` | Milliseconds between two rounds that send pending records to the AEAT | fiscal |
| `SWEEP_MS` | How often waiting erasures are checked, in ms (the local stack checks fast so the walkthrough is short) | customers |
| `TRUST_PROXY` | Two reverse proxies (Caddy, then the gateway) in front of identity | identity |
| `UPSTREAM_TIMEOUT_MS` | A slower upstream is cut and answers 503 | gateway |
| `VALKEY_URL` | Valkey, where revoked sessions and request limits are kept | booking, catalog, channels, content, customers, gateway, growth, hardware, identity, intel, inventory, ops, ordering, payments, procurement, realtime, reports, staffing, venue |
| `VAPID_PRIVATE_KEY_FILE` | VAPID private key for Web Push (Docker secret) | notify |
| `VAPID_PUBLIC_KEY_FILE` | VAPID public key for Web Push (Docker secret) | notify |
| `VAPID_SUBJECT` | Contact written in the VAPID token | notify |
| `VENUE_ID` | The venue whose tables have QR codes | booking, catalog, channels, content, customers, fiscal, growth, hardware, intel, ops, ordering, procurement, staffing, venue |
| `VENUE_URL` | Where booking reads the tables | booking, ordering |
| `WEATHER_MUNICIPALITY` | Municipality of the forecast (INE code) | intel |
| `WEATHER_URL` | Weather mock with the shape of AEMET OpenData | intel |
| `WEBHOOK_TEST_ORIGIN` | Test stack only: the one address without https that webhooks may reach. It is refused in production | channels |
| `WHATSAPP_APP_SECRET_FILE` | Key that signs the webhooks of WhatsApp (Docker secret) | notify |
| `WHATSAPP_URL` | WhatsApp mock with the shape of the Cloud API, ending in the id of the sending phone | notify |
| `WHATSAPP_VERIFY_TOKEN_FILE` | Word WhatsApp sends once to check the address of the webhook (Docker secret) | notify |
