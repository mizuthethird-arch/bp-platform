import { readFileSync } from 'node:fs';
import { firstDish, simulateOrder, simulateWhatsapp } from './simulate.ts';

const gateway = 'http://gateway:3000';
const [kind = '', first = '', second = ''] = process.argv.slice(2);
if (kind === 'whatsapp') {
  const secret = readFileSync('secrets/whatsapp_app_secret.txt', 'utf8').trim();
  console.log(`whatsapp from ${first} -> ${await simulateWhatsapp(gateway, secret, first, second)}`);
} else {
  const { id, status } = await simulateOrder(gateway, kind, first, second, await firstDish(gateway));
  console.log(`${kind} order ${id} -> ${status}`);
}
