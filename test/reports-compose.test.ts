import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  command?: string[];
  secrets?: unknown[];
  environment?: Record<string, string>;
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[]; retries: number };
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const reports = services['reports'] as Service;
const migrate = services['reports-migrate'] as Service;
const clickhouse = services['clickhouse'] as Service;
const env = readFileSync('env/reports.env.example', 'utf8');

describe('reports in compose.yaml', () => {
  it('is healthy only when /readyz answers, so MySQL, ClickHouse and RabbitMQ are up', () => {
    expect(reports.healthcheck?.test.join(' ')).toContain('http://localhost:3000/readyz');
    expect(reports.healthcheck?.retries).toBeGreaterThan(0);
  });

  it('waits for ClickHouse and Valkey', () => {
    expect(reports.depends_on?.['clickhouse']?.condition).toBe('service_healthy');
    expect(reports.depends_on?.['valkey']?.condition).toBe('service_healthy');
  });

  it('runs the MySQL and the ClickHouse migrations before the service starts', () => {
    expect(migrate.environment).toEqual({ DB_USER: 'reports_migrator', DB_PASSWORD_FILE: '/run/secrets/db_migrator_password' });
    expect(migrate.secrets).toEqual([
      { source: 'db_migrator_password_reports', target: 'db_migrator_password' },
      'service_client_secret_reports',
    ]);
    expect(migrate.depends_on?.['mysql']?.condition).toBe('service_healthy');
    expect(migrate.command?.join(' ')).toContain('pnpm migrate up');
    expect(migrate.command?.join(' ')).toContain('pnpm migrate:clickhouse:dev');
    expect(migrate.depends_on?.['clickhouse']?.condition).toBe('service_healthy');
  });

  it('gets its client secret, so it can ask identity for the exports.write token', () => {
    expect(reports.secrets).toContain('service_client_secret_reports');
  });

  it('gives ClickHouse a dev-only reports user, since the default user only answers inside its container', () => {
    expect(clickhouse.environment?.['CLICKHOUSE_USER']).toBe('reports');
    expect(clickhouse.environment?.['CLICKHOUSE_PASSWORD']).toBe('reports');
  });

  it('gives reports ClickHouse, the access token keys and Valkey in its env example', () => {
    for (const line of [
      'CLICKHOUSE_URL=http://clickhouse:8123',
      'CLICKHOUSE_USER=reports',
      'CLICKHOUSE_PASSWORD=reports',
      'JWKS_URL=http://identity:3000/.well-known/jwks.json',
      'JWT_ISSUER=https://identity.barpraza.test',
      'VALKEY_URL=redis://valkey:6379',
      'IDENTITY_URL=http://identity:3000',
      'OPS_URL=http://ops:3000',
      'ORDERING_URL=http://ordering:3000',
      'SERVICE_CLIENT_SECRET_FILE=/run/secrets/service_client_secret_reports',
    ]) {
      expect(env).toContain(line);
    }
  });
});
