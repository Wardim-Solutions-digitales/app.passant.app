import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Filters, Origins, OriginRow } from '../src/shared/types';
import { GOALS, type SiteRow, getOrigins, rollup } from '../src/worker/stats';
import { CHROME, IPHONE, type Site, call, hit, metered, setup } from './helpers';

const at = (iso: string) => Date.parse(iso) / 1000;
const FIRST: Site = { id: 1, domain: 'example.com', timezone: 'UTC' };
const GOOGLE = 'https://www.google.com/';
const FACEBOOK = 'https://facebook.com/';
const NOW = '2026-03-10T20:00:00Z';

const add = (cookie: string, goal: unknown) => call('/api/sites/1/goals', { cookie, body: goal });
const QUOTE = { name: 'Quote requests', kind: 'event', target: 'devis' };
const THANKS = { name: 'Form sent', kind: 'page', target: '/merci' };

async function origins(filters: Filters = {}, now = NOW, db: D1Database = env.DB): Promise<Origins> {
  const row = await env.DB.prepare(`SELECT s.id, s.domain, s.timezone, s.rolled_day, ${GOALS} FROM sites s WHERE s.id = 1`).first<SiteRow>();
  return getOrigins(db, row!, '7d', at(now), filters);
}
const pick = (rows: OriginRow[]) => rows.map((row) => [row.val, row.visitors, row.reached]);

/**
 * Google brings two visitors, one of whom asks for a quote twice. Facebook
 * brings one, from a campaign, who reads the thank-you page. One comes direct.
 */
async function traffic() {
  const desk = { ip: '203.0.113.1', ua: CHROME };
  await hit(FIRST, { ...desk, at: '2026-03-09T10:00:00Z', path: '/', referrer: GOOGLE });
  await hit(FIRST, { ...desk, at: '2026-03-09T10:01:00Z', path: '/', name: 'devis' });
  await hit(FIRST, { ...desk, at: '2026-03-09T10:02:00Z', path: '/', name: 'devis' });
  await hit(FIRST, { ip: '203.0.113.2', ua: IPHONE, at: '2026-03-10T10:00:00Z', path: '/tarifs', referrer: GOOGLE, country: 'FR' });
  await hit(FIRST, { ip: '203.0.113.3', ua: CHROME, at: '2026-03-10T11:00:00Z', path: '/', referrer: FACEBOOK, query: '?utm_source=fb&utm_campaign=spring' });
  await hit(FIRST, { ip: '203.0.113.3', ua: CHROME, at: '2026-03-10T11:01:00Z', path: '/merci' });
  await hit(FIRST, { ip: '203.0.113.4', ua: CHROME, at: '2026-03-10T12:00:00Z', path: '/' });
}

describe('what brings the goals in', () => {
  it('says how many visitors of each source reached a goal', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await add(owner, THANKS);
    await traffic();
    const { rows, since } = await origins();
    expect(pick(rows.referrer)).toEqual([['google.com', 2, 1], ['facebook.com', 1, 1], ['', 1, 0]]);
    expect(pick(rows.utm_source)).toEqual([['fb', 1, 1]]);
    expect(pick(rows.utm_medium)).toEqual([]);
    expect(pick(rows.utm_campaign)).toEqual([['spring', 1, 1]]);
    expect(pick(rows.entry)).toEqual([['/', 3, 2], ['/tarifs', 1, 0]]);
    expect(since).toBeNull();
  });

  it('follows one goal when the figures are filtered on it, and keeps everyone in the rate', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await add(owner, THANKS);
    await traffic();
    expect(pick((await origins({ event: 'devis' })).rows.referrer)).toEqual([['google.com', 2, 1], ['', 1, 0], ['facebook.com', 1, 0]]);
    expect(pick((await origins({ page: '/merci' })).rows.referrer)).toEqual([['facebook.com', 1, 1], ['google.com', 2, 0], ['', 1, 0]]);
  });

  it('narrows to the visits of the other filters', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await traffic();
    expect(pick((await origins({ country: 'FR' })).rows.referrer)).toEqual([['google.com', 1, 0]]);
    expect(pick((await origins({ country: 'BE', event: 'devis' })).rows.referrer)).toEqual([['google.com', 1, 1], ['', 1, 0], ['facebook.com', 1, 0]]);
  });

  it('works on an event that is no goal, and has nothing to say without either', async () => {
    await setup('example.com', 'UTC');
    await traffic();
    expect(pick((await origins({ event: 'devis' })).rows.referrer)[0]).toEqual(['google.com', 2, 1]);
    expect((await origins()).rows.referrer).toEqual([]);
  });

  it('reads the visits in one query, the same once their days are folded', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await traffic();
    const before = await origins({}, '2026-03-12T12:00:00Z');
    await rollup(env.DB, at('2026-03-12T12:00:00Z'));
    const { db, cost } = metered(env.DB);
    expect(await origins({}, '2026-03-12T12:00:00Z', db)).toEqual(before);
    expect(cost.queries).toBe(1);
  });

  it('says from which day it counts when older days hold sums only', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    await env.DB.prepare("INSERT INTO stats_daily VALUES (1, 'total', '2026-03-01', '', 5, 5, 9, 1, 60)").run();
    await traffic();
    expect((await origins()).since).toBe('2026-03-09');
  });

  it('is read by whoever reads the site, the public link included, and nobody else', async () => {
    const owner = await setup('example.com', 'UTC');
    await add(owner, QUOTE);
    expect((await call('/api/sites/1/origins?period=7d')).status).toBe(401);
    expect((await call('/api/sites/2/origins?period=7d', { cookie: owner })).status).toBe(404);
    expect((await call('/api/sites/1/origins?period=ever', { cookie: owner })).status).toBe(400);
    expect((await call('/api/sites/1/origins?period=7d&country=BE', { cookie: owner })).status).toBe(200);
    const { token } = (await (await call('/api/sites/1/share', { cookie: owner, method: 'PUT', body: {} })).json()) as { token: string };
    expect((await call('/api/share/origins', { body: { token, period: '7d' } })).status).toBe(200);
    expect((await call('/api/share/origins', { body: { token: 'nope', period: '7d' } })).status).toBe(404);
  });
});
