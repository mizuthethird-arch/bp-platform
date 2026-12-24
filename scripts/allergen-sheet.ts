import { ALLERGENS } from './menu-file.ts';

/** A dish as the panel lists it: `allergens` has the traces too, and `may_contain` says which ones they are. */
export type SheetDish = {
  name: string;
  category: string;
  allergens: string[];
  may_contain: string[];
  allergens_confirmed: boolean;
};
type Menu = { categories: { slug: string; name: string }[]; items: SheetDish[] };

const escape = (text: string): string => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

function rowOf(dish: SheetDish): string {
  const marks = Object.keys(ALLERGENS).map((code) => {
    if (dish.may_contain.includes(code)) return '<td class="trace">T</td>';
    return dish.allergens.includes(code) ? '<td class="has">SÍ</td>' : '<td></td>';
  });
  const pending = dish.allergens_confirmed ? '' : ' <b>(sin confirmar)</b>';
  return `<tr><th scope="row">${escape(dish.name)}${pending}</th>${marks.join('')}</tr>`;
}

/** The page of the allergen sheet: one row per dish and one column per allergen, with the place to sign. */
export function allergenSheet({ categories, items }: Menu, date: string, isDemo: boolean): string {
  const head = Object.values(ALLERGENS).map((name) => `<th scope="col"><span>${name}</span></th>`).join('');
  const sections = categories.map(({ slug, name }) => {
    const rows = items.filter((dish) => dish.category === slug).map(rowOf);
    return rows.length === 0 ? '' : `<tr class="section"><th colspan="${Object.keys(ALLERGENS).length + 1}">${escape(name)}</th></tr>${rows.join('')}`;
  });
  const warning = isDemo ? '<p class="demo">DATOS DE EJEMPLO. No es la carta del bar. No firmar.</p>' : '';
  const signature = isDemo
    ? ''
    : `<p>He comprobado los alérgenos y las trazas de cada plato de esta hoja.</p>
<p class="sign">Nombre: ____________________________ Fecha: ______________ Firma: ____________________________</p>`;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Hoja de alérgenos</title><style>
body { font: 11px sans-serif; color: #111; }
h1 { font-size: 18px; margin: 0; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; }
thead { display: table-header-group; }
tr, .sign { break-inside: avoid; }
th, td { border: 1px solid #777; padding: 3px 4px; text-align: center; }
th[scope="row"], .section th { text-align: left; }
thead span { writing-mode: vertical-rl; transform: rotate(180deg); }
.section th { background: #ddd; }
.has { background: #111; color: #fff; font-weight: bold; }
.trace { background: #e8e8e8; }
.demo { border: 3px solid #b00020; color: #b00020; font-size: 16px; font-weight: bold; padding: 8px; }
.sign { margin-top: 24px; }
</style></head><body>
<h1>Bar Praza. Hoja de alérgenos</h1>
<p>Fecha de la hoja: ${date}. ${items.length} platos. SÍ: lo contiene. T: puede contener trazas.</p>
${warning}
<table><thead><tr><th scope="col">Plato</th>${head}</tr></thead><tbody>${sections.join('')}</tbody></table>
${signature}
</body></html>`;
}
