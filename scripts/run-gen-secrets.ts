import { generateSecrets } from './gen-secrets.ts';

generateSecrets(process.cwd());
console.log('Secrets ready in secrets/ and env/*.env');
