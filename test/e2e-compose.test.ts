import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { profiles?: string[]; environment?: Record<string, string>; volumes?: string[]; command?: string[]; depends_on?: Record<string, unknown> };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as { services: Record<string, Service> };
const e2e = services.e2e;
const dockerfile = readFileSync('e2e/Dockerfile', 'utf8');
const script = readFileSync('e2e/run.sh', 'utf8');
const playwrightVersion = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies['@playwright/test'];

describe('e2e container', () => {
  it('is in its own profile, so make up does not start it', () => {
    expect(e2e?.profiles).toEqual(['e2e']);
  });

  it('uses the Playwright image pinned to the same version as @playwright/test', () => {
    expect(playwrightVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dockerfile).toContain(`FROM mcr.microsoft.com/playwright:v${playwrightVersion}-`);
  });

  it('trusts the Caddy CA from the caddy-data volume', () => {
    expect(e2e?.volumes).toContain('caddy-data:/caddy-data:ro');
    expect(script).toContain('/caddy-data/caddy/pki/authorities/local/root.crt');
    expect(script).toContain('certutil');
  });

  it('reaches the mocks by their compose names and the site through Caddy', () => {
    expect(e2e?.environment).toMatchObject({
      E2E_CADDY_HOST: 'caddy',
      PANEL_MODE: '${PANEL_MODE:-dev}',
      MAILPIT_URL: 'http://mailpit:8025',
      WIREMOCK_URL: 'http://wiremock:8080',
      PUSH_SINK_URL: 'http://push-sink:4030',
      PRINTER_SIM_URL: 'http://printer-sim:4020',
      RABBITMQ_API_URL: 'http://rabbitmq:15672',
      OPS_URL: 'http://ops:3000',
      OPS_DB_HOST: 'mysql',
      OPS_DB_PASSWORD_FILE: '/work/secrets/db_password_ops.txt',
      NOTIFY_DB_HOST: 'mysql',
      NOTIFY_DB_PASSWORD_FILE: '/work/secrets/db_password_notify.txt',
    });
  });

  it('waits for Caddy, the gateway, the panel, Mailpit and ops and runs the suite headless', () => {
    expect(Object.keys(e2e?.depends_on ?? {})).toEqual(['caddy', 'gateway', 'panel', 'mailpit', 'ops']);
    expect(e2e?.command).toEqual(['sh', 'e2e/run.sh']);
    expect(script).toContain('playwright test -c e2e/playwright.config.ts');
  });

  it('keeps traces on failure in e2e/artifacts and git-ignores them', () => {
    const config = readFileSync('e2e/playwright.config.ts', 'utf8');
    expect(config).toContain("trace: 'retain-on-failure'");
    expect(config).toContain("outputDir: 'artifacts/traces'");
    expect(readFileSync('.gitignore', 'utf8')).toContain('e2e/artifacts');
  });
});
