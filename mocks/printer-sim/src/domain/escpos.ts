export type Align = 'left' | 'center' | 'right';
export type TextLine = { kind: 'text'; text: string; bold: boolean; width: number; height: number; align: Align };
export type QrLine = { kind: 'qr'; data: string };
export type Ticket = { lines: Array<TextLine | QrLine>; cut: boolean };

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;
const FIRST_PRINTABLE = 0x20;
const ALIGNS: Align[] = ['left', 'center', 'right'];

/**
 * Reads an ESC/POS byte stream into text lines, QR codes and the cut. It understands ESC @, ESC E, ESC a, ESC d,
 * GS !, GS ( k (QR store and print) and GS V. Other commands are skipped. Text is read as UTF-8.
 */
export function parseTicket(bytes: Buffer): Ticket {
  const lines: Ticket['lines'] = [];
  let pending: number[] = [];
  let cut = false;
  let qrData: string | undefined;
  let style = { bold: false, width: 1, height: 1, align: 'left' as Align };

  const textLine = (text: string): TextLine => ({ kind: 'text', text, ...style });
  const flush = () => {
    if (pending.length > 0) lines.push(textLine(Buffer.from(pending).toString('utf8')));
    pending = [];
  };
  const at = (index: number) => bytes[index] ?? 0;

  let i = 0;
  while (i < bytes.length) {
    const byte = at(i);
    if (byte === LF) {
      lines.push(textLine(Buffer.from(pending).toString('utf8')));
      pending = [];
      i += 1;
    } else if (byte === ESC) {
      flush();
      const command = at(i + 1);
      const value = at(i + 2);
      if (command === 0x40) {
        style = { bold: false, width: 1, height: 1, align: 'left' };
        i += 2;
      } else if (command === 0x45) {
        style = { ...style, bold: (value & 1) === 1 };
        i += 3;
      } else if (command === 0x61) {
        style = { ...style, align: ALIGNS[value] ?? 'left' };
        i += 3;
      } else if (command === 0x64) {
        for (let feed = 0; feed < value; feed += 1) lines.push(textLine(''));
        i += 3;
      } else {
        i += 2;
      }
    } else if (byte === GS) {
      flush();
      const command = at(i + 1);
      const value = at(i + 2);
      if (command === 0x21) {
        style = { ...style, width: (value >> 4) + 1, height: (value & 0x0f) + 1 };
        i += 3;
      } else if (command === 0x56) {
        cut = true;
        i += value === 0x41 || value === 0x42 ? 4 : 3;
      } else if (command === 0x28 && value === 0x6b) {
        const length = at(i + 3) + at(i + 4) * 256;
        const body = bytes.subarray(i + 5, i + 5 + length);
        if (body[1] === 0x50) qrData = body.subarray(3).toString('latin1');
        if (body[1] === 0x51 && qrData !== undefined) lines.push({ kind: 'qr', data: qrData });
        i += 5 + length;
      } else {
        i += 2;
      }
    } else {
      if (byte >= FIRST_PRINTABLE) pending.push(byte);
      i += 1;
    }
  }
  flush();
  return { lines, cut };
}

/** The ticket as plain text: one line per printed line, `[QR] <data>` for a QR code and `[cut]` at the end. */
export function ticketText(ticket: Ticket): string {
  const lines = ticket.lines.map((line) => (line.kind === 'qr' ? `[QR] ${line.data}` : line.text));
  return (ticket.cut ? [...lines, '[cut]'] : lines).join('\n');
}
