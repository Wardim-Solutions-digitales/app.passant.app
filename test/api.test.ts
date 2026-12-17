import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { localParts, shiftDay } from '../src/worker/time';
import { CHROME, IPHONE, type Site, call, cookieOf, hit, setup } from './helpers';

interface Key {
  id: number;
  name: string;
  hint: string;
  createdAt: number;
  usedDay: string | null;
}

async function addSite(cookie: string, domain: string, timezone = 'UTC'): Promise<Site> {
  const response = await call('/api/sites', { cookie, body: { domain, timezone } });
  return ((await response.json()) as { site: Site }).site;
}

async function newKey(cookie: string, name = 'Hub'): Promise<string> {
  const response = await call('/api/keys', { cookie, body: { name } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { key: string }).key;
}

/** A call from another tool: no cookie, no Origin, a key in the Authorization header. */
const read = (path: string, key?: string) =>
  call(path, { headers: { origin: '', ...(key ? { authorization: `Bearer ${key}` } : {}) } });
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error];

describe('API keys', () => {
  it('are made by an owner, shown once, and listed by name and last characters only', async () => {
    const owner = await setup('first.example', 'UTC');
    const key = await newKey(owner, 'Wardim Hub');
    expect(key).toMatch(/^passant_[0-9a-f]{64}$/);

    const listed = (await (await call('/api/keys', { cookie: owner })).json()) as { keys: Key[] };
    expect(listed.keys).toEqual([{ id: expect.any(Number), name: 'Wardim Hub', hint: key.slice(-4), createdAt: expect.any(Number), usedDay: null }]);
    expect(JSON.stringify(listed)).not.toContain(key);
    // Only a hash is stored.
    const stored = await env.DB.prepare('SELECT * FROM api_keys').all();
    expect(JSON.stringify(stored.results)).not.toContain(key.slice(8));
  });

  it('need a name', async () => {
    const owner = await setup();
    expect(await errorOf(await call('/api/keys', { cookie: owner, body: { name: '  ' } }))).toEqual([400, 'name']);
    expect(await errorOf(await call('/api/keys', { cookie: owner, body: { name: 'x'.repeat(61) } }))).toEqual([400, 'name']);
  });

  it('are for owners only', async () => {
    const owner = await setup();
    const invited = await call('/api/invites', { cookie: owner, body: { email: 'guest@example.com', role: 'viewer', sites: [1] } });
    const { token } = (await invited.json()) as { token: string };
    const viewer = cookieOf(await call('/api/invites/accept', { body: { token, password: 'a password of the guest' } }));
    expect((await call('/api/keys', { cookie: viewer })).status).toBe(403);
    expect((await call('/api/keys', { cookie: viewer, body: { name: 'mine' } })).status).toBe(403);
    expect((await call('/api/keys')).status).toBe(401);
  });

  it('stop working the moment they are deleted', async () => {
    const owner = await setup();
    const key = await newKey(owner);
    expect((await read('/api/v1/sites', key)).status).toBe(200);
    const { keys } = (await (await call('/api/keys', { cookie: owner })).json()) as { keys: Key[] };
    expect((await call(`/api/keys/${keys[0]!.id}`, { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect(await errorOf(await read('/api/v1/sites', key))).toEqual([401, 'key']);
  });

  it('say on which day they were last used', async () => {
    const owner = await setup();
    const key = await newKey(owner);
    await read('/api/v1/sites', key);
    const { keys } = (await (await call('/api/keys', { cookie: owner })).json()) as { keys: Key[] };
    expect(keys[0]!.usedDay).toBe(new Date().toISOString().slice(0, 10));
  });
});

describe('the read API', () => {
  it('refuses a call without a valid key', async () => {
    const owner = await setup();
    expect(await errorOf(await read('/api/v1/sites'))).toEqual([401, 'key']);
    expect(await errorOf(await read('/api/v1/sites', `passant_${'0'.repeat(64)}`))).toEqual([401, 'key']);
    // A session cookie is not a key.
    expect((await call('/api/v1/sites', { cookie: owner })).status).toBe(401);
  });

  it('lists the sites of the key’s organisation, with the first day each has figures for', async () => {
    const owner = await setup('first.example', 'UTC');
    const second = await addSite(owner, 'second.example', 'Europe/Brussels');
    await hit(second, { at: '2026-03-10T10:00:00Z' });
    const key = await newKey(owner);

    const { sites } = (await (await read('/api/v1/sites', key)).json()) as { sites: unknown[] };
    expect(sites).toEqual([
      { domain: 'first.example', name: null, timezone: 'UTC', firstDay: null },
      { domain: 'second.example', name: null, timezone: 'Europe/Brussels', firstDay: '2026-03-10' },
    ]);
  });

  it('gives a site’s closed days, with zeros only from its first day', async () => {
    const owner = await setup('first.example', 'UTC');
    const site: Site = { id: 1, domain: 'first.example', timezone: 'UTC' };
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/' });
    await hit(site, { at: '2026-03-10T10:01:00Z', path: '/tarifs' });
    await hit(site, { at: '2026-03-10T10:02:00Z', name: 'devis' });
    await hit(site, { at: '2026-03-12T09:00:00Z', ua: IPHONE, ip: '203.0.113.9' });
    // An imported day: sums only.
    await env.DB.prepare(
      "INSERT INTO stats_daily (site_id, dim, day, val, visitors, sessions, pageviews, bounces, duration) VALUES (1, 'total', '2026-03-08', '', 4, 5, 9, 2, 300), (1, 'event', '2026-03-08', 'appel', 2, 2, 3, 0, 0)",
    ).run();
    // As the import does: stored days are read up to rolled_day.
    await env.DB.prepare("UPDATE sites SET rolled_day = '2026-03-08' WHERE id = 1").run();
    const key = await newKey(owner);

    const response = await read('/api/v1/sites/first.example/days?from=2026-03-06&to=2026-03-12', key);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { site: unknown; firstDay: string; days: Array<Record<string, unknown>> };
    expect(body.site).toEqual({ domain: 'first.example', timezone: 'UTC' });
    expect(body.firstDay).toBe('2026-03-08');
    expect(body.days).toEqual([
      { day: '2026-03-08', visitors: 4, sessions: 5, pageviews: 9, bounces: 2, duration: 300, events: 3, byEvent: { appel: { count: 3, visitors: 2 } } },
      { day: '2026-03-09', visitors: 0, sessions: 0, pageviews: 0, bounces: 0, duration: 0, events: 0, byEvent: {} },
      { day: '2026-03-10', visitors: 1, sessions: 1, pageviews: 2, bounces: 0, duration: 120, events: 1, byEvent: { devis: { count: 1, visitors: 1 } } },
      { day: '2026-03-11', visitors: 0, sessions: 0, pageviews: 0, bounces: 0, duration: 0, events: 0, byEvent: {} },
      { day: '2026-03-12', visitors: 1, sessions: 1, pageviews: 1, bounces: 1, duration: 0, events: 0, byEvent: {} },
    ]);
  });

  it('gives the closed days of every site in one call', async () => {
    const owner = await setup('first.example', 'UTC');
    const second = await addSite(owner, 'second.example', 'Europe/Brussels');
    await hit({ id: 1, domain: 'first.example', timezone: 'UTC' }, { at: '2026-03-10T10:00:00Z' });
    await hit(second, { at: '2026-03-11T10:00:00Z', name: 'appel' });
    await hit(second, { at: '2026-03-11T10:01:00Z', name: 'appel' });
    const key = await newKey(owner);

    const response = await read('/api/v1/days?from=2026-03-10&to=2026-03-11', key);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { from: string; to: string; sites: Array<{ domain: string; timezone: string; firstDay: string; days: Array<Record<string, unknown>> }> };
    expect([body.from, body.to]).toEqual(['2026-03-10', '2026-03-11']);
    expect(body.sites.map((s) => [s.domain, s.timezone, s.firstDay, s.days.map((d) => [d.day, d.visitors, d.events, d.byEvent])])).toEqual([
      ['first.example', 'UTC', '2026-03-10', [['2026-03-10', 1, 0, {}], ['2026-03-11', 0, 0, {}]]],
      ['second.example', 'Europe/Brussels', '2026-03-11', [['2026-03-11', 1, 2, { appel: { count: 2, visitors: 1 } }]]],
    ]);
    expect(await errorOf(await read('/api/v1/days?from=2026-03-11&to=2026-03-10', key))).toEqual([400, 'range']);
    expect(await errorOf(await read('/api/v1/days?from=2026-03-10&to=2026-03-11'))).toEqual([401, 'key']);
  });

  it('never gives the day in progress', async () => {
    const owner = await setup('first.example', 'UTC');
    const today = localParts('UTC', Math.floor(Date.now() / 1000)).day;
    await hit({ id: 1, domain: 'first.example', timezone: 'UTC' }, { at: new Date().toISOString() });
    const key = await newKey(owner);
    const body = (await (await read(`/api/v1/sites/first.example/days?from=${shiftDay(today, -2)}&to=${today}`, key)).json()) as {
      days: Array<{ day: string }>;
    };
    expect(body.days).toEqual([]);
  });

  it('gives a site’s tables over any range of days', async () => {
    const owner = await setup('first.example', 'UTC');
    const site: Site = { id: 1, domain: 'first.example', timezone: 'UTC' };
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/', referrer: 'https://www.google.com/search?q=x', country: 'FR' });
    await hit(site, { at: '2026-03-10T10:01:00Z', path: '/tarifs' });
    await hit(site, { at: '2026-03-11T10:00:00Z', path: '/', ip: '203.0.113.9', ua: IPHONE });
    const key = await newKey(owner);

    const response = await read('/api/v1/sites/first.example/breakdowns?from=2026-03-10&to=2026-03-11', key);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      from: string;
      to: string;
      totals: Record<string, number>;
      events: number;
      breakdowns: Record<string, Array<{ val: string; visitors: number; pageviews: number }>>;
    };
    expect([body.from, body.to]).toEqual(['2026-03-10', '2026-03-11']);
    expect(body.totals).toMatchObject({ visitors: 2, sessions: 2, pageviews: 3 });
    expect(body.breakdowns.page!.map((row) => [row.val, row.pageviews])).toEqual([
      ['/', 2],
      ['/tarifs', 1],
    ]);
    expect(body.breakdowns.referrer!.map((row) => row.val).sort()).toEqual(['', 'google.com']);
    expect(body.breakdowns.device!.map((row) => row.val).sort()).toEqual(['Desktop', 'Mobile']);
    expect(Object.keys(body.breakdowns)).toContain('event');
  });

  it('only opens the sites of the key’s organisation', async () => {
    const owner = await setup('first.example', 'UTC');
    const key = await newKey(owner);
    // Another organisation's site, on the same instance.
    const org = await env.DB.prepare("INSERT INTO orgs (name, created_at) VALUES ('other', 0) RETURNING id").first<number>('id');
    await env.DB.prepare("INSERT INTO sites (org_id, domain, timezone, created_at) VALUES (?, 'other.example', 'UTC', 0)").bind(org).run();
    expect(await errorOf(await read('/api/v1/sites/other.example/days?from=2026-03-01&to=2026-03-02', key))).toEqual([404, 'not_found']);
    expect(await errorOf(await read('/api/v1/sites/unknown.example/breakdowns?from=2026-03-01&to=2026-03-02', key))).toEqual([404, 'not_found']);
  });

  it('checks the range it is asked for', async () => {
    const owner = await setup('first.example', 'UTC');
    const key = await newKey(owner);
    for (const query of ['', '?from=2026-03-02&to=2026-03-01', '?from=2026-3-1&to=2026-03-02', '?from=2024-01-01&to=2026-03-01']) {
      expect(await errorOf(await read(`/api/v1/sites/first.example/days${query}`, key))).toEqual([400, 'range']);
      expect(await errorOf(await read(`/api/v1/sites/first.example/breakdowns${query}`, key))).toEqual([400, 'range']);
    }
  });

  it('accepts the www. form of a domain', async () => {
    const owner = await setup('first.example', 'UTC');
    const key = await newKey(owner);
    expect((await read('/api/v1/sites/www.first.example/days?from=2026-03-01&to=2026-03-02', key)).status).toBe(200);
  });
});
