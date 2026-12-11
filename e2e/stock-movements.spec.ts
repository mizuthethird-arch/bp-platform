import { expect, test, type Browser, type Page } from "@playwright/test";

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

/** Calls the API with the page's session and an optional Idempotency-Key. */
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

test("the owner records an entrada, a merma and a recuento and reads them in Movimientos", async ({
  browser,
}) => {
  const item = `Pulpo ${Date.now().toString(36)}`;
  const page = await signedIn(browser, "encargado@example.com");
  const created = await api(page, "POST", "/stock/items", {
    name: item,
    unit: "g",
    min_level_milli: 2_000_000,
  });
  expect(created.status).toBe(201);

  await page.goto("/stock");
  const row = page.getByRole("row", { name: new RegExp(item) });
  await row.getByRole("button", { name: `Movimiento de ${item}` }).click();
  let form = page.getByRole("form", { name: `Movimiento de ${item}` });
  await form.getByLabel("Cantidad (kg)").fill("3");
  await form.getByLabel("Nota").fill("Albarán 12");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Entrada guardada: ${item}, ahora 3 kg.`,
  );
  await expect(row).toContainText("OK");

  await row.getByRole("button", { name: `Movimiento de ${item}` }).click();
  form = page.getByRole("form", { name: `Movimiento de ${item}` });
  await form.getByLabel("Tipo").selectOption("waste");
  await form.getByLabel("Cantidad (kg)").fill("1,5");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(row).toContainText("1,5 kg");
  await expect(row).toContainText("Bajo mínimo");

  await row.getByRole("button", { name: `Movimiento de ${item}` }).click();
  form = page.getByRole("form", { name: `Movimiento de ${item}` });
  await form.getByLabel("Tipo").selectOption("count");
  await form.getByLabel("Hay ahora (kg)").fill("1,2");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `Recuento guardado: ${item}, ahora 1,2 kg.`,
  );

  await page.getByRole("tab", { name: "Movimientos" }).click();
  await page.getByLabel("Artículo").selectOption({ label: item });
  const history = page.getByRole("region", { name: "Movimientos" });
  await expect(history.getByRole("row")).toHaveCount(4);
  await expect(history.getByRole("row").nth(1)).toContainText("Recuento");
  await expect(history.getByRole("row").nth(1)).toContainText("−0,3 kg");
  await expect(history.getByRole("row").nth(2)).toContainText("−1,5 kg");
  await expect(history.getByRole("row").nth(3)).toContainText("Albarán 12");

  const unit = await api(
    page,
    "PATCH",
    `/stock/items/${String(created.body.id)}`,
    { unit: "ml" },
  );
  expect(unit.status).toBe(409);
  expect(unit.body.error.code).toBe("unit_locked");
});

test("the same Idempotency-Key records one movement and the API refuses bad calls", async ({
  browser,
}) => {
  const page = await signedIn(browser, "encargado@example.com");
  const created = await api(page, "POST", "/stock/items", {
    name: `Pan ${Date.now().toString(36)}`,
    unit: "unit",
    min_level_milli: 0,
  });
  const body = {
    stock_item_id: created.body.id,
    kind: "in",
    quantity_milli: 10_000,
  };
  const key = `e2e-${Date.now().toString(36)}`;
  const first = await api(page, "POST", "/stock/movements", body, key);
  const again = await api(page, "POST", "/stock/movements", body, key);
  expect(first.status).toBe(201);
  expect(again.body).toEqual(first.body);
  const listed = await api(
    page,
    "GET",
    `/stock/movements?stock_item_id=${String(created.body.id)}`,
  );
  expect(listed.body.movements).toHaveLength(1);
  expect(listed.body.movements[0].on_hand_after_milli).toBe(10_000);

  expect((await api(page, "POST", "/stock/movements", body)).status).toBe(400);
  expect(
    (
      await api(
        page,
        "POST",
        "/stock/movements",
        { ...body, quantity_milli: 0 },
        `${key}-0`,
      )
    ).status,
  ).toBe(400);

  const floor = await signedIn(browser, "sala@example.com");
  expect(
    (await api(floor, "POST", "/stock/movements", body, `${key}-f`)).status,
  ).toBe(403);
  expect((await api(floor, "GET", "/stock/movements")).status).toBe(403);
});
