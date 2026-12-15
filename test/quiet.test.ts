import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { type SiteRow, getOverview, getStats, rollup } from '../src/worker/stats';
import { type Site, hit, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const FIRST: Site = { id: 1, domain: 'example.com', timezone: 'UTC' };
const day = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;

/** A visit on each of these days of March, then the hourly job, then what is said on a given day. */
async function quietOn(visited: number[], today: number): Promise<string | null> {
  await setup('example.com', 'UTC');
  for (const n of visited) await hit(FIRST, { at: `${day(n)}T10:00:00Z` });
  const now = at(`${day(today)}T12:00:00Z`);
  await rollup(env.DB, now);
  const { sites } = await getOverview(env.DB, 1, 'last_month', now);
  const row = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE id = 1').first<SiteRow>();
  // The site's own page says the same thing.
  expect((await getStats(env.DB, row!, 'today', now)).quietSince).toBe(sites[0]!.quietSince);
  return sites[0]!.quietSince;
}
const daily = Array.from({ length: 14 }, (_, i) => i + 1);

describe('a site that stopped receiving visits', () => {
  it('is noticed after two whole days when it had visits every day', async () => {
    expect(await quietOn(daily, 17)).toBe('2026-03-14');
  });

  it('is not judged on one empty day, nor on the day in progress', async () => {
    expect(await quietOn(daily, 16)).toBeNull();
  });

  it('is given the weekend when nobody comes at weekends', async () => {
    // 2 March 2026 is a Monday.
    const weekdays = [2, 3, 4, 5, 6, 9, 10, 11, 12, 13];
    expect(await quietOn(weekdays, 16)).toBeNull();
  });

  it('is eventually noticed all the same', async () => {
    expect(await quietOn([2, 3, 4, 5, 6, 9, 10, 11, 12, 13], 19)).toBe('2026-03-13');
  });

  it('is left alone when its visits were rare', async () => {
    expect(await quietOn([1, 12], 28)).toBeNull();
  });

  it('is not a site that never had a visit', async () => {
    expect(await quietOn([], 28)).toBeNull();
  });

  it('is no longer quiet once a visit comes in', async () => {
    expect(await quietOn([...daily, 20], 20)).toBeNull();
  });

  it('is judged on imported days too: the new script may never have been pasted', async () => {
    await setup('example.com', 'UTC');
    await env.DB.batch(
      daily.map((n) =>
        env.DB.prepare("INSERT INTO stats_daily VALUES (1, 'total', ?, '', 5, 5, 9, 1, 60)").bind(day(n)),
      ),
    );
    const { sites } = await getOverview(env.DB, 1, '7d', at('2026-03-18T12:00:00Z'));
    expect(sites[0]!.quietSince).toBe('2026-03-14');
  });
});
