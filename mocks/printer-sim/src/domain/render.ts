import { crc32, deflateSync } from 'node:zlib';
import qrcode from 'qrcode-generator';
import type { Align, QrLine, TextLine, Ticket } from './escpos.js';
import { BOX, EXTRA_GLYPHS, FONT, MARKS } from './font.js';

const PAPER_WIDTH = 384;
const UNIT = 2;
const CELL_WIDTH = 6 * UNIT;
const CELL_HEIGHT = 10 * UNIT;
const QR_MODULE = 6;
const QR_MARGIN = 12;
const PADDING = 10;

type Image = { pixels: Uint8Array; height: number };
type Row = { height: number; draw: (image: Image, top: number) => void };

const fill = (image: Image, x: number, y: number, width: number, height: number) => {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < Math.min(x + width, PAPER_WIDTH); column += 1) image.pixels[row * PAPER_WIDTH + column] = 0;
  }
};

const startX = (align: Align, width: number) =>
  align === 'center' ? Math.floor((PAPER_WIDTH - width) / 2) : align === 'right' ? PAPER_WIDTH - width : 0;

function glyphOf(char: string): { columns: readonly number[]; marks: readonly number[] } {
  const [base, mark] = char.normalize('NFD');
  const columns = EXTRA_GLYPHS[char] ?? FONT[String(base).charCodeAt(0) - 32] ?? BOX;
  return { columns, marks: MARKS[String(mark)] ?? [] };
}

function textRows(line: TextLine): Row[] {
  const perRow = Math.floor(PAPER_WIDTH / (CELL_WIDTH * line.width));
  const chars = [...line.text];
  const chunks = Array.from({ length: Math.max(Math.ceil(chars.length / perRow), 1) }, (_, index) =>
    chars.slice(index * perRow, (index + 1) * perRow),
  );
  return chunks.map((chunk) => ({
    height: CELL_HEIGHT * line.height,
    draw: (image, top) => {
      const unitX = UNIT * line.width;
      const unitY = UNIT * line.height;
      const left = startX(line.align, chunk.length * CELL_WIDTH * line.width);
      chunk.forEach((char, index) => {
        const { columns, marks } = glyphOf(char);
        const x0 = left + index * CELL_WIDTH * line.width;
        const dot = (column: number, row: number) =>
          fill(image, x0 + column * unitX, top + row * unitY, unitX + (line.bold ? 1 : 0), unitY);
        columns.forEach((bits, column) => {
          for (let row = 0; row < 8; row += 1) if ((bits >> row) & 1) dot(column, row + 1);
        });
        marks.forEach((column) => dot(column, 0));
      });
    },
  }));
}

function qrRow(line: QrLine): Row {
  const code = qrcode(0, 'M');
  code.addData(line.data);
  code.make();
  const modules = code.getModuleCount();
  const size = modules * QR_MODULE;
  return {
    height: size + QR_MARGIN * 2,
    draw: (image, top) => {
      const left = startX('center', size);
      for (let row = 0; row < modules; row += 1) {
        for (let column = 0; column < modules; column += 1) {
          if (code.isDark(row, column)) fill(image, left + column * QR_MODULE, top + QR_MARGIN + row * QR_MODULE, QR_MODULE, QR_MODULE);
        }
      }
    },
  };
}

const cutRow: Row = {
  height: CELL_HEIGHT,
  draw: (image, top) => {
    for (let x = 0; x < PAPER_WIDTH; x += 16) fill(image, x, top + CELL_HEIGHT / 2, 8, 2);
  },
};

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
};

function encodePng(image: Image): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PAPER_WIDTH, 0);
  header.writeUInt32BE(image.height, 4);
  header.writeUInt8(8, 8);
  const scanlines = Buffer.alloc((PAPER_WIDTH + 1) * image.height);
  for (let y = 0; y < image.height; y += 1) {
    scanlines.set(image.pixels.subarray(y * PAPER_WIDTH, (y + 1) * PAPER_WIDTH), y * (PAPER_WIDTH + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Draws the ticket on 384-pixel-wide paper (58 mm) as a grayscale PNG: text with a 5x7 font, the QR code and a dashed line for the cut. */
export function renderPng(ticket: Ticket): Buffer {
  const rows = ticket.lines.flatMap((line) => (line.kind === 'qr' ? [qrRow(line)] : textRows(line)));
  if (ticket.cut) rows.push(cutRow);
  const height = Math.max(rows.reduce((sum, row) => sum + row.height, 0), CELL_HEIGHT) + PADDING * 2;
  const image: Image = { pixels: new Uint8Array(PAPER_WIDTH * height).fill(255), height };
  let top = PADDING;
  for (const row of rows) {
    row.draw(image, top);
    top += row.height;
  }
  return encodePng(image);
}
