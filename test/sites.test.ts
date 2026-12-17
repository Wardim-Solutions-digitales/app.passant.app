import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Overview, SiteInfo } from '../src/shared/types';
import { hashPassword } from '../src/worker/auth';
import { getOverview, getStats, rollup } from '../src/worker/stats';
import { CHROME, IPHONE, type Site, call, cookieOf, hit, seedSite, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const A = { ip: '203.0.113.1', ua: CHROME };
const B = { ip: '203.0.113.2', ua: IPHONE };

/** Add a site to the owner's organisation through the API. */
async function addSite(cookie: string, domain: string, timezone = 'UTC'): Promise<Site> {
  const response = await call('/api/sites', { cookie, body: { domain, timezone } });
  if (response.status !== 200) throw new Error(`add site failed: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { site: Site }).site;
}

describe('adding a site', () => {
  it('lets the owner follow a second site', async () => {
    const cookie = await setup('first.example', 'UTC');
    const response = await call('/api/sites', { cookie, body: { domain: 'https://www.Second.example/', timezone: 'Europe/Brussels' } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ site: { id: 2, domain: 'second.example', timezone: 'Europe/Brussels', name: null } });
    const me = (await (await call('/api/me', { cookie })).json()) as { sites: SiteInfo[] };
    expect(me.sites.map((site) => site.domain)).toEqual(['first.example', 'second.example']);
  });

  it('counts visits to the new site straight away', async () => {
    const cookie = await setup('first.example', 'UTC');
    const site = await addSite(cookie, 'fresh.example');
    expect((await hit(site, { ...A, at: '2026-03-10T10:00:00Z' })).status).toBe(204);
  });

  it('requires a signed-in user', async () => {
    await setup();
    expect((await call('/api/sites', { body: { domain: 'second.example', timezone: 'UTC' } })).status).toBe(401);
  });

  it('refuses an invalid domain or time zone', async () => {
    const cookie = await setup();
    const bad = async (body: unknown) => {
      const response = await call('/api/sites', { cookie, body });
      return [response.status, ((await response.json()) as { error: string }).error];
    };
    expect(await bad({ domain: 'not a domain', timezone: 'UTC' })).toEqual([400, 'domain']);
    expect(await bad({ domain: 'second.example', timezone: 'Mars/Olympus' })).toEqual([400, 'timezone']);
    expect(await bad({})).toEqual([400, 'domain']);
  });

  it('refuses a domain that is already followed, here or by someone else', async () => {
    const cookie = await setup('first.example', 'UTC');
    const theirs = await seedSite();
    for (const domain of ['first.example', theirs.domain]) {
      const response = await call('/api/sites', { cookie, body: { domain, timezone: 'UTC' } });
      expect([response.status, await response.json()]).toEqual([409, { error: 'domain_taken' }]);
    }
  });

  it('is reserved to owners', async () => {
    await setup();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, password, created_at) VALUES (2, ?, ?, 0)').bind(
        'viewer@example.com',
        await hashPassword('viewer battery staple', 1000),
      ),
      env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (2, 1, 'viewer')"),
    ]);
    const login = await call('/api/login', { body: { email: 'viewer@example.com', password: 'viewer battery staple' } });
    const response = await call('/api/sites', { cookie: cookieOf(login), body: { domain: 'second.example', timezone: 'UTC' } });

    expect([response.status, await response.json()]).toEqual([403, { error: 'forbidden' }]);
  });
});

describe('naming a site', () => {
  const put = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}`, { cookie, method: 'PUT', body });
  const names = async (cookie: string) => ((await (await call('/api/me', { cookie })).json()) as { sites: SiteInfo[] }).sites.map(({ domain, name }) => [domain, name]);

  it('is optional, given when the site is added or later, and shown wherever the site is', async () => {
    const cookie = await setup('first.example', 'UTC');
    const added = await call('/api/sites', { cookie, body: { domain: 'second.example', timezone: 'UTC', name: '  Bakery,  redesign 2026 ' } });
    expect(await added.json()).toEqual({ site: { id: 2, domain: 'second.example', timezone: 'UTC', name: 'Bakery, redesign 2026' } });
    expect(await names(cookie)).toEqual([['first.example', null], ['second.example', 'Bakery, redesign 2026']]);

    expect((await put(cookie, 1, { timezone: 'UTC', name: 'Our own site' })).status).toBe(200);
    // A change of time zone alone keeps the name.
    expect((await put(cookie, 1, { timezone: 'Europe/Brussels' })).status).toBe(200);
    const { sites } = await getOverview(env.DB, 1, 'today', at('2026-03-11T12:00:00Z'));
    expect(sites.map(({ site }) => site.name)).toEqual(['Our own site', 'Bakery, redesign 2026']);

    expect((await put(cookie, 2, { timezone: 'UTC', name: ' ' })).status).toBe(200);
    expect(await names(cookie)).toEqual([['first.example', 'Our own site'], ['second.example', null]]);
  });

  it('is short text, and only the owner gives it', async () => {
    const cookie = await setup('first.example', 'UTC');
    for (const name of ['x'.repeat(81), 12]) {
      const response = await put(cookie, 1, { timezone: 'UTC', name });
      expect([response.status, await response.json()]).toEqual([400, { error: 'site_name' }]);
    }
    expect((await call('/api/sites', { cookie, body: { domain: 'second.example', timezone: 'UTC', name: 'x'.repeat(81) } })).status).toBe(400);
    expect((await put(cookie, 1, { timezone: 'UTC', name: 'x'.repeat(80) })).status).toBe(200);
    expect((await put('', 1, { timezone: 'UTC', name: 'Theirs' })).status).toBe(401);
  });
});

