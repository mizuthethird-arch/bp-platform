# Privacy

Bar Praza is the data controller. Each service keeps its own MySQL database, so this page says which database holds which personal data, why, on what legal basis and for how long. The public notice for customers lives in `docs/legal` of `bp-public-pwa` and `dashboard-frontend-bar-praza-project` (es and gl).

Legal bases (GDPR art. 6.1): **contract** (b), **legal obligation** (c), **legitimate interest** (f).

## Personal data per service

| Service · table | Data | Purpose | Basis | Retention |
| --- | --- | --- | --- | --- |
| identity · `users` | `email`, `display_name`, `phone_e164`, `password_hash`, `locale`, `last_login_at` | Account and sign-in for customers and staff | Contract | While the account exists; erased on `customer.erasure_requested` |
| identity · `staff_members` | `display_name`, `last_access_at`, `last_access_surface` | Staff access to the console and panel | Contract (employment) | While employed. The end is an open point, see [retention.md](privacy/retention.md#open-points) |
| identity · `sessions` | `ip_hash`, `user_agent`, `device_id` | Keep a session open and detect stolen sessions | Legitimate interest (security) | Purged 30 days after `expires_at` or `revoked_at` |
| identity · `auth_attempts` | `subject_key` (hashed email or staff id), `ip_hash` | Rate limits and lockout evidence | Legitimate interest (security) | 12 months |
| identity · `magic_links` | `ip_hash`, `user_id` (token stored only as SHA-256) | Email sign-in for staff | Contract | Purged 30 days after `expires_at` |
| customers | Customer profile and consents | Customer account, preferences, erasure requests | Contract; consent for marketing | While the account exists; erasure starts here |
| ordering · `orders` | `customer_name`, `customer_email`, `notes` | Prepare and hand over the order | Contract | Kept for accounting (see retention); personal fields minimised |
| payments | Payment reference and amount, no card number | Charge and refund | Contract; legal obligation | 6 years (Código de Comercio art. 30) |
| notify | Email address and phone used to send a message | Order and staff notifications | Contract | Delivery log 90 days; addresses erased on `customer.erasure_requested` |
| ops · `audit_log` | `actor_id`, `ip_hash`, `request_id` | Who did what, for security and disputes | Legitimate interest; legal obligation | 12 months |

The full record of processing activities, with every service, is in [docs/legal/ropa.md](legal/ropa.md). Services that are not there keep only ids (`user_id`, `customer_id`), which point to nothing once the person is erased. `ip_hash` is a keyed hash of the IP address, never the raw IP.

## Retention

| Data | Rule | How |
| --- | --- | --- |
| `identity.auth_attempts` | Delete rows older than 12 months | Daily job in identity |
| `ops.audit_log` | Delete rows older than 12 months | Daily job in ops |
| `identity.sessions`, `identity.magic_links` | Delete 30 days after `expires_at` (or `revoked_at`) | Daily job in identity |
| `ordering.orders` | Kept 6 years for accounting (Código de Comercio art. 30, LGT art. 66). 30 days after the order is collected, paid or cancelled, `customer_name`, `customer_email`, `notes` and the notes of its lines are cleared. Ordering does not store the phone: customers keeps a hash and its last 3 digits | Daily job in ordering |
| `notify.notifications`, `notify.order_contacts` | Delete rows older than 90 days | Daily job in notify; the addresses in every tick of its worker |
| Erased account | Personal fields removed within one month of the request | `customer.erasure_requested` flow below |

Each service cleans its own data when it starts and once a day, with `RETENTION=on` in its `env` file. With `off` it deletes nothing and writes `daily job is off` in its log. The full table is in [docs/privacy/retention.md](privacy/retention.md).

## Access and erasure requests

The bar answers within one month (GDPR art. 12.3).

1. The person writes to the bar's privacy contact or uses "Delete my account" in the app.
2. The bar checks the identity (signed-in account or the email on file).
3. Access: the bar exports what every service holds for that person.
4. Erasure: customers publishes `customer.erasure_requested`. ordering, payments, notify, growth, booking and channels consume it, erase or minimise their own rows and answer `erasure.done`. customers closes the request and records it in the audit log.
5. Data kept by legal obligation (accounting records of paid orders) is minimised, not deleted, and the answer says so.

## Cookies and browser storage

Only strictly necessary items, exempt from consent under LSSI art. 22.2, so there is no consent banner. Every name, its purpose and its lifetime is in [docs/legal/cookies.md](legal/cookies.md), and `e2e/cookies.spec.ts` fails when the site or the panel stores a name that is not there.
