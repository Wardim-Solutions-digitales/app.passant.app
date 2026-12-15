import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Goal, Overview, Stats } from '../src/shared/types';
import { GOALS, type SiteRow, getOverview, getStats, rollup } from '../src/worker/stats';
import { CHROME, IPHONE, type Site, call, cookieOf, hit, metered, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const A = { ip: '203.0.113.1', ua: CHROME, country: 'BE' };
const B = { ip: '203.0.113.2', ua: IPHONE, country: 'FR' };

/** The owner's first site. */
const FIRST: Site = { id: 1, domain: 'example.com', timezone: 'UTC' };

const add = (cookie: string, goal: unknown, site = 1) => call(`/api/sites/${site}/goals`, { cookie, body: goal });
const list = async (cookie: string, site = 1) => (await (await call(`/api/sites/${site}/goals`, { cookie })).json()) as { goals: Goal[]; events: string[] };
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error];

const QUOTE = { name: 'Quote requests', kind: 'event', target: 'devis' };
const THANKS = { name: 'Form sent', kind: 'page', target: '/merci' };

async function viewerOf(owner: string, site: number): Promise<string> {
  const invited = await call('/api/invites', { cookie: owner, body: { email: 'guest@example.com', role: 'viewer', sites: [site] } });
  const { token } = (await invited.json()) as { token: string };
  return cookieOf(await call('/api/invites/accept', { body: { token, password: 'a password of the guest' } }));
}

async function stats(now: string, period: 'today' | '7d' | '30d' = '7d', filters = {}): Promise<Stats> {
  const row = await env.DB.prepare(`SELECT s.id, s.domain, s.timezone, s.rolled_day, ${GOALS} FROM sites s WHERE s.id = 1`).first<SiteRow>();
  return getStats(env.DB, row!, period, at(now), filters);
}

