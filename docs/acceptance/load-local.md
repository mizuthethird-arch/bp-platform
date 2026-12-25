# Load test of a Saturday night (T272)

`make load` sends the traffic of a busy Saturday for 3 minutes, and `make load x=3` sends 3 times as much. Both run in the `load` job of `.github/workflows/system.yml` and fail when the target is missed.

**DEMO, pendiente de confirmar.** Peak used for Part 1: 120 orders an hour, 300 menu views a minute and 3 consoles open.

**Target:** 95 of 100 requests answered in less than 500 ms, no server error and no request left out.

## Result

Measured on 2026-12-24 on a GitHub runner with 16 GB of memory, which also ran the test itself.

| Load | Requests | Orders | Median ms | p95 ms | Slowest ms | Server errors | Left out | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1x | 941 | 6 | 9 | 19 | 102 | 0 | 0 | pass |
| 3x | 2806 | 19 | 9 | 21 | 113 | 0 | 0 | pass |
| 10x | 9311 | 60 | 8 | 21 | 126 | 0 | 0 | pass |
| 20x | 18616 | 121 | 8 | 48 | 287 | 0 | 0 | pass |
| 30x | 27911 | 180 | 42 | 904 | 2175 | 0 | 0 | too slow |
| 40x | 34176 | 241 | 15290 | 18756 | 21820 | 25180 | 3040 | fail |

The runs from 10x on were made by hand with the rate limit of the gateway raised, because all the traffic comes from one address.

## What gives way first

1. **The rate limit.** The gateway takes 600 requests a minute from one address for each group of routes. The phones on the Wi-Fi of the bar share one address, so they share that limit. Raise it before opening to the public if many guests use the Wi-Fi.
2. **The processor of the machine**, between 20 and 30 times the Saturday load. At 30x more work was waiting than the machine could take, and no single service used it all: RabbitMQ, the gateway, catalog and MySQL used the most.

## Not covered

- The size of the test is a few minutes, not a whole night.
- The bar's own computer. Run `make load` there before the opening.
