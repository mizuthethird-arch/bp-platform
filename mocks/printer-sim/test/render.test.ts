import { describe, expect, it } from 'vitest';
import { parseTicket } from '../src/domain/escpos.ts';
import { renderPng } from '../src/domain/render.ts';
import { escpos, readPng } from './helpers.ts';

const png = (...parts: Buffer[]) => readPng(renderPng(parseTicket(Buffer.concat(parts))));

describe('renderPng', () => {
  it('writes a PNG 384 pixels wide with the text drawn dark on white', () => {
    const image = png(escpos.text('Hola'));
    expect(image.width).toBe(384);
    expect(image.darkIn(0, 0, 48, image.height)).toBe(true);
    expect(image.darkIn(200, 0, 384, image.height)).toBe(false);
  });

  it('grows taller with more lines and with a bigger size', () => {
    const one = png(escpos.text('a')).height;
    expect(png(escpos.text('a'), escpos.text('b')).height).toBeGreaterThan(one);
    expect(png(escpos.size(0x11), escpos.text('a')).height).toBeGreaterThan(one);
  });

  it('draws bold text with more dark pixels and a wider letter with a bigger size', () => {
    const plain = png(escpos.text('H')).darkCount();
    expect(png(escpos.bold(true), escpos.text('H')).darkCount()).toBeGreaterThan(plain);
    expect(png(escpos.text('H')).darkIn(12, 0, 24, 40)).toBe(false);
    expect(png(escpos.size(0x10), escpos.text('H')).darkIn(12, 0, 24, 40)).toBe(true);
  });

  it('draws different pixels for different characters and for accents', () => {
    const a = png(escpos.text('a')).darkCount();
    expect(png(escpos.text('á')).darkCount()).toBeGreaterThan(a);
    expect(png(escpos.text('ñ')).darkCount()).toBeGreaterThan(png(escpos.text('n')).darkCount());
    expect(png(escpos.text('Ü')).darkCount()).toBeGreaterThan(png(escpos.text('U')).darkCount());
    expect(png(escpos.text('è')).darkCount()).toBeGreaterThan(png(escpos.text('e')).darkCount());
    expect(png(escpos.text('ô')).darkCount()).toBeGreaterThan(png(escpos.text('o')).darkCount());
    expect(png(escpos.text('¿¡€')).darkCount()).toBeGreaterThan(0);
  });

  it('draws a box for a character the font does not have', () => {
    expect(png(escpos.text('☕')).darkCount()).toBeGreaterThan(0);
  });

  it('wraps a line longer than the paper width', () => {
    const wide = png(escpos.text('x'.repeat(40)));
    expect(wide.height).toBeGreaterThan(png(escpos.text('x')).height);
  });

  it('aligns text to the center and to the right', () => {
    const center = png(escpos.align(1), escpos.text('a'));
    expect(center.darkIn(0, 0, 100, center.height)).toBe(false);
    expect(center.darkIn(100, 0, 284, center.height)).toBe(true);
    const right = png(escpos.align(2), escpos.text('a'));
    expect(right.darkIn(300, 0, 384, right.height)).toBe(true);
  });

  it('draws the QR code as dark modules and a dashed line for the cut', () => {
    const withQr = png(escpos.qr('https://pedir.bp.localhost/t/abc'));
    expect(withQr.height).toBeGreaterThan(60);
    expect(withQr.darkCount()).toBeGreaterThan(200);
    const cut = png(escpos.text('a'), escpos.cut);
    expect(cut.height).toBeGreaterThan(png(escpos.text('a')).height);
  });

  it('still writes a valid image for an empty ticket', () => {
    expect(readPng(renderPng({ lines: [], cut: false })).width).toBe(384);
  });
});
