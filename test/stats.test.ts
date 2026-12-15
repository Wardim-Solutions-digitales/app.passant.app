import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';

import { runCron } from '../src/worker/cron';
import worker from '../src/worker/index';
import { getOverview, getStats, pruneSessions, rollup } from '../src/worker/stats';
import { CHROME, IPHONE, OWNER, type Site, call, hit, metered, seedSite, sessionsOf, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;

async function siteRow(site: Site) {
  const row = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE id = ?')
    .bind(site.id)
    .first<{ id: number; domain: string; timezone: string; rolled_day: string }>();
  return row!;
}

const stats = async (site: Site, period: 'today' | '7d' | '30d', now: string) =>
  getStats(env.DB, await siteRow(site), period, at(now));

const A = { ip: '203.0.113.1', ua: CHROME, country: 'BE' };
const B = { ip: '203.0.113.2', ua: IPHONE, country: 'FR' };

/** Two days of traffic on a UTC site. */
async function traffic(site: Site) {
  // 10 March. A: two pages and a signup, arriving from Google.
  await hit(site, { ...A, at: '2026-03-10T10:00:00Z', path: '/', referrer: 'https://www.google.com/' });
  await hit(site, { ...A, at: '2026-03-10T10:05:00Z', path: '/pricing' });
  await hit(site, { ...A, at: '2026-03-10T10:06:00Z', path: '/pricing', name: 'signup' });
  // B: one page, direct, from a phone.
  await hit(site, { ...B, at: '2026-03-10T11:00:00Z', path: '/' });
  // A comes back in the afternoon for one page.
  await hit(site, { ...A, at: '2026-03-10T15:00:00Z', path: '/blog' });
  // 11 March. A again: two pages over ten minutes.
  await hit(site, { ...A, at: '2026-03-11T09:00:00Z', path: '/' });
  await hit(site, { ...A, at: '2026-03-11T09:10:00Z', path: '/pricing' });
}

describe('statistics', () => {
  it('totals one day', async () => {
    const site = await seedSite();
    await traffic(site);
    const result = await stats(site, 'today', '2026-03-10T23:00:00Z');

    expect(result).toMatchObject({ from: '2026-03-10', to: '2026-03-10', period: 'today' });
    expect(result.totals).toEqual({ visitors: 2, sessions: 3, pageviews: 4, bounces: 2, duration: 360 });
  });

  it('sums daily unique visitors over several days', async () => {
    const site = await seedSite();
    await traffic(site);
    const result = await stats(site, '7d', '2026-03-11T12:00:00Z');

    expect(result).toMatchObject({ from: '2026-03-05', to: '2026-03-11' });
    // A on two days counts twice: the daily salt makes the two hashes unlinkable.
    expect(result.totals).toEqual({ visitors: 3, sessions: 4, pageviews: 6, bounces: 2, duration: 960 });
  });

  it('breaks traffic down by page, source, place and device', async () => {
    const site = await seedSite();
    await traffic(site);
    const { breakdowns } = await stats(site, '7d', '2026-03-11T12:00:00Z');
    const pick = (rows: Array<{ val: string; visitors: number; pageviews: number }>) =>
      rows.map((r) => [r.val, r.visitors, r.pageviews]);

    expect(pick(breakdowns.page)).toEqual([['/', 3, 3], ['/pricing', 2, 2], ['/blog', 1, 1]]);
    expect(pick(breakdowns.entry)).toEqual([['/', 3, 5], ['/blog', 1, 1]]);
    expect(pick(breakdowns.exit)).toEqual([['/pricing', 2, 4], ['/', 1, 1], ['/blog', 1, 1]]);
    expect(pick(breakdowns.referrer)).toEqual([['', 3, 4], ['google.com', 1, 2]]);
    expect(pick(breakdowns.country)).toEqual([['BE', 2, 5], ['FR', 1, 1]]);
    expect(pick(breakdowns.device)).toEqual([['Desktop', 2, 5], ['Mobile', 1, 1]]);
    expect(pick(breakdowns.browser)).toEqual([['Chrome', 2, 5], ['Safari', 1, 1]]);
    expect(pick(breakdowns.os)).toEqual([['macOS', 2, 5], ['iOS', 1, 1]]);
    // For events, "pageviews" carries the number of times the event fired.
    expect(pick(breakdowns.event)).toEqual([['signup', 1, 1]]);
  });

  it('draws one point per hour for a single day', async () => {
    const site = await seedSite();
    await traffic(site);
    const { series } = await stats(site, 'today', '2026-03-10T23:00:00Z');

    expect(series).toHaveLength(24);
    expect(series[10]).toEqual({ t: '10', visitors: 1, pageviews: 2 });
    expect(series[11]).toEqual({ t: '11', visitors: 1, pageviews: 1 });
    expect(series[12]).toEqual({ t: '12', visitors: 0, pageviews: 0 });
  });

  it('draws one point per day for a longer period, including empty days', async () => {
    const site = await seedSite();
    await traffic(site);
    const { series } = await stats(site, '7d', '2026-03-11T12:00:00Z');

    expect(series.map((p) => p.t)).toEqual([
      '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11',
    ]);
    expect(series.slice(4)).toEqual([
      { t: '2026-03-09', visitors: 0, pageviews: 0 },
      { t: '2026-03-10', visitors: 2, pageviews: 4 },
      { t: '2026-03-11', visitors: 1, pageviews: 2 },
    ]);
  });

  it('counts visitors active in the last five minutes', async () => {
    const site = await seedSite();
    await traffic(site);
    expect((await stats(site, 'today', '2026-03-11T09:12:00Z')).live).toBe(1);
    expect((await stats(site, 'today', '2026-03-11T09:16:00Z')).live).toBe(0);
  });

  it("uses the site's time zone for today", async () => {
    const site = await seedSite('Pacific/Auckland');
    await hit(site, { ...A, at: '2026-03-10T12:30:00Z' }); // 01:30 on the 11th in Auckland
    const result = await stats(site, 'today', '2026-03-10T13:00:00Z');
    expect(result).toMatchObject({ from: '2026-03-11', totals: { visitors: 1 } });
    expect(result.series[1]).toMatchObject({ t: '01', pageviews: 1 });
  });
});

describe('daily rollup', () => {
  it('gives the same figures before and after a day is folded', async () => {
    const site = await seedSite();
    await traffic(site);
    const before = await stats(site, '30d', '2026-03-12T08:00:00Z');

    await rollup(env.DB, at('2026-03-12T08:00:00Z'));

    expect((await siteRow(site)).rolled_day).toBe('2026-03-11');
    const folded = await env.DB.prepare('SELECT COUNT(*) AS n FROM stats_daily WHERE site_id = ?').bind(site.id).first<{ n: number }>();
    expect(folded!.n).toBeGreaterThan(20);
    expect(await stats(site, '30d', '2026-03-12T08:00:00Z')).toEqual(before);
    // And still the same once the sessions it was computed from are gone.
    await env.DB.prepare('DELETE FROM sessions').run();
    expect(await stats(site, '30d', '2026-03-12T08:00:00Z')).toEqual({ ...before, live: 0 });
  });

  it('stores hourly and daily aggregates for a folded day', async () => {
    const site = await seedSite();
    await traffic(site);
    await rollup(env.DB, at('2026-03-12T08:00:00Z'));

    const row = (dim: string, day: string, val: string) =>
      env.DB.prepare('SELECT visitors, sessions, pageviews, bounces, duration FROM stats_daily WHERE site_id = ? AND dim = ? AND day = ? AND val = ?')
        .bind(site.id, dim, day, val)
        .first();
    expect(await row('total', '2026-03-10', '')).toEqual({ visitors: 2, sessions: 3, pageviews: 4, bounces: 2, duration: 360 });
    expect(await row('hour', '2026-03-10', '10')).toEqual({ visitors: 1, sessions: 1, pageviews: 2, bounces: 0, duration: 360 });
    expect(await row('page', '2026-03-10', '/')).toMatchObject({ visitors: 2, pageviews: 2 });
    expect(await row('total', '2026-03-11', '')).toMatchObject({ visitors: 1, pageviews: 2 });
  });

  it('deletes visits older than 13 months once folded, keeping the totals', async () => {
    const site = await seedSite();
    await traffic(site);
    // 13 months later, but not yet folded: nothing goes.
    await pruneSessions(env.DB, at('2027-04-12T08:00:00Z'));
    expect(await sessionsOf(site)).toHaveLength(4);
    await rollup(env.DB, at('2026-03-12T08:00:00Z'));
    const folded = await env.DB.prepare('SELECT COUNT(*) AS n FROM stats_daily WHERE site_id = ?').bind(site.id).first<{ n: number }>();
    // One day short of 13 months: 10 March goes, 11 March stays.
    await pruneSessions(env.DB, at('2027-04-11T08:00:00Z'));
    expect((await sessionsOf(site)).map((s) => s.day)).toEqual(['2026-03-11']);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM stats_daily WHERE site_id = ?').bind(site.id).first<{ n: number }>()).toEqual(folded);
  });

  it('never folds today', async () => {
    const site = await seedSite();
    await traffic(site);
    await rollup(env.DB, at('2026-03-11T23:59:00Z'));
    expect((await siteRow(site)).rolled_day).toBe('2026-03-10');
  });

  it('waits until every session of a day has ended', async () => {
    const site = await seedSite();
    await hit(site, { ...A, at: '2026-03-10T23:50:00Z', path: '/' });
    await rollup(env.DB, at('2026-03-11T00:07:00Z'));
    expect((await siteRow(site)).rolled_day).toBe('');

    // The visitor was still reading: this pageview belongs to the 10th.
    await hit(site, { ...A, at: '2026-03-11T00:10:00Z', path: '/late' });
    await rollup(env.DB, at('2026-03-11T01:07:00Z'));

    expect((await siteRow(site)).rolled_day).toBe('2026-03-10');
    const total = await env.DB.prepare("SELECT pageviews FROM stats_daily WHERE site_id = ? AND dim = 'total' AND day = '2026-03-10'").bind(site.id).first();
    expect(total).toEqual({ pageviews: 2 });
  });

  it('is idempotent and leaves sessions alone', async () => {
    const site = await seedSite();
    await traffic(site);
    await rollup(env.DB, at('2026-03-12T08:00:00Z'));
    const first = (await env.DB.prepare('SELECT * FROM stats_daily ORDER BY site_id, dim, day, val').all()).results;

    await env.DB.prepare("UPDATE sites SET rolled_day = ''").run();
    await rollup(env.DB, at('2026-03-12T09:00:00Z'));

    expect((await env.DB.prepare('SELECT * FROM stats_daily ORDER BY site_id, dim, day, val').all()).results).toEqual(first);
    expect(await sessionsOf(site)).toHaveLength(4);
  });

  it("closes a day at the site's local midnight", async () => {
    const site = await seedSite('Pacific/Auckland'); // UTC+13 in March
    await hit(site, { ...A, at: '2026-03-10T09:00:00Z' }); // 22:00 on the 10th, local
    await rollup(env.DB, at('2026-03-10T10:30:00Z')); // 23:30 local: still the 10th
    expect((await siteRow(site)).rolled_day).toBe('');
    await rollup(env.DB, at('2026-03-10T11:30:00Z')); // 00:30 on the 11th, local
    expect((await siteRow(site)).rolled_day).toBe('2026-03-10');
  });
});

describe('daily rollup of many sites', () => {
  it('folds a day of thirty sites within the query allowance of the free plan', async () => {
    const sites: Site[] = [];
    for (let i = 0; i < 30; i += 1) {
      const site = await seedSite();
      await hit(site, { ...A, at: '2026-03-10T10:00:00Z' });
      sites.push(site);
    }
    const { db, cost } = metered(env.DB);

    expect(await rollup(db, at('2026-03-11T08:00:00Z'))).toBe(30);

    // The Workers free plan allows 50 D1 queries per invocation.
    expect(cost.queries).toBeLessThanOrEqual(5);
    for (const site of sites) expect((await siteRow(site)).rolled_day).toBe('2026-03-10');
  });

  it('reads fifty sites on the page of all sites in one query', async () => {
    const user = await env.DB.prepare("INSERT INTO users (email, password, created_at) VALUES ('fifty@example.com', 'x', 0) RETURNING id").first<{ id: number }>();
    for (let i = 0; i < 50; i += 1) {
      const site = await seedSite();
      await env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) SELECT ?, org_id, 'owner' FROM sites WHERE id = ?").bind(user!.id, site.id).run();
      await hit(site, { ...A, at: '2026-03-10T10:00:00Z' });
    }
    const { db, cost } = metered(env.DB);

    const overview = await getOverview(db, user!.id, '7d', at('2026-03-10T12:00:00Z'));

    expect(overview.sites).toHaveLength(50);
    expect(overview.sites.every((summary) => summary.visitors === 1)).toBe(true);
    // The Workers free plan allows 50 D1 queries per invocation; a batch counts as one.
    expect(cost.queries).toBeLessThanOrEqual(2);
  });

  it('takes a long backlog over several runs, oldest days first', async () => {
    // Three sites with fifteen unfolded days each: more than one run takes.
    const sites = [await seedSite(), await seedSite(), await seedSite()];
    for (const site of sites) {
      for (let day = 1; day <= 15; day += 1) {
        await hit(site, { ...A, at: `2026-02-${String(day).padStart(2, '0')}T10:00:00Z` });
      }
    }
    const last = sites[2]!;
    const before = await stats(last, '30d', '2026-02-16T08:00:00Z');

    expect(await rollup(env.DB, at('2026-02-16T08:00:00Z'))).toBe(40);
    expect((await siteRow(last)).rolled_day).toBe('2026-02-10');
    expect(await stats(last, '30d', '2026-02-16T08:00:00Z')).toEqual(before);

    expect(await rollup(env.DB, at('2026-02-16T08:00:00Z'))).toBe(5);
    expect(await rollup(env.DB, at('2026-02-16T08:00:00Z'))).toBe(0);
    for (const site of sites) expect((await siteRow(site)).rolled_day).toBe('2026-02-15');
    expect(await stats(last, '30d', '2026-02-16T08:00:00Z')).toEqual(before);
  });
});

