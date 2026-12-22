import { expect, test, type Browser, type Page } from "@playwright/test";
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const PASSWORD = "Str0ng!Pass#1";

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  await page.goto("/");
  const status = await page.evaluate(
    async ([body]) => {
      await fetch("/api/v1/staff/auth/csrf");
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      const headers = {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf,
      };
      return (
        await fetch("/api/v1/staff/auth/login", {
          method: "POST",
          headers,
          body,
        })
      ).status;
    },
    [JSON.stringify({ email, password: PASSWORD })],
  );
  expect(status).toBe(200);
  return page;
}

/** Calls the API with the page's session and, when given, an Idempotency-Key. */
function api(
  page: Page,
  method: string,
  path: string,
  body?: object,
  key = "",
) {
  return page.evaluate(
    async ([verb, url, json, idempotencyKey]) => {
      const csrf = document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? "";
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf,
      };
      if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
      const response = await fetch(url, {
        method: verb,
        headers,
        body: json || undefined,
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
      };
    },
    [method, `/api/v1${path}`, body ? JSON.stringify(body) : "", key] as const,
  );
}

/** Closes a count left open by an earlier run, so each test starts with none. */
async function closeLeftover(page: Page): Promise<void> {
  const open = await api(page, "GET", "/stock/counts/current");
  if (open.status === 200) {
    await api(page, "POST", `/stock/counts/${String(open.body.id)}/close`, {
      skip_uncounted: true,
    });
  }
}

async function levelOf(page: Page, id: string): Promise<number> {
  const stock = await api(page, "GET", "/stock");
  return stock.body.items.find((item: { id: string }) => item.id === id)
    .on_hand_milli;
}

test.describe.configure({ mode: "serial" });

test("the owner runs a full count on the Recuento tab and closes it into an adjustment", async ({
  browser,
}) => {
  const item = `Pulpo ${Date.now().toString(36)}`;
  const page = await signedIn(browser, "encargado@example.com");
  await closeLeftover(page);
  const created = await api(page, "POST", "/stock/items", {
    name: item,
    unit: "g",
    min_level_milli: 2_000_000,
  });
  const id = String(created.body.id);
  await api(page, "POST", "/stock/items", {
    name: `Calamar ${Date.now().toString(36)}`,
    unit: "g",
    min_level_milli: 1_000_000,
  });
  await api(
    page,
    "POST",
    "/stock/movements",
    { stock_item_id: id, kind: "in", quantity_milli: 3_000_000 },
    `in-${id}`,
  );

  await page.goto("/stock");
  await page.getByRole("tab", { name: "Recuento" }).click();
  await expect(page.getByText("No hay ningún recuento abierto.")).toBeVisible();
  await page.getByRole("button", { name: "Empezar recuento" }).click();
  await expect(page.getByText(/recuento empezado hoy .* por /)).toBeVisible();
  await expect(page.getByText(/^0 de \d+ contados$/)).toBeVisible();

  const row = page.getByRole("row", { name: new RegExp(item) });
  await expect(row).toContainText("3 kg");
  await expect(row).toContainText("Sin contar");
  await row.getByLabel(`Contado de ${item} (kg)`).fill("mucho");
  await row.getByLabel(`Contado de ${item} (kg)`).blur();
  await expect(row).toContainText("Lo que hay es un número de 0 en adelante.");
  await row.getByLabel(`Contado de ${item} (kg)`).fill("2,4");
  await row.getByLabel(`Contado de ${item} (kg)`).blur();
  await expect(row).toContainText("−0,6 kg");
  await expect(page.getByText(/^1 de \d+ contados$/)).toBeVisible();

  await api(
    page,
    "POST",
    "/stock/movements",
    { stock_item_id: id, kind: "waste", quantity_milli: 500_000 },
    `w-${id}`,
  );

  await page.getByRole("button", { name: "Con diferencia" }).click();
  await expect(page.getByRole("row")).toHaveCount(2);
  await page.reload();
  await page.getByRole("tab", { name: "Recuento" }).click();
  await expect(page.getByRole("row", { name: new RegExp(item) })).toContainText(
    "−0,6 kg",
  );

  await page.getByRole("button", { name: "Cerrar recuento" }).click();
  const dialog = page.getByRole("dialog", { name: "¿Cerrar el recuento?" });
  await expect(dialog).toContainText(
    "Se creará 1 movimiento de ajuste con las diferencias.",
  );
  await expect(dialog).toContainText("sin contar se dejan como están.");
  await dialog.getByRole("button", { name: "Cerrar y ajustar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Recuento cerrado con 1 ajuste.",
  );
  await expect(
    page.getByRole("button", { name: "Empezar recuento" }),
  ).toBeVisible();

  expect(await levelOf(page, id)).toBe(2_400_000 - 500_000);
  const history = await api(
    page,
    "GET",
    `/stock/movements?stock_item_id=${id}&kind=count`,
  );
  expect(history.body.movements).toHaveLength(1);
  expect(history.body.movements[0]).toMatchObject({
    delta_milli: -600_000,
    note: "Recuento completo",
  });
});

test("one open count at a time, lines missing, and floor staff are refused", async ({
  browser,
}) => {
  const page = await signedIn(browser, "encargado@example.com");
  await closeLeftover(page);
  await api(page, "POST", "/stock/items", {
    name: `Pan ${Date.now().toString(36)}`,
    unit: "unit",
    min_level_milli: 0,
  });
  const started = await api(page, "POST", "/stock/counts");
  expect(started.status).toBe(201);
  const second = await api(page, "POST", "/stock/counts");
  expect(second.status).toBe(409);
  expect(second.body.error.code).toBe("count_open");

  const id = String(started.body.id);
  const missing = await api(page, "POST", `/stock/counts/${id}/close`, {});
  expect(missing.status).toBe(422);
  expect(missing.body.error.code).toBe("lines_missing");
  const line = started.body.lines[0];
  const body = {
    lines: [
      { stock_item_id: line.stock_item_id, counted_milli: line.expected_milli },
    ],
  };
  expect(
    (await api(page, "PUT", `/stock/counts/${id}/lines`, body)).status,
  ).toBe(200);

  const floor = await signedIn(browser, "sala@example.com");
  expect((await api(floor, "GET", "/stock/counts/current")).status).toBe(403);
  expect(
    (
      await api(floor, "POST", `/stock/counts/${id}/close`, {
        skip_uncounted: true,
      })
    ).status,
  ).toBe(403);

  expect(
    (
      await api(page, "POST", `/stock/counts/${id}/close`, {
        skip_uncounted: true,
      })
    ).status,
  ).toBe(200);
  const again = await api(page, "POST", `/stock/counts/${id}/close`, {
    skip_uncounted: true,
  });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("count_closed");
});
