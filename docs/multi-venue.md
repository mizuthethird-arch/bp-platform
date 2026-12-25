# A second venue

What the platform needs to serve a second bar. Nothing here is built. The bar has not decided whether it wants it, and that agreement is still open.

**DEMO, pendiente de confirmar.** Part 1 assumes one bar. For a second one it takes the recommendation below, a stack per venue.

## How the venue is used today

- Every service with a database reads one `VENUE_ID` when it starts and works for that venue only. No request chooses a venue.
- The staff token carries the venue in `vid`. The gateway passes it on, and the live console separates its events by it.
- Every event names its venue in `venue_id`, but each service has one queue. Two copies of a service with different venues on the same RabbitMQ would take each other's events.

## Per service

A table without `venue_id` hangs from one that has it, unless the next section says otherwise. The tables of the message boxes and the idempotency keys are left out: they are the same in every service.

| Service | Data | Tables with `venue_id` | Tables without it |
| --- | --- | --- | --- |
| booking | reservations, sign-ups and waitlist | `reservations`, `event_rsvps`, `waitlist_entries` | `table_qr_codes`, `booking_locks` |
| catalog | categories, dishes, today, bundles and price rules | `categories`, `products`, `daily_features`, `modifier_groups`, `bundles`, `price_rules` | `product_variants`, `allergens`, `product_allergens`, `product_pairings`, `price_history`, `product_media`, `product_translations`, `translations`, `modifiers`, `product_modifier_groups`, `bundle_items` |
| channels | channels, WhatsApp threads and API keys | `external_channels`, `external_orders`, `order_refs`, `whatsapp_threads`, `api_keys`, `webhook_subscriptions` | `channel_product_mappings`, `webhook_deliveries` |
| content | events, pages, notices, photos and posts | `events`, `pages`, `announcements`, `media`, `drafted_sources`, `social_posts` | none |
| customers | customers and consents | `customers`, `customer_preferences`, `consents`, `data_requests` | `customer_items`, `erasure_replies`, `export_links` |
| fiscal | invoices, VeriFactu records and Z reports | none | `fiscal_orders`, `fiscal_payments`, `fiscal_refunds`, `fiscal_shifts`, `fiscal_days`, `invoice_counters`, `record_chain`, `invoices`, `verifactu_records`, `z_reports`, `accounting_exports`, `verifactu_submissions` |
| growth | stamps, promotions, reviews and gift cards | `loyalty_programs`, `loyalty_cards`, `promotions`, `feedback_orders`, `feedback`, `gift_cards` | `loyalty_ledger`, `promotion_redemptions`, `review_requests`, `gift_card_redemptions`, `gift_card_movements` |
| hardware | printers, stations and print jobs | none | `printers`, `print_jobs`, `stations`, `product_stations`, `kds_lines` |
| identity | roles, staff, devices and sign-in attempts | `roles`, `staff_members`, `devices`, `auth_attempts`, `device_pairing_codes` | `venues`, `users`, `sessions`, `refresh_tokens`, `role_permissions`, `staff_pins`, `device_tokens`, `magic_links`, `magic_link_codes`, `password_resets`, `permissions`, `staff_invitations`, `oauth_identities`, `customer_email_changes`, `mfa_factors`, `recovery_codes`, `passkeys`, `webauthn_challenges` |
| intel | weather, fixtures, forecasts and drafts | `weather_snapshots`, `fixture_feeds`, `demand_forecasts`, `ai_generations`, `fixture_settings` | none |
| inventory | stock, suppliers, recipes and counts | `suppliers`, `stock_items`, `product_names`, `stock_movements`, `stock_counts`, `recipe_lines`, `shopping_list_lines`, `order_stock` | `stock_count_lines` |
| notify | messages, push devices and alerts | `notifications`, `order_contacts`, `order_tracking`, `push_subscriptions`, `staff_alert_rules`, `alert_quiet_hours` | `notification_templates`, `customer_consents`, `whatsapp_opt_ins` |
| ops | audit, flags, exports, approvals and offline taps | `audit_log`, `feature_flags`, `exports`, `approvals`, `sync_ops` | `share_links`, `jobs` |
| ordering | orders, counters and pickup slots | `orders`, `order_counters`, `pickup_slots`, `venue_rules` | `order_items`, `order_events`, `catalog_variants`, `order_sagas`, `order_payment_facts`, `order_item_modifiers` |
| payments | payments, shifts, refunds and saved cards | `payments`, `order_locks`, `bill_splits`, `comps`, `refunds`, `shifts`, `payment_sessions`, `card_setups`, `saved_payment_methods`, `gift_card_sales` | `bill_split_parts`, `provider_events` |
| procurement | purchase orders, invoices and costs | `supplier_prices`, `cost_snapshots`, `purchase_order_counters`, `purchase_orders`, `supplier_invoices` | `purchase_order_lines`, `supplier_invoice_lines` |
| reports | facts of orders, page counter and forecasts | `order_facts`, `channel_tallies`, `order_lines`, `app_events`, `order_states`, `dish_costs`, `forecasts` | `payments` |
| staffing | clock-in, rota and tips | none | `time_entries`, `rota_weeks`, `planned_shifts`, `rota_calendars`, `tip_pools`, `tip_pool_days`, `tip_allocations` |
| venue | settings, hours, tables, FAQs and demo codes | `venue_settings`, `opening_hours`, `order_pauses`, `special_closures`, `amenities`, `faqs`, `zones`, `tables`, `demo_codes`, `audit_entries`, `google_listings` | `venues` |

`gateway` and `realtime` keep no tables. The public web and the panel have no venue of their own: they show what the gateway answers.

## What would clash in one database

- **fiscal, staffing and hardware** have no `venue_id` at all. Invoice numbers, the VeriFactu chain and the Z reports belong to one company, so a second company needs its own chain.
- **booking**: `table_qr_codes` has no venue.
- **catalog**: allergens are shared, which is right, they are the fourteen of the law.
- **identity**: a user can belong to several venues, but the ids of the four base roles are fixed, so they fit one venue.

## Staff and carta

- **Staff**: one person has one user and could work in two venues with a staff record in each. The PIN belongs to the staff record.
- **Carta**: dishes belong to a venue. Two venues with the same carta would each keep a copy.

## Two ways to do it

| | A stack per venue | One stack for all venues |
| --- | --- | --- |
| Work | Settings only: `VENUE_ID`, the host names, the secrets, the NIF and the printers | `venue_id` in the tables above, the venue read from the token or the host in every service, a venue picker in the panel, and one report for all |
| Size | Days | A change in the 19 services with a database, with their migrations and tests |
| Running cost | Another server like the first one, with its own backups | The same server, larger |
| Staff, customers, gift cards | Separate in each venue | Can be shared |
| Risk | Low: the venues cannot see each other | A missing filter shows the data of one venue in the other |

**Recommendation:** a stack per venue for a second bar. One stack for all is worth its cost from the third venue, or when customers must use one account or one gift card in both.

## Try it

The e2e workflow can start the whole stack as another venue, seed it and run the smoke specs (sign-in, carta, public site and orders):

```
gh workflow run e2e.yml --ref dev -f venue_id=22222222-2222-2222-2222-222222222222
```
