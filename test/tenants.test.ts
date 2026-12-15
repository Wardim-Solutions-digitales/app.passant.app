import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Me, People } from '../src/shared/types';
import { call, cookieOf, setup } from './helpers';

/**
 * Two organisations on one instance, each with an owner, a site, a viewer, a
 * goal, a public link and a key: nothing of one may reach the other.
 */

interface Tenant {
  cookie: string;
  site: number;
  domain: string;
  viewer: number;
  goal: number;
  key: string;
  keyId: number;
}

const json = async <T>(response: Response | Promise<Response>) => (await (await response).json()) as T;

async function invited(cookie: string, body: { email: string; role: string; sites: number[] }): Promise<string> {
  const { token } = await json<{ token: string }>(call('/api/invites', { cookie, body }));
  return cookieOf(await call('/api/invites/accept', { body: { token, password: `a password for ${body.email}` } }));
}

async function tenant(cookie: string, name: string): Promise<Tenant> {
  const domain = `${name}-${crypto.randomUUID().slice(0, 8)}.example`;
  const { site } = await json<{ site: { id: number } }>(call('/api/sites', { cookie, body: { domain, timezone: 'UTC' } }));
  await invited(cookie, { email: `viewer@${name}.example`, role: 'viewer', sites: [site.id] });
  await call(`/api/sites/${site.id}/goals`, { cookie, body: { name: `goal of ${name}`, kind: 'event', target: 'quote' } });
  await call(`/api/sites/${site.id}/share`, { method: 'PUT', cookie });
  const { key } = await json<{ key: string }>(call('/api/keys', { cookie, body: { name: `key of ${name}` } }));
  const id = async (sql: string, value: unknown) => {
    const found = await env.DB.prepare(sql).bind(value).first<number>('id');
    if (!found) throw new Error(`nothing to protect: ${sql}`);
    return found;
  };
  return {
    cookie,
    site: site.id,
    domain,
    viewer: await id('SELECT id FROM users WHERE email = ?', `viewer@${name}.example`),
    goal: await id('SELECT id FROM goals WHERE site_id = ?', site.id),
    key,
    keyId: await id('SELECT id FROM api_keys WHERE name = ?', `key of ${name}`),
  };
}

/** Every table, as it is: what a refused change must leave behind. */
const everything = async () => {
  const tables = ['orgs', 'users', 'memberships', 'sites', 'site_access', 'goals', 'api_keys', 'invites'];
  return (await env.DB.batch(tables.map((table) => env.DB.prepare(`SELECT * FROM ${table}`)))).map((answer) => answer.results);
};

let a: Tenant;
let b: Tenant;

beforeEach(async () => {
  const first = await setup('first.example', 'UTC');
  // The instance is set up once; the second organisation is made by hand.
  const second = await invited(first, { email: 'owner@b.example', role: 'owner', sites: [] });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO orgs (id, name, created_at) VALUES (2, 'b', 0)"),
    env.DB.prepare("UPDATE memberships SET org_id = 2 WHERE user_id = (SELECT id FROM users WHERE email = 'owner@b.example')"),
  ]);
  a = await tenant(first, 'a');
  b = await tenant(second, 'b');
});

