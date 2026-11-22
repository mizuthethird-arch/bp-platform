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

## 3. Shifts and cash (T002.03)

- One shift per business day, in Europe/Madrid. A shift opened on Sunday evening and closed after midnight still belongs to Sunday (same rule as the 02:00 close in `docs/scope.md`).
- Opening: the person opening the shift types the opening float (cash in the till), in cents.
- Closing: the person closing the shift types the counted cash, in cents.
- Expected cash = opening float + cash payments - cash refunds.
- Difference = counted cash - expected cash.
- If the difference is not 0, the shift cannot close without a note from the owner explaining it.
- Card terminal payments are listed in the shift report but are not counted as cash.
- Who may open and close a shift: Encargado (permission key to be named by the payments service task, not invented here).
