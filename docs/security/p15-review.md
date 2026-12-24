# Review of the integrations (T265)

Scope: every address a provider calls, every address a service calls that comes from outside, and the texts that reach the draft provider. Code read on `dev` on 2026-12-24: bp-channels, bp-notify, bp-payments, bp-procurement, bp-intel, bp-content.

No high finding is open.

## Webhooks that arrive

| Route | Signature | Replay | Proof |
| --- | --- | --- | --- |
| `/webhooks/aggregators/{provider}` | HMAC over the time and the exact body, with the key of the connected store | Refused after 5 minutes. Inside that time the id of the external order is taken once | bp-channels `test/channels.test.ts`: "refuses a wrong key, an old time, an unknown platform, one that is not connected and one that is off", "places an order of %s in the console once" |
| `/webhooks/payments/{provider}` | HMAC over the time and the exact body | Refused after 5 minutes. Inside that time the session changes once | bp-payments `test/unit/payments-sim.test.ts`, `test/online-payments.test.ts`: "records the payment once", "answers 401 unauthorized without a signature header, before anything else" |
| `/webhooks/whatsapp` | HMAC over the exact body | WhatsApp signs no time. The time inside the signed body must be under a day old and each message id is taken once. A receipt never moves a message back | bp-notify `test/provider-webhooks.test.ts`: "publishes a message once and opts the customer in", "ignores an old message and any message while the feature is off", "refuses another signature, no signature and a body that does not match" |
| `/webhooks/sms/{provider}` | HMAC over the address and every field | Twilio signs no time. The message must be under a day old, and a receipt changes it once | bp-notify `test/provider-webhooks.test.ts`: "refuses another signature, provider, address and an unknown or old notification", "marks an SMS that did not arrive as failed and sends no other" |

Every signature is compared in constant time and checked before anything is stored.

## Addresses a service calls

| Source of the address | Rule | Proof |
| --- | --- | --- |
| Outgoing webhooks, typed by staff | Only https and only public addresses. The name is resolved again when it sends and the connection goes to the address that was checked. Redirects are not followed | bp-channels `test/unit/adapters.test.ts`, `test/public-api.test.ts` |
| Push subscriptions, sent by any browser | Only the known push services, without an own port or credentials. Redirects are refused | bp-notify `test/push-domain.test.ts`, `test/web-push-sender.test.ts` |
| Weather data, linked by the answer of the provider | Only the origin of `WEATHER_URL`. Redirects are refused | bp-intel `test/unit/weather.test.ts` |
| Supplier invoices | OCR gets the bytes of the file. No address is accepted from the user or read from the invoice | bp-procurement `test/supplier-invoices.test.ts` |
| Instagram pictures | Instagram reads the picture from the public site. The service calls only `INSTAGRAM_URL` | bp-content `test/instagram.test.ts` |

## Texts that reach the draft provider

- The name and description of a dish go inside `<dish>` with `<` and `>` escaped, and the rules say that this block is data. Proof: bp-intel `test/unit/draft-prompt.test.ts`, "keeps menu text that gives orders inside the data block and out of the rules".
- The provider has no tools and no secret in its prompt. Its answer is stored as a draft and reaches the menu only when a person with permission accepts it. Proof: bp-intel `test/drafts.test.ts`.
- The text of a supplier invoice never reaches the draft provider: bp-procurement does not call it, and bp-intel reads only the catalog dish. Whatever the OCR reads is a proposal that a person confirms.

A text can still persuade the provider to write something odd inside a draft. The person who accepts it is the control for that.

## Findings

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | The weather provider answers with the address of its data and bp-intel called whatever address came. A changed answer could make it call a service inside the network. The answer was never shown, so nothing could be read | Medium | Fixed in bp-intel PR 6, with a test that the other address gets no request |
| 2 | Refusing redirects of the push services had no test | Low | Fixed in bp-notify PR 24 |
