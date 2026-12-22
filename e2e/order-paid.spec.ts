import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ensureOpenShift } from "./helpers/shift.ts";
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = "Str0ng!Pass#1";
const OWNER = "encargado@example.com";
const SALA = "sala@example.com";

interface Answer {
  status: number;
  body: Record<string, any>;
}

/** Calls the API from the page with its cookies, the CSRF token and a fresh Idempotency-Key. */
function api(
  page: Page,
  method: string,
  path: string,
  body?: object,
): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, idempotency]) => {
      const csrf = () =>
        document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      if (csrf() === "") await fetch("/api/v1/staff/auth/csrf");
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf(),
          "Idempotency-Key": idempotency,
        },
        body: json || null,
      });
      return {
        status: response.status,
        body: await response.json().catch(() => ({})),
      };
    },
    [method, path, body ? JSON.stringify(body) : "", randomUUID()] as const,
  );
}

async function staff(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  expect(
    (
      await api(page, "POST", "/staff/auth/login", {
        email,
        password: PASSWORD,
        remember_device: false,
      })
    ).status,
  ).toBe(200);
  if (email === OWNER) await ensureOpenShift(page);
  return page;
}

async function firstVariant(page: Page): Promise<string> {
  const menu = (await api(page, "GET", "/menu")).body["categories"] as {
    items: { is_available: boolean; variants: { id: string }[] }[];
  }[];
  const dish = menu
    .flatMap((category) => category.items)
    .find((item) => item.is_available);
  return String(dish?.variants[0]?.id);
}

/** Opens a bar ticket with one line and returns its id and total. */
async function openTicket(sala: Page): Promise<{ id: string; total: number }> {
  const opened = await api(sala, "POST", "/staff/orders", { channel: "bar" });
  expect(opened.status).toBe(201);
  const id = String(opened.body["id"]);
  const added = await api(sala, "POST", `/orders/${id}/items`, {
    items: [{ variant_id: await firstVariant(sala), qty: 2 }],
  });
  expect(added.status).toBe(201);
  return { id, total: Number(added.body["total_cents"]) };
}

const pay = (page: Page, id: string, cents: number) =>
  api(page, "POST", `/orders/${id}/payments`, {
    method: "cash",
    amount_cents: cents,
  });
const statusOf = async (page: Page, id: string) =>
  String((await api(page, "GET", `/orders/${id}`)).body["status"]);

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser, OWNER);
  expect((await api(owner, "DELETE", "/venue/pause")).status).toBe(200);
  await owner.context().close();
});

test("a ticket stays open while partly paid, closes once fully paid and stays closed after a refund", async ({
  browser,
}) => {
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const { id, total } = await openTicket(sala);
  const first = Math.floor(total / 2);

  const part = await pay(sala, id, first);
  expect(part.status).toBe(201);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(await statusOf(sala, id)).toBe("open");

  expect((await pay(sala, id, total - first)).status).toBe(201);
  await expect.poll(() => statusOf(sala, id), { timeout: 20_000 }).toBe("paid");
  const timeline = (await api(sala, "GET", `/orders/${id}/timeline`)).body[
    "data"
  ] as { to_status: string; actor_kind: string }[];
  expect(
    timeline.some(
      (event) => event.to_status === "paid" && event.actor_kind === "system",
    ),
  ).toBe(true);

  const refund = await api(
    owner,
    "POST",
    `/payments/${String(part.body["id"])}/refunds`,
    { amount_cents: first, reason: "error" },
  );
  expect(refund.status).toBe(201);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(await statusOf(sala, id)).toBe("paid");
});

test("a ticket comped in part and paid for the rest is closed", async ({
  browser,
}) => {
  const sala = await staff(browser, SALA);
  const owner = await staff(browser, OWNER);
  const { id, total } = await openTicket(sala);
  const comp = await api(owner, "POST", `/orders/${id}/comps`, {
    kind: "amount",
    amount_cents: 100,
    reason: "staff",
  });
  expect(comp.status).toBe(201);
  expect((await pay(sala, id, total - 100)).status).toBe(201);
  await expect.poll(() => statusOf(sala, id), { timeout: 20_000 }).toBe("paid");
});
