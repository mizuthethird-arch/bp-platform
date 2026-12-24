# Part 1: the whole system works together

T246, T264, T265 and T270 to T278. These tasks add no screen. They prove that what is there works together, also when a part fails, and leave the commands that prove it again.

Run the commands in Git Bash, inside `bp-platform`. **The ones marked with a star break or fill the stack: never run them on the demo.** They run every night on GitHub.

| # | What is proven | Command | Where to read more |
| --- | --- | --- | --- |
| 1 | The 21 services start on an empty machine | `make up-full && make seed && make smoke` ★ | `docs/acceptance/T264.md` |
| 2 | Every flow in a real browser: order, pay online, invoice, stamps, table QR, time clock, print | `make e2e-full` ★ | `docs/acceptance/e2e-report.md` |
| 3 | Each mocked provider answers like the real one | `make contracts` | `docs/providers.md` |
| 4 | No order is lost when a service, RabbitMQ or MySQL stops | `chaos` job of the `system` workflow ★ | `docs/playbooks/chaos.md` |
| 5 | The Saturday load, and 3 times more | `make load` and `make load x=3` ★ | `docs/acceptance/load-local.md` |
| 6 | The databases come back from a backup | `make backup` and `make restore` ★ | `docs/playbooks/restore.md` |
| 7 | No known hole in the packages and images, and the headers are right | `make scan` and `make zap` | `docs/security/asvs-l1.md` |
| 8 | A customer gets all their data, and an erasure leaves no name | `privacy` test in the `smoke` job ★ | `docs/privacy.md`, `docs/legal/ropa.md` |
| 9 | The sites keep only the cookies that the cookies page names | part of `make e2e-full` ★ | `docs/legal/cookies.md` |
| 10 | An alert appears when a service stops or a message fails | `alerts` job ★ | `docs/observability.md` |
| 11 | What to do when a part fails, rehearsed and timed | part of `make e2e-full` ★ | `docs/playbooks/failures.md` |

## What you can test by hand

1. **The console without network.** Open "Consola en vivo", turn off the Wi-Fi of the tablet and press "Empezar a preparar" on an order. It says that the change waits. Turn the Wi-Fi on: it says "1 cambio enviado".
2. **The cookies page.** On the public page open "Cookies" at the bottom. It lists every name that the browser keeps.
3. **Your data.** On the public page sign in, open your account and ask for your data. The mail with the link is in Mailpit, `http://127.0.0.1:8025`. The file has ten parts.
4. **The page for the bar.** Print `docs/playbooks/sin-sistema.md` and leave it next to the bar.

## What needs a person

- The owner says if 120 orders an hour and 300 menu views a minute is the real Saturday.
- The bar and its gestoría approve the record of processing and fill in the name, address and tax id.
- The phone numbers on `sin-sistema.md`.