describe('cron', () => {
  it('deletes salts once they can no longer be needed', async () => {
    const site = await seedSite();
    await hit(site, { ...A, at: '2026-03-09T10:00:00Z' });
    await hit(site, { ...A, at: '2026-03-10T10:00:00Z' });
    await hit(site, { ...A, at: '2026-03-11T10:00:00Z' });

    await runCron(env, Date.parse('2026-03-11T10:07:00Z'));

    const salts = await env.DB.prepare("SELECT key FROM settings WHERE key LIKE 'salt:%' ORDER BY key").all();
    // Yesterday's salt is kept so sessions can continue across midnight.
    expect(salts.results).toEqual([{ key: 'salt:2026-03-10' }, { key: 'salt:2026-03-11' }]);
  });

  it('folds finished days and forgets old login failures', async () => {
    const site = await seedSite();
    await traffic(site);
    await env.DB.prepare("INSERT INTO login_failures (key, ts, nonce) VALUES ('e:x', ?, 1), ('e:x', ?, 2)")
      .bind(at('2026-03-12T07:00:00Z'), at('2026-03-12T08:00:00Z'))
      .run();

    await runCron(env, Date.parse('2026-03-12T08:07:00Z'));

    expect((await siteRow(site)).rolled_day).toBe('2026-03-11');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM login_failures').first<{ n: number }>())!.n).toBe(1);
  });

  it('runs from the scheduled trigger', async () => {
    const site = await seedSite();
    await traffic(site);

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ scheduledTime: Date.parse('2026-03-12T08:07:00Z'), cron: '7 * * * *' }), env, ctx);
    await waitOnExecutionContext(ctx);

    expect((await siteRow(site)).rolled_day).toBe('2026-03-11');
  });
});

