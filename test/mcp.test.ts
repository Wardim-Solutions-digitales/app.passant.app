import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { localParts, monthStart, shiftDay } from '../src/worker/time';
import { resolvePeriod } from '../src/worker/stats';
import { type Site, call, hit, seedSite, setup } from './helpers';

const today = () => localParts('UTC', Math.floor(Date.now() / 1000)).day;

let key = '';
let site: Site;

beforeEach(async () => {
  const owner = await setup(`mcp-${crypto.randomUUID().slice(0, 8)}.example`, 'UTC');
  key = ((await (await call('/api/keys', { cookie: owner, body: { name: 'Assistant' } })).json()) as { key: string }).key;
  site = (await env.DB.prepare('SELECT id, domain, timezone FROM sites ORDER BY id DESC LIMIT 1').first<Site>())!;
});

/** A request from an assistant: a key, no cookie, no Origin. */
const post = (body: unknown, headers: Record<string, string> = {}) =>
  call('/mcp', { body, headers: { origin: '', authorization: `Bearer ${key}`, ...headers } });

const rpc = async (method: string, params?: unknown) =>
  (await (await post({ jsonrpc: '2.0', id: 1, method, params })).json()) as { result?: any; error?: { code: number; message: string } };

/** A tool's answer: its data, or the sentence that says what went wrong. */
async function use(name: string, args: unknown = {}): Promise<any> {
  const { result } = await rpc('tools/call', { name, arguments: args });
  const text = result.content[0].text as string;
  return result.isError ? text : JSON.parse(text);
}

const goal = (name: string, kind: string, target: string) =>
  env.DB.prepare('INSERT INTO goals (site_id, name, kind, target) VALUES (?, ?, ?, ?)').bind(site.id, name, kind, target).run();

describe('the MCP endpoint', () => {
  it('needs a key', async () => {
    const answer = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer passant_wrong' });
    expect(answer.status).toBe(401);
    expect(answer.headers.get('www-authenticate')).toBe('Bearer');
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'initialize' }, { authorization: '' })).status).toBe(401);
  });

  it('turns down a web page, a GET and a body that is not JSON', async () => {
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://elsewhere.example' })).status).toBe(403);
    const get = await call('/mcp', { headers: { authorization: `Bearer ${key}` } });
    expect([get.status, get.headers.get('allow')]).toEqual([405, 'POST']);
    expect((await call('/mcp', { method: 'POST', raw: '{', headers: { origin: '', authorization: `Bearer ${key}` } })).status).toBe(400);
  });

  it('opens with the version asked for when it knows it, its latest otherwise', async () => {
    const { result } = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'passant' } });
    expect(result.instructions).toContain('never');
    expect((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe('2025-11-25');
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
  });

  it('sends a client of a later protocol back to initialize', async () => {
    const answer = await post({ jsonrpc: '2.0', id: 1, method: 'server/discover' }, { 'mcp-protocol-version': '2026-07-28' });
    expect(answer.status).toBe(400);
  });

  it('is not mistaken for a server with a sign-in page', async () => {
    expect((await call('/.well-known/oauth-protected-resource')).status).toBe(404);
  });

  it('answers an unknown method or tool with an error', async () => {
    expect((await rpc('resources/list')).error?.code).toBe(-32601);
    expect((await rpc('tools/call', { name: 'delete_site' })).error?.code).toBe(-32602);
    expect((await post('hello')).status).toBe(400);
  });

  it('lists tools that only read', async () => {
    const { tools } = (await rpc('tools/list')).result;
    expect(tools.map((tool: any) => tool.name)).toEqual(['list_sites', 'site_summary', 'result_origins', 'compare_sites']);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.inputSchema.type).toBe('object');
    }
  });
});

