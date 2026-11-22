import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SERVICES_WITH_DB } from '../scripts/gen-secrets.ts';

const INFRA = ['caddy', 'mysql', 'rabbitmq', 'valkey', 'clickhouse', 'seaweedfs', 'mailpit', 'wiremock', 'lgtm'];
const WAIT_SECONDS = 240;

const compose = (...args: string[]) => execFileSync('docker', ['compose', ...args], { encoding: 'utf8' });
const password = (name: string) => readFileSync(`secrets/${name}.txt`, 'utf8');

function healthOf(service: string): string {
  const out = compose('ps', '--all', '--format', 'json', service).trim();
  if (!out) return 'missing';
  const { Health, State } = JSON.parse(out.split('\n')[0]);
  return Health || State;
}

function mysqlAs(user: string, sql: string) {
  return spawnSync(
    'docker',
    ['compose', 'exec', '-T', '-e', `MYSQL_PWD=${password(`db_password_${user}`)}`, 'mysql', 'mysql', `-u${user}`, '--force'],
    { encoding: 'utf8', input: sql },
  );
}

describe('platform', () => {
  it('has every infra container healthy', async () => {
    const deadline = Date.now() + WAIT_SECONDS * 1000;
    let states: Record<string, string> = {};
    while (Date.now() < deadline) {
      states = Object.fromEntries(INFRA.map((service) => [service, healthOf(service)]));
      if (Object.values(states).every((state) => state === 'healthy')) break;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    expect(states).toEqual(Object.fromEntries(INFRA.map((service) => [service, 'healthy'])));
  }, (WAIT_SECONDS + 30) * 1000);

  it('denies the inventory user on ordering.orders', () => {
    const result = mysqlAs('inventory', 'SELECT * FROM ordering.orders;');
    expect(result.stderr).toMatch(/ERROR (1044|1142)/);
  });

  it.each(SERVICES_WITH_DB)('lets %s open only its own database', (service) => {
    const others = SERVICES_WITH_DB.filter((other) => other !== service);
    const own = mysqlAs(service, `USE ${service};`);
    expect(own.status).toBe(0);
    const result = mysqlAs(service, others.map((other) => `USE ${other};`).join('\n'));
    const denied = result.stderr.match(/ERROR 1044/g) ?? [];
    expect(denied).toHaveLength(others.length);
  }, 30000);
});
