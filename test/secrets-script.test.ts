import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync(new URL('../scripts/secrets.sh', import.meta.url), 'utf8');
const generator = readFileSync(new URL('../scripts/gen-secrets.ts', import.meta.url), 'utf8');

describe('scripts/secrets.sh on a fresh machine', () => {
  it('runs the generator with plain node, without installing packages first', () => {
    expect(script).toContain('node --experimental-strip-types scripts/run-gen-secrets.ts');
    expect(script).not.toContain('pnpm install');
  });

  it('works because the generator uses node built-ins only', () => {
    const imports = [...generator.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    expect(imports.every((name) => name.startsWith('node:'))).toBe(true);
  });
});
