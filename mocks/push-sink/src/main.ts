import { readFileSync } from 'node:fs';
import { createLogger } from '@barpraza/service-kit';
import { buildApp } from './adapters/http/app.js';

const logger = createLogger('info');
const port = Number(process.env.PORT ?? 4030);
const keyFile = process.env.VAPID_PUBLIC_KEY_FILE ?? '/run/secrets/vapid_public_key';
const app = buildApp({
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? readFileSync(keyFile, 'utf8').trim(),
  publicUrl: process.env.PUBLIC_URL ?? `http://push-sink:${port}`,
});

app.listen(port, () => logger.info({ port }, 'push-sink listening'));
