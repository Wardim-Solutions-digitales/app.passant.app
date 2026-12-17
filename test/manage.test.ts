import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Me, SiteInfo, Stats } from '../src/shared/types';
import { localParts, shiftDay } from '../src/worker/time';
import { CHROME, type Site, call, cookieOf, hit, setup } from './helpers';

const VISITOR = { ip: '203.0.113.1', ua: CHROME };
const GUEST = 'guest@example.com';

async function addSite(cookie: string, domain: string, timezone = 'UTC'): Promise<Site> {
  const response = await call('/api/sites', { cookie, body: { domain, timezone } });
  return ((await response.json()) as { site: Site }).site;
}

/** An owner with two sites, and a viewer of the second one. */
async function ownerAndViewer(): Promise<{ owner: string; viewer: string; first: Site; second: Site }> {
  const owner = await setup('first.example', 'UTC');
  const second = await addSite(owner, 'second.example');
  const invited = await call('/api/invites', { cookie: owner, body: { email: GUEST, role: 'viewer', sites: [second.id] } });
  const { token } = (await invited.json()) as { token: string };
  const viewer = cookieOf(await call('/api/invites/accept', { body: { token, password: 'a password of the guest' } }));
  return { owner, viewer, first: { id: 1, domain: 'first.example', timezone: 'UTC' }, second };
}

