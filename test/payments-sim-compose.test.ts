import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  image?: string;
  profiles?: string[];
  ports?: string[];
  healthcheck?: unknown;
  build?: { context: string; target: string };
  environment?: Record<string, string>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('payments-sim in compose.yaml', () => {
  it('builds from mocks/payments-sim, starts with the infra and has a healthcheck', () => {
    const service = services['payments-sim'];
    expect(service?.build).toMatchObject({ context: './mocks/payments-sim', target: 'dev' });
    expect(service?.profiles).toBeUndefined();
    expect(service?.healthcheck).toBeDefined();
    expect(service?.ports).toContain('127.0.0.1:4010:4010');
  });

  it('gets the webhook secret and a configurable webhook url', () => {
    const environment = services['payments-sim']?.environment;
    expect(environment?.PAYMENTS_SIM_WEBHOOK_SECRET).toBeTruthy();
    expect(environment?.WEBHOOK_URL).toContain('PAYMENTS_SIM_WEBHOOK_URL');
  });

  it('runs a pinned stripe-mock in the full profile on 12111', () => {
    const service = services['stripe-mock'];
    expect(service?.image).toMatch(/^stripe\/stripe-mock:v\d+\.\d+\.\d+$/);
    expect(service?.profiles).toEqual(['full']);
    expect(service?.ports).toContain('127.0.0.1:12111:12111');
  });

  it('serves the hosted payment page on pay.bp.localhost through Caddy', () => {
    const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
    const block = caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith('https://pay.bp.localhost {'));
    expect(block).toContain('tls internal');
    expect(block).toContain('reverse_proxy payments-sim:4010');
  });
});
