# Walkthrough: the last group of Part 1

T107, T219, T279, T280, T290 and T291. The menu, pictures and orders are examples, not the ones of the bar.

Before starting: `make seed-demo` with the stack up. On a stack with its own owner, pass `STAFF_EMAIL` and `STAFF_PASSWORD`. It can run again without repeating anything.

| # | Do this | You should see |
| --- | --- | --- |
| 1 | Open `/carta` on the public site | Four sections and 26 dishes, each with picture, price and allergens |
| 2 | Switch to GL | The same dishes in Galician. A native speaker still has to review these texts |
| 3 | Exclude an allergen, for example gluten | Every dish that has it, or may have traces of it, disappears |
| 4 | Panel, Carta y productos | The same 26 dishes with their pictures |
| 5 | Panel, Informes, 7 días | Orders on every open day of the last week |
| 6 | `make allergen-sheet`, then open `e2e/artifacts/allergens.pdf` | One row per dish, SÍ for contains and T for traces, and a red note that says it is example data and must not be signed |
| 7 | Read `docs/acceptance/demo-script.md` | The order of the session with the client |
| 8 | Read `docs/handover.md`, then run `make handover` | The file does not change |
| 9 | `make contracts` | Every simulated provider passes its contract suite |
| 10 | `docker compose --profile core --profile full config --services` | No `legacy` in the list |

## Still open, only for people

- The real menu, in `seed/real-menu/menu.csv`, and its review in Galician (T107).
- The allergen sheet of the real menu, signed by the client (T107).
- The panel session with the owner on the tablet (T219) and the review of the demo menu (T279).
- The sign-off of Part 1, `docs/acceptance/part1-signoff.md` (T290).
- Archiving the old backend repo, after the sign-off (T291).
