import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Filters, Row, Stats } from '../src/shared/types';
import { getStats, rollup } from '../src/worker/stats';
import { CHROME, IPHONE, type Site, call, hit, metered, seedSite, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const NOW = '2026-03-10T20:00:00Z';
const GOOGLE = 'https://www.google.com/';

async function siteRow(site: Site) {
  const row = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE id = ?')
    .bind(site.id)
    .first<{ id: number; domain: string; timezone: string; rolled_day: string }>();
  return row!;
}

const stats = async (site: Site, filters: Filters, period: 'today' | '7d' | '30d' = 'today', now = NOW) =>
  getStats(env.DB, await siteRow(site), period, at(now), filters);
const pick = (rows: Row[]) => rows.map((row) => [row.val, row.visitors, row.pageviews]);

/**
 * Three visits on 10 March:
 * - a desktop visitor from Google reads two pages and asks for a quote;
 * - a phone visitor from Google reads the home page;
 * - a desktop visitor types the address and reads the contact page.
 */
async function threeVisits(): Promise<Site> {
  const site = await seedSite();
  const desk = { ip: '203.0.113.1', ua: CHROME };
  await hit(site, { ...desk, at: '2026-03-10T10:00:00Z', path: '/', referrer: GOOGLE });
  await hit(site, { ...desk, at: '2026-03-10T10:01:00Z', path: '/contact' });
  await hit(site, { ...desk, at: '2026-03-10T10:02:00Z', path: '/contact', name: 'quote' });
  await hit(site, { ip: '203.0.113.2', ua: IPHONE, at: '2026-03-10T11:00:00Z', path: '/', referrer: GOOGLE });
  await hit(site, { ip: '203.0.113.3', ua: CHROME, at: '2026-03-10T12:00:00Z', path: '/contact', country: 'FR' });
  return site;
}

describe('filtering the figures of a site', () => {
  it('keeps only the visits from one source', async () => {
    const answer = await stats(await threeVisits(), { referrer: 'google.com' });

    expect(answer.totals).toMatchObject({ visitors: 2, sessions: 2, pageviews: 3, bounces: 1 });
    expect(answer.events).toBe(1);
    expect(pick(answer.breakdowns.page)).toEqual([['/', 2, 2], ['/contact', 1, 1]]);
    expect(pick(answer.breakdowns.referrer)).toEqual([['google.com', 2, 3]]);
    expect(pick(answer.breakdowns.device)).toEqual([['Desktop', 1, 2], ['Mobile', 1, 1]]);
    expect(answer.series.filter((point) => point.visitors > 0).map((point) => point.t)).toEqual(['10', '11']);
    expect(answer.filters).toEqual({ referrer: 'google.com' });
    // Every day of this site has its visits: nothing is out of the filter's reach.
    expect(answer.filteredFrom).toBeNull();
  });

  it('keeps the visits that came without a source', async () => {
    const answer = await stats(await threeVisits(), { referrer: '' });
    expect(answer.totals).toMatchObject({ visitors: 1, pageviews: 1 });
    expect(pick(answer.breakdowns.country)).toEqual([['FR', 1, 1]]);
  });

  it('says where the visits that asked for a quote came from', async () => {
    const answer = await stats(await threeVisits(), { event: 'quote' });
    expect(answer.totals).toMatchObject({ visitors: 1, sessions: 1, pageviews: 2 });
    expect(pick(answer.breakdowns.referrer)).toEqual([['google.com', 1, 2]]);
    expect(pick(answer.breakdowns.event)).toEqual([['quote', 1, 1]]);
  });

  it('keeps the visits that read a page, with everything else they read', async () => {
    const answer = await stats(await threeVisits(), { page: '/contact' });
    expect(answer.totals).toMatchObject({ visitors: 2, pageviews: 3 });
    expect(pick(answer.breakdowns.page)).toEqual([['/contact', 2, 2], ['/', 1, 1]]);
  });

  it('keeps the visits that started or ended on a page', async () => {
    const site = await threeVisits();
    expect((await stats(site, { entry: '/contact' })).totals.visitors).toBe(1);
    expect((await stats(site, { exit: '/contact' })).totals.visitors).toBe(2);
  });

  it('combines several filters', async () => {
    const site = await threeVisits();
    const answer = await stats(site, { referrer: 'google.com', device: 'Mobile' });
    expect(answer.totals).toMatchObject({ visitors: 1, pageviews: 1 });
    expect((await stats(site, { referrer: 'google.com', country: 'FR' })).totals.visitors).toBe(0);
  });

  it('takes a value for what it is, whatever it contains', async () => {
    const answer = await stats(await threeVisits(), { page: "/x' OR 1=1 --" });
    expect(answer.totals).toMatchObject({ visitors: 0, sessions: 0, pageviews: 0 });
    expect(answer.breakdowns.page).toEqual([]);
  });

  it('gives the same answer once the day has been folded', async () => {
    const site = await threeVisits();
    const later = '2026-03-11T20:00:00Z';
    const before = await stats(site, { referrer: 'google.com' }, '7d', later);
    expect(await rollup(env.DB, at(later))).toBe(1);
    expect(await stats(site, { referrer: 'google.com' }, '7d', later)).toEqual(before);
    expect(before.totals.visitors).toBe(2);
  });

  it('compares with the period before under the same filter', async () => {
    const site = await threeVisits();
    const phone = { ip: '203.0.113.9', ua: IPHONE, referrer: GOOGLE };
    await hit(site, { ...phone, at: '2026-02-20T10:00:00Z' }); // before both periods
    await hit(site, { ...phone, at: '2026-03-01T10:00:00Z' });
    await hit(site, { ip: '203.0.113.8', ua: CHROME, at: '2026-03-01T11:00:00Z' }); // direct: filtered out

    const answer = await stats(site, { referrer: 'google.com' }, '7d');
    expect(answer.totals.visitors).toBe(2);
    expect(answer.previous).toMatchObject({ from: '2026-02-25', to: '2026-03-03', visitors: 1, pageviews: 1, events: 0 });
  });
});

describe('days a filter cannot see', () => {
  /** A day brought in from elsewhere: totals only, no visit behind them. */
  const importDay = (site: Site, day: string) =>
    env.DB.batch([
      env.DB.prepare("INSERT INTO stats_daily VALUES (?1, 'total', ?2, '', 40, 40, 90, 10, 600)").bind(site.id, day),
      env.DB.prepare("INSERT INTO stats_daily VALUES (?1, 'referrer', ?2, 'google.com', 30, 30, 70, 5, 400)").bind(site.id, day),
      env.DB.prepare("UPDATE sites SET rolled_day = ?2 WHERE id = ?1").bind(site.id, day),
    ]);

  it('leaves imported days out and says from which day it counts', async () => {
    const site = await threeVisits();
    await importDay(site, '2026-03-08');

    const all = await stats(site, {}, '7d');
    expect(all.totals.visitors).toBe(43);
    expect(all.filters).toEqual({});
    expect(all.filteredFrom).toBeNull();

    const google = await stats(site, { referrer: 'google.com' }, '7d');
    expect(google.totals.visitors).toBe(2);
    expect(google.filteredFrom).toBe('2026-03-10');
  });

  it('has nothing to compare with when the period before was imported', async () => {
    const site = await threeVisits();
    await importDay(site, '2026-02-20');
    await importDay(site, '2026-03-01');
    expect((await stats(site, {}, '7d')).previous).toMatchObject({ visitors: 40 });
    expect((await stats(site, { referrer: 'google.com' }, '7d')).previous).toBeNull();
  });

  it('says so when no visit was ever counted here', async () => {
    const site = await seedSite();
    await importDay(site, '2026-03-08');
    const answer = await stats(site, { referrer: 'google.com' }, '7d');
    expect(answer.totals.visitors).toBe(0);
    expect(answer.filteredFrom).toBe('');
  });
});

describe('filters through the API', () => {
  it('reads them from the address', async () => {
    const cookie = await setup('example.com', 'UTC');
    const site = { id: 1, domain: 'example.com', timezone: 'UTC' };
    const now = new Date().toISOString();
    await hit(site, { ip: '203.0.113.1', at: now, referrer: GOOGLE });
    await hit(site, { ip: '203.0.113.2', at: now });

    const read = async (query: string) => (await (await call(`/api/sites/1/stats?period=today${query}`, { cookie })).json()) as Stats;
    expect((await read('')).totals.visitors).toBe(2);
    expect((await read('&referrer=google.com')).totals.visitors).toBe(1);
    expect((await read('&referrer=')).totals.visitors).toBe(1);
    expect((await read('&referrer=google.com&country=BE')).filters).toEqual({ referrer: 'google.com', country: 'BE' });
    // Anything that is not a dimension is not a filter.
    expect((await read('&colour=blue')).filters).toEqual({});
  });

  it('refuses a value too long to be one', async () => {
    const cookie = await setup('example.com', 'UTC');
    const response = await call(`/api/sites/1/stats?period=today&page=/${'x'.repeat(1001)}`, { cookie });
    expect([response.status, await response.json()]).toEqual([400, { error: 'filter' }]);
  });
});

describe('what a filtered read costs', () => {
  it('reads each visit of the period a bounded number of times', async () => {
    const site = await seedSite();
    for (let i = 0; i < 40; i += 1) {
      await hit(site, { ip: `203.0.113.${i}`, at: '2026-03-10T10:00:00Z', referrer: i % 2 ? GOOGLE : '' });
    }
    const { db, cost } = metered(env.DB);
    const answer = await getStats(db, await siteRow(site), '30d', at(NOW), { referrer: 'google.com' });

    expect(answer.totals.visitors).toBe(20);
    expect(cost.queries).toBe(1);
    // One pass over the period's visits per table of the page, and no more.
    expect(cost.read).toBeLessThanOrEqual(40 * 40);
  });
});
