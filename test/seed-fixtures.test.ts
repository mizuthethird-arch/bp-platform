import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

const fixtures = z.object({
  venue: z.object({
    id: uuid,
    name: z.literal('Bar Praza'),
    timezone: z.literal('Europe/Madrid'),
    currency: z.literal('EUR'),
    languages: z.tuple([z.literal('es'), z.literal('gl')]),
  }),
  roles: z.array(z.object({ id: uuid, key: z.enum(['owner', 'floor', 'kitchen']) })).length(3),
  users: z.array(z.object({ id: uuid, email: z.email(), displayName: z.string().min(1), role: z.enum(['owner', 'floor', 'kitchen']) })).length(3),
});

const data = fixtures.parse(JSON.parse(readFileSync('seed/fixtures.json', 'utf8')));

describe('seed/fixtures.json', () => {
  it('has the Bar Praza venue, three roles and three users', () => {
    expect(data.roles.map((role) => role.key)).toEqual(['owner', 'floor', 'kitchen']);
    expect(data.users.map((user) => user.email)).toEqual(['owner@barpraza.test', 'sala@barpraza.test', 'cocina@barpraza.test']);
  });

  it('has one user per role', () => {
    expect(data.users.map((user) => user.role).sort()).toEqual(['floor', 'kitchen', 'owner']);
  });

  it('has unique ids', () => {
    const ids = [data.venue.id, ...data.roles.map((r) => r.id), ...data.users.map((u) => u.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every email on the .test domain', () => {
    for (const user of data.users) expect(user.email.endsWith('@barpraza.test')).toBe(true);
  });
});
