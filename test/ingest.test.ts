import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { eraseSite } from '../src/worker/sites';
import { CHROME, IPHONE, call, hit, metered, seedSite, sessionsOf } from './helpers';

describe('event validation', () => {
  it('rejects an event for a site that is not registered', async () => {
    const response = await hit({ id: 0, domain: 'nobody.example', timezone: 'UTC' }, { at: '2026-03-10T10:00:00Z' });
    expect(response.status).toBe(404);
  });

  it('drops bots without writing anything', async () => {
    const site = await seedSite();
    const response = await hit(site, { at: '2026-03-10T10:00:00Z', ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
    expect(response.status).toBe(204);
    expect(await sessionsOf(site)).toHaveLength(0);
  });

  it('rejects a body that is not a valid event', async () => {
    const { collect } = await import('../src/worker/ingest');
    const request = new Request('https://passant.test/api/e', {
      method: 'POST',
      headers: { 'user-agent': CHROME },
      body: '{"u": 42}',
    });
    expect((await collect(env.DB, request, Date.now())).status).toBe(400);
  });

  it('accepts www. as the same site', async () => {
    const site = await seedSite();
    await hit({ ...site, domain: `www.${site.domain}` }, { at: '2026-03-10T10:00:00Z' });
    expect(await sessionsOf(site)).toHaveLength(1);
  });

  it('stores nothing for a deleted site, whose number the next site is given', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z' });
    await eraseSite(env.DB, site.id);
    const next = await seedSite();
    expect(next.id).toBe(site.id);
    expect((await hit(site, { at: '2026-03-10T10:00:10Z', path: '/private' })).status).toBe(404);
    expect(await sessionsOf(next)).toEqual([]);
    // Followed again at once, under another number.
    await env.DB.prepare("INSERT INTO sites (org_id, domain, timezone, created_at) SELECT org_id, ?, 'UTC', 0 FROM sites WHERE id = ?").bind(site.domain, next.id).run();
    expect((await hit(site, { at: '2026-03-10T10:00:20Z' })).status).toBe(204);
    expect(await sessionsOf(next)).toEqual([]);
  });

  it('refuses an event that a page of another website sends', async () => {
    const site = await seedSite();
    const response = await hit(site, { at: '2026-03-10T10:00:00Z', origin: 'https://evil.example' });
    expect(response.status).toBe(403);
    expect(await sessionsOf(site)).toHaveLength(0);
  });

  it('accepts an event that a page of the site itself sends', async () => {
    const site = await seedSite();
    const response = await hit(site, { at: '2026-03-10T10:00:00Z', origin: `https://www.${site.domain}` });
    expect(response.status).toBe(204);
  });

  it('cuts oversized paths and campaign tags', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', path: `/${'a'.repeat(600)}`, query: `?utm_source=${'x'.repeat(300)}` });
    const [session] = await sessionsOf(site);
    expect(session!.entry_path).toHaveLength(256);
    expect(session!.utm_source).toHaveLength(64);
  });

  it('slows down an address that floods the endpoint', async () => {
    const site = await seedSite();
    const body = JSON.stringify({ n: 'pageview', u: `https://${site.domain}/`, r: '' });
    const statuses = new Set<number>();
    for (let i = 0; i < 150; i++) {
      const response = await call('/api/e', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'user-agent': CHROME, 'cf-connecting-ip': '198.51.100.200', origin: `https://${site.domain}` },
        raw: body,
      });
      statuses.add(response.status);
    }
    expect([...statuses].sort()).toEqual([204, 429]);
    expect((await sessionsOf(site))[0]!.pageviews).toBeLessThanOrEqual(120);
  });
});

