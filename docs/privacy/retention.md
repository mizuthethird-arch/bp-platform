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
| payments | Amounts and methods for 6 years (accounting) | The label of the parts of a split bill, the saved cards |
| notify | Nothing about the person | Contacts, consents, notifications, devices and WhatsApp opt-in |
| growth | Ratings and used promo codes, without the customer | Stamp card and its movements, review requests, the comment of the ratings |
| booking | Reservations, which are not linked to an account and go after 90 days | Waitlist entries |
| channels | The number and status of the order | WhatsApp conversations, the phone hash of the orders |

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
