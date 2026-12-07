import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = {
  profiles?: string[];
  build?: { context: string };
  environment?: Record<string, string>;
  secrets?: (string | { source: string; target: string })[];
  depends_on?: Record<string, { condition: string }>;
};
const compose = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, { file: string }>;
};
const scheduler = compose.services['scheduler'];

describe('scheduler in compose.yaml', () => {
  it('runs in the core profile after ops is healthy', () => {
    expect(scheduler?.profiles).toEqual(['core']);
    expect(scheduler?.build?.context).toBe('.');
    expect(scheduler?.depends_on?.['ops']?.condition).toBe('service_healthy');
  });

  it('uses Madrid time and calls ops directly on the compose network, not through the gateway', () => {
    expect(scheduler?.environment?.['TZ']).toBe('Europe/Madrid');
    expect(scheduler?.environment?.['OPS_URL']).toBe('http://ops:3000');
    expect(scheduler?.environment?.['IDENTITY_URL']).toBe('http://identity:3000');
  });

  it('reads its client secret from a Docker secret', () => {
    expect(scheduler?.secrets).toContainEqual({ source: 'service_client_secret_scheduler', target: 'client_secret' });
    expect(scheduler?.environment?.['CLIENT_SECRET_FILE']).toBe('/run/secrets/client_secret');
    expect(compose.secrets['service_client_secret_scheduler']?.file).toBe('./secrets/service_client_secret_scheduler.txt');
  });

  it('closes the business day at 06:00 every day', () => {
    const crontab = readFileSync('scheduler/crontab', 'utf8');
    expect(crontab).toMatch(/^0 6 \* \* \* node \/app\/scripts\/run-close-business-day\.ts$/m);
  });

  it('deletes unconfirmed photos at 03:00 every day, calling catalog directly', () => {
    const crontab = readFileSync('scheduler/crontab', 'utf8');
    expect(crontab).toMatch(/^0 3 \* \* \* node \/app\/scripts\/run-cleanup-unconfirmed-photos\.ts$/m);
    expect(scheduler?.environment?.['CATALOG_URL']).toBe('http://catalog:3000');
    expect(scheduler?.depends_on?.['catalog']?.condition).toBe('service_healthy');
  });

  it('pins supercronic by version and checksum and installs the time zone data', () => {
    const dockerfile = readFileSync('scheduler/Dockerfile', 'utf8');
    expect(dockerfile).toContain('supercronic/releases/download/v0.2.50/supercronic-linux-amd64');
    expect(dockerfile).toContain('0795da10bf6303e9680a2c2bd8dd6b9aa33ebda2');
    expect(dockerfile).toContain('sha1sum -c');
    expect(dockerfile).toContain('tzdata');
    expect(dockerfile).toMatch(/^USER node$/m);
  });

  it('gives ops the venue id the business_day.closed event names', () => {
    expect(readFileSync('env/ops.env.example', 'utf8')).toMatch(/^VENUE_ID=\S+$/m);
  });

  it('does not route /internal/* through Caddy', () => {
    expect(readFileSync('caddy/Caddyfile', 'utf8')).not.toContain('/internal');
  });
});
