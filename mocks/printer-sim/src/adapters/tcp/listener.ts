import { createServer, type Server } from 'node:net';
import type { Registry } from '../../domain/printers.js';

/**
 * Starts the TCP listener of one printer. Each connection is one print job: the bytes it sends until it closes
 * are read as ESC/POS and kept as a ticket.
 */
export function listenPrinter(registry: Registry, name: string, port: number): Promise<Server> {
  const server = createServer((socket) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      const data = Buffer.concat(chunks);
      if (data.length > 0) registry.addJob(name, data);
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
