import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVICES, SERVICES_WITH_DB } from '../scripts/gen-secrets.ts';

const KNOWN_SECRETS = [
  'db_password', 'jwt_signing_keys', 'jwt_active_kid', 'magic_link_code_pepper',
  'gateway_internal_key', 'vapid_public_key', 'vapid_private_key', 'jwt_public_keys', 'service_client_secret_ordering', 'service_client_secret_reports', 'service_client_secret_payments', 'service_client_secret_customers', 'service_client_secret_booking', 'service_client_secret_staffing', 'service_client_secret_intel', 'service_client_secret_procurement', 'service_client_secret_ops', 'mfa_secret_key', 'service_client_secret_channels', 'service_client_secret_notify', 'service_client_secret_venue', 'service_client_secret_growth', 'service_client_secret_content', 'gift_card_code_secret', 'whatsapp_app_secret', 'whatsapp_verify_token', 'sms_auth_token', 'channels_encryption_key', 'print_token_kitchen',
];

const lines = (service: string) =>
  readFileSync(join('env', `${service}.env.example`), 'utf8').split('\n');

const variables = (service: string) =>
  lines(service).filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line));

describe('env/<service>.env.example', () => {
  it.each(SERVICES)('%s example exists and names its service', (service) => {
    expect(existsSync(join('env', `${service}.env.example`))).toBe(true);
    expect(variables(service)).toContain(`SERVICE_NAME=bp-${service}`);
    expect(variables(service)).toContain('SECRETS_SOURCE=file');
  });

  it.each(SERVICES)('%s has a comment line above every variable', (service) => {
    const all = lines(service);
    all.forEach((line, index) => {
      if (/^[A-Z][A-Z0-9_]*=/.test(line)) expect(all[index - 1]?.startsWith('# ')).toBe(true);
    });
  });

  it.each(SERVICES)('%s never holds a plain secret value', (service) => {
    const names = variables(service).map((line) => line.split('=')[0] ?? '');
    for (const forbidden of ['DB_PASSWORD', 'JWT_SIGNING_KEYS', 'MAGIC_LINK_CODE_PEPPER', 'GATEWAY_INTERNAL_KEY', 'VAPID_PRIVATE_KEY']) {
      expect(names).not.toContain(forbidden);
    }
  });

  it.each(SERVICES)('%s points every _FILE variable at a known Docker secret', (service) => {
    for (const line of variables(service).filter((l) => l.split('=')[0]?.endsWith('_FILE'))) {
      const path = line.split('=')[1] ?? '';
      expect(KNOWN_SECRETS.map((name) => `/run/secrets/${name}`)).toContain(path);
    }
  });

  it.each(SERVICES_WITH_DB)('%s reads its DB password from a file', (service) => {
    expect(variables(service)).toContain('DB_PASSWORD_FILE=/run/secrets/db_password');
    expect(variables(service)).toContain(`DB_NAME=${service}`);
  });

  it.each(SERVICES)('%s sets every PROVIDER_ switch to mock, or accounting to a file of our own', (service) => {
    for (const line of variables(service).filter((l) => l.startsWith('PROVIDER_'))) {
      expect(line.endsWith('=mock') || line === 'PROVIDER_ACCOUNTING=file').toBe(true);
    }
  });

  it('gives the signing keys only to identity and VAPID keys only to notify', () => {
    const has = (service: string, name: string) => variables(service).some((l) => l.startsWith(`${name}=`));
    expect(has('identity', 'JWT_SIGNING_KEYS_FILE')).toBe(true);
    expect(has('identity', 'JWT_ACTIVE_KID_FILE')).toBe(true);
    expect(has('identity', 'MAGIC_LINK_CODE_PEPPER_FILE')).toBe(true);
    expect(has('notify', 'VAPID_PRIVATE_KEY_FILE')).toBe(true);
    for (const service of SERVICES.filter((s) => s !== 'identity')) expect(has(service, 'JWT_SIGNING_KEYS_FILE')).toBe(false);
    for (const service of SERVICES.filter((s) => s !== 'notify')) expect(has(service, 'VAPID_PRIVATE_KEY_FILE')).toBe(false);
    for (const service of SERVICES) expect(has(service, 'SERVICE_CLIENT_SECRET_FILE')).toBe(['ordering', 'reports', 'payments', 'customers', 'booking', 'staffing', 'intel', 'procurement', 'ops', 'channels', 'notify', 'venue', 'growth', 'content'].includes(service));
  });

  it.each(['ordering', 'identity', 'ops', 'notify'])('%s cleans up old personal data', (service) => {
    expect(variables(service)).toContain('RETENTION=on');
  });

  it.each([
    ['customers', 'GUEST_RETENTION_MONTHS=12'],
    ['payments', 'REMOVED_CARD_RETENTION_DAYS=30'],
    ['fiscal', 'EXPORT_RETENTION_DAYS=7'],
    ['growth', 'GIFT_MESSAGE_RETENTION_DAYS=30'],
  ])('%s has the demo period %s and leaves the clean-up off', (service, period) => {
    expect(variables(service)).toEqual(expect.arrayContaining([period, 'RETENTION=off']));
  });

  it('identity keeps the names of former staff for 4 years', () => {
    expect(variables('identity')).toContain('STAFF_NAME_RETENTION_YEARS=4');
  });

  it('gives every service the gateway internal key', () => {
    for (const service of SERVICES) expect(variables(service)).toContain('GATEWAY_INTERNAL_KEY_FILE=/run/secrets/gateway_internal_key');
  });
});
