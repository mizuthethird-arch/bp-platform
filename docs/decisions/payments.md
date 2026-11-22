# Payments decision for v1: pay at pickup

Status: proposed, waiting for the client's confirmation (T002.05).
Depends on: `docs/scope.md` v1.0 (payment at pickup for now).

## 1. Payment mode (T002.01)

v1 supports one payment mode: `at_pickup`. The customer pays in the bar when collecting the order, in cash or with the bar's card terminal.

Defaults the payments and venue services must use for v1:

| Setting | Value |
| --- | --- |
| payment_mode | at_pickup |
| pay_at_pickup_enabled | 1 |
| online_payment_enabled | 0 |

Note: `venue.venue_settings` does not exist yet in any repo. These are the values it must have when the venue service creates it; its migration and seed must match this table.

## 2. Who may charge, comp and refund (T002.02)

| Permission key | Who | Meaning |
| --- | --- | --- |
| payments.collect | Encargado, Sala y barra | Record cash or card terminal payment at pickup |
| payments.comp | Encargado | Give an invitation (order or items at 0 EUR) |
| payments.refund | Owner only (locked) | Give money back after a payment |

Every comp and refund needs a reason text. Nobody else, including Encargado, can refund.

Note: the permission keys and the roles Encargado and "Sala y barra" are named in the task but are not defined in any repo yet (identity owns roles). They must be created there with these exact names; this file does not create them.
