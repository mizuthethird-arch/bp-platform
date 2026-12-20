import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MOCK_IDS = ['mail', 's3', 'oauth-google', 'sms-whatsapp', 'aeat', 'accounting', 'aggregators', 'google-business', 'instagram', 'weather', 'fixtures', 'ocr', 'claude-api', 'payments-sim', 'stripe-mock'];
const doc = readFileSync('docs/mocks.md', 'utf8');

describe('docs/mocks.md', () => {
  it.each(MOCK_IDS)('has a table row for %s', (id) => {
    expect(doc).toMatch(new RegExp(`^\\| ${id} \\|`, 'm'));
  });

  it('explains how e2e reads Mailpit and WireMock', () => {
    expect(doc).toContain('/api/v1/messages');
    expect(doc).toContain('/__admin/requests');
  });

  it('explains make hook', () => {
    expect(doc).toContain('make hook p=');
  });
});

describe('docs/mocks.md payments', () => {
  it.each(['/v1/checkout-sessions', '/v1/refunds', '/v1/webhook-samples', 'pay.bp.localhost', 'PAYMENTS_SIM_WEBHOOK_SECRET', '12111'])(
    'explains %s',
    (text) => {
      expect(doc).toContain(text);
    },
  );
});

describe('docs/mocks.md push and printers', () => {
  it.each(['webpush', 'printer-sim'])('has a table row for %s', (id) => {
    expect(doc).toMatch(new RegExp(`^\| ${id} \|`, 'm'));
  });

  it.each([
    'GET /captured',
    'POST /subscriptions',
    'PUSH_ENDPOINT_OVERRIDE',
    'vapid_public_key',
    'real browsers still receive real pushes',
    'printer.bp.localhost',
    '9100',
    'GET /jobs',
    '/printers/<name>/state',
    'paper_out',
    'PROVIDER_PRINTER',
    'PRINTER_HOST',
  ])('explains %s', (text) => {
    expect(doc).toContain(text);
  });
});
