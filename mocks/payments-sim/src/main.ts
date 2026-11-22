import { createLogger } from '@barpraza/service-kit';
import { buildApp } from './adapters/http/app.js';

const logger = createLogger('info');
const port = Number(process.env.PORT ?? 4010);
const app = buildApp({
  publicUrl: process.env.PUBLIC_URL ?? 'https://pay.bp.localhost',
  webhookSecret: process.env.PAYMENTS_SIM_WEBHOOK_SECRET ?? 'dev-payments-sim-secret',
  webhookUrl: process.env.WEBHOOK_URL || undefined,
});

app.listen(port, () => logger.info({ port }, 'payments-sim listening'));
