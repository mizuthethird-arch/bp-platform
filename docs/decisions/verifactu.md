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
