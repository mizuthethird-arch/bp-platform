import { describe, expect, it } from 'vitest';
import { allergenSheet, type SheetDish } from '../scripts/allergen-sheet.ts';

const dish = (over: Partial<SheetDish>): SheetDish => ({ name: 'Pulpo', category: 'raciones', allergens: ['moluscos', 'crustaceos'], may_contain: ['crustaceos'], allergens_confirmed: true, ...over });
const categories = [{ slug: 'raciones', name: 'Raciones' }, { slug: 'postres', name: 'Postres' }];

describe('allergenSheet', () => {
  it('has a row per dish with what it contains and its traces, under its category', () => {
    const html = allergenSheet({ categories, items: [dish({})] }, '2026-12-24', false);
    expect(html).toContain('>Raciones</th>');
    expect(html).not.toContain('>Postres</th>');
    const row = /<tr><th scope="row">Pulpo<\/th>(.*?)<\/tr>/.exec(html)?.[1] ?? '';
    const cells = row.split('</td>').slice(0, -1);
    expect(cells).toHaveLength(14);
    expect(cells[1]).toBe('<td class="trace">T');
    expect(cells[13]).toContain('SÍ');
    expect(cells.filter((cell) => cell === '<td>')).toHaveLength(12);
  });

  it('has a place to sign for the real menu', () => {
    const html = allergenSheet({ categories, items: [dish({})] }, '2026-12-24', false);
    expect(html).toContain('Firma: ____');
    expect(html).not.toContain('DATOS DE EJEMPLO');
  });

  it('says that the demo menu is not to be signed and leaves no place for it', () => {
    const html = allergenSheet({ categories, items: [dish({})] }, '2026-12-24', true);
    expect(html).toContain('No firmar');
    expect(html).not.toContain('Firma:');
  });

  it('marks a dish whose allergens nobody confirmed, and escapes names', () => {
    const html = allergenSheet({ categories, items: [dish({ name: '<b>Flan & "nata"</b>', allergens_confirmed: false })] }, '2026-12-24', false);
    expect(html).toContain('(sin confirmar)');
    expect(html).toContain('&#60;b&#62;Flan &#38; &#34;nata&#34;');
  });
});