describe('the monthly report', () => {
  const ask = async (args: Record<string, string>) => (await rpc('prompts/get', { name: 'monthly_report', arguments: args }));
  const text = async (args: Record<string, string>) => (await ask(args)).result.messages[0].content.text as string;

  it('is offered as a prompt, with the site and the month to fill in', async () => {
    expect((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.capabilities).toMatchObject({ tools: {}, prompts: {} });
    const { prompts } = (await rpc('prompts/list')).result;
    expect(prompts.map((prompt: any) => prompt.name)).toEqual(['monthly_report']);
    expect(prompts[0].arguments.map((arg: any) => [arg.name, arg.required])).toEqual([['site', true], ['month', false], ['language', false]]);
  });

  it('asks for the month given, read with the tools, in the same eight lines every month', async () => {
    const asked = await ask({ site: 'Garage Lambert', month: '2026-02', language: 'French' });
    expect(asked.result.messages[0].role).toBe('user');
    const words = asked.result.messages[0].content.text as string;
    expect(words).toContain('"Garage Lambert"');
    expect(words).toContain('"from": "2026-02-01", "to": "2026-02-28"');
    for (const tool of ['list_sites', 'site_summary', 'result_origins']) expect(words).toContain(tool);
    expect(words).toContain('in French');
    expect(words).toContain('8. What we propose');
    expect(words).toContain('2. Visitors: one figure, with the month before and the change in percent next to it');
  });

  it('takes the month before this one when none is given', async () => {
    expect(await text({ site: 'garage-lambert.example' })).toContain('"period": "last_month"');
  });

  it('says what is wrong with what was filled in', async () => {
    expect((await ask({ site: 'garage-lambert.example', month: '2026-13' })).error?.code).toBe(-32602);
    expect((await ask({ month: '2026-02' })).error?.code).toBe(-32602);
    expect((await rpc('prompts/get', { name: 'yearly_report', arguments: { site: 'a' } })).error?.code).toBe(-32602);
  });
});

describe('the tools', () => {
  it('list the sites of the key’s organisation only, with their goals', async () => {
    const other = await seedSite();
    await goal('Quotes', 'event', 'quote');
    await hit(site, { at: `${today()}T00:00:01Z` });
    const { sites } = await use('list_sites');
    expect(sites).toEqual([{ domain: site.domain, name: null, timezone: 'UTC', firstDay: today(), goals: ['Quotes'], quietSince: null }]);
    expect(await use('site_summary', { domain: other.domain })).toContain('list_sites');
  });

  it('sum up a site over a month, next to the month before', async () => {
    const month = monthStart(today(), -1);
    const before = monthStart(today(), -2);
    await goal('Calls', 'event', 'click:phone');
    await hit(site, { at: `${before}T10:00:00Z` });
    await hit(site, { at: `${month}T10:00:00Z`, referrer: 'https://google.com/', path: '/work' });
    await hit(site, { at: `${month}T10:01:00Z`, referrer: 'https://google.com/', path: '/work', name: 'click:phone' });
    await hit(site, { at: `${month}T11:00:00Z`, ip: '203.0.113.2' });

    const named = await use('site_summary', { domain: `https://www.${site.domain}/`, period: 'last_month' });
    expect(named).toMatchObject({
      domain: site.domain,
      from: month,
      visitors: 2,
      visits: 2,
      pageviews: 2,
      bounceRatePercent: 50,
      averageVisitSeconds: 30,
      goals: [{ name: 'Calls', visitors: 1, conversionRatePercent: 50, times: 1 }],
      events: [{ name: 'click:phone', times: 1, visitors: 1 }],
      // 2 visitors from 1 is +100 %; no goal reached before gives no percent, never a jump from nothing.
      previous: { from: before, visitors: 1, goalVisitors: 0, changePercent: { visitors: 100, visits: 100, pageviews: 100, goalVisitors: null } },
    });
    expect(named.tables.referrer).toEqual([
      { value: '(direct)', visitors: 1, pageviews: 1 },
      { value: 'google.com', visitors: 1, pageviews: 1 },
    ]);
    // The same days given as dates are the same figures.
    expect(await use('site_summary', { domain: site.domain, from: month, to: named.to })).toEqual(named);
  });

  it('say since when a site is followed, and give no zero for the days before', async () => {
    const month = monthStart(today(), -1);
    const first = shiftDay(month, 18);
    await hit(site, { at: `${first}T10:00:00Z` });
    const summary = await use('site_summary', { domain: site.domain, period: 'last_month' });
    expect(summary.firstDay).toBe(first);
    expect(summary.series.points[0]).toEqual({ t: first, visitors: 1, pageviews: 1 });
    expect(summary.series.points.at(-1).t).toBe(summary.to);
    // By the month, the first one is kept: part of it was followed.
    const year = await use('site_summary', { domain: site.domain, period: '12m' });
    expect(year.series.points.map((point: any) => point.t)).toEqual([month.slice(0, 7), today().slice(0, 7)]);
    const { sites } = await use('compare_sites', { period: 'last_month' });
    expect(sites[0].firstDay).toBe(first);
    expect((await use('site_summary', { domain: site.domain, from: month, to: shiftDay(month, 3) })).series.points).toEqual([]);
  });

  it('say where the visitors who reached a goal came from', async () => {
    const at = `${today()}T00:00:01Z`;
    await hit(site, { at, referrer: 'https://google.com/' });
    await hit(site, { at: `${today()}T00:00:02Z`, name: 'quote', referrer: 'https://google.com/' });
    await hit(site, { at, ip: '203.0.113.2' });
    expect(await use('result_origins', { domain: site.domain, period: '7d' })).toContain('no goal');
    const asked = await use('result_origins', { domain: site.domain, period: '7d', event: 'quote' });
    expect(asked.lookedFor).toEqual({ event: 'quote' });
    expect(asked.origins.referrer).toEqual([
      { value: 'google.com', visitors: 1, reached: 1, ratePercent: 100 },
      { value: '(direct)', visitors: 1, reached: 0, ratePercent: 0 },
    ]);
    await goal('Quotes', 'event', 'quote');
    const goals = await use('result_origins', { domain: site.domain, period: '7d' });
    expect([goals.lookedFor, goals.origins]).toEqual([{ goals: ['Quotes'] }, asked.origins]);
  });

  it('compare every site of the organisation', async () => {
    await seedSite();
    await hit(site, { at: `${today()}T00:00:01Z` });
    const { sites } = await use('compare_sites', { period: 'today' });
    expect(sites).toEqual([{ domain: site.domain, firstDay: today(), from: today(), to: today(), visitors: 1, visits: 1, pageviews: 1, events: 0, goalVisitors: null, quietSince: null }]);
  });

  it('say what is wrong with the days asked for', async () => {
    const ask = (args: object) => use('site_summary', { domain: site.domain, ...args });
    expect(await ask({ period: 'yesterday' })).toContain('last_month');
    expect(await ask({ from: '2026-02-30', to: '2026-03-01' })).toContain('YYYY-MM-DD');
    expect(await ask({ from: '2026-03-02', to: '2026-03-01' })).toContain('YYYY-MM-DD');
    expect(await ask({ from: '2024-01-01', to: '2026-01-01' })).toContain('400');
    expect(await ask({ from: shiftDay(today(), 5), to: shiftDay(today(), 6) })).toContain('future');
    expect(await ask({ from: today() })).toContain('YYYY-MM-DD');
    expect(await ask({ period: '7d', from: today(), to: today() })).toContain('not both');
  });
});

describe('days given as dates', () => {
  const NOW = Math.floor(Date.parse('2026-03-15T12:00:00Z') / 1000);
  it('compare whole months with whole months, other days with as many days before', () => {
    expect(resolvePeriod({ from: '2026-02-01', to: '2026-02-28' }, 'UTC', NOW)).toEqual(resolvePeriod('last_month', 'UTC', NOW));
    expect(resolvePeriod({ from: '2025-10-01', to: '2025-12-31' }, 'UTC', NOW).previous).toEqual({ from: '2025-07-01', to: '2025-09-30' });
    expect(resolvePeriod({ from: '2026-02-10', to: '2026-02-12' }, 'UTC', NOW).previous).toEqual({ from: '2026-02-07', to: '2026-02-09' });
  });
  it('stop today, so a month in progress is not compared with a whole one', () => {
    expect(resolvePeriod({ from: '2026-03-01', to: '2026-03-31' }, 'UTC', NOW)).toEqual({
      from: '2026-03-01',
      to: '2026-03-15',
      previous: { from: '2026-02-14', to: '2026-02-28' },
    });
    expect(resolvePeriod({ from: '2026-03-15', to: '2026-03-15' }, 'UTC', NOW)).toEqual(resolvePeriod('today', 'UTC', NOW));
  });
});
