import { sendHook } from './hook.ts';

const [provider = '', event = ''] = process.argv.slice(2);
const { status } = await sendHook({
  provider,
  event,
  url: process.env.HOOK_URL ?? '',
  secret: process.env.HOOK_SECRET ?? 'dev-hook-secret',
});
console.log(`${provider}/${event} -> ${status}`);
process.exitCode = status < 400 ? 0 : 1;
