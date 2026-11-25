import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Build = { args?: Record<string, string>; network?: string };
const { services } = parse(readFileSync('compose.yaml', 'utf8')) as {
  services: Record<string, { build?: Build }>;
};

describe('mock builds that install @barpraza packages', () => {
  it.each(['payments-sim', 'push-sink', 'printer-sim'])(
    '%s takes the registry and the build network from the environment, defaulting to the host Verdaccio',
    (name) => {
      const build = services[name]?.build;
      expect(build?.args?.NPM_REGISTRY).toBe('${NPM_REGISTRY:-http://host.docker.internal:4873}');
      expect(build?.network).toBe('${BUILD_NETWORK:-default}');
    },
  );
});
