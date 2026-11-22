const HEX = [
  '0000000000', '00005f0000', '0007000700', '147f147f14', '242a7f2a12', '2313086462', '3649562050', '0008070300',
  '001c224100', '0041221c00', '2a1c7f1c2a', '08083e0808', '0080703000', '0808080808', '0000606000', '2010080402',
  '3e5149453e', '00427f4000', '7249494946', '2141494d33', '1814127f10', '2745454539', '3c4a494931', '4121110907',
  '3649494936', '464949291e', '0000140000', '0040340000', '0008142241', '1414141414', '0041221408', '0201590906',
  '3e415d594e', '7c1211127c', '7f49494936', '3e41414122', '7f4141413e', '7f49494941', '7f09090901', '3e41415173',
  '7f0808087f', '00417f4100', '2040413f01', '7f08142241', '7f40404040', '7f021c027f', '7f0408107f', '3e4141413e',
  '7f09090906', '3e4151215e', '7f09192946', '2649494932', '03017f0103', '3f4040403f', '1f2040201f', '3f4038403f',
  '6314081463', '0304780403', '6151494543', '00007f4141', '0204081020', '41417f0000', '0402010204', '4040404040',
  '0003070800', '2054547840', '7f28444438', '3844444428', '384444287f', '3854545418', '00087e0902', '18a4a49c78',
  '7f08040478', '00447d4000', '2040403d00', '7f10284400', '00417f4000', '7c04780478', '7c08040478', '3844444438',
  'fc18242418', '18242418fc', '7c08040408', '4854545424', '04043f4424', '3c4040207c', '1c2040201c', '3c4030403c',
  '4428102844', '4c9090907c', '4464544c44', '0008364100', '0000770000', '0041360800', '0201020402',
];

/** The 5x7 ASCII font from space to tilde: five columns per character, the lowest bit is the top row. */
export const FONT: ReadonlyArray<readonly number[]> = HEX.map((glyph) =>
  Array.from({ length: 5 }, (_, column) => parseInt(glyph.slice(column * 2, column * 2 + 2), 16)),
);

/** The characters of Spanish and Galician that are not in ASCII and cannot be built from a letter and a mark. */
export const EXTRA_GLYPHS: Readonly<Record<string, readonly number[]>> = {
  '¿': [0x20, 0x40, 0x4d, 0x48, 0x30],
  '¡': [0x00, 0x00, 0x7d, 0x00, 0x00],
  '€': [0x14, 0x3e, 0x55, 0x55, 0x41],
};

/** Accent marks (combining characters) as the columns of the top row they light. */
export const MARKS: Readonly<Record<string, readonly number[]>> = {
  '̀': [1],
  '́': [3],
  '̂': [2],
  '̃': [1, 2, 3],
  '̈': [1, 3],
};

/** What is drawn for a character the font does not have. */
export const BOX: readonly number[] = [0x7f, 0x41, 0x41, 0x41, 0x7f];
