export type Drawing = { on: string; shape?: string; colors: string[]; dust?: string };

const PLACES = [[-120, -70], [20, -105], [135, -30], [-150, 55], [-10, 15], [110, 90], [-40, 125]] as const;

/** One piece of food drawn around 0,0. */
const PIECES: Record<string, (color: string) => string> = {
  disc: (color) => `<circle r="58" fill="${color}"/><circle r="40" fill="#fff" opacity=".22"/>`,
  ring: (color) => `<circle r="46" fill="none" stroke="${color}" stroke-width="28"/>`,
  pill: (color) => `<rect x="-72" y="-34" width="144" height="68" rx="34" fill="${color}"/><rect x="-50" y="-22" width="90" height="14" rx="7" fill="#fff" opacity=".25"/>`,
  square: (color) => `<rect x="-60" y="-48" width="120" height="96" rx="10" fill="${color}"/><path d="M-60 0H60" stroke="#fff" stroke-width="6" opacity=".25"/>`,
  leaf: (color) => `<path d="M-80 0C-50-46 40-46 78 0C40 46-50 46-80 0Z" fill="${color}"/><path d="M78 0L104-12" stroke="#2f4a22" stroke-width="9"/>`,
  hook: (color) => `<path d="M-46 34A52 52 0 1 1 46 34" fill="none" stroke="${color}" stroke-width="32" stroke-linecap="round"/>`,
  shell: (color) => `<path d="M-62 26A62 62 0 0 1 62 26Q0 58-62 26Z" fill="${color}"/><path d="M0 40V-34M-22 38L-36-22M22 38L36-22" stroke="#9c8660" stroke-width="5"/>`,
};

/** A single portion in the middle of the plate. */
const PORTIONS: Record<string, (inside: string, outside: string) => string> = {
  wedge: (inside, outside) => `<path d="M-190 90L150-120L190 60Z" fill="${inside}"/><path d="M-190 90L190 60V120L-190 150Z" fill="${outside}"/>`,
  mound: (inside, outside) => `<path d="M-150 110L-110-80H110L150 110Q0 165-150 110Z" fill="${inside}"/><ellipse cy="-80" rx="110" ry="34" fill="${outside}"/>`,
};

const colorAt = (colors: string[], index: number): string => colors[index % colors.length] as string;

function food({ shape = '', colors, dust }: Drawing): string {
  const portion = PORTIONS[shape];
  const piece = PIECES[shape];
  const pieces = portion
    ? portion(colorAt(colors, 0), colorAt(colors, 1))
    : PLACES.map(([x, y], index) => `<g transform="translate(${x} ${y}) rotate(${index * 47})">${piece?.(colorAt(colors, index)) ?? ''}</g>`).join('');
  const dots = PLACES.flatMap(([x, y]) => [[x * 0.8 + 22, y * 0.8 - 14], [x * 0.5 - 30, y * 0.6 + 26]]);
  return pieces + (dust ? dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${dust}"/>`).join('') : '');
}

const PLACES_TO_SERVE: Record<string, (drawing: Drawing) => string> = {
  plate: (drawing) => `<circle r="310" fill="#fff"/><circle r="235" fill="#f4f1ea"/>${food(drawing)}`,
  board: (drawing) => `<circle r="310" fill="#b98350"/><circle r="280" fill="#c99762"/>${food(drawing)}`,
  pan: (drawing) => `<circle r="300" fill="#8a4a2c"/><circle r="250" fill="#d9a05b"/>${food(drawing)}`,
  bread: ({ colors }) =>
    `<rect x="-360" y="20" width="720" height="110" rx="55" fill="#d39a52"/>
    ${[0, 1, 2, 3, 4, 5].map((index) => `<rect x="${-340 + index * 112}" y="-20" width="126" height="66" rx="24" fill="${colorAt(colors, index)}"/>`).join('')}
    <path d="M-360-10C-350-150 350-150 360-10Z" fill="#dea75f"/><path d="M-200-60L-150-100M-30-70L20-112M140-60L190-100" stroke="#f3d3a0" stroke-width="14" stroke-linecap="round"/>`,
  glass: ({ colors }) =>
    `<path d="M-130-250H130L105 270H-105Z" fill="#fff" opacity=".55"/><path d="M-120-150H120L98 255H-98Z" fill="${colorAt(colors, 0)}"/>
    <rect x="-126" y="-205" width="252" height="62" rx="26" fill="${colors[1] ?? '#ffffff55'}"/>`,
  wine: ({ colors }) =>
    `<path d="M-130-260H130C140-60 80 20 0 20S-140-60-130-260Z" fill="#fff" opacity=".55"/><path d="M-131-150H131C120-30 70 6 0 6S-120-30-131-150Z" fill="${colorAt(colors, 0)}"/>
    <rect x="-9" y="20" width="18" height="210" fill="#fff" opacity=".8"/><ellipse cy="240" rx="110" ry="20" fill="#fff" opacity=".8"/>`,
  cup: ({ colors }) =>
    `<circle r="290" fill="#fff"/><rect x="150" y="-34" width="130" height="68" rx="34" fill="#e8e2d6"/><circle r="190" fill="#f4f1ea"/>
    <circle r="160" fill="${colorAt(colors, 0)}"/><circle r="92" fill="${colorAt(colors, 1)}"/>`,
};

/** An illustration of a demo dish, 1200 by 900, that says that it is an example. */
export function dishDrawing(drawing: Drawing): string {
  const serve = PLACES_TO_SERVE[drawing.on];
  if (!serve) throw new Error(`a dish cannot be drawn on "${drawing.on}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900">
<rect width="1200" height="900" fill="#e9dcc6"/><path d="M0 660H1200V900H0Z" fill="#dccbaf"/>
<g transform="translate(600 440)">${serve(drawing)}</g>
<text x="1170" y="870" text-anchor="end" font-family="sans-serif" font-size="26" fill="#6b5a3f">Imagen de ejemplo</text></svg>`;
}