describe('access control', () => {
  it('requires a signed-in user', async () => {
    await setup();
    expect((await call('/api/sites/1/stats?period=7d')).status).toBe(401);
  });

  it('serves the statistics of a site the user belongs to', async () => {
    const cookie = await setup('example.com', 'UTC');
    const response = await call('/api/sites/1/stats?period=7d', { cookie });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ site: { id: 1, domain: 'example.com' }, period: '7d', totals: { visitors: 0 } });
  });

  it('rejects an unknown period', async () => {
    const cookie = await setup();
    expect((await call('/api/sites/1/stats?period=forever', { cookie })).status).toBe(400);
  });

  it("hides another organisation's site", async () => {
    const cookie = await setup();
    const other = await seedSite(); // belongs to a different organisation
    await hit(other, { ...A, at: new Date().toISOString() });

    const response = await call(`/api/sites/${other.id}/stats?period=today`, { cookie });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain(other.domain);

    const me = (await (await call('/api/me', { cookie })).json()) as { sites: Array<{ id: number }> };
    expect(me.sites.map((s) => s.id)).toEqual([1]);
  });

  it("never mixes another site's sessions into the figures", async () => {
    const mine = await seedSite();
    const theirs = await seedSite();
    await hit(mine, { ...A, at: '2026-03-10T10:00:00Z' });
    await hit(theirs, { ...A, at: '2026-03-10T10:00:00Z' });
    await hit(theirs, { ...B, at: '2026-03-10T10:01:00Z' });
    await rollup(env.DB, at('2026-03-12T08:00:00Z'));

    const result = await stats(mine, '7d', '2026-03-12T08:00:00Z');
    expect(result.totals).toMatchObject({ visitors: 1, pageviews: 1 });
  });

  it('does not let a wrong password near the data', async () => {
    await setup();
    const login = await call('/api/login', { body: { email: OWNER.email, password: 'wrong password' } });
    expect(login.headers.get('set-cookie')).toBeNull();
  });
});
