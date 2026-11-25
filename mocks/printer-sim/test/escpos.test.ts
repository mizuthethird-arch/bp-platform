import { describe, expect, it } from 'vitest';
import { parseTicket, ticketText } from '../src/domain/escpos.ts';
import { escpos } from './helpers.ts';

const ticket = (...parts: Buffer[]) => parseTicket(Buffer.concat(parts));

describe('parseTicket', () => {
  it('renders the lines of a ticket and the cut', () => {
    const parsed = ticket(
      escpos.init,
      escpos.bold(true),
      escpos.text('BAR PRAZA'),
      escpos.bold(false),
      escpos.size(0x11),
      escpos.text('Pedido 12'),
      escpos.size(0),
      escpos.text('1 x Pulpo á feira  12,50'),
      escpos.qr('https://pedir.bp.localhost/t/abc'),
      escpos.cut,
    );
    expect(ticketText(parsed)).toBe(
      ['BAR PRAZA', 'Pedido 12', '1 x Pulpo á feira  12,50', '[QR] https://pedir.bp.localhost/t/abc', '[cut]'].join('\n'),
    );
    expect(parsed.cut).toBe(true);
  });

  it('tracks bold and size per line and resets them on init', () => {
    const { lines } = ticket(
      escpos.bold(true),
      escpos.size(0x21),
      escpos.text('big'),
      escpos.init,
      escpos.text('plain'),
    );
    expect(lines[0]).toMatchObject({ kind: 'text', text: 'big', bold: true, width: 3, height: 2 });
    expect(lines[1]).toMatchObject({ kind: 'text', text: 'plain', bold: false, width: 1, height: 1 });
  });

  it('keeps the alignment and turns a feed into empty lines', () => {
    const { lines } = ticket(escpos.align(1), escpos.text('centro'), escpos.feed(2));
    expect(lines).toEqual([
      { kind: 'text', text: 'centro', bold: false, width: 1, height: 1, align: 'center' },
      { kind: 'text', text: '', bold: false, width: 1, height: 1, align: 'center' },
      { kind: 'text', text: '', bold: false, width: 1, height: 1, align: 'center' },
    ]);
  });

  it.each([
    [0, 'left'],
    [1, 'center'],
    [2, 'right'],
  ])('maps alignment %i to %s', (value, align) => {
    expect(ticket(escpos.align(value), escpos.text('x')).lines[0]).toMatchObject({ align });
  });

  it('uses left for an alignment value it does not know', () => {
    expect(ticket(escpos.align(9), escpos.text('x')).lines[0]).toMatchObject({ align: 'left' });
  });

  it('prints text that has no line feed at the end of the stream', () => {
    expect(ticket(Buffer.from('sin salto')).lines).toMatchObject([{ text: 'sin salto' }]);
  });

  it('accepts the full cut and the cut with feed', () => {
    expect(ticket(escpos.text('a'), escpos.fullCut).cut).toBe(true);
    expect(ticket(escpos.text('a'), escpos.cut).cut).toBe(true);
    expect(ticket(escpos.text('a'), Buffer.from([0x1d, 0x56, 0x41, 0x03])).cut).toBe(true);
  });

  it('has no cut when the stream does not send one', () => {
    const parsed = ticket(escpos.text('a'));
    expect(parsed.cut).toBe(false);
    expect(ticketText(parsed)).toBe('a');
  });

  it('ignores a QR print without stored data and the QR settings', () => {
    const settingsOnly = ticket(Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]));
    expect(settingsOnly.lines).toEqual([]);
    expect(ticket(escpos.qr('x')).lines).toEqual([{ kind: 'qr', data: 'x' }]);
  });

  it('skips QR sub-commands it does not know', () => {
    const unknown = Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]);
    expect(ticket(unknown, escpos.text('after')).lines).toMatchObject([{ text: 'after' }]);
  });

  it('skips commands it does not know without losing the text around them', () => {
    const unknownEsc = Buffer.from([0x1b, 0x33, 0x00]);
    const unknownGs = Buffer.from([0x1d, 0x42]);
    expect(ticket(escpos.text('a'), unknownEsc, unknownGs, escpos.text('b')).lines.map((line) => (line.kind === 'text' ? line.text : ''))).toEqual(['a', 'b']);
  });

  it('survives a command cut short at the end of the stream', () => {
    expect(ticket(escpos.text('a'), Buffer.from([0x1b])).lines).toHaveLength(1);
    expect(ticket(escpos.text('a'), Buffer.from([0x1d, 0x56])).cut).toBe(true);
    expect(ticket(escpos.text('a'), Buffer.from([0x1d, 0x28, 0x6b, 0x10])).lines).toHaveLength(1);
  });

  it('ignores carriage returns', () => {
    expect(ticket(Buffer.from('uno\r\n')).lines).toMatchObject([{ text: 'uno' }]);
  });

  it('returns an empty ticket for an empty stream', () => {
    expect(parseTicket(Buffer.alloc(0))).toEqual({ lines: [], cut: false });
    expect(ticketText({ lines: [], cut: false })).toBe('');
  });
});
