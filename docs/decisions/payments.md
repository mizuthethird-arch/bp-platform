# Payments decision for v1: pay at pickup

Status: approved on 2026-11-22. Approval reported by Eliuth Bompart (engineer) in the project thread. The client's own email is not attached yet; add it in section 5 when available.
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
| payments.collect | Owner, Encargado, Sala y barra | Record cash or card terminal payment at pickup |
| payments.comp | Owner | Give an invitation (order or items at 0 EUR) |
| payments.refund | Owner only (locked) | Give money back after a payment |

Every comp and refund needs a reason text. Staff (Encargado, Sala y barra) can only charge. Comps and refunds are owner only in v1.

Note: the permission keys and the roles (owner, Encargado, "Sala y barra") are named in the task but are not defined in any repo yet (identity owns roles). They must be created there with these exact names; this file does not create them.

## 3. Shifts and cash (T002.03)

- One shift per business day, in Europe/Madrid. A shift opened on Sunday evening and closed after midnight still belongs to Sunday (same rule as the 02:00 close in `docs/scope.md`).
- Opening: the person opening the shift types the opening float (cash in the till), in cents.
- Closing: the person closing the shift types the counted cash, in cents.
- Expected cash = opening float + cash payments - cash refunds.
- Difference = counted cash - expected cash.
- If the difference is not 0, the shift cannot close without a note from the owner explaining it.
- Card terminal payments are listed in the shift report but are not counted as cash.
- Who may open and close a shift: the owner (permission key to be named by the payments service task, not invented here).

## 4. Card terminal and parked options (T002.04)

- Card terminal: manual amount entry. Whoever charges (owner or staff) types the amount on the bar's terminal and then records "card" in the console. There is no terminal (datáfono) integration in v1.
- Parked, not built in v1: online card payments with Stripe, or Redsys with Bizum. In Part 1 they would be simulated by payments-sim; in Part 2 each real provider would be its own task. `online_payment_enabled` stays 0 until then.

## 5. Client confirmation (T002.05)

Approved on 2026-11-22, reported by the engineer. Evidence: project thread. Attach the client's email here when received. The PM then links this file from payments tasks T130 and its console task.

Questions to send:

1. In v1, customers only pay at pickup (cash or card terminal). Online payment stays off. OK?
2. Who charges: Encargado and Sala y barra. Who gives invitations: only Encargado. Who refunds: only you, the owner. OK?
3. One cash shift per business day, with an opening float and a counted amount at close. If the count differs, you must write a note. OK?
4. The card terminal is used by hand; staff type the same amount in the app. OK?
