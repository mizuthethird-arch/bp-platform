import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const DOCS = readFileSync('docs/legal/cookies.md', 'utf8');
const DOCUMENTED = [...DOCS.matchAll(/^\| `([^`]+)` \|/gm)].map(([, name]) => name as string);

/** The names of everything the site keeps in the browser: cookies, local and session storage, databases and caches. */
export async function storedNames(page: Page): Promise<string[]> {
  const cookies = (await page.context().cookies()).map((cookie) => cookie.name);
  const stored = await page.evaluate(async () => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
    ...(await indexedDB.databases()).map((database) => database.name ?? ''),
    ...(await caches.keys()),
  ]);
  return [...new Set([...cookies, ...stored])].sort();
}

const matches = (name: string) => (listed: string) => (listed.endsWith('*') ? name.startsWith(listed.slice(0, -1)) : name === listed);

/** The names that docs/legal/cookies.md does not list. */
export function undocumented(names: string[]): string[] {
  return names.filter((name) => !DOCUMENTED.some(matches(name)));
}
