import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { secrets?: (string | { source: string })[]; depends_on?: Record<string, { condition: string }>; healthcheck?: { test: string[] } };
type Route = { prefix: string; upstream: string; auth: string; exact?: boolean; methods?: string[] };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const envOf = (service: string) => readFileSync(`env/${service}.env.example`, 'utf8').split('\n');
const { routes } = parse(readFileSync('gateway/routes.yaml', 'utf8')) as { routes: Route[] };
const SCOPES: Record<string, string> = {
  channels: 'orders.create orders.read flags.read',
  notify: 'flags.read',
  venue: 'flags.read',
  growth: 'messages.review flags.read payments.gift notifications.send',
  content: 'flags.read',
};

describe('channels in compose.yaml', () => {
  it('waits for MySQL, RabbitMQ and Valkey, and is healthy only when /readyz answers', () => {
    for (const name of ['mysql', 'rabbitmq', 'valkey']) expect(services['channels']?.depends_on?.[name]?.condition).toBe('service_healthy');
    expect(services['channels']?.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('is the only one with the key that encrypts the keys of the channels', () => {
    const holders = Object.entries(services).filter(([, service]) => service.secrets?.includes('channels_encryption_key'));
    expect(holders.map(([name]) => name)).toEqual(['channels']);
  });

  it('gives the keys of WhatsApp and the SMS only to notify', () => {
    for (const secret of ['whatsapp_app_secret', 'whatsapp_verify_token', 'sms_auth_token']) {
      const holders = Object.entries(services).filter(([, service]) => service.secrets?.includes(secret));
      expect(holders.map(([name]) => name)).toEqual(['notify']);
    }
  });
});

describe('the service clients of the channels group', () => {
  it.each(Object.entries(SCOPES))('%s has its own secret and only the scopes it needs', (client, scopes) => {
    expect(services[client]?.secrets).toContain(`service_client_secret_${client}`);
    expect(services['identity']?.secrets).toContain(`service_client_secret_${client}`);
    for (const line of ['IDENTITY_URL=http://identity:3000', 'OPS_URL=http://ops:3000', `SERVICE_CLIENT_SECRET_FILE=/run/secrets/service_client_secret_${client}`]) {
      expect(envOf(client)).toContain(line);
    }
    const clients = envOf('identity').find((line) => line.startsWith('SERVICE_CLIENT_SCOPES='))?.replace('SERVICE_CLIENT_SCOPES=', '').split(',') ?? [];
    expect(clients.filter((item) => item.startsWith(`${client}=`))).toEqual([`${client}=${scopes}`]);
  });
});

describe('the channels group at the gateway', () => {
  it('opens only the public API and the signed webhooks', () => {
    const open = routes.filter((route) => route.auth === 'pub' && (route.upstream === 'channels' || route.prefix.startsWith('/webhooks/')));
    expect(open.map((route) => route.prefix).sort()).toEqual([
      '/public/orders',
      '/webhooks/aggregators/*',
      '/webhooks/payments',
      '/webhooks/sms/*',
      '/webhooks/whatsapp',
    ]);
  });

  it.each([
    ['/channels', 'channels'],
    ['/whatsapp/threads', 'channels'],
    ['/api-keys', 'channels'],
    ['/webhook-subscriptions', 'channels'],
    ['/webhook-deliveries', 'channels'],
    ['/integrations/google-business', 'venue'],
    ['/social/posts', 'content'],
  ])('sends %s to %s for signed-in staff', (prefix, upstream) => {
    expect(routes).toContainEqual({ prefix, upstream, auth: 'staff' });
  });

  it('gives the panel the flags that hide a feature', () => {
    const flags = { prefix: '/feature-flags', upstream: 'ops', auth: 'staff', exact: true, methods: ['GET'] };
    expect(routes).toContainEqual(flags);
  });
});
