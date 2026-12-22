import type { Page } from '@playwright/test';

/** Opens the console and waits until its live stream is connected, so the next event is not lost. */
export async function openConsole(page: Page): Promise<void> {
  const stream = page.waitForEvent('websocket', (socket) => socket.url().includes('/console/stream'));
  await page.goto('/console');
  await stream;
  await page.waitForLoadState('networkidle');
}
