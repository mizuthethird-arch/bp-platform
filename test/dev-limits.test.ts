import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const valueOf = (file: string, key: string): number => {
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`${key}=`));
  return Number(line?.split('=')[1]);
};

describe('limits of the local stack', () => {
  it('lets one client address place enough orders for a whole e2e run, since every test comes from one address', () => {
    expect(valueOf('env/ordering.env.example', 'ORDERS_PER_IP_PER_HOUR')).toBeGreaterThanOrEqual(500);
  });
});
