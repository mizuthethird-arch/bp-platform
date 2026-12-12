import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "Str0ng!Pass#1";
const OWNER = "encargado@example.com";

interface Answer {
  status: number;
  body: Record<string, unknown> & { error?: { code?: string } };
}

interface Feed {
  type: string;
  data: { id?: string; order_id?: string; sound_cue?: boolean };
}

/** Calls the API from the page with its cookies, the CSRF token and any extra headers. */
function api(
  page: Page,
  method: string,
  path: string,
  body?: object,
  extra: Record<string, string> = {},
): Promise<Answer> {
  return page.evaluate(
    async ([verb, url, json, more]) => {
      const csrf = () =>
        document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      if (csrf() === "") await fetch("/api/v1/staff/auth/csrf");
      const response = await fetch(`/api/v1${url}`, {
        method: verb,
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf(),
          ...more,
        },
        body: json || null,
      });
      return {
        status: response.status,
        body: await response.json().catch(() => ({})),
      };
    },
    [method, path, body ? JSON.stringify(body) : "", extra] as const,
  );
}

async function guest(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  return page;
}

async function staff(browser: Browser): Promise<Page> {
  const page = await guest(browser);
  const login = await api(page, "POST", "/staff/auth/login", {
    email: OWNER,
    password: PASSWORD,
    remember_device: false,
  });
  expect(login.status).toBe(200);
  return page;
}

/** Opens the console stream in the page and keeps every message in window.feed. */
async function openFeed(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const store = window as unknown as { feed: unknown[] };
        store.feed = [];
        const socket = new WebSocket(
          `wss://${location.host}/api/v1/console/stream`,
        );
        socket.onmessage = (message) =>
          store.feed.push(JSON.parse(String(message.data)));
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error("console stream refused"));
      }),
  );
}

const feedOf = (page: Page): Promise<Feed[]> =>
  page.evaluate(() => (window as unknown as { feed: Feed[] }).feed);

const idOf = (message: Feed): string | undefined =>
  message.data.order_id ?? message.data.id;

/** A cart of one available dish for the last free pickup slot of a day a week ahead. */
async function cart(
  page: Page,
): Promise<{ items: { variant_id: string; qty: number }[]; pickup: string }> {
  const menu = await api(page, "GET", "/menu");
  const categories = menu.body["categories"] as {
    items: { is_available: boolean; variants: { id: string }[] }[];
  }[];
  const variant = categories
    .flatMap((category) => category.items)
    .find((item) => item.is_available)?.variants[0]?.id;
  const date = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const slots = (await api(page, "GET", `/pickup-slots?date=${date}`)).body["slots"] as {
    starts_at: string;
    remaining: number;
  }[];
  const pickup = slots.filter((slot) => slot.remaining > 0).at(-1)?.starts_at;
  expect(variant).toBeDefined();
  expect(pickup).toBeDefined();
  return {
    items: [{ variant_id: String(variant), qty: 2 }],
    pickup: String(pickup),
  };
}

test.beforeEach(async ({ browser }) => {
  const owner = await staff(browser);
  expect((await api(owner, "DELETE", "/venue/pause")).status).toBe(200);
  await owner.context().close();
});

test("a guest order runs the saga, reaches the console within 1 s and is followed to collected", async ({
  browser,
}) => {
  const owner = await staff(browser);
  await openFeed(owner);
  const customer = await guest(browser);
  const order = await cart(customer);

  const quote = await api(customer, "POST", "/orders/quote", order);
  expect(quote.status).toBe(200);
  const total = quote.body["total_cents"];

  const key = randomUUID();
  const sentAt = Date.now();
  const placed = await api(
    customer,
    "POST",
    "/orders",
    { ...order, customer_name: "M3" },
    { "Idempotency-Key": key },
  );
  expect(placed.status).toBe(201);
  expect(placed.body).toMatchObject({
    status: "new",
    channel: "app",
    total_cents: total,
  });
  const id = String(placed.body["id"]);
  const token = String(placed.body["tracking_token"]);

  await expect
    .poll(
      async () =>
        (await feedOf(owner)).some(
          (m) => m.type === "order.created" && idOf(m) === id,
        ),
      { timeout: 1000 },
    )
    .toBe(true);
  expect(Date.now() - sentAt).toBeLessThan(2000);

  const replay = await api(
    customer,
    "POST",
    "/orders",
    { ...order, customer_name: "M3" },
    { "Idempotency-Key": key },
  );
  expect(replay.status).toBe(201);
  expect(replay.body["id"]).toBe(id);

  const read = await api(customer, "GET", `/orders/${id}`, undefined, {
    "X-Tracking-Token": token,
  });
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({ id, status: "new" });
  const wrong = await api(customer, "GET", `/orders/${id}`, undefined, {
    "X-Tracking-Token": "0".repeat(32),
  });
  expect(wrong.status).toBe(404);

  for (const to of ["preparing", "ready", "collected"]) {
    expect(
      (await api(owner, "POST", `/orders/${id}/status`, { to })).status,
    ).toBe(200);
  }
  await expect
    .poll(
      async () =>
        (
          await api(customer, "GET", `/orders/${id}`, undefined, {
            "X-Tracking-Token": token,
          })
        ).body["status"],
    )
    .toBe("collected");
  await expect
    .poll(
      async () =>
        (await feedOf(owner)).filter(
          (m) => m.type === "order.status_changed" && idOf(m) === id,
        ).length,
      { timeout: 2000 },
    )
    .toBe(3);
});

test("a pause refuses the next quote within 1 s and resuming accepts it again", async ({
  browser,
}) => {
  const owner = await staff(browser);
  const customer = await guest(browser);
  const order = { ...(await cart(customer)), pickup: "asap" };

  expect(
    (
      await api(owner, "POST", "/venue/pause", {
        duration: "rest_of_day",
        reason: "e2e M3",
      })
    ).status,
  ).toBe(200);
  try {
    await expect
      .poll(
        async () =>
          (await api(customer, "POST", "/orders/quote", order)).body.error
            ?.code,
        { timeout: 1000, intervals: [100] },
      )
      .toBe("not_accepting_orders");
  } finally {
    expect((await api(owner, "DELETE", "/venue/pause")).status).toBe(200);
  }
  await expect
    .poll(
      async () => (await api(customer, "POST", "/orders/quote", order)).status,
      { timeout: 1000, intervals: [100] },
    )
    .toBe(200);
});

test("a guest cannot move an order and staff cannot make an illegal move", async ({
  browser,
}) => {
  const owner = await staff(browser);
  const customer = await guest(browser);
  const placed = await api(
    customer,
    "POST",
    "/orders",
    { ...(await cart(customer)), customer_name: "M3" },
    { "Idempotency-Key": randomUUID() },
  );
  expect(placed.status).toBe(201);
  const id = String(placed.body["id"]);

  expect(
    (await api(customer, "POST", `/orders/${id}/status`, { to: "ready" }))
      .status,
  ).toBe(401);
  const illegal = await api(owner, "POST", `/orders/${id}/status`, {
    to: "collected",
  });
  expect(illegal.status).toBe(409);
  expect(illegal.body.error?.code).toBe("invalid_transition");
  expect(
    (await api(owner, "POST", `/orders/${id}/cancel`, { reason: "e2e M3" }))
      .status,
  ).toBe(200);
});
