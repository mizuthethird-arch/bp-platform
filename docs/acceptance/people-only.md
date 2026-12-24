# What only people can do to close Part 1

The rest of the open tasks of Part 1 is built and on `dev`. Checked on 2026-12-25. Write the answer in the file of each row, then tick its task in the blueprint.

## Mizu

| What | Open | Task |
| --- | --- | --- |
| Say when the showing to the client is over, so the demo can be updated | The project chat | |
| Accept that 11 outside images keep high findings until their makers fix them, or ask for our own patched copies | `security/accepted-images.txt` | T274_01 |
| Write the phone of the technician on the page for the bar | `docs/playbooks/sin-sistema.md` | |
| On 2027-02-01, look again at the outside images and at the law on digital working-time records | `docs/security/asvs-l1.md`, and `docs/legal.md` of bp-staffing | |
| After the client signs, archive the old backend repo on GitHub | [Settings of the repo](https://github.com/mizuthethird-arch/dasboard-backend-bar-praza-project/settings) | T291_03 |

## Client

| What | Open | Task |
| --- | --- | --- |
| Give the real menu: dishes, prices, allergens and traces | `seed/real-menu/README.md` | T107_01, T107_02 |
| Sign the allergen sheet of the real menu | `make allergen-sheet`, then `e2e/artifacts/allergens.pdf` | T107_05 |
| Choose a native speaker who approves the Galician of the menu, the web and the panel | `seed/real-menu/menu.csv`, `src/i18n/gl.json` of bp-public-pwa, `docs/ux/extended.md` of the panel | T107_03, T160_05 |
| Give the legal name, NIF, address, contact email and registry data | `LEGAL_OWNER` in `src/site/legal.ts` of bp-public-pwa | T158_03 |
| Approve in writing the new text, version 2027-01, of the privacy page and the legal notice, and the cookies page. It is a draft: give the date it applies from, the names, contracts and countries of the providers, and the missing periods. The English and Portuguese ones need a reader too | `/privacidad`, `/aviso-legal` and `/cookies` of the public site. The signed PDF goes to `docs/legal/` | T158_05 |
| Check the menu and the allergens on the demo | Panel, "Carta y productos" | T279_02 |
| Review the six extended screens on the tablet and the phone | `docs/ux/extended.md` of the panel | T245_03 |
| Do the 27 tasks of the panel alone and sign the note | `docs/acceptance/panel-walkthrough.md` | T219_02, T219_03 |
| Say if 120 orders an hour, 300 menu views a minute and 3 consoles are the real Saturday | `docs/acceptance/load-local.md` | T272_04 |
| Say if a second bar is wanted, knowing its cost | `docs/multi-venue.md` | T263_03 |
| Approve how the stock goes down with the sales | `docs/acceptance/stock.md` | |
| Approve the record of personal data and decide how long to keep the data that has no period | `docs/legal/ropa.md`, and the open points of `docs/privacy/retention.md` | |
| Write the phone of the card terminal on the page for the bar | `docs/playbooks/sin-sistema.md` | |
| Last: see the demo from start to end and sign Part 1 | `docs/acceptance/demo-script.md`, `docs/acceptance/part1-signoff.md` | T290 |

## Gestoría

| What | Open | Task |
| --- | --- | --- |
| Answer the six questions on the working-time record | `docs/legal.md` of bp-staffing, with its sample in CSV and PDF | T231_02 |
| Open one accounting export and confirm its columns, and import one A3 file | The accounting export steps of `docs/walkthroughs/part1-group1.md`, and `docs/exports.md` of bp-fiscal | T221_05 |
| Confirm the VAT rates: 10% unless a price says 21% | `docs/exports.md` of bp-fiscal | |
| Approve the record of personal data and the periods, with the bar | `docs/legal/ropa.md`, `docs/privacy/retention.md` | |
