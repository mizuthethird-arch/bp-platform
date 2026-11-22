# External providers

Task: T005. Part 1 opens no cloud or provider account. This table is the only list of external accounts; if a provider is not here, add a row before writing code for it (ADR-005).

## 1. Providers that need an account or a login (T005.01)

| # | Provider need | Why the bar needs it |
| --- | --- | --- |
| 1 | Email | Magic links, password reset, invitations, order emails |
| 2 | Object storage (S3 API) | Dish photos, exports, invoices |
| 3 | Secrets store | Keys and passwords outside the code |
| 4 | Google sign-in (OAuth/OIDC) | "Continuar con Google" for customers and staff |
| 5 | Online payments (card, Bizum, wallets) | Parked for v1; built and tested against simulators |
| 6 | Web Push | "Tu pedido está listo" |
| 7 | SMS and WhatsApp | Ready-order fallback, WhatsApp messages |
| 8 | AEAT Veri*factu | Fiscal records, only if the app issues tickets (T003) |
| 9 | Delivery aggregators (Glovo, Uber Eats, Just Eat) | Orders from platforms |
| 10 | Google Business Profile | Opening hours and reviews |
| 11 | Instagram | Scheduled posts |
| 12 | Weather | Demand forecast |
| 13 | Football fixtures | Agenda and demand forecast |
| 14 | Supplier invoice OCR | Read supplier invoices |
| 15 | Claude API | Menu text drafts and assistant |
| 16 | ESC/POS receipt printers | Kitchen and bar tickets (no account, but real hardware) |
| 17 | npm registry for `@barpraza/*` | Shared packages |

Not providers: the card terminal (amount typed by hand, no integration), maps and Instagram links (plain links), phone calls and calendar files (device features), Caddy local TLS (internal CA).
