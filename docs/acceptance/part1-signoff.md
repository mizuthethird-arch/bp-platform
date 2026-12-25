# Sign-off of Part 1

**DEMO, pendiente de confirmar**

**The client has not signed.** The session with the client has not taken place. This sheet is ready for it; fill it in during the session and never before. Part 1 does not wait for it.

## What Part 1 delivers

Everything runs on one computer, with example data and simulated providers.

| Part | What it does |
| --- | --- |
| Public web | Menu with allergens, orders to pick up or from the table, reservations, events and legal pages, in Spanish, Galician, English and Portuguese |
| Console and kitchen | Orders arrive live, move through the kitchen, are paid and are delivered |
| Owner panel | Menu, opening hours, stock, purchases, reservations, team, working time, reports and settings |
| Services behind them | One service per area behind one gateway. The first backend is no longer used, see `../strangler.md` |
| Checks and papers | Browser tests, load test, security review, playbooks and `../handover.md` |

Proof: [the latest full run of the browser tests on `dev`](https://github.com/mizuthethird-arch/bp-platform/actions/runs/51792295892), on 2026-12-25, commit `58a7f30`: 347 tests passed and none failed.

## 1. The demo

Follow [the demo script](demo-script.md) from start to end. Date: ____________ People: ____________________________

| Part of the script | Seen and accepted | Remark |
| --- | --- | --- |
| Web: carta, allergens, Galician, order (1 to 4) | | |
| Console, payment and tables (5 to 8) | | |
| Sold out and pause (9 and 10) | | |
| Informes, stock and purchases (11 and 12) | | |
| Reservations, events and team (13 and 14) | | |
| What is simulated today (15) | | |

## 2. What the client accepts to be missing

Part 1 runs on one computer, with simulated providers. The client reads this list before signing.

- The menu, prices, allergens and pictures are examples until the bar gives its own.
- Card and Bizum payments, SMS, WhatsApp, mail, Glovo, Uber Eats, Just Eat, Google, Instagram and the tax agency are simulated. `docs/handover.md` lists all of them.
- The English and Portuguese texts, and the Galician ones, have not been read by a native speaker.
- The tax adviser has not confirmed the VAT rates and the invoice settings.
- The legal details, the data-keeping periods and every other demo value are in `people-only.md`, with the real value that replaces each one.

## 3. Papers of the session

| Paper | State |
| --- | --- |
| Allergen sheet of the real menu, signed (`docs/legal/allergens-<date>.pdf`) | Ready with the demo menu, which must not be signed. The real one needs the real menu |
| Walkthrough of the panel with the owner (`panel-walkthrough.md`) | Missing: the session has not taken place |

## 4. Remarks

Each remark becomes a task. A remark without a task stays open.

| # | Remark of the client | Task | Must be done before Part 2 |
| --- | --- | --- | --- |
| | | | |

## 5. Start of Part 2

Part 2 has not started. The owner of the project, Mizu, decides when it starts.

To mark by the client, not before:

- [ ] Part 1 is accepted, with the remarks above.
- [ ] Part 2, the move to the cloud, can start.
- [ ] The cloud account can be opened now. None was opened during Part 1.

| | Client | Developer |
| --- | --- | --- |
| Name | | |
| Date | | |
| Signature | | |
