import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const doc = readFileSync('docs/migrations.md', 'utf8');
const readme = readFileSync('README.md', 'utf8');

describe('docs/migrations.md', () => {
  it('is linked from the README', () => {
    expect(readme).toContain('docs/migrations.md');
  });

  it.each(['## Expand', '## Migrate the data', '## Contract', '## Check in CI', '## Run a migration', '## Deploy'])(
    'has the section %s',
    (heading) => {
      expect(doc).toContain(heading);
    },
  );

  it('names the commands and the one-off deploy job', () => {
    expect(doc).toContain('bp-migrate check');
    expect(doc).toContain('migrationRoundTrip');
    expect(doc).toContain('make migrate s=<service>');
    expect(doc).toContain('P19');
  });
});