describe('overview of every site', () => {
  /** Two sites of one account, with traffic on 10 and 11 March. */
  async function account() {
    const cookie = await setup('alpha.example', 'UTC');
    const alpha: Site = { id: 1, domain: 'alpha.example', timezone: 'UTC' };
    const beta = await addSite(cookie, 'beta.example');
    // Alpha: A reads two pages and asks for a quote on the 10th, B passes by on the 11th.
    await hit(alpha, { ...A, at: '2026-03-10T10:00:00Z', path: '/' });
    await hit(alpha, { ...A, at: '2026-03-10T10:02:00Z', path: '/pricing' });
    await hit(alpha, { ...A, at: '2026-03-10T10:03:00Z', path: '/pricing', name: 'quote' });
    await hit(alpha, { ...B, at: '2026-03-11T09:00:00Z', path: '/' });
    // Beta: one visitor on the 11th, who calls twice.
    await hit(beta, { ...A, at: '2026-03-11T11:58:00Z', path: '/' });
    await hit(beta, { ...A, at: '2026-03-11T11:59:00Z', path: '/', name: 'call' });
    await hit(beta, { ...A, at: '2026-03-11T11:59:30Z', path: '/', name: 'call' });
    return { cookie, alpha, beta };
  }

  it('gives the figures of each site, in name order', async () => {
    await account();
    const result = await getOverview(env.DB, 1, '7d', at('2026-03-11T12:00:00Z'));

    expect(result.period).toBe('7d');
    expect(result.sites).toEqual([
      {
        site: { id: 1, domain: 'alpha.example', timezone: 'UTC', name: null },
        range: { from: '2026-03-05', to: '2026-03-11' },
        live: 0,
        visitors: 2,
        sessions: 2,
        pageviews: 3,
        events: 1,
        goals: null,
        quietSince: null,
        series: [0, 0, 0, 0, 0, 1, 1],
        previous: null,
      },
      {
        site: { id: 2, domain: 'beta.example', timezone: 'UTC', name: null },
        range: { from: '2026-03-05', to: '2026-03-11' },
        live: 1,
        visitors: 1,
        sessions: 1,
        pageviews: 1,
        events: 2,
        goals: null,
        quietSince: null,
        series: [0, 0, 0, 0, 0, 0, 1],
        previous: null,
      },
    ]);
  });

  it('draws one point per hour for today', async () => {
    await account();
    const { sites } = await getOverview(env.DB, 1, 'today', at('2026-03-11T12:00:00Z'));

    expect(sites.map((s) => [s.visitors, s.events])).toEqual([[1, 0], [1, 2]]);
    expect(sites[0]!.series).toHaveLength(24);
    expect(sites[0]!.series[9]).toBe(1);
    expect(sites[1]!.series[11]).toBe(1);
  });

  it('gives the same figures before and after the days are folded', async () => {
    await account();
    const before = await getOverview(env.DB, 1, '7d', at('2026-03-13T12:00:00Z'));
    expect(await rollup(env.DB, at('2026-03-13T12:00:00Z'))).toBeGreaterThan(0);

    expect(await getOverview(env.DB, 1, '7d', at('2026-03-13T12:00:00Z'))).toEqual(before);
    expect(before.sites.map((s) => s.events)).toEqual([1, 2]);
  });

  it("uses each site's own time zone for today", async () => {
    const cookie = await setup('alpha.example', 'UTC');
    const tokyo = await addSite(cookie, 'tokyo.example', 'Asia/Tokyo');
    // 23:30 UTC on the 10th is already the 11th in Tokyo.
    await hit(tokyo, { ...A, at: '2026-03-10T23:30:00Z' });
    await hit({ id: 1, domain: 'alpha.example', timezone: 'UTC' }, { ...A, at: '2026-03-10T23:30:00Z' });

    const { sites } = await getOverview(env.DB, 1, 'today', at('2026-03-11T01:00:00Z'));
    expect(sites.map((s) => [s.site.domain, s.visitors])).toEqual([['alpha.example', 0], ['tokyo.example', 1]]);
  });

  it("leaves out other organisations' sites", async () => {
    const { cookie } = await account();
    const theirs = await seedSite();
    await hit(theirs, { ...A, at: new Date().toISOString() });

    const response = await call('/api/overview?period=30d', { cookie });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Overview;
    expect(body.sites.map((s) => s.site.domain)).toEqual(['alpha.example', 'beta.example']);
  });

  it('requires a signed-in user and a known period', async () => {
    const cookie = await setup();
    expect((await call('/api/overview?period=7d')).status).toBe(401);
    expect((await call('/api/overview?period=forever', { cookie })).status).toBe(400);
  });
});

describe('events of one site', () => {
  it('totals every custom event and lists more than ten names', async () => {
    const site = await seedSite();
    for (let i = 0; i < 12; i++) {
      await hit(site, { ...A, at: `2026-03-10T10:${String(i).padStart(2, '0')}:00Z`, name: `goal${i}` });
    }
    await hit(site, { ...A, at: '2026-03-10T10:30:00Z', name: 'goal0' });

    const row = await env.DB.prepare('SELECT id, domain, timezone, rolled_day FROM sites WHERE id = ?').bind(site.id).first();
    const result = await getStats(env.DB, row as never, 'today', at('2026-03-10T23:00:00Z'));
    expect(result.breakdowns.event).toHaveLength(12);
    expect(result.events).toBe(13);
  });
});
