# Retention and erasure

What each service keeps about a customer account, for how long, and what an erasure does. The list of data per service and the legal bases are in [docs/privacy.md](../privacy.md).

## What an erasure request does

`DELETE /me` (identity) needs a sign-in younger than 10 minutes. Identity asks customers to open the request; only when customers has taken it does identity end every session and remove the name, email, phone, password and provider links of the account. If customers does not answer, nothing changes and the customer can try again.

Customers opens the request with `POST /internal/erasure-requests`:

1. It reads the orders of the account from ordering.
2. If an order is still `new`, `preparing`, `ready` or `open`, the request is `waiting`. A check every 30 seconds starts it once every order is collected, paid or cancelled.
3. Otherwise it erases its own data, publishes `customer.erasure_requested` with the order ids and is `processing`.
4. Ordering, payments, notify, growth, booking and channels erase their rows and answer `erasure.done`. The request is `done` when the six have answered.
5. The owner sees every request in `GET /data-requests` (permission `customers.privacy`, owner only). The owner can reject a request that is pending or waiting. Every resolution is audited.

The request is due 30 days after it is opened (GDPR art. 12.3).

## What an export holds

A ZIP with one JSON file for each part: `perfil`, `preferencias`, `consentimientos`, `pedidos` and `habituales` from identity, customers and ordering, `pagos` from payments, `avisos` from notify, `fidelidad` from growth, `lista-de-espera` from booking and `whatsapp` from channels. Customers asks each service with `GET /internal/customers/{id}/data`. If one does not answer, no export is made and the customer can try again.

`tests/privacy.test.ts` rehearses both requests on the whole stack: it opens the ZIP, erases the account and looks for the name and the email in every table of every database.

## Per service

| Service | Kept when the account is erased | Removed |
| --- | --- | --- |
| identity · `users` | The row, as a closed account with the id | Email (replaced by `erased-<id>@erased.invalid`), name, phone, password hash, provider links, pending email changes, all sessions |
| customers | The count of orders of the customer and the request itself | Name, phone hash, last 3 digits, email, link to the account, usual items, preferences, consents, the name on the request |
| ordering · `orders` | Amounts, lines, statuses and dates for 6 years (accounting) | `customer_name`, `customer_email`, `notes`, tracking token, link to the account, item notes |
| payments | Amounts and methods for 6 years (accounting). The brand, last 4 digits and provider reference of the removed cards. See the demo periods | The label of the parts of a split bill. The saved cards are hidden and deleted at the provider |
| notify | Nothing about the person | Contacts, consents, notifications, devices and WhatsApp opt-in |
| growth | Ratings and used promo codes, without the customer | Stamp card and its movements, review requests, the comment of the ratings |
| booking | Reservations, which are not linked to an account and go after 90 days | Waitlist entries |
| channels | The number and status of the order | WhatsApp conversations, the phone hash of the orders |

## What is removed by age

| Data | Service | Promised | What happens |
| --- | --- | --- | --- |
| Name, email and notes of an order | ordering | 30 days after it ends | Cleared once a day. Amounts, items and dates stay. An open order is never touched |
| Stored answers to a repeated order | ordering | None. They repeat the name | Deleted once a day after they expire (24 hours) |
| Sessions and sign-in links | identity | 30 days after they end | Deleted once a day |
| Sign-in attempts | identity | 12 months | Deleted once a day |
| Audit log | ops | 12 months | Deleted once a day |
| Delivery log | notify | 90 days | Deleted once a day |
| Addresses and devices of an order | notify | 90 days | Deleted by the worker of notify |
| Reservations | booking | 90 days after the date | Deleted every minute |
| Event sign-ups and waitlist | booking | 30 days | Deleted every minute |
| WhatsApp conversations and platform orders | channels | 30 days | Deleted every hour |
| Working time | staffing | 4 years, never earlier | Deleted once a day after 4 years |
| Published events | every service | 7 days | Deleted every hour |
| Amounts of orders and payments, invoices and fiscal records | ordering, payments, fiscal | 6 years, never earlier | Nothing deletes them |

The daily jobs of ordering, identity, ops, notify, customers, payments, growth and fiscal run with `RETENTION=on`. Before turning it on over old data, make a backup and count what it will change. The log of each run has the counts.

## Demo periods

**DEMO, pendiente de confirmar.** Part 1 uses these periods so that nothing waits for them. The real ones are a decision of phase 2.

| Data | Service | Demo period | Setting |
| --- | --- | --- | --- |
| Record of a guest, who has no account | customers | 12 months after the last order | `GUEST_RETENTION_MONTHS` |
| Email of an order | ordering | 30 days after it ends, with the name and the notes | None, in `src/application/retention.ts` |
| Removed cards: brand, last 4 digits, provider reference | payments | 30 days after the provider deletes the card | `REMOVED_CARD_RETENTION_DAYS` |
| Names of former staff | identity | 4 years after they leave, as the working-time record needs them | `STAFF_NAME_RETENTION_YEARS` |
| Address and message of a gift card | growth | 30 days after it is used up or expires | `GIFT_MESSAGE_RETENTION_DAYS` |
| Accounting files in `bp-exports` | fiscal | 7 days. The same period can be exported again | `EXPORT_RETENTION_DAYS` |

The clean-up is off unless `RETENTION=on`. The examples of customers, payments, growth and fiscal leave it off, and the demo leaves it off in every service. The public privacy page already promises these periods, so turn it on before opening to the public.

Orders, payments, stock and purchases also keep the name of who did each thing. No period covers those names yet.

## Retention times

| Data | Time |
| --- | --- |
| Amounts of orders and payments | 6 years (Código de Comercio art. 30, LGT art. 66) |
| Personal fields of an erased account | Removed within the month of the request, usually in seconds |
| Export file | Deleted when the link is used or expires (7 days) |
| Export link | Works once, during 7 days; only its SHA-256 is stored |
| Access and erasure requests | Kept as a record of the answer; they hold no name after an erasure |

## Where personal data is held

identity (account), customers (profile, preferences, consents, usual items), ordering (name and email on orders), payments (split labels), notify (contacts and delivery log), growth (stamps, codes and ratings), booking (reservations and waitlist), channels (WhatsApp conversations). The audit log holds ids and hashes only.
