import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { type EdgemetryRow, importSql } from '../src/import/edgemetry';
import { getStats } from '../src/worker/stats';
import { type Site, hit, seedSite } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const OPTIONS = { timezone: 'Europe/Brussels', today: '2026-03-20', now: at('2026-03-20T09:00:00Z') };

const row = (day: string, dim: string, val: string, pageviews: number, visitors: number, rest: Partial<EdgemetryRow> = {}): EdgemetryRow => ({
  site_id: 7, day, dim, val, pageviews, visitors, sessions: 0, bounces: 0, duration: 0, ...rest,
});

/** Two days as Edgemetry keeps them, for its site number 7. */
const history = (): EdgemetryRow[] => [
  row('2026-03-08', '_total', '', 10, 4, { sessions: 5, bounces: 2, duration: 300 }),
  row('2026-03-08', 'path', '/', 6, 4),
  row('2026-03-08', 'path', '/contact', 4, 2),
  row('2026-03-08', 'entry', '/', 5, 5, { sessions: 5 }),
  row('2026-03-08', 'referrer', 'google.com', 3, 1),
  row('2026-03-08', 'country', 'BE', 10, 4),
  row('2026-03-08', 'country', '', 1, 1),
  row('2026-03-08', 'screen', '< 768px', 10, 4),
  row('2026-03-08', 'event', 'devis', 2, 1),
  row('2026-03-09', '_total', '', 3, 2, { sessions: 2, bounces: 1, duration: 40 }),
  row('2026-03-09', 'path', '/', 3, 2),
];

async function apply(domain: string, rows: EdgemetryRow[], options = OPTIONS) {
  const result = importSql([{ id: 7, domain }], rows, options);
  await env.DB.batch(result.statements.map((sql) => env.DB.prepare(sql)));
  return result;
}

async function siteOf(domain: string) {
  const site = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE domain = ?')
    .bind(domain)
    .first<{ id: number; domain: string; timezone: string; rolled_day: string }>();
  return site!;
}

const stored = async (site: { id: number }, dim: string) =>
  (
    await env.DB.prepare('SELECT day, val, visitors, sessions, pageviews, bounces, duration FROM stats_daily WHERE site_id = ? AND dim = ? ORDER BY day, val')
      .bind(site.id, dim)
      .all()
  ).results;