describe('sessions', () => {
  it('creates a session on the first pageview', async () => {
    const site = await seedSite();
    const response = await hit(site, {
      at: '2026-03-10T10:00:00Z',
      path: '/pricing/',
      query: '?utm_source=newsletter&utm_medium=email&utm_campaign=spring&x=1',
      referrer: 'https://www.google.com/search?q=secret',
      ua: IPHONE,
      country: 'FR',
    });

    expect(response.status).toBe(204);
    const [session, ...rest] = await sessionsOf(site);
    expect(rest).toHaveLength(0);
    expect(session).toMatchObject({
      day: '2026-03-10',
      hour: 10,
      entry_path: '/pricing',
      exit_path: '/pricing',
      referrer: 'google.com',
      utm_source: 'newsletter',
      utm_medium: 'email',
      utm_campaign: 'spring',
      country: 'FR',
      browser: 'Safari',
      os: 'iOS',
      device: 'Mobile',
      pageviews: 1,
      events: 0,
    });
    expect(JSON.parse(session!.paths)).toEqual({ '/pricing': 1 });
    expect(session!.visitor).toMatch(/^[0-9a-f]{16}$/);
  });

  it('extends the open session and keeps the first source', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/', referrer: 'https://news.ycombinator.com/' });
    await hit(site, { at: '2026-03-10T10:05:00Z', path: '/pricing', referrer: `https://${site.domain}/` });
    await hit(site, { at: '2026-03-10T10:20:00Z', path: '/' });

    const [session, ...rest] = await sessionsOf(site);
    expect(rest).toHaveLength(0);
    expect(session).toMatchObject({
      entry_path: '/',
      exit_path: '/',
      referrer: 'news.ycombinator.com',
      pageviews: 3,
      start_ts: Date.parse('2026-03-10T10:00:00Z') / 1000,
      last_ts: Date.parse('2026-03-10T10:20:00Z') / 1000,
    });
    expect(JSON.parse(session!.paths)).toEqual({ '/': 2, '/pricing': 1 });
  });

  it('starts a new session after 30 minutes of inactivity', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/' });
    await hit(site, { at: '2026-03-10T10:31:00Z', path: '/blog' });

    const sessions = await sessionsOf(site);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.visitor).toBe(sessions[1]!.visitor);
    expect(sessions[1]).toMatchObject({ entry_path: '/blog', pageviews: 1 });
  });

  it('tells visitors apart by IP address and by browser', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', ip: '203.0.113.1' });
    await hit(site, { at: '2026-03-10T10:00:01Z', ip: '203.0.113.2' });
    await hit(site, { at: '2026-03-10T10:00:02Z', ip: '203.0.113.1', ua: IPHONE });

    const visitors = new Set((await sessionsOf(site)).map((s) => s.visitor));
    expect(visitors.size).toBe(3);
  });

  it('gives the same person a different hash on another site', async () => {
    const a = await seedSite();
    const b = await seedSite();
    await hit(a, { at: '2026-03-10T10:00:00Z' });
    await hit(b, { at: '2026-03-10T10:00:00Z' });
    expect((await sessionsOf(a))[0]!.visitor).not.toBe((await sessionsOf(b))[0]!.visitor);
  });

  it('counts a custom event without touching pageviews or the exit page', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', path: '/pricing' });
    await hit(site, { at: '2026-03-10T10:01:00Z', path: '/checkout', name: 'signup' });
    await hit(site, { at: '2026-03-10T10:02:00Z', path: '/checkout', name: 'signup' });

    const [session] = await sessionsOf(site);
    expect(session).toMatchObject({ pageviews: 1, events: 2, exit_path: '/pricing' });
    expect(JSON.parse(session!.event_names)).toEqual({ signup: 2 });
    expect(session!.last_ts).toBe(Date.parse('2026-03-10T10:02:00Z') / 1000);
  });

  it('keeps awkward characters in paths and event names countable', async () => {
    const site = await seedSite();
    for (let i = 0; i < 2; i++) {
      await hit(site, { at: `2026-03-10T10:0${i}:00Z`, path: '/a.b/c$d "e"' });
      await hit(site, { at: `2026-03-10T10:0${i}:30Z`, name: 'Sign "up".now\\' });
    }
    const [session] = await sessionsOf(site);
    expect(Object.values(JSON.parse(session!.paths))).toEqual([2]);
    expect(Object.values(JSON.parse(session!.event_names))).toEqual([2]);
  });
});

describe('days and time zones', () => {
  it("buckets a session in the site's local day and hour", async () => {
    const site = await seedSite('Europe/Brussels');
    // 22:30 UTC on 30 June is 00:30 on 1 July in Brussels (UTC+2 in summer).
    await hit(site, { at: '2026-06-30T22:30:00Z' });
    expect((await sessionsOf(site))[0]).toMatchObject({ day: '2026-07-01', hour: 0 });
  });

  it('keeps a session that started before local midnight on its start day', async () => {
    const site = await seedSite('Europe/Brussels');
    await hit(site, { at: '2026-06-30T21:50:00Z' }); // 23:50 local
    await hit(site, { at: '2026-06-30T22:10:00Z', path: '/late' }); // 00:10 local, next day

    const [session, ...rest] = await sessionsOf(site);
    expect(rest).toHaveLength(0);
    expect(session).toMatchObject({ day: '2026-06-30', hour: 23, pageviews: 2 });
  });

  it('continues a session across the daily salt rotation at midnight UTC', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T23:50:00Z' });
    await hit(site, { at: '2026-03-11T00:10:00Z', path: '/late' });
    await hit(site, { at: '2026-03-11T00:35:00Z', path: '/later' });

    const [session, ...rest] = await sessionsOf(site);
    expect(rest).toHaveLength(0);
    expect(session).toMatchObject({ day: '2026-03-10', pageviews: 3, exit_path: '/later' });
  });

  it('cannot link the same person across two days', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z' });
    await hit(site, { at: '2026-03-11T10:00:00Z' });

    const sessions = await sessionsOf(site);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.visitor).not.toBe(sessions[1]!.visitor);
  });
});

describe('write budget', () => {
  it('writes exactly one row and runs one query per event', async () => {
    const site = await seedSite();
    // Existing traffic: the cost of an event must not depend on it. This also
    // warms the per-isolate site and salt caches.
    for (let i = 0; i < 60; i++) await hit(site, { at: '2026-03-10T09:59:59Z', ip: `203.0.113.${i}` });

    const { db, cost } = metered(env.DB);
    for (let i = 0; i < 5; i++) {
      // Five new visitors, then a second pageview and a custom event for each.
      await hit(site, { at: `2026-03-10T10:00:0${i}Z`, ip: `198.51.100.${i}` }, db);
      await hit(site, { at: `2026-03-10T10:00:1${i}Z`, ip: `198.51.100.${i}`, path: '/pricing' }, db);
      await hit(site, { at: `2026-03-10T10:00:2${i}Z`, ip: `198.51.100.${i}`, name: 'signup' }, db);
    }

    expect(cost).toMatchObject({ written: 15, queries: 15 });
    // Finding the open session is a key lookup, not a scan of the 60 others.
    expect(cost.read / 15).toBeLessThan(12);
  });

  it('stores no IP address and no full referrer', async () => {
    const site = await seedSite();
    await hit(site, { at: '2026-03-10T10:00:00Z', ip: '198.51.100.77', referrer: 'https://www.google.com/search?q=secret' });
    const dump = JSON.stringify(await sessionsOf(site)) + JSON.stringify((await env.DB.prepare('SELECT * FROM settings').all()).results);
    expect(dump).not.toContain('198.51.100.77');
    expect(dump).not.toContain('secret');
  });
});
