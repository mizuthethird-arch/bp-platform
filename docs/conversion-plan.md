# Conversion plan: monolith to 21 services

Status: finished. The monolith left the stack in T291; this plan is kept as history. It was approved on 2026-11-22 by Eliuth Bompart (engineer). Task: T004.06.
Rules behind this plan: [ADR-001](adr/001-one-repo-one-database-per-service.md), [ADR-002](adr/002-events-over-rabbitmq.md), [ADR-003](adr/003-edge-and-sessions.md), [ADR-004](adr/004-data-rules.md), [ADR-005](adr/005-providers-behind-ports.md).

Sources: the service list, owned tables (SCH) and events come from the blueprint artifact. The monolith folders were read in `dasboard-backend-bar-praza-project` (branch `main`).

## 1. The monolith today

The monolith is one Express app and one database with prefixed tables. Folders under `src/`:

| Folder | What it holds | Goes to |
| --- | --- | --- |
| `auth` | Staff sign-in, sessions, refresh, PINs, magic links, device tokens, signing keys, permissions | bp-identity |
| `mail` | Mailer and email templates | bp-identity first, bp-notify later (T240) |
| `venue` | Venue status, pause, business clock | bp-venue (the business clock also goes to `@barpraza/service-kit`, ADR-004) |
| `realtime` | In-process event hub and console stream | bp-realtime |
| `orders` | Orders service | bp-ordering |
| `reports` | Today report | bp-reports |
| `audit` | Audit logger (stdout only today) | each service writes audit entries to its outbox; bp-ops stores them (T034, see `audit-log.md`) |
| `config`, `db`, `errors.ts`, `logger.ts` | Env parsing, MySQL pool, transactions, migration runner, errors, logging | `@barpraza/service-kit` (T010) |
| `middleware` (`cookies`, `csrf`, `rate-limit`, `request-context`, `require-staff`, `error-handler`) | HTTP middleware | CSRF, rate limits and request id to bp-gateway (T040); token checks and the rest to `@barpraza/service-kit` |
| `routes` | `staff-auth`, `staff-password`, `venue`, `orders`, `reports` | The route files follow their service |

Monolith migrations: `0001`-`0009` create the identity, venue and ordering tables. Every one has a down script in `src/db/migrations/down`, and `test/integration/migrations-roundtrip.test.ts` proves up, down and up on a real MySQL (T017, T032). The monolith applies them with the one-off `legacy-migrate` job before it starts, and any service with a database runs `make migrate s=<svc>`.

Only 3 of the 21 services have code in the monolith (identity, venue, ordering) plus the in-process pieces for realtime and reports. The other services are new code started from `bp-service-template`.

## 2. How the strangler works

1. The monolith and the panel run behind Caddy on `https://bp.localhost` (T027).
2. `bp-gateway` is added in front. Its route table maps each `/api/v1/*` path to an upstream. At the start every path points to the monolith (T040).
3. A service is extracted with `git filter-repo`, keeping the history of its folders, into its own repo (`bp-<service>`) and its own database.
4. The monolith's tests for those paths move with the code and must pass unchanged against the new service (parity).
5. The gateway route for those paths is flipped from the monolith to the service. Flipping back is one environment change.
6. When every path points to a service and parity tests pass, the monolith repo is archived (T291).

Order of a cross-repo change: contracts first, then the producing service, then the consumers.

## 3. Extraction order

| Step | Service | Task | Monolith folders | Why in this position |
| --- | --- | --- | --- | --- |
| 1 | identity | T041 | `src/auth`, `src/mail`, migrations 0001-0007 (identity tables; `venue_venues` is created in 0001 and goes to venue) | Everything else needs its tokens and JWKS (after the gateway, T040) |
| 2 | venue | T050 | `src/venue`, migration 0008, `venue_venues` from 0001 | Small, and orders and realtime need `venue.status` |
| 3 | realtime | T055 | `src/realtime` | Needs `venue.status` and `device.revoked` on RabbitMQ |
| 4 | ordering | T111 (read-only list) | `src/orders`, `src/routes/orders.ts`, migration 0009 | First read-only slice (`GET /orders`), the busiest path; the order saga comes later |
| 5 | reports | T120 (`/reports/today`) | `src/reports`, `src/routes/reports.ts` | `/reports/today` moves from a monolith query to a read model fed by events |

After step 5 the remaining services are built as new code from `bp-service-template`, in this order of phases (from the blueprint): catalog (P06), payments (P09), inventory (P10), customers (P11), content (P12), notify (P13), ops (P03), fiscal (P14), growth (P14), booking (P14), staffing (P14), hardware (P14), channels (P15), intel (P15), procurement (P15).

## 4. Services

The service `gateway` and the service `realtime` have no database. For every other service the database name and database user are `<service>` and `<service>` (one database, one user, grants on that database only, ADR-001). Dev ports and profiles are in the blueprint.

