import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MENU_COLUMNS, parseMenu } from '../scripts/menu-file.ts';

const header = MENU_COLUMNS.join(',');
const row = 'Raciones,Racións,Pulpo á feira,Polbo á feira,Media,1100,moluscos,crustaceos,"Cocido, con pimentón",Cocido con pemento';
const file = (...rows: string[]) => [header, ...rows].join('\n');

describe('parseMenu', () => {
  it('reads a dish with its sizes, allergens, traces and texts', () => {
    expect(parseMenu(file(row, 'Raciones,,Pulpo á feira,,Entera,1900,,,,'))).toEqual([
      {
        category: { slug: 'raciones', name: 'Raciones', gl: 'Racións' },
        name: 'Pulpo á feira',
        nameGl: 'Polbo á feira',
        description: 'Cocido, con pimentón',
        descriptionGl: 'Cocido con pemento',
        allergens: ['moluscos'],
        traces: ['crustaceos'],
        variants: [{ name: 'Media', price_cents: 1100 }, { name: 'Entera', price_cents: 1900 }],
      },
    ]);
  });

  it('reads files saved by a spreadsheet: BOM, Windows line ends, doubled quotes and a blank last line', () => {
    const [dish] = parseMenu(`\uFEFF${header}\r\nVinos y más,,Tinto,Tinto,Copa,230,sulfitos,,"El ""de la casa""",Da casa\r\n`);
    expect(dish).toMatchObject({ category: { slug: 'vinos-y-mas' }, description: 'El "de la casa"', traces: [] });
  });

  it('takes "ninguno" as no allergens, so an empty cell is never read as safe', () => {
    expect(parseMenu(file('Bebidas,Bebidas,Agua,Auga,Única,200,ninguno,,Agua,Auga'))[0]?.allergens).toEqual([]);
    expect(() => parseMenu(file('Bebidas,Bebidas,Agua,Auga,Única,200,,,Agua,Auga'))).toThrow('line 2: Agua has no allergens; write "ninguno" when it has none');
  });

  it.each([
    ['another header', 'category,product\nA,B', 'line 1: the columns must be'],
    ['no dishes', header, 'the file has no dishes'],
    ['a missing cell', file('Raciones,Racións,Pulpo'), 'line 2: 3 cells, 10 expected'],
    ['a price in euros', file(row.replace('1100', '11.00')), 'line 2: price_cents "11.00" is not a whole number of cents'],
    ['a price of zero', file(row.replace('1100', '0')), 'price_cents "0"'],
    ['an unknown allergen', file(row.replace('moluscos', 'marisco')), 'line 2: unknown allergen "marisco"'],
    ['an allergen that is also a trace', file(row.replace('crustaceos', 'moluscos')), 'line 2: moluscos is both an allergen and a trace'],
    ['a dish without its Galician text', file(row.replace(',Cocido con pemento', ',')), 'line 2: Pulpo á feira has no gl'],
    ['a dish without a category', file(row.replace('Raciones', '')), 'line 2: Pulpo á feira has no category'],
    ['a size written twice', file(row, row), 'line 3: Pulpo á feira has the size Media twice'],
    ['a second size with other allergens', file(row, row.replace('Media', 'Entera').replace('moluscos', 'gluten')), 'line 3: allergens is not the same as in the first line of Pulpo á feira'],
    ['a text that is too long', file(row.replace('Cocido con pemento', 'x'.repeat(501))), 'line 2: gl is longer than 500'],
  ])('refuses %s', (_, text, message) => {
    expect(() => parseMenu(text)).toThrow(message);
  });

  it('lists every problem at once', () => {
    expect(() => parseMenu(file(row.replace('1100', 'x'), row.replace('moluscos', 'y')))).toThrow(/line 2: .*\nline 3: /);
  });
});

describe('the menu files of the repo', () => {
  it('the demo menu has every dish of the template, with sizes, texts and traces', () => {
    const dishes = parseMenu(readFileSync('seed/demo/menu.csv', 'utf8'));
    expect(dishes).toHaveLength(26);
    expect(new Set(dishes.map((dish) => dish.category.slug))).toEqual(new Set(['raciones', 'bocadillos', 'postres', 'bebidas']));
    expect(dishes.some((dish) => dish.traces.length > 0)).toBe(true);
  });

  it.runIf(existsSync('seed/real-menu/menu.csv'))('the real menu can be loaded', () => {
    expect(parseMenu(readFileSync('seed/real-menu/menu.csv', 'utf8')).length).toBeGreaterThan(0);
  });

  it('the README of the real menu names every column', () => {
    const readme = readFileSync('seed/real-menu/README.md', 'utf8');
    for (const column of MENU_COLUMNS) expect(readme).toContain(`| \`${column}\` |`);
  });
});
