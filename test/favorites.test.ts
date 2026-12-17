import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { SiteInfo } from '../src/shared/types';
import { hashPassword } from '../src/worker/auth';
import { call, cookieOf, setup } from './helpers';

const sitesOf = async (cookie: string) => ((await (await call('/api/me', { cookie })).json()) as { sites: SiteInfo[] }).sites;
const listed = async (cookie: string) => (await sitesOf(cookie)).map(({ domain, favorite }) => [domain, favorite]);
const mark = (cookie: string, id: number, on: boolean) => call(`/api/sites/${id}/favorite`, { cookie, method: on ? 'PUT' : 'DELETE' });

/** The owner of b.example (1), c.example (2) and a.example (3), and a viewer of the first two. */
async function twoPeople(): Promise<{ owner: string; viewer: string }> {
  const owner = await setup('b.example', 'UTC');
  for (const domain of ['c.example', 'a.example']) await call('/api/sites', { cookie: owner, body: { domain, timezone: 'UTC' } });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, email, password, created_at) VALUES (2, ?, ?, 0)').bind('viewer@example.com', await hashPassword('viewer battery staple', 1000)),
    env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (2, 1, 'viewer')"),
    env.DB.prepare('INSERT INTO site_access (user_id, site_id) VALUES (2, 1), (2, 2)'),
  ]);
  const login = await call('/api/login', { body: { email: 'viewer@example.com', password: 'viewer battery staple' } });
  return { owner, viewer: cookieOf(login) };
}

describe('favourite sites', () => {
  it('come first, for the person who marked them only', async () => {
    const { owner, viewer } = await twoPeople();
    expect((await mark(owner, 2, true)).status).toBe(200);

    expect(await listed(owner)).toEqual([['c.example', true], ['a.example', false], ['b.example', false]]);
    expect(await listed(viewer)).toEqual([['b.example', false], ['c.example', false]]);

    expect((await mark(owner, 2, false)).status).toBe(200);
    expect((await listed(owner))[0]).toEqual(['a.example', false]);
  });

  it('can be marked by a viewer, on the sites they read only', async () => {
    const { viewer } = await twoPeople();
    expect((await mark(viewer, 2, true)).status).toBe(200);
    expect((await mark(viewer, 2, true)).status).toBe(200);
    expect((await mark(viewer, 3, true)).status).toBe(404);
    expect((await mark('', 1, true)).status).toBe(401);
    expect(await listed(viewer)).toEqual([['c.example', true], ['b.example', false]]);
  });

  it('go with the site, and with the person', async () => {
    const { owner, viewer } = await twoPeople();
    await mark(owner, 1, true);
    await mark(viewer, 1, true);
    await mark(viewer, 2, true);

    expect((await call('/api/sites/1', { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect((await call('/api/people/2', { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM favorites').first('n')).toBe(0);
  });
});
