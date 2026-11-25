import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SERVICES, generateSecrets } from '../scripts/gen-secrets.ts';

function generatedSecretNames(): string[] {
  const root = mkdtempSync(join(tmpdir(), 'bp-compose-'));
  mkdirSync(join(root, 'env'));
  for (const service of SERVICES) writeFileSync(join(root, 'env', `${service}.env.example`), '');
  generateSecrets(root);
  const names = readdirSync(join(root, 'secrets')).map((file) => file.replace(/\.txt$/, ''));
  rmSync(root, { recursive: true, force: true });
  return names;
}

describe('compose.yaml secrets', () => {
  const compose = readFileSync('compose.yaml', 'utf8');

  it('declares every secret the generator writes as a file secret', () => {
    for (const name of generatedSecretNames()) {
      expect(compose).toContain(`  ${name}:\n    file: ./secrets/${name}.txt`);
    }
  });

  it('keeps secrets out of environment values', () => {
    expect(compose).not.toMatch(/PASSWORD=|SIGNING_KEYS=|PEPPER=|INTERNAL_KEY=/);
  });
});
