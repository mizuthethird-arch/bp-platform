import { describe, expect, it } from 'vitest';
import { memoryReport } from '../scripts/memory.ts';

const stats = ['bp-platform-mysql-1\t512MiB / 16GiB', 'bp-platform-ops-1\t1.5GiB / 16GiB', 'bp-platform-panel-1\t2048KiB / 16GiB', ''].join('\n');

describe('memoryReport', () => {
  it('lists the containers from the largest to the smallest, with the total', () => {
    expect(memoryReport(stats)).toBe(
      ['| Container | MiB |', '| --- | --- |', '| bp-platform-ops-1 | 1536 |', '| bp-platform-mysql-1 | 512 |', '| bp-platform-panel-1 | 2 |', '| **3 containers** | **2050** |', ''].join('\n'),
    );
  });

  it('fails on a value it cannot read', () => {
    expect(() => memoryReport('x\tmuch / 16GiB')).toThrow('Cannot read the memory of x');
  });

  it('fails when nothing runs', () => {
    expect(() => memoryReport('')).toThrow('No container is running');
  });
});
