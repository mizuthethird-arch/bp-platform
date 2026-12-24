import { describe, expect, it } from 'vitest';
import { routeCoverage } from '../scripts/route-coverage.ts';

const TABLE = `
routes:
  - { prefix: /menu, upstream: catalog }
  - { prefix: /menu/copies, upstream: catalog, methods: [POST] }
  - { prefix: /orders, upstream: ordering }
  - { prefix: /orders/*/invoice, upstream: fiscal, exact: true }
`;
const call = (method: string, url: string, statusCode?: number) => JSON.stringify({ req: { method, url }, ...(statusCode && { res: { statusCode } }) });
const report = (...lines: string[]) => routeCoverage(TABLE, lines.join('\n'));

describe('the route coverage', () => {
  it('counts the routes that got a successful answer, and names the others', () => {
    expect(report(call('GET', '/api/v1/menu?lang=gl', 200), call('POST', '/api/v1/orders/7/invoice', 201))).toBe(
      [
        '| Service | Routes used | Not used |',
        '| --- | --- | --- |',
        '| catalog | 1 of 2 | POST /menu/copies |',
        '| fiscal | 1 of 1 |  |',
        '| ordering | 0 of 1 | /orders |',
        '| **All** | **2 of 4** | |',
        '',
      ].join('\n'),
    );
  });

  it('gives a call to the most specific route of its method', () => {
    expect(report(call('POST', '/api/v1/menu/copies', 200))).toContain('| catalog | 1 of 2 | /menu |');
    expect(report(call('GET', '/api/v1/menu/copies', 200))).toContain('| catalog | 1 of 2 | POST /menu/copies |');
    expect(report(call('GET', '/api/v1/orders/7/invoice/lines', 200))).toContain('| ordering | 1 of 1 |  |');
  });

  it('prefers the route limited to the method when two have the same path', () => {
    const table = 'routes:\n  - { prefix: /menu, upstream: catalog }\n  - { prefix: /menu, upstream: content, methods: [PUT] }\n';
    expect(routeCoverage(table, call('PUT', '/api/v1/menu', 200))).toContain('| content | 1 of 1 |  |');
    expect(routeCoverage(table, call('GET', '/api/v1/menu', 200))).toContain('| catalog | 1 of 1 |  |');
  });

  it('skips refused calls, unanswered calls, unknown paths and lines that are not calls', () => {
    const none = '| **All** | **0 of 4** | |';
    expect(report(call('GET', '/api/v1/menu', 401), call('GET', '/api/v1/orders'), call('GET', '/api/v1/other', 200), call('GET', '/readyz', 200), 'listening', '')).toContain(none);
  });
});
