import { createServer, type Server } from 'node:net';
import type { Registry } from '../../domain/printers.js';

const PAPER_END_STATUS = Buffer.from([0x72]);

/**
 * Starts the TCP listener of one printer. Each connection is one print job: the bytes it sends until it closes
 * are read as ESC/POS and kept as a ticket. An offline printer drops the connection. A printer with no paper
 * answers the paper end status byte and keeps nothing.
 */
export function listenPrinter(registry: Registry, name: string, port: number): Promise<Server> {
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    const state = registry.state(name);
    if (state === 'offline') {
      socket.destroy();
      return;
    }
    if (state === 'paper_out') {
      socket.on('data', () => undefined);
      socket.write(PAPER_END_STATUS);
      return;
    }
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('close', () => {
      const data = Buffer.concat(chunks);
      if (data.length > 0) registry.addJob(name, data);
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
