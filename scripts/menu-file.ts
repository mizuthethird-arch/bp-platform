export const MENU_COLUMNS = ['category', 'category_gl', 'product', 'product_gl', 'variant', 'price_cents', 'allergens', 'traces', 'es', 'gl'] as const;

export const ALLERGENS: Record<string, string> = {
  gluten: 'Gluten',
  crustaceos: 'Crustáceos',
  huevo: 'Huevos',
  pescado: 'Pescado',
  cacahuetes: 'Cacahuetes',
  soja: 'Soja',
  leche: 'Leche',
  frutos_secos: 'Frutos de cáscara',
  apio: 'Apio',
  mostaza: 'Mostaza',
  sesamo: 'Sésamo',
  sulfitos: 'Sulfitos',
  altramuces: 'Altramuces',
  moluscos: 'Moluscos',
};

type Column = (typeof MENU_COLUMNS)[number];
type Row = Record<Column, string>;

export type MenuDish = {
  category: { slug: string; name: string; gl: string };
  name: string;
  nameGl: string;
  description: string;
  descriptionGl: string;
  allergens: string[];
  traces: string[];
  variants: { name: string; price_cents: number }[];
};

const NONE = 'ninguno';
const REQUIRED: Column[] = ['category', 'product_gl', 'variant', 'es', 'gl'];
const SHARED: Column[] = ['category', 'category_gl', 'product_gl', 'allergens', 'traces', 'es', 'gl'];
const LIMITS: Partial<Record<Column, number>> = { category: 40, category_gl: 40, product: 80, product_gl: 80, variant: 40, es: 500, gl: 500 };

/** The cells of one CSV line. A cell with a comma is written between quotes. */
const cellsOf = (line: string): string[] =>
  [...`,${line}`.matchAll(/,(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, plain]) => (quoted?.replaceAll('""', '"') ?? String(plain)).trim());

const codesOf = (cell: string): string[] => cell.split(/\s+/).filter((code) => code !== '' && code !== NONE);

const slugOf = (name: string): string =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function problemsOf(row: Row, first: Row | undefined): string[] {
  const problems: string[] = [];
  const codes = [...codesOf(row.allergens), ...codesOf(row.traces)];
  if (!/^[1-9]\d{0,5}$/.test(row.price_cents)) problems.push(`price_cents "${row.price_cents}" is not a whole number of cents`);
  for (const code of new Set(codes)) {
    if (!(code in ALLERGENS)) problems.push(`unknown allergen "${code}"`);
    else if (codesOf(row.allergens).includes(code) && codesOf(row.traces).includes(code)) problems.push(`${code} is both an allergen and a trace`);
  }
  for (const [column, limit] of Object.entries(LIMITS)) {
    if (row[column as Column].length > limit) problems.push(`${column} is longer than ${limit}`);
  }
  if (first) {
    const other = SHARED.find((column) => row[column] !== '' && row[column] !== first[column]);
    if (other) problems.push(`${other} is not the same as in the first line of ${row.product}`);
    return problems;
  }
  for (const column of REQUIRED) if (row[column] === '') problems.push(`${row.product} has no ${column}`);
  if (row.allergens === '') problems.push(`${row.product} has no allergens; write "${NONE}" when it has none`);
  return problems;
}

/** Reads a menu.csv: one line per size of a dish. Throws the list of every problem, with its line. */
export function parseMenu(text: string): MenuDish[] {
  const [header = '', ...lines] = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (header !== MENU_COLUMNS.join(',')) throw new Error(`line 1: the columns must be ${MENU_COLUMNS.join(',')}`);
  const problems: string[] = [];
  const firstRows = new Map<string, Row>();
  const dishes = new Map<string, MenuDish>();

  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') continue;
    const report = (problem: string) => problems.push(`line ${index + 2}: ${problem}`);
    const cells = cellsOf(line);
    if (cells.length !== MENU_COLUMNS.length) {
      report(`${cells.length} cells, ${MENU_COLUMNS.length} expected`);
      continue;
    }
    const row = Object.fromEntries(MENU_COLUMNS.map((column, position) => [column, cells[position]])) as Row;
    problemsOf(row, firstRows.get(row.product)).forEach(report);
    const variant = { name: row.variant, price_cents: Number(row.price_cents) };
    const dish = dishes.get(row.product);
    if (dish) {
      if (dish.variants.some((other) => other.name === variant.name)) report(`${row.product} has the size ${variant.name} twice`);
      dish.variants.push(variant);
      continue;
    }
    firstRows.set(row.product, row);
    dishes.set(row.product, {
      category: { slug: slugOf(row.category), name: row.category, gl: row.category_gl },
      name: row.product,
      nameGl: row.product_gl,
      description: row.es,
      descriptionGl: row.gl,
      allergens: codesOf(row.allergens),
      traces: codesOf(row.traces),
      variants: [variant],
    });
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  if (dishes.size === 0) throw new Error('the file has no dishes');
  return [...dishes.values()];
}
