import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  build?: { context: string; target: string; args?: Record<string, string>; network?: string };
  volumes?: string[];
  depends_on?: Record<string, { condition: string }>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const table = parse(readFileSync('gateway/routes.yaml', 'utf8')) as {
  routes: { prefix: string; upstream: string; auth: string; methods?: string[]; stream?: boolean }[];
};
const caddyfile = readFileSync('caddy/Caddyfile', 'utf8');
const site = (name: string) => caddyfile.split(/^(?=https:\/\/)/m).find((part) => part.startsWith(`${name} {`)) ?? '';

describe('order tracking at the gateway', () => {
  it('keeps the public order reads open as a stream, so the tracking events are not cut', () => {
    expect(table.routes).toContainEqual({ prefix: '/orders', upstream: 'ordering', auth: 'pub', methods: ['GET'], stream: true });
  });

  it('sends my orders and repeat to ordering for a signed-in customer', () => {
    expect(table.routes).toContainEqual({ prefix: '/me/orders', upstream: 'ordering', auth: 'customer' });
  });
});

describe('order tracking in Caddy', () => {
  it.each(['https://bp.localhost', 'https://pedir.bp.localhost'])('flushes the tracking events at once on %s', (name) => {
    expect(site(name)).toMatch(/handle \/api\/v1\/orders\/\*\/events \{\s+reverse_proxy gateway:3000 \{\s+flush_interval -1/);
  });

  it.each(['https://public.bp.localhost', 'https://{$LAN_HOST:bar.bp.invalid}'])(
    'serves the prerendered tracking page on %s',
    (name) => {
      const routed = name.startsWith('https://public') ? site(name) : site(name).match(/@public \{[^}]*\}/)?.[0];
      expect(routed).toMatch(name.startsWith('https://public') ? /reverse_proxy public-site:80/ : /path [^\n]* \/pedido \/pedido\/\* /);
    },
  );

  it('serves the public app on pedir.bp.localhost', () => {
    expect(site('https://pedir.bp.localhost')).toContain('reverse_proxy public-pwa:5173');
  });
});

describe('public-pwa in compose.yaml', () => {
  const pwa = services['public-pwa'];

  it('runs the dev image of bp-public-pwa with the code mounted, in the core profile', () => {
    expect(pwa?.build?.context).toBe('../bp-public-pwa');
    expect(pwa?.build?.target).toBe('dev');
    expect(pwa?.volumes).toContain('../bp-public-pwa:/app');
    expect(pwa?.profiles).toEqual(['core']);
  });
});
