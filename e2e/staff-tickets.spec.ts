import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = "Str0ng!Pass#1";

interface Line {
  id: string;
  version: number;
  sent_at: string | null;
  served_at: string | null;
}

interface Ticket {
  id: string;
  status: string;
  total_cents: number;
  lines: Line[];
}

interface Answer {
  status: number;
  body: { error?: { code: string } } & Partial<Ticket> &
    Record<string, unknown>;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/");
  const status = await page.evaluate(
    async ([user, password]) => {
      await fetch("/api/v1/staff/auth/csrf");
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      const response = await fetch("/api/v1/staff/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ email: user, password, remember_device: false }),
      });
      return response.status;
    },
    [email, PASSWORD] as const,
  );
  expect(status).toBe(200);
}

/** Calls the API from the page with the staff cookies, the CSRF header and a fresh Idempotency-Key. */
const call = (
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> =>
  page.evaluate(
    async ([verb, url, payload, key]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      const response = await fetch(url, {
        method: verb,
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          "Idempotency-Key": key,
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      return {
        status: response.status,
        body: (await response.json()) as Answer["body"],
      };
    },
    [method, `/api/v1${path}`, body, randomUUID()] as const,
  );

async function firstVariant(page: Page): Promise<string> {
  const menu = await page.evaluate(async () =>
    (await fetch("/api/v1/menu")).json(),
  );
  type Dish = { is_available: boolean; variants: { id: string }[] };
  const dishes = (
    menu as { categories: { items: Dish[] }[] }
  ).categories.flatMap((category) => category.items);
  const dish = dishes.find(
    (item) => item.is_available && item.variants.length > 0,
  );
  if (dish === undefined)
    throw new Error("the seeded menu has no available dish");
  return dish.variants[0]?.id ?? "";
}

test("staff open a ticket, send lines to the kitchen, the kitchen serves them and the ticket closes", async ({
  page,
}) => {
  await signIn(page, "sala@example.com");
  const variant = await firstVariant(page);

  const opened = await call(page, "POST", "/staff/orders", {
    channel: "table",
    table_id: "mesa-4",
  });
  expect(opened.status).toBe(201);
  const id = opened.body.id as string;

  const added = await call(page, "POST", `/orders/${id}/items`, {
    items: [{ variant_id: variant, qty: 2 }],
  });
  expect(added.status).toBe(201);
  const line = (added.body.lines as Line[])[0] as Line;

  const edited = await call(page, "PATCH", `/orders/${id}/items/${line.id}`, {
    version: 1,
    qty: 3,
  });
  expect((edited.body.lines as Line[])[0]?.version).toBe(2);
  const stale = await call(page, "PATCH", `/orders/${id}/items/${line.id}`, {
    version: 1,
    qty: 1,
  });
  expect(stale.body.error?.code).toBe("stale_version");

  const sent = await call(page, "POST", `/orders/${id}/send-to-kitchen`);
  expect(sent.status).toBe(200);
  expect((sent.body.lines as Line[])[0]?.sent_at).not.toBeNull();

  const voidBySala = await call(
    page,
    "DELETE",
    `/orders/${id}/items/${line.id}`,
    { version: 2, reason: "x" },
  );
  expect(voidBySala.status).toBe(403);
  expect(
    (await call(page, "POST", `/orders/${id}/status`, { to: "paid" })).body
      .error?.code,
  ).toBe("lines_pending");

  await signIn(page, "cocina@example.com");
  const served = await call(
    page,
    "POST",
    `/orders/${id}/items/${line.id}/served`,
  );
  expect((served.body.lines as Line[])[0]?.served_at).not.toBeNull();

  await signIn(page, "sala@example.com");
  const paid = await call(page, "POST", `/orders/${id}/status`, { to: "paid" });
  expect(paid.status).toBe(200);
  expect(paid.body.status).toBe("paid");
});
