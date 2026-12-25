# Phase 2 list: what is mocked in Part 1

Checked on 2026-12-25. Part 1 waits for nobody: every value that the bar or its gestoría has not given is a demo value, marked "DEMO, pendiente de confirmar". The owner of the project decides when phase 2 starts and brings the real values then.

A mock is a value, never an act. Nobody has signed, approved or confirmed anything in this list.

## Values to replace

| Mock | Where it lives | Real value that replaces it | Task |
| --- | --- | --- | --- |
| Demo menu: dishes, prices, allergens, traces and pictures | `seed/demo/menu.csv`, `seed/demo/photos.json` | The menu of the bar, in `seed/real-menu/menu.csv` | T107_01, T107_02, T279_02 |
| Allergen sheet of the demo menu, marked "No firmar" | `make allergen-sheet`, then `e2e/artifacts/allergens.pdf` | The sheet of the real menu, signed, in `docs/legal/` | T107_05 |
| Company: Bar Praza Demo, S. L., NIF B00000001 and its address, email and registry | `LEGAL_OWNER` in `src/site/legal.ts` of bp-public-pwa, `docs/legal/ropa.md` | Legal name, NIF, address, email and registry data | T158_03 |
| Issuer of the invoices | `ISSUER_NIF`, `ISSUER_NAME` in `env/fiscal.env` | The same company data | T158_03 |
| Privacy page, legal notice and cookies page as drafts, version 2027-01, in force from 1 January 2027 | `src/site/legal.ts` of bp-public-pwa | The text that the client approves in writing, and its date. If the month changes, change `POLICY_VERSION` there, in bp-customers and in `env/customers.env` | T158_05 |
| Providers: Alojamiento, Correo, Pagos and Mensajes Ejemplo | `PROVIDERS` in `src/site/legal.ts` of bp-public-pwa | Their names, contracts (GDPR art. 28) and countries | T158_05 |
| Data-keeping periods, with the clean-up off | [Demo periods](../privacy/retention.md#demo-periods) and the `env` files | The periods that the bar and its gestoría choose. Then `RETENTION=on`, before opening to the public | T158_05 |
| Galician, English and Portuguese texts, with no native reader | `seed/real-menu/menu.csv`, `src/i18n` and `src/site` of bp-public-pwa, `docs/ux/extended.md` of the panel | The texts after a native speaker reads them | T107_03, T160_05 |
| Working time: the six answers used in Part 1 | `docs/legal.md` of bp-staffing | The answers of the gestoría | T231_02 |
| Accounting export: columns of the CSV and layout of A3 | `docs/exports.md` of bp-fiscal | The columns the gestoría confirms, after importing one A3 file | T221_05 |
| VAT: 10%, and 21% where a price says so | `docs/exports.md` of bp-fiscal, the VAT of each price in the panel | The rates the gestoría confirms | T221_05 |
| Six extended screens accepted as built | `docs/ux/extended.md` of the panel | The remarks of the review on the tablet and the phone | T245_03 |
| One bar. A second one would get its own stack | `docs/multi-venue.md` | The decision of the client, knowing its cost | T263_03 |
| Saturday peak: 120 orders an hour, 300 menu views a minute and 3 consoles | `docs/acceptance/load-local.md` | The numbers of a real Saturday | T272_04 |
| 11 outside images accepted with high findings until 2027-02-01 | `security/accepted-images.txt` | Newer images, or our own patched copies | T274_01 |
| How the stock goes down with the sales | `docs/acceptance/stock.md` | The approval of the client, or the changes they ask for | |
| Phones 000 000 001 and 000 000 002 | `docs/playbooks/sin-sistema.md` | The phones of the technician and of the card terminal | |

## Scripts ready for a session

| Script | What is empty | Task |
| --- | --- | --- |
| The 27 tasks of the panel, `panel-walkthrough.md` | The results and the signature of the owner | T219_02, T219_03 |
| The demo from start to end, `demo-script.md` | The remarks of the client | T290 |
| Sign-off of Part 1 by the client, [`part1-signoff.md`](part1-signoff.md). Not signed | The remarks, the names, the date and the signatures | T290 |

## Decisions of phase 2

| Decision | How |
| --- | --- |
| Update the demo with the last changes | After the showing to the client. Set `POLICY_VERSION=2027-01` in its `env/customers.env` and keep `RETENTION=off` |
| On 2027-02-01, look again at the outside images and at the law on digital working-time records | `docs/security/asvs-l1.md`, and `docs/legal.md` of bp-staffing |

## Done

The old backend repo was archived on 2026-12-25, after the owner of the project said yes (T291_03). Nothing was deleted. It is read-only, and this command undoes it:

```powershell
gh repo unarchive mizuthethird-arch/dasboard-backend-bar-praza-project --yes
```
