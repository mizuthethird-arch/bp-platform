import { describe, expect, it } from 'vitest';
import { undocumented } from '../e2e/helpers/browser-storage.ts';

describe('the list of cookies and storage', () => {
  it('knows the names of the tables, also the ones with a changing end', () => {
    expect(undocumented(['__Host-bp_csrf', 'bp-cart', 'praza-theme', 'bp_push_customer', 'bp_rated_7'])).toEqual([]);
  });

  it('names what is not there, and does not accept a longer version of a fixed name', () => {
    expect(undocumented(['_ga', 'bp-cart', 'bp-cart-old'])).toEqual(['_ga', 'bp-cart-old']);
  });
});
