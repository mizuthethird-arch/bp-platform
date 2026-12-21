import { test } from '@playwright/test';

/**
 * The browser is shared by the whole run, so a context a test opens with browser.newContext() stays open after it.
 * Its panel or console page keeps refetching on every event and slows the tests that follow. Importing this file
 * closes every context but the one of the test page after each test.
 */
test.afterEach(async ({ browser, context }) => {
  for (const open of browser.contexts()) {
    if (open !== context) await open.close();
  }
});
