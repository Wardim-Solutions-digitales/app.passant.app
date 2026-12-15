import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Me, People, SiteInfo } from '../src/shared/types';
import { runCron } from '../src/worker/cron';
import { OWNER, type Site, call, cookieOf, seedSite, setup } from './helpers';

const GUEST = 'guest@example.com';
const PASSWORD = 'a password of the guest';

async function addSite(cookie: string, domain: string): Promise<Site> {
  const response = await call('/api/sites', { cookie, body: { domain, timezone: 'UTC' } });
  return ((await response.json()) as { site: Site }).site;
}

/** Create an invitation as the owner and return its token. */
async function invite(cookie: string, body: { email?: string; role?: string; sites?: number[] } = {}): Promise<string> {
  const response = await call('/api/invites', { cookie, body: { email: GUEST, role: 'viewer', sites: [2], ...body } });
  if (response.status !== 200) throw new Error(`invite failed: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { token: string }).token;
}

const accept = (token: string, password = PASSWORD) => call('/api/invites/accept', { body: { token, password } });
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error];
const me = async (cookie: string) => (await (await call('/api/me', { cookie })).json()) as Me;

/** An owner with three sites, and a viewer invited to the second one. */
async function ownerAndViewer(): Promise<{ owner: string; viewer: string }> {
  const owner = await setup('first.example', 'UTC');
  await addSite(owner, 'second.example');
  await addSite(owner, 'third.example');
  return { owner, viewer: cookieOf(await accept(await invite(owner))) };
}

describe('inviting someone', () => {
  it('gives a viewer the sites they were invited to, and no other', async () => {
    const { viewer } = await ownerAndViewer();

    const mine = await me(viewer);
    expect(mine.user).toEqual({ email: GUEST, role: 'viewer' });
    expect(mine.sites.map((site) => site.domain)).toEqual(['second.example']);

    expect((await call('/api/sites/2/stats?period=7d', { cookie: viewer })).status).toBe(200);
    expect((await call('/api/sites/1/stats?period=7d', { cookie: viewer })).status).toBe(404);
    const overview = (await (await call('/api/overview?period=7d', { cookie: viewer })).json()) as { sites: Array<{ site: SiteInfo }> };
    expect(overview.sites.map((summary) => summary.site.domain)).toEqual(['second.example']);
  });

  it('lets an invited owner read every site and add one', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const second = cookieOf(await accept(await invite(owner, { role: 'owner', sites: [] })));

    expect((await me(second)).user).toEqual({ email: GUEST, role: 'owner' });
    expect((await me(second)).sites).toHaveLength(2);
    expect((await call('/api/sites', { cookie: second, body: { domain: 'third.example', timezone: 'UTC' } })).status).toBe(200);
  });

  it('says who the owner is', async () => {
    const owner = await setup();
    expect((await me(owner)).user).toEqual({ email: OWNER.email, role: 'owner' });
  });

  it('tells the invited person which address the invitation is for', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const response = await call('/api/invites/open', { body: { token: await invite(owner) } });
    expect(await response.json()).toEqual({ email: GUEST });
  });

  it('lets the new account sign in with its password afterwards', async () => {
    await ownerAndViewer();
    expect((await call('/api/login', { body: { email: GUEST, password: PASSWORD } })).status).toBe(200);
  });

  it('works only once', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const token = await invite(owner);
    expect((await accept(token)).status).toBe(200);
    expect(await errorOf(await accept(token))).toEqual([404, 'invite']);
    expect(await errorOf(await call('/api/invites/open', { body: { token } }))).toEqual([404, 'invite']);
  });

  it('expires', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const token = await invite(owner);
    await env.DB.prepare('UPDATE invites SET expires_at = ?').bind(Math.floor(Date.now() / 1000) - 1).run();

    expect(await errorOf(await call('/api/invites/open', { body: { token } }))).toEqual([404, 'invite']);
    expect(await errorOf(await accept(token))).toEqual([404, 'invite']);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first('n')).toBe(1);
  });

  it('keeps only a hash of the token', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const token = await invite(owner);
    const stored = await env.DB.prepare('SELECT token_hash FROM invites').first<string>('token_hash');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(token);
  });

  it('replaces an earlier invitation for the same address', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const first = await invite(owner);
    const second = await invite(owner, { sites: [1] });

    expect(await errorOf(await accept(first))).toEqual([404, 'invite']);
    expect((await me(cookieOf(await accept(second)))).sites.map((site) => site.domain)).toEqual(['first.example']);
  });

  it('refuses an address that already has an account', async () => {
    const owner = await setup();
    const response = await call('/api/invites', { cookie: owner, body: { email: OWNER.email.toUpperCase(), role: 'viewer', sites: [1] } });
    expect(await errorOf(response)).toEqual([409, 'email_taken']);
  });

  it('refuses an invitation that makes no sense', async () => {
    const owner = await setup();
    const theirs = await seedSite();
    const bad = async (body: unknown) => errorOf(await call('/api/invites', { cookie: owner, body }));
    expect(await bad({ email: 'nobody', role: 'viewer', sites: [1] })).toEqual([400, 'email']);
    expect(await bad({ email: GUEST, role: 'admin', sites: [1] })).toEqual([400, 'role']);
    expect(await bad({ email: GUEST, role: 'viewer', sites: [] })).toEqual([400, 'sites']);
    expect(await bad({ email: GUEST, role: 'viewer', sites: 'all' })).toEqual([400, 'sites']);
    // A site of another organisation cannot be handed out.
    expect(await bad({ email: GUEST, role: 'viewer', sites: [1, theirs.id] })).toEqual([400, 'sites']);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM invites').first('n')).toBe(0);
  });

  it('refuses a password that is too short, and keeps the invitation', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const token = await invite(owner);
    expect(await errorOf(await accept(token, 'short'))).toEqual([400, 'password']);
    expect((await accept(token)).status).toBe(200);
  });
});

describe('what a viewer cannot do', () => {
  it('cannot add a site, read the list of people or change who has access', async () => {
    const { viewer } = await ownerAndViewer();
    const refused = async (path: string, o: { method?: string; body?: unknown } = {}) =>
      errorOf(await call(path, { cookie: viewer, ...o }));

    expect(await refused('/api/sites', { body: { domain: 'fourth.example', timezone: 'UTC' } })).toEqual([403, 'forbidden']);
    expect(await refused('/api/people')).toEqual([403, 'forbidden']);
    expect(await refused('/api/invites', { body: { email: 'friend@example.com', role: 'owner', sites: [] } })).toEqual([403, 'forbidden']);
    expect(await refused('/api/invites', { method: 'DELETE', body: { email: GUEST } })).toEqual([403, 'forbidden']);
    expect(await refused('/api/people/2', { method: 'PUT', body: { sites: [1, 2, 3] } })).toEqual([403, 'forbidden']);
    expect(await refused('/api/people/1', { method: 'DELETE' })).toEqual([403, 'forbidden']);
    expect((await me(viewer)).sites).toHaveLength(1);
  });

  it('asks everyone else to sign in', async () => {
    await setup();
    expect((await call('/api/people')).status).toBe(401);
    expect((await call('/api/invites', { body: { email: GUEST, role: 'owner', sites: [] } })).status).toBe(401);
    expect((await call('/api/people/1', { method: 'DELETE' })).status).toBe(401);
  });
});

describe('managing who has access', () => {
  it('lists the people and the invitations still open', async () => {
    const { owner } = await ownerAndViewer();
    await invite(owner, { email: 'later@example.com', sites: [3, 1] });

    const people = (await (await call('/api/people', { cookie: owner })).json()) as People;
    expect(people.people).toEqual([
      { id: 1, email: OWNER.email, role: 'owner', sites: [] },
      { id: 2, email: GUEST, role: 'viewer', sites: [2] },
    ]);
    expect(people.invites).toEqual([{ email: 'later@example.com', role: 'viewer', sites: [1, 3], expiresAt: expect.any(Number) }]);
    expect(people.invites[0]!.expiresAt).toBeGreaterThan(Date.now() / 1000 + 6 * 86400);
  });

  it('changes the sites a viewer reads', async () => {
    const { owner, viewer } = await ownerAndViewer();
    expect((await call('/api/people/2', { cookie: owner, method: 'PUT', body: { sites: [1, 3] } })).status).toBe(200);
    expect((await me(viewer)).sites.map((site) => site.domain)).toEqual(['first.example', 'third.example']);
    expect((await call('/api/sites/2/stats?period=7d', { cookie: viewer })).status).toBe(404);
  });

  it('refuses sites that are not its own, or none at all, for a viewer', async () => {
    const { owner } = await ownerAndViewer();
    const theirs = await seedSite();
    const put = async (sites: unknown) => errorOf(await call('/api/people/2', { cookie: owner, method: 'PUT', body: { sites } }));
    expect(await put([theirs.id])).toEqual([400, 'sites']);
    expect(await put([])).toEqual([400, 'sites']);
  });

  it('removes someone, who is signed out at once', async () => {
    const { owner, viewer } = await ownerAndViewer();
    expect((await call('/api/people/2', { cookie: owner, method: 'DELETE' })).status).toBe(200);

    expect((await me(viewer)).user).toBeNull();
    expect((await call('/api/sites/2/stats?period=7d', { cookie: viewer })).status).toBe(401);
    expect((await call('/api/login', { body: { email: GUEST, password: PASSWORD } })).status).toBe(401);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM site_access').first('n')).toBe(0);
  });

  it('does not open the next account with the session of someone removed', async () => {
    const { owner, viewer } = await ownerAndViewer();
    await call('/api/people/2', { cookie: owner, method: 'DELETE' });
    const next = cookieOf(await accept(await invite(owner, { email: 'next@example.com' })));

    // SQLite gave them the number of the person removed.
    expect(await env.DB.prepare("SELECT id FROM users WHERE email = 'next@example.com'").first('id')).toBe(2);
    expect((await me(next)).user?.email).toBe('next@example.com');
    expect((await me(viewer)).user).toBeNull();
  });

  it('does not let an owner remove themselves', async () => {
    const owner = await setup();
    expect(await errorOf(await call('/api/people/1', { cookie: owner, method: 'DELETE' }))).toEqual([400, 'self']);
    expect((await me(owner)).user).not.toBeNull();
  });

  it('cancels an invitation', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    const token = await invite(owner);
    expect((await call('/api/invites', { cookie: owner, method: 'DELETE', body: { email: GUEST } })).status).toBe(200);
    expect(await errorOf(await accept(token))).toEqual([404, 'invite']);
  });

  it('leaves the people of another organisation alone', async () => {
    const owner = await setup();
    const theirs = await seedSite();
    await env.DB.prepare("INSERT INTO users (id, email, password, created_at) VALUES (9, 'them@example.com', 'x', 0)").run();
    await env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) SELECT 9, org_id, 'viewer' FROM sites WHERE id = ?").bind(theirs.id).run();

    expect(await errorOf(await call('/api/people/9', { cookie: owner, method: 'DELETE' }))).toEqual([404, 'not_found']);
    expect(await errorOf(await call('/api/people/9', { cookie: owner, method: 'PUT', body: { sites: [1] } }))).toEqual([404, 'not_found']);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE id = 9').first('n')).toBe(1);
  });
});

describe('cron', () => {
  it('forgets the invitations that have expired', async () => {
    const owner = await setup('first.example', 'UTC');
    await addSite(owner, 'second.example');
    await invite(owner);
    await invite(owner, { email: 'old@example.com' });
    await env.DB.prepare("UPDATE invites SET expires_at = 1 WHERE email = 'old@example.com'").run();

    await runCron(env, Date.now());
    const { results } = await env.DB.prepare('SELECT email FROM invites').all<{ email: string }>();
    expect(results.map((row) => row.email)).toEqual([GUEST]);
  });
});
