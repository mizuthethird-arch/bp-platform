import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

test('anyone reads the bar data and FAQ, without a session and without the tax id', async ({ page }) => {
  await page.goto('/api/v1/menu');
  const answers = await page.evaluate(async () => {
    const read = async (path: string, method = 'GET') => {
      const res = await fetch(`/api/v1${path}`, { method, credentials: 'omit' });
      return { status: res.status, body: await res.text() };
    };
    return {
      venue: await read('/venue'),
      faqs: await read('/venue/faqs?locale=es'),
      tables: await read('/tables'),
      codes: await read('/demo-codes'),
      status: await read('/venue/status'),
      write: await read('/venue', 'PATCH'),
    };
  });

  expect(answers.venue.status).toBe(200);
  expect(JSON.parse(answers.venue.body)).toMatchObject({ name: 'Bar Praza', timezone: 'Europe/Madrid' });
  expect(answers.venue.body).not.toContain('tax_id');
  expect(answers.faqs.status).toBe(200);
  for (const closed of [answers.tables, answers.codes, answers.status]) expect(closed.status).toBe(401);
  /** A change without the CSRF token is refused before the session is looked at. */
  expect(answers.write.status).toBe(403);
});