const me = async (cookie: string) => (await (await call('/api/me', { cookie })).json()) as Me;
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error];
const count = async (table: string, siteId: number) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE site_id = ?`).bind(siteId).first<number>('n'))!;

describe('deleting a site', () => {
  it('removes the site, its visits, its daily figures and who could read it', async () => {
    const { owner, viewer, first, second } = await ownerAndViewer();
    await hit(second, { ...VISITOR, at: '2026-03-10T10:00:00Z' });
    await hit(first, { ...VISITOR, at: '2026-03-10T10:00:00Z' });
    await env.DB.prepare("INSERT INTO stats_daily (site_id, dim, day, val, visitors, sessions, pageviews, bounces, duration) VALUES (?, 'total', '2026-03-01', '', 1, 1, 1, 1, 0)")
      .bind(second.id)
      .run();

    expect((await call(`/api/sites/${second.id}`, { cookie: owner, method: 'DELETE' })).status).toBe(200);

    expect((await me(owner)).sites.map((site) => site.domain)).toEqual(['first.example']);
    expect((await me(viewer)).sites).toEqual([]);
    for (const table of ['sessions', 'stats_daily', 'site_access']) expect(await count(table, second.id)).toBe(0);
    // The other site keeps everything.
    expect(await count('sessions', first.id)).toBe(1);
  });

  it('frees the domain, so it can be added again', async () => {
    const { owner, second } = await ownerAndViewer();
    await call(`/api/sites/${second.id}`, { cookie: owner, method: 'DELETE' });
    expect((await call('/api/sites', { cookie: owner, body: { domain: 'second.example', timezone: 'UTC' } })).status).toBe(200);
  });

  it('is for owners, on their own sites', async () => {
    const { viewer, second } = await ownerAndViewer();
    expect((await call(`/api/sites/${second.id}`, { cookie: viewer, method: 'DELETE' })).status).toBe(403);
    expect((await call(`/api/sites/${second.id}`, { method: 'DELETE' })).status).toBe(401);
  });

  it('answers 404 for a site of another organisation', async () => {
    const { owner } = await ownerAndViewer();
    const other = await env.DB.prepare("INSERT INTO orgs (name, created_at) VALUES ('other', 0) RETURNING id").first<number>('id');
    const theirs = await env.DB.prepare("INSERT INTO sites (org_id, domain, timezone, created_at) VALUES (?, 'theirs.example', 'UTC', 0) RETURNING id")
      .bind(other)
      .first<number>('id');
    expect((await call(`/api/sites/${theirs}`, { cookie: owner, method: 'DELETE' })).status).toBe(404);
    expect((await call(`/api/sites/${theirs}`, { cookie: owner, method: 'PUT', body: { timezone: 'UTC' } })).status).toBe(404);
    expect((await call(`/api/sites/${theirs}/share`, { cookie: owner, method: 'PUT', body: {} })).status).toBe(404);
  });
});

describe('changing the time zone of a site', () => {
  it('stores the new zone', async () => {
    const { owner, second } = await ownerAndViewer();
    expect((await call(`/api/sites/${second.id}`, { cookie: owner, method: 'PUT', body: { timezone: 'Europe/Brussels' } })).status).toBe(200);
    expect((await me(owner)).sites.find((site) => site.id === second.id)?.timezone).toBe('Europe/Brussels');
  });

  it('refuses an unknown zone, and viewers', async () => {
    const { owner, viewer, second } = await ownerAndViewer();
    expect(await errorOf(await call(`/api/sites/${second.id}`, { cookie: owner, method: 'PUT', body: { timezone: 'Mars/Olympus' } }))).toEqual([400, 'timezone']);
    expect((await call(`/api/sites/${second.id}`, { cookie: viewer, method: 'PUT', body: { timezone: 'UTC' } })).status).toBe(403);
  });

  it('opens again a folded day that the new zone has not finished', async () => {
    const { owner, second } = await ownerAndViewer();
    // Folded up to today in a zone ahead of everyone: in Honolulu, today is not over.
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE sites SET timezone = ?, rolled_day = ? WHERE id = ?').bind('Pacific/Kiritimati', localParts('Pacific/Kiritimati', now).day, second.id).run();

    await call(`/api/sites/${second.id}`, { cookie: owner, method: 'PUT', body: { timezone: 'Pacific/Honolulu' } });
    const rolled = await env.DB.prepare('SELECT rolled_day FROM sites WHERE id = ?').bind(second.id).first<string>('rolled_day');
    expect(rolled).toBe(shiftDay(localParts('Pacific/Honolulu', now).day, -1));
  });
});

describe('a public link to a site', () => {
  const share = async (cookie: string, id: number) =>
    ((await (await call(`/api/sites/${id}/share`, { cookie, method: 'PUT', body: {} })).json()) as { token: string }).token;
  const publicSite = (token: string) => call('/api/share/site', { body: { token } });
  const publicStats = (token: string, period = '7d', filters = {}) => call('/api/share/stats', { body: { token, period, filters } });

  it('lets anyone with the link read the figures of that site, without an account', async () => {
    const { owner, second } = await ownerAndViewer();
    await hit(second, { ...VISITOR, at: new Date().toISOString() });
    const token = await share(owner, second.id);

    expect(await (await publicSite(token)).json()).toEqual({ site: { id: second.id, domain: 'second.example', timezone: 'UTC', name: null } });
    await call(`/api/sites/${second.id}`, { cookie: owner, method: 'PUT', body: { timezone: 'UTC', name: 'Garage Lambert' } });
    expect(((await (await publicSite(token)).json()) as { site: { name: string } }).site.name).toBe('Garage Lambert');
    const stats = (await (await publicStats(token, 'today')).json()) as Stats;
    expect(stats.site.domain).toBe('second.example');
    expect(stats.totals.sessions).toBe(1);
  });

  it('reads with filters, and refuses a bad period or filter', async () => {
    const { owner, second } = await ownerAndViewer();
    const token = await share(owner, second.id);
    expect((await publicStats(token, '7d', { country: 'BE' })).status).toBe(200);
    expect((await publicStats(token, 'forever')).status).toBe(400);
    expect((await publicStats(token, '7d', { country: 'x'.repeat(1001) })).status).toBe(400);
    expect((await publicStats(token, '7d', { nope: 'x' })).status).toBe(400);
  });

  it('is shown to owners only, with the site', async () => {
    const { owner, viewer, second } = await ownerAndViewer();
    const token = await share(owner, second.id);
    expect((await me(owner)).sites.find((site) => site.id === second.id)?.share).toBe(token);
    expect((await me(viewer)).sites.every((site: SiteInfo) => site.share === undefined)).toBe(true);
    expect((await call(`/api/sites/${second.id}/share`, { cookie: viewer, method: 'PUT', body: {} })).status).toBe(403);
  });

  it('stops working when it is cut or replaced', async () => {
    const { owner, second } = await ownerAndViewer();
    const old = await share(owner, second.id);
    const replaced = await share(owner, second.id);
    expect(replaced).not.toBe(old);
    expect(await errorOf(await publicSite(old))).toEqual([404, 'share']);
    expect((await publicStats(replaced)).status).toBe(200);

    expect((await call(`/api/sites/${second.id}/share`, { cookie: owner, method: 'DELETE' })).status).toBe(200);
    expect((await publicStats(replaced)).status).toBe(404);
    expect((await me(owner)).sites.find((site) => site.id === second.id)?.share).toBeNull();
  });

  it('dies with the site', async () => {
    const { owner, second } = await ownerAndViewer();
    const token = await share(owner, second.id);
    await call(`/api/sites/${second.id}`, { cookie: owner, method: 'DELETE' });
    expect((await publicSite(token)).status).toBe(404);
  });

  it('refuses a made-up token', async () => {
    await ownerAndViewer();
    expect((await publicSite('0'.repeat(64))).status).toBe(404);
    expect((await publicSite('')).status).toBe(404);
  });
});
