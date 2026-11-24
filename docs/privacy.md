# Privacy

Bar Praza is the data controller. Each service keeps its own MySQL database, so this page says which database holds which personal data, why, on what legal basis and for how long. The public notice for customers lives in `docs/legal` of `bp-public-pwa` and `dashboard-frontend-bar-praza-project` (es and gl).

Legal bases (GDPR art. 6.1): **contract** (b), **legal obligation** (c), **legitimate interest** (f).

## Personal data per service

| Service · table | Data | Purpose | Basis | Retention |
| --- | --- | --- | --- | --- |
| identity · `users` | `email`, `display_name`, `phone_e164`, `password_hash`, `locale`, `last_login_at` | Account and sign-in for customers and staff | Contract | While the account exists; erased on `customer.erasure_requested` |
| identity · `staff_members` | `display_name`, `last_access_at`, `last_access_surface` | Staff access to the console and panel | Contract (employment) | While employed, then 12 months |
| identity · `sessions` | `ip_hash`, `user_agent`, `device_id` | Keep a session open and detect stolen sessions | Legitimate interest (security) | Purged 30 days after `expires_at` or `revoked_at` |
| identity · `auth_attempts` | `subject_key` (hashed email or staff id), `ip_hash` | Rate limits and lockout evidence | Legitimate interest (security) | 12 months |
| identity · `magic_links` | `ip_hash`, `user_id` (token stored only as SHA-256) | Email sign-in for staff | Contract | Purged 30 days after `expires_at` |
| customers | Customer profile and consents | Customer account, preferences, erasure requests | Contract; consent for marketing | While the account exists; erasure starts here |
| ordering · `orders` | `customer_name`, customer phone, `notes` | Prepare and hand over the order | Contract | Kept for accounting (see retention); personal fields minimised |
| payments | Payment reference and amount, no card number | Charge and refund | Contract; legal obligation | 6 years (Código de Comercio art. 30) |
| notify | Email address and phone used to send a message | Order and staff notifications | Contract | Delivery log 90 days; addresses erased on `customer.erasure_requested` |
| ops · `audit_log` | `actor_id`, `ip_hash`, `request_id` | Who did what, for security and disputes | Legitimate interest; legal obligation | 12 months |

No other service stores personal data. Other services keep only ids (`user_id`, `customer_id`), which point to nothing once the person is erased. `ip_hash` is a keyed hash of the IP address, never the raw IP.

The `customers` and `notify` databases do not exist yet. Their rows here are what the contracts in `@barpraza/contracts` already promise; when a task creates those tables it must update this table first.

## Retention

| Data | Rule | How |
| --- | --- | --- |
| `identity.auth_attempts` | Delete rows older than 12 months | Daily purge job in identity |
| `ops.audit_log` | Delete rows older than 12 months | Daily purge job in ops |
| `identity.sessions`, `identity.magic_links` | Delete 30 days after `expires_at` (or `revoked_at`) | Daily purge job in identity |
| `ordering.orders` | Kept 6 years for accounting (Código de Comercio art. 30, LGT art. 66). After the order is collected or cancelled + 30 days, `customer_name` is cleared, the phone is stored as a hash plus its last 3 digits, and `notes` is cleared | Daily job in ordering |
| Erased account | Personal fields removed within one month of the request | `customer.erasure_requested` flow below |

Purge jobs are registered with the ops job runner (see `docs/jobs.md`) when each service is built.

## Access and erasure requests

The bar answers within one month (GDPR art. 12.3).

1. The person writes to the bar's privacy contact or uses "Delete my account" in the app.
2. The bar checks the identity (signed-in account or the email on file).
3. Access: the bar exports what identity, customers, ordering and notify hold for that person.
4. Erasure: customers publishes `customer.erasure_requested`. identity, ordering, payments, notify and ops consume it, each erases or minimises its own rows, and customers publishes `erasure.done` when finished. ops records the request and the completion in the audit log.
5. Data kept by legal obligation (accounting records of paid orders) is minimised, not deleted, and the answer says so.

## Cookies and browser storage

Only strictly necessary items, exempt from consent under LSSI art. 22.2, so there is no consent banner. A new cookie or storage key must be added here before it ships; anything not strictly necessary (analytics, ads) needs a banner first.

| Name | Kind | Set by | Purpose | Lifetime |
| --- | --- | --- | --- | --- |
| `__Host-bp_s_at` | Cookie, HttpOnly, Secure | identity | Staff access token | 15 minutes |
| `bp_s_rt` | Cookie, HttpOnly, Secure, path-scoped to refresh | identity | Staff refresh token | Session length |
| `__Host-bp_csrf` | Cookie, Secure | identity / gateway | CSRF double submit | 12 hours |
| `__Secure-bp_dev` | Cookie, HttpOnly, Secure | identity | Paired staff device | 30 days |
| Customer session cookies | Cookie, HttpOnly, Secure | identity | Customer sign-in | Not issued yet; add the exact names here when the customer login is built |
| `praza-theme` | localStorage | frontends | Light or dark theme chosen by the user | Until cleared |
| `praza-remember-device` | localStorage | dashboard frontend | Remember the "keep me signed in" choice | Until cleared |
| `bp-auth-ping` | localStorage | dashboard frontend | Sync sign-in and sign-out between open tabs | Removed right after use |

Guest orders are tracked with a token in the tracking link, not with a cookie.
