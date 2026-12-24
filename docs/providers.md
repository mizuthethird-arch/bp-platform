# External providers

Task: T005. Part 1 opens no cloud or provider account. This table is the only list of external accounts; if a provider is not here, add a row before writing code for it (ADR-005).

## 1. Providers that need an account or a login (T005.01)

| # | Provider need | Why the bar needs it |
| --- | --- | --- |
| 1 | Email | Magic links, password reset, invitations, order emails |
| 2 | Object storage (S3 API) | Dish photos, exports, invoices |
| 3 | Secrets store | Keys and passwords outside the code |
| 4 | Google sign-in (OAuth/OIDC) | "Continuar con Google" for customers and staff |
| 5 | Online payments (card, Bizum, wallets) | Parked for v1; built and tested against simulators |
| 6 | Web Push | "Tu pedido está listo" |
| 7 | SMS and WhatsApp | Ready-order fallback, WhatsApp messages |
| 8 | AEAT Veri*factu | Fiscal records, only if the app issues tickets (T003) |
| 9 | Delivery aggregators (Glovo, Uber Eats, Just Eat) | Orders from platforms |
| 10 | Google Business Profile | Opening hours and reviews |
| 11 | Instagram | Scheduled posts |
| 12 | Weather | Demand forecast |
| 13 | Football fixtures | Agenda and demand forecast |
| 14 | Supplier invoice OCR | Read supplier invoices |
| 15 | Claude API | Menu text drafts and assistant |
| 16 | ESC/POS receipt printers | Kitchen and bar tickets (no account, but real hardware) |
| 17 | npm registry for `@barpraza/*` | Shared packages |

Not providers: the card terminal (amount typed by hand, no integration), maps and Instagram links (plain links), phone calls and calendar files (device features), Caddy local TLS (internal CA).

## 2. Owner, port, switch and mock id (T005.02)

One row per mock id from the blueprint (`DETAIL.mocks`). "Dev task" is the Part 1 task that builds the port and its mock adapter; "P20 task" connects the real provider. A path shown as "set in Txxx" means the blueprint names the port but not its file yet; that task chooses the path and updates this row.

| Mock id | Owning service | Port | Switch | Part 1 mock | Part 2 candidate | Dev task | P20 task |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mail | bp-notify (bp-identity sends invitations until T210 takes over) | `bp-notify: src/ports/mail.ts` | `PROVIDER_MAIL` | Mailpit | Amazon SES in an EU region (T342) | T211 (mock stack T022) | T342 |
| s3 | bp-catalog, bp-content, bp-reports, bp-fiscal, bp-procurement, bp-ops | `ObjectStore`, `src/ports/object-store.ts` | `PROVIDER_S3` | SeaweedFS | Amazon S3 in an EU region (T343) | T103 (T201, T122) | T343 |
| oauth-google | bp-identity | `bp-identity: src/ports/oidc.ts` | `PROVIDER_OAUTH_GOOGLE` | mock-oauth2-server (issuer `google`) | Google OAuth 2.0 / OIDC (T345) | T046 | T345 |
| sms-whatsapp | bp-notify sends both and takes their webhooks, bp-channels keeps the conversations | `SmsSender`, `bp-notify: src/ports/sms.ts`, and `WhatsappSender`, `src/ports/whatsapp.ts` | `PROVIDER_SMS_WHATSAPP` | WireMock `mocks/wiremock/sms-whatsapp` | Twilio or Meta WhatsApp Cloud API (T349) | T257, T243 | T349 |
| aeat | bp-fiscal | `AeatClient`, `src/ports/aeat.ts` | `PROVIDER_AEAT` | WireMock `mocks/wiremock/aeat` | AEAT Veri*factu preproduction, then production (T350, T351) | T220 | T350, T351 |
| accounting | bp-fiscal | `AccountingExporter`, `src/ports/accounting.ts` | `PROVIDER_ACCOUNTING` (`file` writes a CSV or A3 file to `bp-exports`, `api` posts to `ACCOUNTING_URL`) | WireMock `mocks/wiremock/accounting` (a period that starts in 1999 answers 503) | Holded, A3 and QuickBooks APIs (to choose in P20) | T221 | P20 |
| aggregators | bp-channels | `DeliveryProvider`, `src/ports/delivery-provider.ts` | `PROVIDER_AGGREGATORS` | WireMock `mocks/wiremock/aggregators` | Glovo, Uber Eats and Just Eat partner APIs (T352) | T250 | T352 |
| google-business | bp-venue (dev), bp-growth (P20) | `BusinessListing`, `src/ports/business-listing.ts` | `PROVIDER_GOOGLE_BUSINESS` | WireMock `mocks/wiremock/google-business` | Google Business Profile API (T353) | T241 | T353 |
| instagram | bp-content (dev), bp-growth (P20) | `SocialNetwork`, `src/ports/social-network.ts` | `PROVIDER_INSTAGRAM` | WireMock `mocks/wiremock/instagram` | Instagram Graph API (T354) | T258 | T354 |
| weather | bp-intel | `WeatherProvider`, `src/ports/providers.ts` | `PROVIDER_WEATHER` | WireMock `mocks/wiremock/weather` | AEMET OpenData (T355) | T252 | T355 |
| fixtures | bp-intel | `FixturesProvider`, `src/ports/providers.ts` | `PROVIDER_FIXTURES` | WireMock `mocks/wiremock/fixtures` | To choose in T356; blueprint names none | T252 | T356 |
| ocr | bp-procurement | `Ocr`, `src/ports/invoice-files.ts` | `PROVIDER_OCR` | WireMock `mocks/wiremock/ocr` | To choose in T357; blueprint names none | T255 | T357 |
| claude-api | bp-intel | `LlmClient`, `src/ports/providers.ts` | `PROVIDER_CLAUDE_API` | WireMock `mocks/wiremock/claude-api` | Anthropic Claude API (T358) | T253 | T358 |
| payments-sim | bp-payments | `bp-payments: src/ports/payment-provider.ts` | `PROVIDER_PAYMENTS` | payments-sim | Stripe or Redsys, decided in ADR 0103 (T346) | T222 (T023) | T346, T347 |
| stripe-mock | bp-payments | same port as payments-sim | `PROVIDER_PAYMENTS` | stripe/stripe-mock | Stripe (only if Stripe is picked) | T222 (T023) | T346, T347 |
| webpush | bp-notify | `PushSender`, `src/ports/push.ts` | `PROVIDER_WEBPUSH` | push-sink (local VAPID keys) | Real push services with production VAPID keys (T348) | T212 (T024) | T348 |
| printer-sim | bp-hardware | ESC/POS over TCP, `bp-hardware: bridge/printer.ts` | `PROVIDER_PRINTER` | printer-sim (TCP 9100) | The bar's own ESC/POS printer through a print bridge (T359) | T232 (T024) | T359 |
| npm-registry | bp-shared, bp-platform | none (`.npmrc` and CI) | `PROVIDER_NPM_REGISTRY` | Verdaccio | GitHub Packages (T341) | T013 | T341 |
| secrets | bp-platform (`make secrets`), service-kit config | none (service-kit config loader) | `SECRETS_SOURCE` (`file` in Part 1, `aws` in T344) | `.env` files and Docker secrets | AWS Secrets Manager (T344) | T025 | T344 |

