import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRACT_SUITES } from '../scripts/contract-suites.ts';
import { ADAPTERS, readInputs } from '../scripts/handover-inputs.ts';
import { handover, providersOf, readEnv, secretsOf, settingsOf } from '../scripts/handover.ts';

describe('readEnv', () => {
  it('reads each variable with the comment above it', () => {
    expect(readEnv('# Port\nPORT=3000\n\nBARE=1\n# note\n')).toEqual([{ name: 'PORT', comment: 'Port' }, { name: 'BARE', comment: '' }]);
  });
});

describe('settingsOf', () => {
  it('lists a variable once, with every service that reads it', () => {
    const settings = settingsOf({ ops: '# Port\nPORT=1\nPORT=2', venue: 'A=1\nPORT=1' });
    expect(settings).toEqual([{ name: 'A', comment: '', services: ['venue'] }, { name: 'PORT', comment: 'Port', services: ['ops', 'venue'] }]);
  });
});

describe('secretsOf', () => {
  it('lists who mounts each secret, also with another name inside', () => {
    const compose = { services: { ops: { secrets: ['b', { source: 'a' }] }, web: {} }, secrets: { b: {}, a: {}, c: {} } };
    expect(secretsOf(compose)).toEqual([{ name: 'a', services: ['ops'] }, { name: 'b', services: ['ops'] }, { name: 'c', services: [] }]);
  });
});

describe('docs/handover.md', () => {
  const inputs = readInputs();
  const doc = readFileSync('docs/handover.md', 'utf8').replaceAll('\r\n', '\n');

  it('is up to date. Run "make handover" when this fails', () => {
    expect(doc).toBe(handover(inputs));
  });

  it('has every mock of docs/providers.md, and an adapter for each one with a contract suite', () => {
    const ids = providersOf(inputs.providers).map(({ id }) => id);
    expect(ids).toHaveLength(19);
    expect(CONTRACT_SUITES.map(({ mock }) => mock).sort()).toEqual(Object.keys(ADAPTERS).sort());
    for (const id of ids) expect(doc).toContain(`| ${id} | `);
  });

  it('explains every setting and holds no value of a secret', () => {
    for (const { name, comment } of settingsOf(inputs.envs)) expect(comment, name).not.toBe('');
    for (const text of Object.values(inputs.envs)) {
      for (const [, value] of text.matchAll(/^[A-Z0-9_]*(?:SECRET|PASSWORD)[A-Z0-9_]*=(\S{8,})$/gm)) {
        if (!value?.startsWith('/run/secrets')) expect(doc).not.toContain(value);
      }
    }
  });
});
