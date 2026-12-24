import type { MenuDish } from './menu-file.ts';

export type Call = (method: string, path: string, body?: object) => Promise<{ status: number; body: any }>;

/** Calls the API and answers the body. Throws when the API refuses. */
export async function ask(call: Call, method: string, path: string, body?: object): Promise<any> {
  const answer = await call(method, path, body);
  if (answer.status >= 300) throw new Error(`${method} ${path} -> ${answer.status} ${JSON.stringify(answer.body)}`);
  return answer.body;
}

async function saveCategories(call: Call, dishes: MenuDish[]): Promise<void> {
  const { categories } = await ask(call, 'GET', '/admin/products');
  const ids = new Map<string, string>(categories.map((row: { slug: string; id: string }) => [row.slug, row.id]));
  const wanted = new Map(dishes.map(({ category }) => [category.slug, category]));
  for (const [sort, { slug, name, gl }] of [...wanted.values()].entries()) {
    const id = ids.get(slug) ?? (await ask(call, 'POST', '/categories', { slug, name, sort })).id;
    if (gl !== '') await ask(call, 'PUT', `/translations/category/${id}`, { locale: 'gl', fields: { name: gl } });
  }
}

/** Saves one dish. A new dish stays hidden until its allergens are saved, so it is never sold without them. */
async function saveDish(call: Call, dish: MenuDish, sort: number, existing: string | undefined): Promise<void> {
  const { slug: category } = dish.category;
  const texts = { category, name: dish.name, description: dish.description, sort };
  const id = existing ?? (await ask(call, 'POST', '/products', { ...texts, channel: 'hidden' })).id;
  const allergens = [
    ...dish.allergens.map((code) => ({ code, may_contain: false })),
    ...dish.traces.map((code) => ({ code, may_contain: true })),
  ];
  await ask(call, 'PUT', `/products/${id}/allergens`, { allergens });
  await ask(call, 'PUT', `/products/${id}/variants`, { variants: dish.variants });
  await ask(call, 'PUT', `/translations/product/${id}`, { locale: 'gl', fields: { name: dish.nameGl, description: dish.descriptionGl } });
  await ask(call, 'PATCH', `/products/${id}`, { ...texts, channel: 'all' });
}

/** Loads the dishes with the API of the panel. With replace, archives the dishes that are not in the file. */
export async function loadMenu(call: Call, dishes: MenuDish[], replace: boolean): Promise<{ saved: number; archived: number }> {
  await saveCategories(call, dishes);
  const { items } = (await ask(call, 'GET', '/admin/products')) as { items: { id: string; name: string }[] };
  for (const [sort, dish] of dishes.entries()) {
    await saveDish(call, dish, sort, items.find((item) => item.name === dish.name)?.id);
  }
  const extra = replace ? items.filter((item) => !dishes.some((dish) => dish.name === item.name)) : [];
  for (const { id } of extra) await ask(call, 'POST', `/products/${id}/archive`);
  return { saved: dishes.length, archived: extra.length };
}