Switch values are `mock` or `real`, with `mock` as the default in every `.env` (ADR-005). `PROVIDER_PAYMENTS` is shared by both payment mocks and the blueprint lists `sim|stripe|redsys` for it in T222; T222 must reconcile that with ADR-005.

## 3. Part 2 candidates and selection criteria (T005.03)

No account is opened, and no candidate is final, until its P20 task. Domain, hosting and mail-provider choices move to P17. Judge every candidate by the same three criteria, and record the answer in the P20 task:

| Criterion | Question |
| --- | --- |
| EU region | Is data stored and processed in the EU (Spain or Ireland preferred)? If not, what does the privacy notice (T039) say? |
| Cost | What does the bar's volume cost per month? Read the current price page when the task starts; this doc holds no prices. |
| Sandbox | Is there a free sandbox or test environment that passes the same contract suite as the mock (T340)? |

Rules: a candidate without a sandbox needs the owner's written approval before it is chosen. Card data never touches Bar Praza servers (hosted fields only). Fixtures, OCR and the payment provider are the three open choices.


## 4. Check against the blueprint (T005.05)

The blueprint has 18 mock ids. Each appears once in section 2 with a Part 1 dev task and a P20 connect task. Checked on 2026-11-22 by reading `DETAIL.mocks` of every task in the blueprint and comparing it with the rows above.

Differences in the blueprint that the engineer should settle:

- The switch names differ between tasks (`PROVIDER_PUSH`, `PROVIDER_GOOGLE`, `PROVIDER_WHATSAPP`, `PROVIDER_SMS`, `PROVIDER_CLAUDE`). This doc uses the names that the P20 flip tasks use.
- `PROVIDER_PAYMENTS` is `sim|stripe|redsys` in T222 and `mock|real` in ADR-005.
- Google Business and Instagram are built in bp-venue and bp-content in Part 1 but connected in bp-growth in P20 (T353, T354).
- The blueprint names no secrets switch, no fixtures provider and no OCR provider.

## Google sign-in settings

bp-identity reads `GOOGLE_ISSUER`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` together; with none set, `POST /auth/google` answers 404. `GOOGLE_REDIRECT_URI` is optional and must equal the redirect URI the client uses in its authorization request.

In Part 1 the issuer is the mock (`http://oauth:8080/google`) and the client values are placeholders. In P20 (T345) the Google Cloud OAuth client is created per environment and `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are stored as cloud secrets, never in the repo.
