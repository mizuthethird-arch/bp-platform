# Veri*factu decision: who issues tickets (C01)

Status: draft. The facts in sections 1 and 2 are unknown until the client and the gestoría answer. Nothing here is invented: empty cells stay empty.
Depends on: `docs/scope.md` v1.0 (app-issued fiscal tickets are parked; the bar's till issues them).

## 1. Tax regime and deadline (T003.01)

Veri*factu applies to billing software (SIF). Deadlines from RD 1007/2023, moved by RDL 15/2025 (checked on 2026-11-22 against law-firm and tax-office summaries; the gestoría must confirm them):

| Taxpayer | Deadline |
| --- | --- |
| Pays Impuesto de Sociedades (company) | 1 January 2027 |
| Everyone else, e.g. autónomo with IRPF | 1 July 2027 |

| Fact | Value |
| --- | --- |
| Tax regime of the bar (IS or IRPF) | unknown, ask the client |
| Deadline that applies | depends on the line above |
| Gestoría name and contact | unknown, ask the client |

Questions to send to the client and the gestoría:

1. How is the bar taxed: Impuesto de Sociedades (a company) or IRPF (an autónomo)?
2. Who is the gestoría, and what is their email or phone?
3. Does the gestoría confirm the deadline that applies to the bar: 1 January 2027 or 1 July 2027?

## 2. The bar's current POS (T003.02)

Questions to send to the client (ask the POS supplier if the client does not know):

1. What is the POS called and who supplies it?
2. Does it print or send a ticket (simplified invoice) for each sale?
3. Does it make a Z report (daily closing)?
4. Does the supplier say it is Veri*factu ready? Since when, and in writing?
5. Can it receive orders from another program through an API? Is there documentation?

| Question | Answer |
| --- | --- |
| POS name and supplier | unknown |
| Tickets | unknown |
| Z report | unknown |
| Veri*factu ready | unknown |
| Receives orders by API | unknown |

## 3. Decision: POS or app (T003.03)

Proposed decision (not final until the gestoría confirms in section 5): **the bar's POS keeps issuing tickets.**

Why:

- v1 is pay at pickup (`docs/decisions/payments.md`). Staff charge at the till and record cash or card in the console.
- If the app does not issue invoices or tickets, it is not billing software for this purpose, so the app needs no Veri*factu work in v1.
- `docs/scope.md` already parks app-issued fiscal tickets.

| | POS issues tickets (proposed) | App issues tickets |
| --- | --- | --- |
| payments service | records payments only | records payments only |
| fiscal service (P14) | not needed in v1 | must exist before the deadline, built against the aeat-mock WireMock stubs |
| Deadline risk | on the POS supplier | on us |

Conditions that make the proposal valid. If any is false, the decision changes to "app issues tickets":

1. The POS supplier confirms in writing that the POS is Veri*factu ready before the deadline in section 1.
2. Every sale, including app orders paid at pickup, is rung up on the POS by staff, so the POS issues the ticket. The app never prints or sends anything that looks like an invoice or ticket.
3. The gestoría agrees that the app only records payments.

Rule for all agents until this file is final: do not build ticket or invoice issuing in any service.

## 4. Record (T003.04)

| Field | Value |
| --- | --- |
| Decision | POS issues tickets (proposed) |
| Date of proposal | 2026-11-22 |
| Tax regime | unknown |
| Deadline | unknown |
| Gestoría contact | unknown |
| Blueprint item C01 | not marked decided yet; mark it when section 5 is filled |

## 5. Gestoría confirmation (T003.05)

| Field | Value |
| --- | --- |
| Confirmed by | not yet |
| Date | not yet |
| Evidence | attach the gestoría's email or signed PDF here |

The gestoría must confirm in writing: the tax regime, the deadline, and that the POS issues the tickets.