| # | Service | Repo | Phase | Profile |
| --- | --- | --- | --- | --- |
| 1 | gateway | bp-gateway | P04 | core |
| 2 | identity | bp-identity | P04 | core |
| 3 | venue | bp-venue | P05 | core |
| 4 | realtime | bp-realtime | P05 | core |
| 5 | catalog | bp-catalog | P06 | core |
| 6 | ordering | bp-ordering | P07 | core |
| 7 | reports | bp-reports | P08 | core |
| 8 | payments | bp-payments | P09 | core |
| 9 | inventory | bp-inventory | P10 | core |
| 10 | customers | bp-customers | P11 | core |
| 11 | content | bp-content | P12 | core |
| 12 | notify | bp-notify | P13 | core |
| 13 | ops | bp-ops | P03 | core |
| 14 | fiscal | bp-fiscal | P14 | full |
| 15 | growth | bp-growth | P14 | full |
| 16 | booking | bp-booking | P14 | full |
| 17 | staffing | bp-staffing | P14 | full |
| 18 | hardware | bp-hardware | P14 | full |
| 19 | channels | bp-channels | P15 | full |
| 20 | intel | bp-intel | P15 | full |
| 21 | procurement | bp-procurement | P15 | full |

## 5. Owned tables and events per service

Tables come from the blueprint SCH. The group `analytics` in the SCH is the service `reports`. Every service also gets its own `outbox` and `inbox` tables from `@barpraza/service-kit` (ADR-001, ADR-002). The SCH lists an `ops.outbox` table: ops uses it as its own outbox like any other service.

### gateway

- Repo: `bp-gateway`; database: none; extraction: route table in the gateway (T040)
- Monolith folders: `src/middleware` (CSRF, rate limit, request id)
- Owned tables: none
- Produces: none
- Consumes: `permissions.changed`

### identity

- Repo: `bp-identity`; database: `identity`; extraction: step 1
- Monolith folders: `src/auth`, `src/mail`, migrations 0001-0007 (identity tables; `venue_venues` is created in 0001 and goes to venue)
- Owned tables: `users`, `oauth_identities`, `password_resets`, `magic_links`, `roles`, `permissions`, `role_permissions`, `staff_members`, `staff_pins`, `devices`, `device_pairing_codes`, `sessions`, `refresh_tokens`, `auth_attempts`, `mfa_factors`, `passkeys`, `api_keys`, `device_tokens`, `magic_link_codes`
- Produces: `staff.invited`, `staff.signed_in`, `device.revoked`, `customer.registered`, `permissions.changed`
- Consumes: none

### venue

- Repo: `bp-venue`; database: `venue`; extraction: step 2
- Monolith folders: `src/venue`, migration 0008
- Owned tables: `venues`, `venue_settings`, `demo_codes`, `opening_hours`, `special_closures`, `order_pauses`, `zones`, `tables`, `amenities`, `faqs`, `external_listings`
- Produces: `venue.status`, `venue.hours_changed`
- Consumes: `permissions.changed`

### realtime

- Repo: `bp-realtime`; database: none; extraction: step 3
- Monolith folders: `src/realtime`
- Owned tables: none
- Produces: none
- Consumes: `device.revoked`, `venue.status`, `menu.availability`, `order.created`, `order.status_changed`, `order.items_sent`, `print.failed`

### catalog

- Repo: `bp-catalog`; database: `catalog`; extraction: new service, phase P06
- Owned tables: `categories`, `products`, `product_variants`, `allergens`, `product_allergens`, `product_media`, `product_pairings`, `daily_features`, `translations`, `price_history`, `modifier_groups`, `modifiers`, `product_modifier_groups`, `bundles`, `bundle_items`, `price_rules`
- Produces: `menu.availability`, `product.updated`
- Consumes: `stock.low`, `stock.depleted`, `permissions.changed`, `cost.snapshot_updated`

### ordering

- Repo: `bp-ordering`; database: `ordering`; extraction: step 4
- Monolith folders: `src/orders`, `src/routes/orders.ts`, migration 0009
- Owned tables: `orders`, `order_items`, `order_events`, `order_counters`, `pickup_slots`, `order_item_modifiers`
- Produces: `order.created`, `order.status_changed`, `order.cancelled`, `order.collected`, `order.items_sent`, `inventory.reserve_stock`, `inventory.release_stock`
- Consumes: `venue.status`, `venue.hours_changed`, `menu.availability`, `payment.succeeded`, `payment.refunded`, `customer.erasure_requested`, `permissions.changed`, `stock.reserved`, `payment.failed`

### reports

- Repo: `bp-reports`; database: `reports`; extraction: step 5
- Monolith folders: `src/reports`, `src/routes/reports.ts`
- Owned tables: `order_facts`, `item_sales_daily`, `hourly_load`, `channel_tallies`, `app_events`
- Produces: none
- Consumes: `product.updated`, `order.created`, `order.status_changed`, `order.cancelled`, `order.collected`, `payment.succeeded`, `payment.refunded`, `shift.closed`, `timeclock.punched`, `business_day.closed`, `cost.snapshot_updated`

### payments

