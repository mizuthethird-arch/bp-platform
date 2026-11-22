# Veri*factu decision: who issues tickets (C01)

Status: approved on 2026-11-22. Approval reported by Eliuth Bompart (engineer) in the project thread. The gestoría's own written confirmation is not attached yet; add it in section 5 when available.
Depends on: `docs/scope.md` v1.0 (app-issued fiscal tickets are parked; the bar's till issues them).

## 1. Tax regime and deadline (T003.01)

Veri*factu applies to billing software (SIF). Deadlines from RD 1007/2023, moved by RDL 15/2025 (checked on 2026-11-22 against law-firm and tax-office summaries; the gestoría must confirm them):

| Taxpayer | Deadline |
| --- | --- |
| Pays Impuesto de Sociedades (company) | 1 January 2027 |
| Everyone else, e.g. autónomo with IRPF | 1 July 2027 |

| Fact | Value |
| --- | --- |
| Tax regime of the bar (IS or IRPF) | IRPF (autónomo), reported by the engineer |
| Deadline that applies | 1 July 2027, to be confirmed by the gestoría |
| Gestoría name and contact | untitled: not provided yet |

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
| Tickets | none: the current system does not print them |
| Z report | none: the current system does not make one |
| Veri*factu ready | unknown |
| Receives orders by API | unknown |

## 3. Decision: POS or app (T003.03)

Decision (approved 2026-11-22; the gestoría's written confirmation in section 5 is still to attach): **v1 issues no tickets or invoices, in the app or in a fiscal service.** The current system does not print tickets or a Z report, and the client will add that much later.

Why:

- v1 is pay at pickup (`docs/decisions/payments.md`). The payments service only records payments.
- If the app does not issue invoices or tickets, it is not billing software for Veri*factu in v1.
- `docs/scope.md` parks app-issued fiscal tickets.

| | Later: a POS issues tickets | Later: the app issues tickets |
| --- | --- | --- |
| payments service | records payments only | records payments only |
| fiscal service (P14) | not needed | must exist before 1 July 2027, built against the aeat-mock WireMock stubs |
| Deadline risk | on the POS supplier | on us |

Rules for all agents until this file is final:

1. Do not build ticket or invoice issuing in any service.
2. Nothing the app prints or sends may look like an invoice or ticket. Payment receipts say "not a fiscal ticket".
3. When the client decides to start issuing tickets, this file is reopened. Either the new POS must be Veri*factu ready, or the fiscal service becomes a must before 1 July 2027.

Question for the gestoría: is it acceptable that the bar does not issue tickets today, and that v1 only records payments? The gestoría decides if the bar must issue simplified invoices now.

## 4. Record (T003.04)

| Field | Value |
| --- | --- |
| Decision | v1 issues no tickets; ticket issuing is decided later |
| Date | 2026-11-22 |
| Tax regime | IRPF |
| Deadline | 1 July 2027 (to confirm) |
| Gestoría contact | untitled: not provided yet |
| Blueprint item C01 | decided, marked in the blueprint |

## 5. Gestoría confirmation (T003.05)

| Field | Value |
| --- | --- |
| Confirmed by | approved by the engineer (reported); gestoría not yet |
| Date | 2026-11-22 |
| Evidence | project thread. Attach the gestoría's email or signed PDF here when received |

The gestoría must confirm in writing: the tax regime, the 1 July 2027 deadline, and that v1 may record payments without issuing tickets.
