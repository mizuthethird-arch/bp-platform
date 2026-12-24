import type { Page } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { storedNames, undocumented } from '../e2e/helpers/browser-storage.ts';

afterEach(() => vi.unstubAllGlobals());

it('reads cookies, both storages, databases and caches, each name once', async () => {
  vi.stubGlobal('localStorage', { 'praza-theme': 'day', shared: '1' });
  vi.stubGlobal('sessionStorage', { 'bp-cart': '{}', shared: '2' });
  vi.stubGlobal('indexedDB', { databases: () => Promise.resolve([{ name: 'bp-console' }, {}]) });
  vi.stubGlobal('caches', { keys: () => Promise.resolve(['workbox']) });
  const context = { cookies: () => Promise.resolve([{ name: '__Host-bp_csrf' }]) };
  const page = { context: () => context, evaluate: (run: () => unknown) => run() } as unknown as Page;
  expect(await storedNames(page)).toEqual(['', '__Host-bp_csrf', 'bp-cart', 'bp-console', 'praza-theme', 'shared', 'workbox']);
});

describe('the list of cookies and storage', () => {
  it('knows the names of the tables, also the ones with a changing end', () => {
    expect(undocumented(['__Host-bp_csrf', 'bp-cart', 'praza-theme', 'bp_push_customer', 'bp_rated_7'])).toEqual([]);
  });

  it('names what is not there, and does not accept a longer version of a fixed name', () => {
    expect(undocumented(['_ga', 'bp-cart', 'bp-cart-old'])).toEqual(['_ga', 'bp-cart-old']);
  });
});
