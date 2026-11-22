# Bar Praza v1 scope

Status: version 1.0, approved by the client on 2026-11-22 (see section 6).
Owner of this file: bp-platform. Every agent reads it before every task.
The conversion to 21 services does not change this scope.

Bar Praza is a bar in Galicia (Spain). Languages: es and gl (pt asked by the client, open point 2 in section 3). Money: integer cents (EUR). Timezone: Europe/Madrid. In v1 customers pay at pickup (cash or card terminal).

## 1. In scope for v1

### 1.1 Ordering PWA (public, customers)

- Menu: browse categories and products in es or gl, with prices and availability.
- Cart: add, change and remove items; total in EUR.
- Pickup slot: choose a pickup time; the slot respects the pickup rules (see section 3).
- Order as a guest: no account needed; the customer gets an order tracking token and follows the order status with it.
- Order with an account: sign up and sign in, see their own order history.
- Language switch es / gl.

### 1.2 Staff console (tablet at the bar, staff phones)

- Sign in with a PIN on a paired device.
- Live board of incoming orders, updated in real time.
- Status moves: accept, preparing, ready, picked up, cancelled.
- Charge at pickup: record the payment as cash or card terminal.
- Language switch es / gl.

### 1.3 Owner dashboard "Hoy en la praza"

- Today at a glance: number of orders, sales total, orders by status, upcoming pickup slots.
- Owner sign-in (account, not PIN).
- Language switch es / gl.

## 2. Parked (not in v1)

| Item | Reason |
| --- | --- |
| Online card payments and Bizum (P14) | v1 is paid at pickup; online payments need a payment provider and come later. |
| App-issued fiscal tickets | The bar's till already issues them; revisit only if T003 decides otherwise. |
| Table QR ordering | v1 is pickup only; ordering at the table is a different flow. |
| Reservations | Not needed to take pickup orders; kept out to protect the v1 date. |
| Aggregators (P15) | Third-party delivery platforms need their own integrations and contracts. |

## 3. Operating rules (answers from the client, relayed 2026-11-22; approved in v1.0)

| Rule | Value from the client | Status |
| --- | --- | --- |
| Opening hours | Tuesday to Sunday, 10:00-13:40 and 18:30-02:00 (Europe/Madrid); closed Monday | answered, to be approved |
| Minimum preparation time | 25 minutes (was assumed 20) | answered, to be approved |
| Pickup capacity | 4 orders per 15-minute slot normally, 1 order per slot at busy hours | answered; busy hours not defined yet |
| Languages | Spanish, Galician and Portuguese | answered; Portuguese is new, see open points |
| Payment | At pickup for now (cash or card terminal); online payments later | answered, to be approved |

Open points the client must settle before approval:

1. Which hours count as "busy hours" for the 1-order limit (for example Fri-Sun 20:00-23:00)?
2. Portuguese (pt) was not in the original scope of es and gl. Is it in v1 (then every area below gets pt as a third language and the effort grows), or parked?
3. The 02:00 close belongs to the previous day (Sunday 18:30 to Monday 02:00). Confirm this is intended and that Monday daytime is closed.
4. "Payment in place for now": confirm this means pay at pickup in v1.

## 4. Part 1 runs only in Docker with mocks

In Part 1 everything runs in Docker with `make up` and needs no external account. Every external provider is reached through a port with `PROVIDER_<X>=mock|real` and stays on `mock`. Never add real keys. Real providers arrive in Part 2, one task each.

## 5. Done definition per area

An area is done when its features in section 1 work in the whole stack (`make up` and `make e2e` in bp-platform pass), are tested, and the engineer has accepted them.

- Ordering PWA: a customer can order for pickup as a guest and with an account, pick a slot that respects section 3, and follow the order; es and gl both work.
- Staff console: staff sign in with a PIN on a paired device, see new orders live, move them through the statuses and record the charge at pickup.
- Owner dashboard "Hoy en la praza": the owner signs in and sees today's orders and sales, correct to the cent.
- Parked items (section 2): nothing is built for them in v1.

## 6. Client approval

| Field | Value |
| --- | --- |
| Version | 1.0 |
| Approved by | The client, reported by Eliuth Bompart (engineer) |
| Date | 2026-11-22 |
| Evidence | Approval reported in the project thread on 2026-11-22. The client's own email or signed PDF is not attached yet; add it here when available. |

Reading of the approval: the scope as written is approved, with the client's answers in section 3. The four open points in section 3 had no separate answer, so they stay as written: v1 features are built in es and gl, Portuguese (pt) is not built in v1 until the client confirms it is in scope (a change to this file, version 1.1), busy hours stay undefined until the client names them, and the 02:00 close belongs to the previous day.
