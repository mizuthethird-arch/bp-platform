import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { CONTRACT_SUITES } from './contract-suites.ts';

/** The files that talk to each provider, by mock id. */
export const ADAPTERS: Record<string, string[]> = {
  mail: ['bp-notify/src/adapters/providers/smtp-mail.ts'],
  s3: ['bp-catalog/src/adapters/storage/s3.ts'],
  'oauth-google': ['bp-identity/src/auth/google-oidc.ts'],
  'sms-whatsapp': ['bp-notify/src/adapters/providers/twilio-sms.ts', 'bp-notify/src/adapters/providers/whatsapp-cloud.ts'],
  aeat: ['bp-fiscal/src/adapters/aeat-soap.ts'],
  accounting: ['bp-fiscal/src/adapters/accounting-http.ts'],
  aggregators: ['bp-channels/src/adapters/delivery-http.ts'],
  'google-business': ['bp-venue/src/adapters/google-business.ts'],
  instagram: ['bp-content/src/adapters/instagram.ts'],
  weather: ['bp-intel/src/adapters/weather-http.ts'],
  fixtures: ['bp-intel/src/adapters/fixtures-http.ts'],
  ocr: ['bp-procurement/src/adapters/ocr-http.ts'],
  'claude-api': ['bp-intel/src/adapters/claude-llm.ts'],
  'payments-sim': ['bp-payments/src/infrastructure/payments-sim.ts'],
  webpush: ['bp-notify/src/adapters/providers/web-push-sender.ts'],
  'printer-sim': ['bp-hardware/bridge/printer.ts'],
};

/** Reads the files that the handover document is written from. */
export function readInputs() {
  const files = readdirSync('env').filter((file) => file.endsWith('.env.example')).sort();
  const envs = Object.fromEntries(files.map((file) => [file.replace('.env.example', ''), readFileSync(`env/${file}`, 'utf8')]));
  return {
    envs,
    compose: parse(readFileSync('compose.yaml', 'utf8'), { merge: true }),
    providers: readFileSync('docs/providers.md', 'utf8'),
    suites: CONTRACT_SUITES,
    adapters: ADAPTERS,
  };
}
