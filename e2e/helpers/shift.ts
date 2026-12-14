import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { resetShifts } from './payments-db.ts';

const call = (page: Page, method: string, key: string) =>
  page.evaluate(
    async ([verb, id]) => {
      const csrf = () => document.cookie.match(/__Host-bp_csrf=([^;]+)/)?.[1] ?? '';
      if (csrf() === '') await fetch('/api/v1/staff/auth/csrf');
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'Idempotency-Key': id };
      const url = verb === 'GET' ? '/api/v1/shifts/current' : '/api/v1/shifts';
      const body = verb === 'GET' ? null : JSON.stringify({ float_cents: 10000 });
      const response = await fetch(url, { method: verb, headers, body });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    [method, key] as const,
  );

/**
 * Leaves today's shift open with a float of 100 €, because payments are refused without one.
 * A shift closed earlier in the run is cleared first, since only one shift opens per business day.
 */
export async function ensureOpenShift(page: Page): Promise<void> {
  const current = await call(page, 'GET', randomUUID());
  if (current.body['shift']?.status === 'open') return;
  await resetShifts();
  const opened = await call(page, 'POST', randomUUID());
  if (opened.status !== 201) throw new Error(`could not open the shift: ${opened.status}`);
}
