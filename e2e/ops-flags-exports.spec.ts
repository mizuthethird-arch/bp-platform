import { expect, test } from '@playwright/test';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const OPS_URL = process.env.OPS_URL ?? 'http://127.0.0.1:3000';

test.describe('flags, exports and share links in bp-ops', () => {
  test('GET /api/v1/feature-flags answers 401 session_expired without a staff session', async ({ request }) => {
    const response = await request.get(`${OPS_URL}/api/v1/feature-flags`);
    expect(response.status()).toBe(401);
    expect((await response.json()).error.code).toBe('session_expired');
  });

  test('PATCH /api/v1/feature-flags/{key} answers 401 session_expired without a staff session', async ({ request }) => {
    const response = await request.patch(`${OPS_URL}/api/v1/feature-flags/channels.sms`, { data: { enabled: true } });
    expect(response.status()).toBe(401);
    expect((await response.json()).error.code).toBe('session_expired');
  });

  test('POST /api/v1/ops/exports answers 401 without a service token', async ({ request }) => {
    const response = await request.post(`${OPS_URL}/api/v1/ops/exports`, { data: {} });
    expect(response.status()).toBe(401);
  });

  test('GET /api/v1/share-links/{token} answers 404 for a token that was never created', async ({ request }) => {
    const response = await request.get(`${OPS_URL}/api/v1/share-links/never-created`);
    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe('not_found');
  });
});
