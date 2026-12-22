import type { Browser, BrowserContext } from '@playwright/test';

/**
 * The browser is shared by the whole run, so a context a test opens with browser.newContext() stays open after it.
 * Its panel or console page keeps refetching on every event and slows the tests that follow. Every spec calls
 * test.afterEach(closeContexts) itself: a hook inside this file would only run for the first spec that imports it.
 */
export async function closeContexts({ browser, context }: { browser: Browser; context: BrowserContext }): Promise<void> {
  for (const open of browser.contexts()) {
    if (open !== context) await open.close();
  }
}
