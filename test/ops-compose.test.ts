import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { healthcheck?: { test: string[]; interval: string; retries: number } };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

describe('ops in compose.yaml', () => {
  it('reports healthy only when /readyz answers, so MySQL and RabbitMQ are both up', () => {
    const check = services['ops']?.healthcheck;
    expect(check?.test.join(' ')).toContain('http://localhost:3000/readyz');
    expect(check?.retries).toBeGreaterThan(0);
  });

  it('gives ops the keys URL and issuer of the access tokens in its env example', () => {
    const env = readFileSync('env/ops.env.example', 'utf8');
    expect(env).toContain('JWKS_URL=http://identity:3000/.well-known/jwks.json');
    expect(env).toContain('JWT_ISSUER=https://identity.barpraza.test');
  });

  it('documents how a service writes audit entries and how the owner reads them', () => {
    expect(existsSync('docs/audit-log.md')).toBe(true);
    const doc = readFileSync('docs/audit-log.md', 'utf8');
    for (const text of ['createAudit', 'audit.entry', 'ops.events', 'GET /api/v1/audit-log', 'audit.view', 'redact']) {
      expect(doc).toContain(text);
    }
  });
});
