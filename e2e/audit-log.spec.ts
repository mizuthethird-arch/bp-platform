import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { waitForAuditRow } from './helpers/ops-db.ts';
import { publishEvent } from './helpers/rabbit.ts';
import { closeContexts } from './helpers/close-contexts.ts';

test.afterEach(closeContexts);

const OPS_URL = process.env.OPS_URL ?? 'http://127.0.0.1:3000';

test.describe('audit log in bp-ops', () => {
  test('an audit.entry published to bp.events becomes one ops.audit_log row', async () => {
    const id = randomUUID();
    await publishEvent({
      id,
      type: 'audit.entry',
      occurred_at: new Date().toISOString(),
      producer: 'venue',
      venue_id: 'bar-praza',
      data: {
        actor_kind: 'staff',
        actor_id: 'staff-e2e',
        action: 'venue.pause',
        entity: 'venue',
        entity_id: 'bar-praza',
        data: { duration: '15m' },
        ip_hash: null,
        request_id: null,
      },
    });

    const row = await waitForAuditRow(id);
    expect(row).toMatchObject({ service: 'venue', action: 'venue.pause', actor_id: 'staff-e2e', data: { duration: '15m' } });
  });

  test('GET /api/v1/audit-log answers 401 session_expired without a staff session', async ({ request }) => {
    const response = await request.get(`${OPS_URL}/api/v1/audit-log`);
    expect(response.status()).toBe(401);
    expect((await response.json()).error.code).toBe('session_expired');
  });
});
