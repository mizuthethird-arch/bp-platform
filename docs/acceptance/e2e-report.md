# End-to-end report

What the browser tests of `e2e/` prove, how long they take and which routes of the API they use. `make e2e-full` writes the table again to `e2e/artifacts/routes.md`.

## Runs on 2026-12-24, each on an empty GitHub machine

| Run | Tests | Time | Result |
| --- | --- | --- | --- |
| [51532265319](https://github.com/mizuthethird-arch/bp-platform/actions/runs/51532265319), `e2e-full` | 330 | 24.0 min | All passed |
| [51536084069](https://github.com/mizuthethird-arch/bp-platform/actions/runs/51536084069), `e2e-full` | 334 | 26.4 min | All passed |
| [51536084069](https://github.com/mizuthethird-arch/bp-platform/actions/runs/51536084069), `e2e` (core services only) | 205 | 8.4 min | All passed |

The suite runs in GitHub and not on the computer of the demo, because the demo already uses the memory that Docker may take there. A failed test keeps its trace 14 days in the artifact `e2e-artifacts-1` of its run. Every night `nightly.yml` runs the suite 3 times, each on its own empty machine, to find the tests that fail only sometimes.

One test failed once in a run between these two: the rating mail arrived before the "ready" mail and the test read the wrong one. It now reads all of them.

## Routes used

A route counts when it gave a successful answer at least once.

| Service | Routes used | Not used |
| --- | --- | --- |
| booking | 10 of 10 |  |
| catalog | 9 of 14 | GET /products, /categories, /daily-features, /translations, /allergens |
| channels | 8 of 9 | /webhook-deliveries |
| content | 6 of 9 | GET /pages, /pages, /announcements |
| customers | 6 of 6 |  |
| fiscal | 4 of 4 |  |
| growth | 11 of 12 | POST /review-requests/send |
| hardware | 4 of 4 |  |
| identity | 12 of 14 | /staff/me, /me/sessions |
| intel | 3 of 3 |  |
| inventory | 5 of 5 |  |
| notify | 5 of 5 |  |
| ops | 3 of 4 | GET /audit-log |
| ordering | 10 of 10 |  |
| payments | 8 of 9 | POST /webhooks/payments |
| procurement | 3 of 3 |  |
| realtime | 0 of 1 | /console/stream |
| reports | 2 of 4 | /exports, POST /analytics/errors |
| staffing | 6 of 6 |  |
| venue | 9 of 9 |  |
| **All** | **124 of 141** | |

What the table does not show:

- `/console/stream` is used by every console test. It is one long answer that the gateway only logs when it ends, so it never counts.
- `POST /webhooks/payments` is called by the payments simulator inside the network, not through the gateway.
- `GET /products`, `/categories`, `/daily-features`, `/translations`, `/allergens`, `/pages`, `/announcements`, `/staff/me`, `/me/sessions`, `/audit-log`, `/exports`, `/webhook-deliveries`, `/analytics/errors` and `/review-requests/send` got no successful answer here. The tests of their own service cover them.
