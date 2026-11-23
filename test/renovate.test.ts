import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync('renovate.json', 'utf8'));

describe('renovate.json', () => {
  it('opens its pull requests against dev', () => {
    expect(config.baseBranches).toEqual(['dev']);
  });

  it('groups minor and patch updates once a week', () => {
    expect(config.schedule).toEqual(['before 6am on monday']);
    const rule = config.packageRules.find((r: { matchUpdateTypes?: string[] }) => r.matchUpdateTypes?.includes('minor'));
    expect(rule.matchUpdateTypes).toEqual(['minor', 'patch']);
    expect(rule.groupName).toBeTruthy();
  });

  it('groups the @barpraza packages and reads them from Verdaccio', () => {
    const rule = config.packageRules.find((r: { matchPackageNames?: string[] }) => r.matchPackageNames?.includes('@barpraza/*'));
    expect(rule.groupName).toBe('barpraza packages');
    expect(rule.registryUrls).toEqual(['http://verdaccio:4873']);
  });

  it('opens security updates at any time', () => {
    expect(config.vulnerabilityAlerts.schedule).toEqual(['at any time']);
  });
});
