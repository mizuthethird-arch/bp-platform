import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  user?: string;
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[] };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const identity = services['identity'] as Service;
const sources = (identity.secrets ?? []).map((secret) => (typeof secret === 'string' ? secret : secret.source));
const env = (name: string) => readFileSync(`env/${name}.env.example`, 'utf8').split('\n');
const ISSUER = 'JWT_ISSUER=https://identity.barpraza.test';

describe('the scheduler in compose.yaml', () => {
  it('runs as root, the only user that can read the generated secrets', () => {
    expect(services['scheduler']?.user).toBe('root');
  });
});

describe('identity in compose.yaml', () => {
  it('gets the scheduler client secret for service tokens', () => {
    expect(sources).toContain('service_client_secret_scheduler');
    expect(sources).toContain('service_client_secret_ordering');
    expect(sources).toContain('service_client_secret_reports');
    expect(sources).toContain('service_client_secret_payments');
    expect(sources).toContain('service_client_secret_booking');
    expect(sources).toContain('service_client_secret_staffing');
    expect(sources).toContain('service_client_secret_intel');
    expect(sources).toContain('service_client_secret_procurement');
    expect(sources).toContain('service_client_secret_ops');
    expect(sources).toContain('mfa_secret_key');
  });

  it('waits for Mailpit and Valkey and is healthy only when /readyz answers', () => {
    expect(identity.depends_on?.mailpit?.condition).toBe('service_healthy');
    expect(identity.depends_on?.valkey?.condition).toBe('service_healthy');
    expect(identity.healthcheck?.test.join(' ')).toContain('/readyz');
  });

  it('is started before the gateway', () => {
    expect(services['gateway']?.depends_on?.identity?.condition).toBe('service_healthy');
  });
});

describe('one issuer for every token', () => {
  it.each(['identity', 'gateway', 'legacy'])('%s uses the identity issuer', (name) => {
    expect(env(name)).toContain(ISSUER);
  });

  it('points the gateway at the identity JWKS', () => {
    expect(env('gateway')).toContain('JWKS_URL=http://identity:3000/.well-known/jwks.json');
  });
});

describe('env/identity.env.example', () => {
  it.each([
    'SERVICE_CLIENT_SCOPES=scheduler=jobs.run fiscal.verify,ordering=venue.rules promotions.evaluate qr.resolve venue.tables,reports=exports.write orders.history payments.history,payments=orders.total,customers=customers.orders customers.read customers.data,identity=customers.erase notifications.send,booking=venue.tables venue.rules notifications.send,staffing=staff.read staff.pin,intel=sales.read events.draft texts.write flags.read recipes.read,procurement=recipes.read messages.send flags.read,ops=staff.read staff.pin orders.total orders.cancel orders.status payments.comp,channels=orders.create orders.read flags.read,notify=flags.read,venue=flags.read,growth=messages.review flags.read payments.gift notifications.send,content=flags.read',
    'VALKEY_URL=redis://valkey:6379',
    'CSRF_ALLOWED_ORIGINS=https://bp.localhost,https://public.bp.localhost',
    'COOKIE_NAME_PREFIX=__Host-',
    'MAIL_SMTP_HOST=mailpit',
    'PANEL_URL=https://bp.localhost',
    'TRUST_PROXY=2',
  ])('sets %s', (line) => {
    expect(env('identity')).toContain(line);
  });
});