describe('importing the history of an Edgemetry instance', () => {
  it('shows the imported days in the statistics of the site', async () => {
    const site = await seedSite('Europe/Brussels');
    await apply(site.domain, history());

    const stats = await getStats(env.DB, await siteOf(site.domain), '30d', at('2026-03-20T09:00:00Z'));
    expect(stats.totals).toMatchObject({ visitors: 6, sessions: 7, pageviews: 13, bounces: 3, duration: 340 });
    expect(stats.events).toBe(2);
    expect(stats.breakdowns.page.map((r) => [r.val, r.visitors, r.pageviews])).toEqual([['/', 6, 9], ['/contact', 2, 4]]);
    expect(stats.breakdowns.country.map((r) => r.val)).toEqual(['BE']);
    expect(stats.breakdowns.event.map((r) => [r.val, r.pageviews])).toEqual([['devis', 2]]);
  });

  it('adds the direct visits that Edgemetry does not keep as a row', async () => {
    const site = await seedSite('Europe/Brussels');
    await apply(site.domain, history());

    // 8 March: 4 visitors and 10 pageviews, 1 and 3 of them from Google.
    expect(await stored(await siteOf(site.domain), 'referrer')).toEqual([
      { day: '2026-03-08', val: '', visitors: 3, sessions: 0, pageviews: 7, bounces: 0, duration: 0 },
      { day: '2026-03-08', val: 'google.com', visitors: 1, sessions: 0, pageviews: 3, bounces: 0, duration: 0 },
      { day: '2026-03-09', val: '', visitors: 2, sessions: 0, pageviews: 3, bounces: 0, duration: 0 },
    ]);
  });

  it('reports what it leaves out', async () => {
    const result = importSql([{ id: 7, domain: 'example.com' }], history(), OPTIONS);
    expect(result.report).toMatchObject({ sites: 1, days: 2, from: '2026-03-08', to: '2026-03-09', skipped: { screen: 1, 'empty value': 1 } });
    expect(result.report.rows).toBe(11);
  });

  it('creates the site when Passant does not follow it yet', async () => {
    await seedSite(); // an organisation must exist: the instance is set up
    await apply('nouveau-site.example', history());

    const site = await siteOf('nouveau-site.example');
    expect(site).toMatchObject({ timezone: 'Europe/Brussels', rolled_day: '2026-03-09' });
    expect(await stored(site, 'total')).toHaveLength(2);
  });

  it("never touches a day that Passant counted itself", async () => {
    const site: Site = await seedSite('Europe/Brussels');
    // Passant has been counting since 9 March.
    await hit(site, { at: '2026-03-09T10:00:00Z', path: '/passant' });
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/passant' });
    await apply(site.domain, history());

    const current = await siteOf(site.domain);
    expect(current.rolled_day).toBe('2026-03-08');
    expect((await stored(current, 'total')).map((r) => r.day)).toEqual(['2026-03-08']);
    const stats = await getStats(env.DB, current, '30d', at('2026-03-20T09:00:00Z'));
    // 10 pageviews imported for the 8th, then Passant's own two.
    expect(stats.totals.pageviews).toBe(12);
    expect(stats.breakdowns.page.find((r) => r.val === '/passant')?.pageviews).toBe(2);
  });

  it('leaves out the day that is not over', async () => {
    const site = await seedSite('Europe/Brussels');
    await apply(site.domain, [...history(), row('2026-03-20', '_total', '', 99, 9, { sessions: 9 })]);
    expect((await stored(await siteOf(site.domain), 'total')).map((r) => r.day)).toEqual(['2026-03-08', '2026-03-09']);
  });

  it('gives the same result when it is run twice', async () => {
    const site = await seedSite('Europe/Brussels');
    await apply(site.domain, history());
    const first = (await env.DB.prepare('SELECT * FROM stats_daily ORDER BY site_id, dim, day, val').all()).results;
    await apply(site.domain, history());
    expect((await env.DB.prepare('SELECT * FROM stats_daily ORDER BY site_id, dim, day, val').all()).results).toEqual(first);
  });

  it('stores hostile page names as plain text', async () => {
    const site = await seedSite('Europe/Brussels');
    const hostile = ["/x'); DROP TABLE sites; --", '/ligne\ncoupée; DELETE FROM orgs', '/été?q=1'];
    await apply(site.domain, [
      row('2026-03-08', '_total', '', 3, 1, { sessions: 1 }),
      ...hostile.map((path) => row('2026-03-08', 'path', path, 1, 1)),
    ]);
    expect((await stored(await siteOf(site.domain), 'page')).map((r) => r.val).sort()).toEqual([...hostile].sort());
  });

  it('refuses figures and names it cannot trust', () => {
    const bad = (change: Partial<EdgemetryRow>) => () => importSql([{ id: 7, domain: 'example.com' }], [{ ...row('2026-03-08', '_total', '', 1, 1), ...change }], OPTIONS);
    expect(bad({ pageviews: -1 })).toThrow();
    expect(bad({ visitors: '1; DROP TABLE sites' as unknown as number })).toThrow();
    expect(bad({ day: "2026-03-08' OR 1" })).toThrow();
    expect(() => importSql([{ id: 7, domain: "bad'domain.com" }], history(), OPTIONS)).toThrow();
    expect(() => importSql([{ id: 7, domain: 'example.com' }], history(), { ...OPTIONS, timezone: "Mars/Olympus'" })).toThrow();
  });
});