- Repo: `bp-payments`; database: `payments`; extraction: new service, phase P09
- Owned tables: `shifts`, `payments`, `payment_intents`, `refunds`, `bill_splits`, `bill_split_parts`, `comps`, `provider_webhooks`
- Produces: `payment.succeeded`, `payment.refunded`, `shift.closed`, `payment.failed`, `payment_method.saved`, `payment_method.removed`
- Consumes: `order.cancelled`, `customer.erasure_requested`, `business_day.closed`

### inventory

- Repo: `bp-inventory`; database: `inventory`; extraction: new service, phase P10
- Owned tables: `stock_items`, `recipe_components`, `suppliers`, `stock_movements`, `stock_counts`, `stock_count_lines`, `shopping_lists`, `shopping_list_items`
- Produces: `stock.low`, `stock.depleted`, `stock.reserved`
- Consumes: `order.created`, `order.cancelled`, `inventory.reserve_stock`, `inventory.release_stock`, `goods.received`

### customers

- Repo: `bp-customers`; database: `customers`; extraction: new service, phase P11
- Owned tables: `customers`, `customer_preferences`, `saved_payment_methods`, `consents`, `data_requests`
- Produces: `customer.created`, `customer.erasure_requested`, `consent.changed`, `erasure.done`
- Consumes: `order.created`, `order.collected`, `customer.registered`, `payment_method.saved`, `payment_method.removed`

### content

- Repo: `bp-content`; database: `content`; extraction: new service, phase P12
- Owned tables: `events`, `pages`, `media_assets`, `announcements`, `social_posts`
- Produces: `agenda.published`
- Consumes: none

### notify

- Repo: `bp-notify`; database: `notify`; extraction: new service, phase P13
- Owned tables: `push_subscriptions`, `notification_templates`, `notifications`, `staff_alert_rules`
- Produces: `notification.failed`
- Consumes: `staff.invited`, `venue.status`, `order.created`, `order.status_changed`, `order.cancelled`, `stock.low`, `customer.erasure_requested`, `consent.changed`, `agenda.published`, `loyalty.stamp_added`, `reservation.created`, `print.failed`, `payment.failed`

### ops

- Repo: `bp-ops`; database: `ops`; extraction: new service, phase P03
- Owned tables: `audit_log`, `outbox`, `idempotency_keys`, `jobs`, `feature_flags`, `exports`, `share_links`, `sync_ops`, `approvals`
- Produces: `audit.entry`, `business_day.closed`
- Consumes: `staff.signed_in`, `device.revoked`, `customer.erasure_requested`, `notification.failed`, `fiscal.record_created`, `permissions.changed`, `audit.entry`, `erasure.done`

### fiscal

- Repo: `bp-fiscal`; database: `fiscal`; extraction: new service, phase P14
- Owned tables: `invoices`, `verifactu_records`, `z_reports`, `accounting_exports`
- Produces: `fiscal.record_created`
- Consumes: `order.collected`, `payment.succeeded`, `payment.refunded`, `shift.closed`, `business_day.closed`

### growth

- Repo: `bp-growth`; database: `growth`; extraction: new service, phase P14
- Owned tables: `loyalty_programs`, `loyalty_cards`, `loyalty_ledger`, `promotions`, `promotion_redemptions`, `gift_cards`, `gift_card_ledger`, `feedback`, `review_requests`
- Produces: `loyalty.stamp_added`
- Consumes: `order.collected`, `customer.created`

### booking

- Repo: `bp-booking`; database: `booking`; extraction: new service, phase P14
- Owned tables: `table_qr_codes`, `reservations`, `event_rsvps`, `waitlist_entries`
- Produces: `reservation.created`
- Consumes: none

### staffing

- Repo: `bp-staffing`; database: `staffing`; extraction: new service, phase P14
- Owned tables: `time_entries`, `planned_shifts`, `tip_pools`, `tip_allocations`
- Produces: `timeclock.punched`
- Consumes: none

### hardware

- Repo: `bp-hardware`; database: `hardware`; extraction: new service, phase P14
- Owned tables: `stations`, `product_stations`, `printers`, `print_jobs`
- Produces: `print.failed`
- Consumes: `order.items_sent`

### channels

- Repo: `bp-channels`; database: `channels`; extraction: new service, phase P15
- Owned tables: `external_channels`, `channel_product_mappings`, `external_orders`, `whatsapp_threads`, `webhook_subscriptions`, `webhook_deliveries`
- Produces: none
- Consumes: `venue.hours_changed`, `menu.availability`, `product.updated`, `agenda.published`

### intel

- Repo: `bp-intel`; database: `intel`; extraction: new service, phase P15
- Owned tables: `demand_forecasts`, `weather_snapshots`, `fixture_feeds`, `ai_generations`
- Produces: none
- Consumes: `product.updated`

### procurement

- Repo: `bp-procurement`; database: `procurement`; extraction: new service, phase P15
- Owned tables: `purchase_orders`, `purchase_order_lines`, `supplier_invoices`, `cost_snapshots`
- Produces: `cost.snapshot_updated`, `goods.received`
- Consumes: none

## 6. Done check

- Every service in the blueprint has a section above: 21 of 21.
- Every event in the blueprint list is produced by one service and consumed by the services named in it.
- This file is linked from every repo README and from the agent task header (T004.07).
