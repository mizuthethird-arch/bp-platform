# Part 1, group 1: T220, T221, T216 and T376

Invoices with Veri\*factu records, Z reports, accounting files, and the Agenda and Historia pages.

The AEAT and the accounting programs are mocks. Nothing leaves this computer.

## Start the stack

```powershell
cd D:\CLAUDE-AI-PROJECTS\bp-platform
docker compose -p bp-platform --profile core --profile full up -d --wait fiscal
docker compose -p bp-platform --profile core up -d --wait
```

An `env/fiscal.env` or `env/identity.env` from before this change needs the new lines of its `.env.example`: `PROVIDER_ACCOUNTING`, `A3_COMPANY_CODE`, `S3_*`, and `fiscal.verify` in `SERVICE_CLIENT_SCOPES`.

## What works

| #   | Feature                                                                                           | Where                                      |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 1   | Simplified and full invoices of a paid, collected order, numbered without gaps                    | `POST /api/v1/orders/{id}/invoice`         |
| 2   | VAT split by rate, 10% and 21%, on invoices and Z reports                                         | invoice, Z report                          |
| 3   | VAT rate of each price of a dish                                                                  | panel, Carta, "Precios en euros"           |
| 4   | A record for each invoice, chained by hash, sent to the AEAT mock in order                        | `GET /api/v1/invoices/{id}/record`         |
| 5   | Check of the whole chain                                                                          | `GET /internal/chain/verify`               |
| 6   | After an AEAT outage the records are sent in the same order, however long it lasted               | fiscal submitter                           |
| 7   | The fiscal user of MySQL cannot change or delete an invoice or a record                           | `fiscal-grants` job                        |
| 8   | One corrective invoice for each invoice                                                           | `POST /api/v1/invoices/{id}/rectify`       |
| 9   | Z report of a closed shift or day, with the totals by payment method and VAT rate                 | `POST /api/v1/z-reports`                   |
| 10  | Accounting file, CSV or A3, with a link that works for 24 hours                                   | `POST /api/v1/accounting/exports`          |
| 11  | Agenda by day, with a calendar file for each event, in Spanish and Galician                       | `/agenda`, `/gl/agenda`                    |
| 12  | Next events and announcements on the home page                                                    | `/`, `/gl/`                                |
| 13  | A published event shows within 30 seconds, and one that ended leaves                              | `/agenda`, `/`                             |
| 14  | Historia with images, in Spanish and Galician. Without a Galician text it shows the Spanish one   | `/historia`, `/gl/historia`                |
| 15  | The Historia editor uploads images and shows them in the preview                                  | panel, Contenido, Historia                 |

## Test the Agenda and Historia

1. Sign in to the panel at `https://bp.localhost` as the owner and open `/contenido/agenda`.
2. Create an event for tomorrow at 21:00 with a place and a capacity, and leave it as a draft.
3. Open `https://public.bp.localhost/agenda`. The draft is not there.
4. Publish the event. Within 30 seconds, or at once when you go back to the tab, it shows under its day.
5. Press "Añadir al calendario". An `.ics` file downloads with the title and the time.
6. Open `https://public.bp.localhost/`. The event is under "Próximo en la praza" and its title opens the Agenda.
7. Open `/gl/agenda`. The day and the buttons are in Galician.
8. Change the event so that it started two hours ago and ended one minute ago. It leaves both pages.
9. Open `/contenido/historia` in the panel. Write a description, choose a JPEG, PNG or WebP, and see it in the preview. Publish.
10. Open `/historia`. The text and the image are there. A `<script>` in the text shows as text.
11. Stop the content service with `docker compose -p bp-platform stop content` and reload `/agenda`. The page keeps the events it was built with. Start it again with `docker compose -p bp-platform start content`.

## Test the invoices

Use the browser console on `https://bp.localhost/api/v1/menu` after signing in as the owner. Paste this helper first:

```js
const api = async (method, path, body) => {
  const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
  if (!csrf()) await fetch('/api/v1/staff/auth/csrf');
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': crypto.randomUUID() },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};
```

1. In the panel, open a dish and set one price to "IVA 21%". Save.
2. Order that dish and one at 10%, charge the order in full and take it to "Entregado". Copy the order id.
3. `await api('POST', '/orders/<id>/invoice', { kind: 'simplified' })` answers 200 with two `vat_lines`, 1000 and 2100. Run it again: same invoice.
4. `await api('POST', '/orders/<id>/invoice', { kind: 'full' })` answers 422 `customer_required` when no customer is sent.
5. `await api('GET', '/invoices/<invoice id>/record')` changes from `pending` to `accepted` in a few seconds.
6. `await api('POST', '/invoices/<invoice id>/rectify', { reason: 'Prueba' })` answers an `R` invoice with negative amounts. A second time answers 409 `already_rectified`.
7. Check the chain:

   ```powershell
   docker compose -p bp-platform run --rm --no-deps scheduler node scripts/run-verify-chain.ts
   ```

   It prints `"valid":true` and the number of records.

## Test the Z report and the accounting file

1. With the shift open, `await api('POST', '/z-reports', { scope: 'shift', shift_id: '<id>' })` answers 409 `period_not_closed`.
2. Close the shift in the panel and repeat. The report has the totals by method and by VAT rate. Repeat again: same report.
3. Close the same shift a second time through the API: 409 `shift_closed`.
4. `await api('POST', '/accounting/exports', { target: 'csv', from: '2026-12-01', to: '<today>' })` answers a `download_url`. Open it: a CSV with one row for each invoice.
5. The same with `target: 'a3'`: every line has 254 characters.
6. As a waiter, the export and the invoice book answer 403.

## Choices made

- The search engine data of the Agenda changes when the site is built again (`make public-build`). The live refresh is for visitors.
- An event without an end leaves the Agenda 24 hours after its start.
- A price without a rate is at 10%, and so is a menu del día.
- The business day ends at 02:00, as in orders and payments.
- The exported file of a period is not written again, so export a period after it ends.

## Pending

- **DEMO, pendiente de confirmar.** The export formats, the VAT rates and the decision that v1 issues no fiscal tickets are demo values. The gestoría has not confirmed them.
- The A3 layout was written without the official document of A3.
- The AEAT test environment has never been used. It needs a certificate (Part 2).