describe('choosing the goals of a site', () => {
  it('adds a goal on an event or a page, lists it and removes it', async () => {
    const owner = await setup('example.com', 'UTC');
    expect((await add(owner, QUOTE)).status).toBe(200);
    expect((await add(owner, THANKS)).status).toBe(200);
    const { goals } = await list(owner);
    expect(goals).toEqual([{ id: 1, ...QUOTE }, { id: 2, ...THANKS }]);

    expect((await call('/api/sites/1/goals/1', { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect((await list(owner)).goals.map((goal) => goal.id)).toEqual([2]);
  });

  it('changes a goal', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await add(owner, THANKS);
    const change = (body: unknown, id = 1) => call(`/api/sites/1/goals/${id}`, { cookie: owner, method: 'PUT', body });
    expect((await change({ ...QUOTE, name: 'Quotes' })).status).toBe(200);
    expect((await list(owner)).goals[0]).toEqual({ id: 1, ...QUOTE, name: 'Quotes' });
    expect(await errorOf(await change({ ...THANKS, name: 'Twice' }))).toEqual([409, 'goal_taken']);
    expect((await change(QUOTE, 99)).status).toBe(404);
  });

  it('stores the target the way visits are stored', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, { name: ' Full address ', kind: 'page', target: ' https://www.example.com/merci/?ref=1#top ' });
    await add(owner, { name: 'Accent', kind: 'page', target: 'envoyé' });
    await add(owner, { name: 'Call', kind: 'event', target: ' appel_clic ' });
    expect((await list(owner)).goals.map((goal) => [goal.name, goal.target])).toEqual([
      ['Full address', '/merci'],
      ['Accent', '/envoy%C3%A9'],
      ['Call', 'appel_clic'],
    ]);
  });

  it('refuses what cannot be a goal', async () => {
    const owner = await setup('example.com', 'UTC');
    expect(await errorOf(await add(owner, { ...QUOTE, name: ' ' }))).toEqual([400, 'goal_name']);
    expect(await errorOf(await add(owner, { ...QUOTE, name: 'x'.repeat(61) }))).toEqual([400, 'goal_name']);
    expect(await errorOf(await add(owner, { ...QUOTE, target: '' }))).toEqual([400, 'goal_target']);
    expect(await errorOf(await add(owner, { ...QUOTE, target: 'x'.repeat(65) }))).toEqual([400, 'goal_target']);
    // The tracker's own name for a page read: no event ever carries it.
    expect(await errorOf(await add(owner, { ...QUOTE, target: 'pageview' }))).toEqual([400, 'goal_target']);
    expect(await errorOf(await add(owner, { ...THANKS, target: 'https://other.example/merci' }))).toEqual([400, 'goal_target']);
    expect(await errorOf(await add(owner, { ...QUOTE, kind: 'country' }))).toEqual([400, 'goal_target']);
    await add(owner, QUOTE);
    expect(await errorOf(await add(owner, QUOTE))).toEqual([409, 'goal_taken']);
  });

  it('keeps twenty goals at most', async () => {
    const owner = await setup('example.com', 'UTC');
    for (let i = 0; i < 20; i += 1) expect((await add(owner, { ...QUOTE, target: `event-${i}` })).status).toBe(200);
    expect(await errorOf(await add(owner, QUOTE))).toEqual([400, 'too_many_goals']);
  });

  it('is for owners, on their own sites', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    const viewer = await viewerOf(owner, 1);
    expect((await call('/api/sites/1/goals')).status).toBe(401);
    expect((await call('/api/sites/1/goals', { cookie: viewer })).status).toBe(403);
    expect((await add(viewer, THANKS)).status).toBe(403);

    // A site of another organisation, and a goal reached through the wrong site.
    await env.DB.batch([
      env.DB.prepare("INSERT INTO orgs (id, name, created_at) VALUES (2, 'other', 0)"),
      env.DB.prepare("INSERT INTO sites (id, org_id, domain, timezone, created_at) VALUES (9, 2, 'theirs.example', 'UTC', 0)"),
      env.DB.prepare("INSERT INTO goals (id, site_id, name, kind, target) VALUES (50, 9, 'Theirs', 'event', 'devis')"),
    ]);
    expect((await add(owner, THANKS, 9)).status).toBe(404);
    expect((await call('/api/sites/9/goals', { cookie: owner })).status).toBe(404);
    expect((await call('/api/sites/1/goals/50', { cookie: owner, method: 'PUT', body: THANKS })).status).toBe(404);
    await call('/api/sites/1/goals/50', { cookie: owner, method: 'DELETE' });
    expect(await env.DB.prepare('SELECT name FROM goals WHERE id = 50').first('name')).toBe('Theirs');
  });

  it('suggests the events the site has already sent, folded days included', async () => {
    const owner = await setup('example.com', 'UTC');
    await hit(FIRST, { ...A, at: '2026-03-10T10:00:00Z', name: 'devis' });
    await rollup(env.DB, at('2026-03-11T08:00:00Z'));
    await hit(FIRST, { ...A, at: '2026-03-11T10:00:00Z', name: 'devis' });
    await hit(FIRST, { ...B, at: '2026-03-11T10:00:00Z', name: 'appel' });
    expect((await list(owner)).events).toEqual(['devis', 'appel']);
  });

  it('goes with the site', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    expect((await call('/api/sites/1', { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM goals').first('n')).toBe(0);
  });
});

describe('the figures of a goal', () => {
  /** 9 March: A asks for a quote. 10 March: A clicks twice and reads the thank-you page twice, B asks once. */
  async function traffic() {
    await hit(FIRST, { ...A, at: '2026-03-09T10:00:00Z', path: '/' });
    await hit(FIRST, { ...A, at: '2026-03-09T10:01:00Z', path: '/', name: 'devis' });
    await hit(FIRST, { ...A, at: '2026-03-10T10:00:00Z', path: '/' });
    await hit(FIRST, { ...A, at: '2026-03-10T10:01:00Z', path: '/', name: 'devis' });
    await hit(FIRST, { ...A, at: '2026-03-10T10:02:00Z', path: '/', name: 'devis' });
    await hit(FIRST, { ...A, at: '2026-03-10T10:03:00Z', path: '/merci' });
    await hit(FIRST, { ...A, at: '2026-03-10T10:04:00Z', path: '/merci' });
    await hit(FIRST, { ...B, at: '2026-03-10T11:00:00Z', path: '/', name: 'devis' });
    await hit(FIRST, { ...B, at: '2026-03-10T11:01:00Z', path: '/', name: 'search' });
  }
  const figures = (result: Stats) => result.goals.map((goal) => [goal.name, goal.visitors, goal.count]);

  it('counts visitors once a day, and the times beside them, most reached first', async () => {
    const owner = await setup('example.com', 'UTC');
    await traffic();
    await add(owner, THANKS);
    await add(owner, QUOTE);
    expect(figures(await stats('2026-03-10T12:00:00Z'))).toEqual([['Quote requests', 3, 4], ['Form sent', 1, 2]]);
    expect(figures(await stats('2026-03-10T12:00:00Z', 'today'))).toEqual([['Quote requests', 2, 3], ['Form sent', 1, 2]]);
  });

  it('shows a goal nobody reached as zero, and no goal as an empty list', async () => {
    const owner = await setup('example.com', 'UTC');
    expect((await stats('2026-03-10T12:00:00Z')).goals).toEqual([]);
    await add(owner, QUOTE);
    expect(figures(await stats('2026-03-10T12:00:00Z'))).toEqual([['Quote requests', 0, 0]]);
  });

  it('gives the same figures once the days are folded and the visits gone', async () => {
    const owner = await setup('example.com', 'UTC');
    await traffic();
    await add(owner, THANKS);
    await add(owner, QUOTE);
    const before = (await stats('2026-03-11T12:00:00Z')).goals;
    await rollup(env.DB, at('2026-03-11T12:00:00Z'));
    await env.DB.prepare('DELETE FROM sessions').run();
    expect((await stats('2026-03-11T12:00:00Z')).goals).toEqual(before);
    expect(before.map((goal) => goal.visitors)).toEqual([3, 1]);
  });

  it('follows the filters', async () => {
    const owner = await setup('example.com', 'UTC');
    await traffic();
    await add(owner, THANKS);
    await add(owner, QUOTE);
    expect(figures(await stats('2026-03-10T12:00:00Z', '7d', { country: 'FR' }))).toEqual([['Quote requests', 1, 1], ['Form sent', 0, 0]]);
    expect(figures(await stats('2026-03-10T12:00:00Z', '7d', { country: 'BE', page: '/merci' }))).toEqual([['Form sent', 1, 2], ['Quote requests', 1, 2]]);
  });

  it('still reads a site in one query', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, THANKS);
    await add(owner, QUOTE);
    const row = await env.DB.prepare(`SELECT s.id, s.domain, s.timezone, s.rolled_day, ${GOALS} FROM sites s WHERE s.id = 1`).first<SiteRow>();
    const { db, cost } = metered(env.DB);
    expect((await getStats(db, row!, '7d', at('2026-03-10T12:00:00Z'))).goals).toHaveLength(2);
    expect(cost.queries).toBe(1);
  });

  it('compares with the period before', async () => {
    const owner = await setup('example.com', 'UTC');
    await hit(FIRST, { ...A, at: '2026-02-25T10:00:00Z', name: 'devis' });
    await traffic();
    await hit(FIRST, { ...A, at: '2026-03-03T10:00:00Z', name: 'devis' });
    await hit(FIRST, { ...A, at: '2026-03-03T10:01:00Z', path: '/merci' });
    await add(owner, THANKS);
    await add(owner, QUOTE);
    // 4 to 10 March, against 25 February to 3 March: two quotes and one form.
    expect((await stats('2026-03-10T12:00:00Z')).previous).toMatchObject({ from: '2026-02-25', to: '2026-03-03', goals: 3 });
  });

  it('is part of what viewers and the public link read', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    const viewer = await viewerOf(owner, 1);
    const seen = (await (await call('/api/sites/1/stats?period=7d', { cookie: viewer })).json()) as Stats;
    expect(seen.goals.map((goal) => goal.name)).toEqual(['Quote requests']);
    const { token } = (await (await call('/api/sites/1/share', { cookie: owner, method: 'PUT', body: {} })).json()) as { token: string };
    const shared = (await (await call('/api/share/stats', { body: { token, period: '7d' } })).json()) as Stats;
    expect(shared.goals.map((goal) => goal.name)).toEqual(['Quote requests']);
  });

  it('are summed per site on All sites; a site without goals has none, not zero', async () => {
    const owner = await setup('example.com', 'UTC');
    await call('/api/sites', { cookie: owner, body: { domain: 'zeta.example', timezone: 'UTC' } });
    await traffic();
    await add(owner, THANKS);
    await add(owner, QUOTE);
    const goals = (overview: Overview) => overview.sites.map((s) => s.goals);
    expect(goals(await getOverview(env.DB, 1, '7d', at('2026-03-10T12:00:00Z')))).toEqual([4, null]);
    expect(goals(await getOverview(env.DB, 1, 'today', at('2026-03-10T12:00:00Z')))).toEqual([3, null]);
    await rollup(env.DB, at('2026-03-11T12:00:00Z'));
    expect(goals(await getOverview(env.DB, 1, '7d', at('2026-03-11T12:00:00Z')))).toEqual([4, null]);
  });
});
