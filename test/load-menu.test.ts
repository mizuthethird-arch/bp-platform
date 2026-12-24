import { describe, expect, it } from 'vitest';
import { ask, loadMenu, type Call } from '../scripts/load-menu.ts';
import type { MenuDish } from '../scripts/menu-file.ts';

const dish = (name: string, slug: string, gl = ''): MenuDish => ({
  category: { slug, name: slug, gl },
  name,
  nameGl: `${name} gl`,
  description: 'Rico',
  descriptionGl: 'Rico gl',
  allergens: ['gluten'],
  traces: ['soja'],
  variants: [{ name: 'Única', price_cents: 500 }],
});

function fakeApi(items: { id: string; name: string }[], refuse = '') {
  const calls: { method: string; path: string; body?: object }[] = [];
  const call: Call = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === refuse) return { status: 422, body: { error: { code: 'validation_error' } } };
    if (path === '/admin/products') return { status: 200, body: { categories: [{ slug: 'raciones', id: 'c1' }], items } };
    return { status: 200, body: { id: path === '/categories' ? 'c2' : 'p2' } };
  };
  const writes = () => calls.filter(({ method }) => method !== 'GET').map(({ method, path }) => `${method} ${path}`);
  return { call, calls, writes };
}

describe('loadMenu', () => {
  it('changes a dish that exists and creates the one that does not', async () => {
    const api = fakeApi([{ id: 'p1', name: 'Pulpo' }]);
    expect(await loadMenu(api.call, [dish('Pulpo', 'raciones', 'Racións'), dish('Flan', 'postres', 'Sobremesas')], false)).toEqual({ saved: 2, archived: 0 });
    expect(api.writes()).toEqual([
      'PUT /translations/category/c1',
      'POST /categories',
      'PUT /translations/category/c2',
      'PUT /products/p1/allergens',
      'PUT /products/p1/variants',
      'PUT /translations/product/p1',
      'PATCH /products/p1',
      'POST /products',
      'PUT /products/p2/allergens',
      'PUT /products/p2/variants',
      'PUT /translations/product/p2',
      'PATCH /products/p2',
    ]);
  });

  it('shows a new dish only after its allergens are saved', async () => {
    const api = fakeApi([]);
    await loadMenu(api.call, [dish('Flan', 'raciones')], false);
    const bodies = api.calls.filter(({ method }) => method !== 'GET').map(({ body }) => body);
    expect(bodies[0]).toEqual({ category: 'raciones', name: 'Flan', description: 'Rico', sort: 0, channel: 'hidden' });
    expect(bodies[1]).toEqual({ allergens: [{ code: 'gluten', may_contain: false }, { code: 'soja', may_contain: true }] });
    expect(bodies[3]).toEqual({ locale: 'gl', fields: { name: 'Flan gl', description: 'Rico gl' } });
    expect(bodies[4]).toMatchObject({ channel: 'all' });
  });

  it('archives the dishes that are not in the file only when the file replaces the menu', async () => {
    const items = [{ id: 'p1', name: 'Pulpo' }, { id: 'p9', name: 'Plato viejo' }];
    const kept = fakeApi(items);
    await loadMenu(kept.call, [dish('Pulpo', 'raciones')], false);
    expect(kept.writes().join()).not.toContain('archive');
    const replaced = fakeApi(items);
    expect(await loadMenu(replaced.call, [dish('Pulpo', 'raciones')], true)).toEqual({ saved: 1, archived: 1 });
    expect(replaced.writes().at(-1)).toBe('POST /products/p9/archive');
  });

  it('stops at the first change that the API refuses, before the dish is shown', async () => {
    const api = fakeApi([], '/products/p2/allergens');
    await expect(loadMenu(api.call, [dish('Flan', 'raciones')], true)).rejects.toThrow('PUT /products/p2/allergens -> 422 {"error":{"code":"validation_error"}}');
    expect(api.writes().at(-1)).toBe('PUT /products/p2/allergens');
  });
});

describe('ask', () => {
  it('answers the body of a call that worked', async () => {
    expect(await ask(async () => ({ status: 200, body: { ok: true } }), 'GET', '/x')).toEqual({ ok: true });
  });
});
