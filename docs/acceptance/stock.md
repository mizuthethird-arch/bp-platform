# Stock: from sale to sold out

Checked against `make up` (core profile) on https://bp.localhost with `INVENTORY_RESERVE=on`. The rules are mocked for Part 1 (DEMO, pendiente de confirmar): the owner has not approved them.

## Checklist

| Check | Where | Result |
| ----- | ----- | ------ |
| A recipe of 250 g and a stock of 500 g: the first order leaves 250 g, the second sells the dish out (`Agotado` on `GET /menu` and a `menu.availability` message on the console stream) within 2 s | `e2e/stock-sale.spec.ts` | pass (2026-12-14) |
| A third order for the sold-out dish is refused | `e2e/stock-sale.spec.ts` | pass (2026-12-14) |
| Cancelling one order gives back its 250 g (a `return` movement) and the dish is available again | `e2e/stock-sale.spec.ts` | pass (2026-12-14) |
| A count that differs by -100 g, once closed, writes a `count` movement of -100 g and sells the dish out again | `e2e/stock-sale.spec.ts` | pass (2026-12-14) |
| With bp-inventory stopped the saga cancels the order (reason `saga_failed`, seen in the ordering database) and the pickup place is free again | `e2e/stock-sale.spec.ts` | pass (2026-12-14) |
| The reserve and release rules, events and idempotence | bp-inventory `test/order-stock.test.ts`, `test/order-stock-rules.test.ts` | CI |
| The dish is sold out and back only by stock; a dish sold out by hand stays as it is | bp-catalog `test/stock-availability.test.ts` | CI |

## Rules to know

- Only tracked items are taken. A line with no recipe takes nothing.
- A dish is sold out when any of its variants cannot be made; it comes back only if the stock sold it out (reason `stock`).
- A restock or a count that makes a variant possible again puts the dish back too.
- A release is safe to repeat: the second one finds nothing to give back.
