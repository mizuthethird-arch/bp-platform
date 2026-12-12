import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Service = { secrets?: unknown[] };
const { services, secrets } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, { file: string }>;
};
const env = readFileSync('env/payments.env.example', 'utf8').split('\n');

describe('payments in compose.yaml', () => {
  it('gets the payments client secret, which the migrate job does not need', () => {
    expect(services['payments']?.secrets).toContain('service_client_secret_payments');
    expect(services['payments-migrate']?.secrets).not.toContain('service_client_secret_payments');
  });

  it('declares the payments client secret file', () => {
    expect(secrets['service_client_secret_payments']?.file).toBe('./secrets/service_client_secret_payments.txt');
  });

  it('asks identity for the orders.total token and knows where ordering is', () => {
    for (const line of [
      'IDENTITY_URL=http://identity:3000',
      'SERVICE_CLIENT_SECRET_FILE=/run/secrets/service_client_secret_payments',
      'ORDERING_URL=http://ordering:3000',
    ]) {
      expect(env).toContain(line);
    }
  });
});
