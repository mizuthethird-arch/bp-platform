type Get = (path: string) => Promise<{ body: Record<string, any> }>;

const madridDate = (daysAhead: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(Date.now() + daysAhead * 86_400_000);

/** The last free pickup slot of the first day, from today on the Madrid clock, that still has one. The bar closes some days, and late at night today has none left. */
export async function lastFreePickup(get: Get): Promise<string | undefined> {
  for (let ahead = 0; ahead <= 8; ahead += 1) {
    const slots = (await get(`/pickup-slots?date=${madridDate(ahead)}`)).body['slots'] as { starts_at: string; remaining: number }[];
    const free = slots.filter((slot) => slot.remaining > 0).at(-1);
    if (free) return free.starts_at;
  }
  return undefined;
}
