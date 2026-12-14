# Retention and erasure

What each service keeps about a customer account, for how long, and what an erasure does. The list of data per service and the legal bases are in [docs/privacy.md](../privacy.md).

## What an erasure request does

`DELETE /me` (identity) needs a sign-in younger than 10 minutes. Identity asks customers to open the request; only when customers has taken it does identity end every session and remove the name, email, phone, password and provider links of the account. If customers does not answer, nothing changes and the customer can try again.

Customers opens the request with `POST /internal/erasure-requests`:

1. It reads the orders of the account from ordering.
2. If an order is still `new`, `preparing`, `ready` or `open`, the request is `waiting`. A check every 30 seconds starts it once every order is collected, paid or cancelled.
3. Otherwise it erases its own data, publishes `customer.erasure_requested` with the order ids and is `processing`.
4. Ordering and payments erase their rows and answer `erasure.done`. The request is `done` when both have answered.
5. The owner sees every request in `GET /data-requests` (permission `customers.privacy`, owner only). The owner can reject a request that is pending or waiting. Every resolution is audited.

The request is due 30 days after it is opened (GDPR art. 12.3).

## Per service

| Service | Kept when the account is erased | Removed |
| --- | --- | --- |
| identity · `users` | The row, as a closed account with the id | Email (replaced by `erased-<id>@erased.invalid`), name, phone, password hash, provider links, pending email changes, all sessions |
| customers | The count of orders of the customer and the request itself | Name, phone hash, last 3 digits, email, link to the account, usual items, preferences, consents, the name on the request |
| ordering · `orders` | Amounts, lines, statuses and dates for 6 years (accounting) | `customer_name`, `customer_email`, `notes`, tracking token, link to the account, item notes |
| payments | Amounts and methods for 6 years (accounting) | The label of the parts of a split bill |
| notify | Nothing about the person | Contacts, consents and notifications (it consumes `customer.erasure_requested` on its own) |

## Retention times

| Data | Time |
| --- | --- |
| Amounts of orders and payments | 6 years (Código de Comercio art. 30, LGT art. 66) |
| Personal fields of an erased account | Removed within the month of the request, usually in seconds |
| Export file | Deleted when the link is used or expires (24 hours) |
| Export link | Works once, for 24 hours; only its SHA-256 is stored |
| Access and erasure requests | Kept as a record of the answer; they hold no name after an erasure |

## Where personal data is held

identity (account), customers (profile, preferences, consents, usual items), ordering (name and email on orders), payments (split labels), notify (contacts and delivery log). The audit log holds ids and hashes only.
