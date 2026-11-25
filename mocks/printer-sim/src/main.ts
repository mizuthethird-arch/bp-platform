import { createLogger } from '@barpraza/service-kit';
import { buildApp } from './adapters/http/app.js';
import { listenPrinter } from './adapters/tcp/listener.js';
import { createRegistry, parsePrinters } from './domain/printers.js';

const logger = createLogger('info');
const printers = parsePrinters(process.env.PRINTERS ?? 'bar:9100,kitchen:9101');
const registry = createRegistry(printers.map((printer) => printer.name));
const httpPort = Number(process.env.PORT ?? 4020);

for (const { name, port } of printers) {
  await listenPrinter(registry, name, port);
  logger.info({ name, port }, 'printer listening');
}
buildApp(registry).listen(httpPort, () => logger.info({ port: httpPort }, 'printer-sim listening'));
