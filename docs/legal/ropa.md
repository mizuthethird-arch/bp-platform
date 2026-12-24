# Record of processing activities

GDPR art. 30. Controller: Bar Praza. The name, address, tax id and privacy contact of the bar are still missing, and the bar and its gestoría have to approve this record.

| Activity | People | Data | Purpose and basis | Where | Kept |
| --- | --- | --- | --- | --- | --- |
| Accounts | Customers | Name, email, phone, password hash, language, sessions with a hash of the address | Sign in. Contract | identity | While the account exists |
| Customer record | Customers | Name, hash and last 3 digits of the phone, email, usual items, preferences, consents | Attend the customer. Contract, and consent for marketing | customers | While the account exists |
| Orders | Customers and guests | Name, email, notes, items | Prepare and hand over the order. Contract | ordering | Name and notes 30 days after the order ends. Amounts 6 years. The email, see the open points |
| Payments | Customers | Method, amount, name on a part of a split bill, brand and last 4 digits of a saved card | Charge and refund. Contract, legal obligation | payments | 6 years. Saved cards until the customer removes them, then the hidden row of the open points |
| Invoices | Customers who ask for one | Name and tax id | Issue the invoice. Legal obligation | fiscal | 6 years |
| Messages | Customers and guests | Email, phone, devices, delivery log with the last 3 digits | Tell the customer about the order. Contract | notify | 90 days |
| Loyalty, codes and ratings | Customers | Stamps, used codes, rating and comment | Rewards. Contract | growth | While the account exists |
| Gift cards | Who receives one | Email and message | Send the card. Contract | growth | Until the card expires, 2 years. See the open points |
| Reservations | Guests | Name, phone, comment | Keep the table. Contract | booking | 90 days after the date |
| Event sign-ups and waitlist | Guests and customers | Name or contact | One message, or the number of people. Consent | booking | 30 days |
| WhatsApp conversations | Customers and guests | Last message, hash and last 2 digits of the phone | Answer. Contract | channels | 30 days |
| Working time, rota and tips | Staff | Hours, planned shifts, share of the tips | Legal record of working time (Estatuto de los Trabajadores art. 34.9), contract | staffing | Hours 4 years |
| Staff accounts and audit log | Staff | Name, email, role, what they changed | Security. Legitimate interest | identity, ops | Sessions 30 days after they end. Sign-in attempts and audit log 12 months. The name, see the open points |

Nobody receives this data except the providers that carry it out: the payment provider, the mail, SMS and WhatsApp providers and the hosting. Part 1 runs with test providers only, so their contracts (GDPR art. 28) are part of going live.

Security: every service has its own database and user, access needs a session and a permission, phones and addresses are hashed where the number is not needed, and the backups stay on the same machine.

## Requests of customers

What an export and an erasure do is in [docs/privacy/retention.md](../privacy/retention.md). `tests/privacy.test.ts` rehearses one of each on the whole stack. Measured on 2026-12-24:

| Request | Result |
| --- | --- |
| Access | The file with the data of 10 areas was ready 1 second after the request |
| Erasure | Closed in 1 second by 6 services: ordering, payments, notify, growth, booking and channels. ops does not answer, because it keeps no name or contact of a customer. After it, no table of any database has the name or the email |

The legal limit is one month, so the time goes into checking who asks, not into the system.

## Open points

- Data without a period, or with two that contradict each other: guests in customers, the email of an order, the removed cards, the names of former staff, gift cards and the files in `bp-exports`. The list is in [docs/privacy/retention.md](../privacy/retention.md#open-points).
- The answers a service stores to repeat a call (`idempotency_keys`) are out of date after a day, but the row stays until the same key comes again. Ordering and booking delete them.
- The published events of a service hold the data of the event for 7 days in its `outbox`.
- An erased person is still in the backups until they are deleted. After `make restore`, repeat the erasures made after that backup.
