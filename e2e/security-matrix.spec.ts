import { permissionCases } from "@barpraza/testing";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = "Str0ng!Pass#1";
const OWNER = "encargado@example.com";
const KITCHEN = "cocina@example.com";
const SERVICES = [
  "identity",
  "venue",
  "catalog",
  "ordering",
  "content",
  "customers",
  "reports",
  "payments",
  "inventory",
];

interface Answer {
  status: number;
  code: string;
}

/** Calls the API from the page with its cookies, sending the CSRF token only when asked. */
function call(
  page: Page,
  method: string,
  url: string,
  withCsrf: boolean,
): Promise<Answer> {
  return page.evaluate(
    async ([verb, path, csrfWanted]) => {
      const csrf = () =>
        document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      if (csrf() === "") await fetch("/api/v1/staff/auth/csrf");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (csrfWanted) headers["X-CSRF-Token"] = csrf();
      const response = await fetch(path, {
        method: verb,
        headers,
        body: verb === "GET" ? null : "{}",
      });
      const body = await response.json().catch(() => ({}));
      return { status: response.status, code: String(body?.error?.code ?? "") };
    },
    [method, url, withCsrf] as const,
  );
}

const GATEWAY_RATE_WINDOW_MS = 61_000;

test.afterAll(async () => {
  test.setTimeout(GATEWAY_RATE_WINDOW_MS + 10_000);
  await new Promise((resolve) => setTimeout(resolve, GATEWAY_RATE_WINDOW_MS));
});

async function signIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.evaluate(() => fetch("/api/v1/staff/auth/csrf"));
  const answer = await page.evaluate(
    async ([user, password]) => {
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
  expect(answer).toBe(200);
  return page;
}

const routes = SERVICES.flatMap((service) => permissionCases(service))
  .filter((item) => item.url.startsWith("/api/v1/"))
  .filter(
    (item, index, all) =>
      all.findIndex(
        (other) => other.method === item.method && other.url === item.url,
      ) === index,
  );

test("the gateway refuses every guarded route without a session", async ({
  page,
}) => {
  await page.goto("/");
  const gaps: string[] = [];
  for (const route of routes) {
    const answer = await call(page, route.method, route.url, true);
    if (answer.status !== 401)
      gaps.push(`${route.method} ${route.url}: ${String(answer.status)}`);
  }
  expect(gaps).toEqual([]);
});

test("a kitchen session gets 403 on every staff route it has no permission for", async ({
  browser,
}) => {
  const cook = await signIn(browser, KITCHEN);
  const me = await cook.evaluate(() =>
    fetch("/api/v1/staff/auth/me").then((r) => r.json()),
  );
  const granted = new Set<string>(me.permissions);
  const gaps: string[] = [];
  for (const route of routes.filter((item) =>
    item.access.startsWith("admin:"),
  )) {
    if (granted.has(route.access.slice("admin:".length))) continue;
    const answer = await call(cook, route.method, route.url, true);
    if (answer.status !== 403)
      gaps.push(`${route.method} ${route.url}: ${String(answer.status)}`);
  }
  expect(gaps).toEqual([]);
});

test("every state-changing staff route refuses an owner request without the CSRF token", async ({
  browser,
}) => {
  const owner = await signIn(browser, OWNER);
  const gaps: string[] = [];
  for (const route of routes.filter(
    (item) => item.method !== "GET" && item.access.startsWith("admin:"),
  )) {
    const answer = await call(owner, route.method, route.url, false);
    if (answer.status !== 403 || answer.code !== "csrf") {
      gaps.push(
        `${route.method} ${route.url}: ${String(answer.status)} ${answer.code}`,
      );
    }
  }
  expect(gaps).toEqual([]);
});
