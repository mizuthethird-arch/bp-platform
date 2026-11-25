import { expect } from 'vitest';
import { connect, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { inflateSync } from 'node:zlib';
import { buildApp } from '../src/adapters/http/app.ts';
import { listenPrinter } from '../src/adapters/tcp/listener.ts';
import { createRegistry } from '../src/domain/printers.ts';

const ESC = 0x1b;
const GS = 0x1d;
const bytes = (...values: number[]) => Buffer.from(values);

/** ESC/POS building blocks the tests send, as a POS service would. */
export const escpos = {
  init: bytes(ESC, 0x40),
  bold: (on: boolean) => bytes(ESC, 0x45, on ? 1 : 0),
  size: (value: number) => bytes(GS, 0x21, value),
  align: (value: number) => bytes(ESC, 0x61, value),
  feed: (lines: number) => bytes(ESC, 0x64, lines),
  text: (value: string) => Buffer.from(`${value}\n`, 'utf8'),
  qr: (data: string) =>
    Buffer.concat([
      bytes(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06),
      bytes(GS, 0x28, 0x6b, (data.length + 3) & 0xff, (data.length + 3) >> 8, 0x31, 0x50, 0x30),
      Buffer.from(data, 'latin1'),
      bytes(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30),
    ]),
  cut: bytes(GS, 0x56, 0x42, 0x00),
  fullCut: bytes(GS, 0x56, 0x00),
};

/** Sends bytes to a TCP port and waits for the printer to close or answer. Returns what the printer answered. */
export const sendRaw = (port: number, data: Buffer) =>
  new Promise<{ answer: Buffer; connected: boolean }>((resolve) => {
    const chunks: Buffer[] = [];
    let connected = false;
    const socket = connect(port, '127.0.0.1', () => {
      connected = true;
      socket.end(data);
    });
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', () => undefined);
    socket.on('close', () => resolve({ answer: Buffer.concat(chunks), connected }));
  });

/** Starts the simulator with the printers "bar" and "kitchen" on free TCP ports and a free HTTP port. */
export async function startSim() {
  const registry = createRegistry(['bar', 'kitchen']);
  const tcp: Server[] = [
    await listenPrinter(registry, 'bar', 0),
    await listenPrinter(registry, 'kitchen', 0),
  ];
  const ports = tcp.map((server) => (server.address() as AddressInfo).port);
  const http = buildApp(registry).listen(0, '127.0.0.1');
  const base = await new Promise<string>((resolve) =>
    http.on('listening', () => resolve(`http://127.0.0.1:${(http.address() as AddressInfo).port}`)),
  );
  const get = (path: string) => fetch(`${base}${path}`);
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const jobs = async (query = '') => (await (await get(`/jobs${query}`)).json()) as Array<Record<string, any>>;
  const waitForJobs = async (count: number, query = '') => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const found = await jobs(query);
      if (found.length >= count) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return jobs(query);
  };
  return {
    base,
    barPort: ports[0] as number,
    kitchenPort: ports[1] as number,
    get,
    post,
    jobs,
    waitForJobs,
    registry,
    close: () => {
      http.close();
      tcp.forEach((server) => server.close());
    },
  };
}

/** Reads a grayscale PNG written with filter 0 on every row. */
export function readPng(png: Buffer) {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const data: Buffer[] = [];
  for (let offset = 8; offset < png.length; ) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'IDAT') data.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const dark = (x: number, y: number) => (raw[y * (width + 1) + 1 + x] ?? 255) < 128;
  const darkIn = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (dark(x, y)) return true;
    return false;
  };
  return { width, height, dark, darkIn, darkCount: () => raw.reduce((sum, value, index) => sum + (index % (width + 1) !== 0 && value < 128 ? 1 : 0), 0) };
}
