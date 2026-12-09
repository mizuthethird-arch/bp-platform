import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SERVICES, SERVICES_WITH_DB } from '../scripts/gen-secrets.ts';

type Service = {
  profiles?: string[];
  build?: { context: string; target: string };
  env_file?: string;
  environment?: Record<string, string>;
  command?: string[];
  restart?: string;
  secrets?: (string | { source: string; target?: string })[];
  depends_on?: Record<string, { condition: string }>;
};
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };

const WITHOUT_DB = SERVICES.filter((name) => !SERVICES_WITH_DB.includes(name));
const MYSQL_ONLY = SERVICES_WITH_DB.filter((name) => name !== 'reports');

describe('<service>-migrate jobs in compose.yaml', () => {
  it.each(MYSQL_ONLY)('runs bp-migrate up once for %s as its migrator user', (name) => {
    const job = services[`${name}-migrate`];
    expect(job?.build).toEqual(services[name]?.build);
    expect(job?.profiles).toEqual(services[name]?.profiles);
    expect(job?.env_file).toBe(`env/${name}.env`);
    expect(job?.environment).toEqual({ DB_USER: `${name}_migrator`, DB_PASSWORD_FILE: '/run/secrets/db_migrator_password' });
    expect(job?.command).toEqual(['pnpm', 'migrate', 'up']);
    expect(job?.restart).toBe('no');
  });

  it.each(MYSQL_ONLY)('gives the %s job only the migrator password and waits for MySQL', (name) => {
    const job = services[`${name}-migrate`];
    expect(job?.secrets).toEqual([{ source: `db_migrator_password_${name}`, target: 'db_migrator_password' }]);
    expect(job?.depends_on).toEqual({ mysql: { condition: 'service_healthy' } });
  });

  it.each(SERVICES_WITH_DB)('starts %s only after its job completed successfully', (name) => {
    expect(services[name]?.depends_on?.[`${name}-migrate`]).toEqual({ condition: 'service_completed_successfully' });
  });

  it.each(WITHOUT_DB)('has no job for %s, which has no database', (name) => {
    expect(services[`${name}-migrate`]).toBeUndefined();
  });
});
