# T139 Review of the money paths (ordering, payments, reports)

Scope: `bp-payments` routes and services, the order total read by payments, the payment events consumed by `bp-ordering`.

## What was checked and held

| Area | Result |
|---|---|
| Permissions | Every staff route has a permission key: `payments.collect`, `payments.comp`, `payments.refund`, `shifts.manage`. Comps and refunds are owner only by default. Answers are `no-store`. |
| CSRF | Every POST and DELETE runs the CSRF guard (origin allow list plus cookie and header compare). |
| Reauth | A refund after a PIN sign-in older than 5 minutes answers 403 `reauth_required`. |
| Idempotency | Payments, refunds, splits, comps and shifts need an `Idempotency-Key`; a reused key with another body answers `idempotency_key_reused`. |
| Integer cents | Every amount is a whole number of cents with a maximum, validated with zod and never a float. |
| Overpay and double refund | The order and the payment rows are locked inside the transaction; paid plus comped never goes above the total and refunds never go above the payment. Parallel requests are covered by tests. |
| Audit | Every payment, refund, comp, split and shift change writes an audit entry in the same transaction as its event. |
| SQL | Every query is parameterised. |
| Order total | Payments reads it with a service token scoped `orders.total`; another venue answers 404. |

## Findings

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | `bp-ordering` applied `payment.succeeded`, `payment.refunded` and `payment.comped` whatever their `producer`. Anything able to publish on `bp.events` could close an order as paid. | High | Fixed in bp-ordering: an event whose producer is not `payments` fails and is parked in the DLQ, and changes nothing. |
| 2 | Payments, splits and comps were accepted on a cancelled order, so money could be taken for an order that was not served. | High | Fixed: the order total now carries the order `status` and payments answers 409 `order_cancelled`. Refunds of earlier payments and reading the bill still work. |
| 3 | Any RabbitMQ user can still publish an envelope that says `producer: payments`. | Medium | Open. Part 2 task: one broker user per service with publish rights only on its own routing keys. |
| 4 | `bp-reports` consumption of payment events was not reviewed here. | Low | Open. Review with the reports read model (T127). |

## Proof

- `bp-ordering`: tests `order-payments` (forged event) and `order-total` (status).
- `bp-payments`: tests `overpay`, `comps`, `ordering-client` (cancelled order, status required).
- `bp-platform`: `e2e/money-paths.spec.ts` on the running stack.