describe('two organisations on one instance', () => {
  it('lists only what belongs to the one asking', async () => {
    expect((await json<Me>(call('/api/me', { cookie: b.cookie }))).sites.map((site) => site.domain)).toEqual([b.domain]);
    const people = await json<People>(call('/api/people', { cookie: b.cookie }));
    expect(people.people.map((person) => person.email)).toEqual(['owner@b.example', 'viewer@b.example']);

    for (const path of ['/api/overview?period=7d', '/api/keys']) {
      const answer = await call(path, { cookie: b.cookie });
      expect(answer.status).toBe(200);
      const body = await answer.text();
      expect(body).toContain(path === '/api/keys' ? 'key of b' : b.domain);
      expect(body).not.toContain(path === '/api/keys' ? 'key of a' : a.domain);
    }
  });

  it('refuses to read or change anything of the other', async () => {
    await call('/api/invites', { cookie: a.cookie, body: { email: 'waiting@example.com', role: 'viewer', sites: [a.site] } });
    const before = await everything();
    const attempts: Array<[string, string, unknown?]> = [
      ['GET', `/api/sites/${a.site}/stats?period=7d`],
      ['GET', `/api/sites/${a.site}/origins?period=7d`],
      ['GET', `/api/sites/${a.site}/goals`],
      ['PUT', `/api/sites/${a.site}`, { timezone: 'Europe/Brussels', domain: 'stolen.example' }],
      ['DELETE', `/api/sites/${a.site}`],
      ['PUT', `/api/sites/${a.site}/share`],
      ['DELETE', `/api/sites/${a.site}/share`],
      ['POST', `/api/sites/${a.site}/goals`, { name: 'intruder', kind: 'event', target: 'quote2' }],
      ['PUT', `/api/sites/${a.site}/goals/${a.goal}`, { name: 'intruder', kind: 'event', target: 'quote' }],
      ['DELETE', `/api/sites/${a.site}/goals/${a.goal}`],
      // The other's goal, reached through one's own site.
      ['PUT', `/api/sites/${b.site}/goals/${a.goal}`, { name: 'intruder', kind: 'event', target: 'quote' }],
      ['PUT', `/api/people/${a.viewer}`, { sites: [b.site] }],
      ['DELETE', `/api/people/${a.viewer}`],
      ['POST', `/api/people/${a.viewer}/reset`, {}],
      // One's own viewer, given the other's site.
      ['PUT', `/api/people/${b.viewer}`, { sites: [a.site] }],
      ['POST', '/api/invites', { email: 'spy@example.com', role: 'viewer', sites: [a.site] }],
    ];
    for (const [method, path, body] of attempts) {
      const { status } = await call(path, { method, cookie: b.cookie, body });
      expect([400, 404], `${method} ${path} answered ${status}`).toContain(status);
    }
    // These answer the same whether there was something to delete or not.
    await call(`/api/keys/${a.keyId}`, { method: 'DELETE', cookie: b.cookie });
    await call(`/api/sites/${b.site}/goals/${a.goal}`, { method: 'DELETE', cookie: b.cookie });
    await call('/api/invites', { method: 'DELETE', cookie: b.cookie, body: { email: 'waiting@example.com' } });

    expect(await everything()).toEqual(before);
  });

  it('keeps a key, and an assistant holding it, to its own organisation', async () => {
    const headers = { origin: '', authorization: `Bearer ${b.key}` };
    for (const path of ['/api/v1/sites', '/api/v1/days?from=2026-12-01&to=2026-12-15']) {
      const answer = await call(path, { headers });
      expect(answer.status).toBe(200);
      expect(await answer.text()).not.toContain(a.domain);
    }
    expect((await call(`/api/v1/sites/${a.domain}/days?from=2026-12-01&to=2026-12-15`, { headers })).status).toBe(404);
    expect((await call(`/api/v1/sites/${a.domain}/breakdowns?from=2026-12-01&to=2026-12-15`, { headers })).status).toBe(404);

    const tool = (name: string, args: object) =>
      call('/mcp', { headers, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }).then((answer) => answer.text());
    expect(await tool('list_sites', {})).toContain(b.domain);
    expect(await tool('list_sites', {})).not.toContain(a.domain);
    expect(await tool('compare_sites', { period: '7d' })).not.toContain(a.domain);
    for (const name of ['site_summary', 'result_origins']) {
      expect(await tool(name, { domain: a.domain, period: '7d' })).toContain('"isError":true');
    }
  });

  it('lets both invite the same person, each with its own link', async () => {
    const guest = (site: number) => ({ email: 'guest@example.com', role: 'viewer', sites: [site] });
    const fromA = await json<{ token: string }>(call('/api/invites', { cookie: a.cookie, body: guest(a.site) }));
    const fromB = await json<{ token: string }>(call('/api/invites', { cookie: b.cookie, body: guest(b.site) }));

    for (const { token } of [fromA, fromB]) {
      expect((await call('/api/invites/open', { body: { token } })).status).toBe(200);
    }
    // Cancelling one's own leaves the other's open.
    await call('/api/invites', { method: 'DELETE', cookie: b.cookie, body: { email: 'guest@example.com' } });
    expect((await call('/api/invites/open', { body: fromB })).status).toBe(404);
    expect((await call('/api/invites/open', { body: fromA })).status).toBe(200);
  });
});
