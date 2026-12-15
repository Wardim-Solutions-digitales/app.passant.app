import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { getOverview, getStats, resolvePeriod } from '../src/worker/stats';
import { type Site, call, hit, seedSite, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const NOW = at('2026-03-15T12:00:00Z');

async function siteRow(site: Site) {
  const row = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE id = ?')
    .bind(site.id)
    .first<{ id: number; domain: string; timezone: string; rolled_day: string }>();
  return row!;
}

describe('the days a period covers', () => {
  it('counts back from today for periods in days', () => {
    expect(resolvePeriod('today', 'UTC', NOW)).toEqual({ from: '2026-03-15', to: '2026-03-15', previous: null });
    expect(resolvePeriod('30d', 'UTC', NOW)).toEqual({
      from: '2026-02-14',
      to: '2026-03-15',
      previous: { from: '2026-01-15', to: '2026-02-13' },
    });
    expect(resolvePeriod('90d', 'UTC', NOW)).toEqual({
      from: '2025-12-16',
      to: '2026-03-15',
      previous: { from: '2025-09-17', to: '2025-12-15' },
    });
  });

  it('takes twelve calendar months, this one included, against the same days a year before', () => {
    expect(resolvePeriod('12m', 'UTC', NOW)).toEqual({
      from: '2025-04-01',
      to: '2026-03-15',
      previous: { from: '2024-04-01', to: '2025-03-15' },
    });
    // 29 February has no twin a year before.
    expect(resolvePeriod('12m', 'UTC', at('2028-02-29T12:00:00Z')).previous).toEqual({ from: '2026-03-01', to: '2027-02-28' });
  });

  it('takes the whole of last month, against the month before it', () => {
    expect(resolvePeriod('last_month', 'UTC', NOW)).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
      previous: { from: '2026-01-01', to: '2026-01-31' },
    });
    expect(resolvePeriod('last_month', 'UTC', at('2026-01-05T12:00:00Z'))).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
  });

  it("follows the site's own calendar", () => {
    // 1 March in Auckland while it is still 28 February in UTC.
    expect(resolvePeriod('last_month', 'Pacific/Auckland', at('2026-02-28T12:00:00Z'))).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('long periods', () => {
  it('draws ninety days one by one', async () => {
    const site = await seedSite();
    await hit(site, { at: '2025-12-16T10:00:00Z' });
    await hit(site, { at: '2026-03-15T10:00:00Z' });
    await hit(site, { at: '2025-12-15T10:00:00Z' }); // the day before the period

    const stats = await getStats(env.DB, await siteRow(site), '90d', NOW);
    expect(stats.step).toBe('day');
    expect(stats.series).toHaveLength(90);
    expect(stats.series[0]).toEqual({ t: '2025-12-16', visitors: 1, pageviews: 1 });
    expect(stats.series.at(-1)).toEqual({ t: '2026-03-15', visitors: 1, pageviews: 1 });
    expect(stats.totals.pageviews).toBe(2);
  });

  it('draws twelve months as twelve bars', async () => {
    const site = await seedSite();
    await hit(site, { at: '2025-04-02T10:00:00Z' });
    await hit(site, { at: '2025-04-20T10:00:00Z' });
    await hit(site, { at: '2026-03-10T10:00:00Z' });
    await hit(site, { at: '2025-03-31T10:00:00Z' }); // the day before the period

    const stats = await getStats(env.DB, await siteRow(site), '12m', NOW);
    expect(stats.step).toBe('month');
    expect(stats.series.map((p) => p.t)).toEqual([
      '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03',
    ]);
    // A visitor is counted once per day: two days of April make two.
    expect(stats.series[0]).toEqual({ t: '2025-04', visitors: 2, pageviews: 2 });
    expect(stats.series.at(-1)).toEqual({ t: '2026-03', visitors: 1, pageviews: 1 });
    expect(stats.totals.pageviews).toBe(3);
  });

  it('keeps a single day hour by hour', async () => {
    const site = await seedSite();
    const stats = await getStats(env.DB, await siteRow(site), 'today', NOW);
    expect(stats.step).toBe('hour');
    expect(stats.series).toHaveLength(24);
  });

  it('gives each site twelve points on the page of all sites', async () => {
    const cookie = await setup('example.com', 'UTC');
    const response = await call('/api/overview?period=12m', { cookie });
    expect(response.status).toBe(200);
    const overview = (await response.json()) as { sites: Array<{ series: number[] }> };
    expect(overview.sites[0]!.series).toHaveLength(12);
  });

  it('sums the days of a month on the page of all sites', async () => {
    const site = await seedSite();
    const user = await env.DB.prepare("INSERT INTO users (email, password, created_at) VALUES ('a@example.com', 'x', 0) RETURNING id").first<{ id: number }>();
    await env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) SELECT ?, org_id, 'owner' FROM sites WHERE id = ?").bind(user!.id, site.id).run();
    await hit(site, { at: '2026-02-02T10:00:00Z' });
    await hit(site, { at: '2026-02-20T10:00:00Z' });

    const overview = await getOverview(env.DB, user!.id, '12m', NOW);
    expect(overview.sites[0]!.series).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0]);
    expect(overview.sites[0]!.visitors).toBe(2);
  });
});

describe('comparing with the period before', () => {
  it('gives the figures of the period before when the history covers it', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-01-10T10:00:00Z' }); // before both periods: the history starts here
    await hit(site, { at: '2026-02-10T10:00:00Z', path: '/' });
    await hit(site, { at: '2026-02-10T10:01:00Z', path: '/contact' });
    await hit(site, { at: '2026-02-10T10:02:00Z', name: 'devis' });
    await hit(site, { at: '2026-03-10T10:00:00Z' });

    const stats = await getStats(env.DB, await siteRow(site), '30d', NOW);
    expect(stats.totals).toMatchObject({ visitors: 1, sessions: 1, pageviews: 1 });
    expect(stats.previous).toEqual({ from: '2026-01-15', to: '2026-02-13', visitors: 1, sessions: 1, pageviews: 2, events: 1, goals: 0 });
  });

  it('gives nothing to compare with when the history starts later', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-02-10T10:00:00Z' }); // inside the period before, which is not whole
    await hit(site, { at: '2026-03-10T10:00:00Z' });

    expect((await getStats(env.DB, await siteRow(site), '30d', NOW)).previous).toBeNull();
  });

  it('gives nothing to compare a day in progress with', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-01-10T10:00:00Z' });
    expect((await getStats(env.DB, await siteRow(site), 'today', NOW)).previous).toBeNull();
  });

  it('counts an empty period before as zero, not as missing', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-01-10T10:00:00Z' });
    await hit(site, { at: '2026-03-10T10:00:00Z' });

    expect((await getStats(env.DB, await siteRow(site), '30d', NOW)).previous).toMatchObject({ visitors: 0, sessions: 0, pageviews: 0, events: 0 });
  });
});

describe('the periods the API accepts', () => {
  it('serves the long periods and refuses unknown ones', async () => {
    const cookie = await setup('example.com', 'UTC');
    for (const period of ['90d', '12m', 'last_month']) {
      expect((await call(`/api/sites/1/stats?period=${period}`, { cookie })).status).toBe(200);
    }
    expect((await call('/api/sites/1/stats?period=5y', { cookie })).status).toBe(400);
  });
});
