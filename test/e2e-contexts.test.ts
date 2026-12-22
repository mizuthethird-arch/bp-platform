import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const specs = readdirSync('e2e').filter((name) => name.endsWith('.spec.ts'));

describe('browser contexts in the e2e suite', () => {
  it('every spec closes the contexts it opens, so earlier panels stop polling during later tests', () => {
    const missing = specs.filter((name) => !readFileSync(`e2e/${name}`, 'utf8').includes('\ntest.afterEach(closeContexts);\n'));
    expect(missing).toEqual([]);
  });

  it('closes every context but the test page one', () => {
    const helper = readFileSync('e2e/helpers/close-contexts.ts', 'utf8');
    expect(helper).toContain('browser.contexts()');
    expect(helper).toContain('!== context');
  });
});
