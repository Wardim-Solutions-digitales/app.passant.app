import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { hashPassword } from '../src/worker/auth';
import { stretchPassword } from '../src/shared/password';
import { OWNER, call, cookieOf, setup } from './helpers';

describe('first-run setup', () => {
  it('reports that a fresh instance needs setup', async () => {
    const response = await call('/api/me');
    expect(await response.json()).toEqual({ needsSetup: true, user: null, sites: [] });
  });

  it('creates the owner and the first site, and signs them in', async () => {
    const cookie = await setup('WWW.Example.com');
    const me = await (await call('/api/me', { cookie })).json();
    expect(me).toEqual({
      needsSetup: false,
      user: { email: OWNER.email, role: 'owner' },
      sites: [{ id: 1, domain: 'example.com', timezone: 'Europe/Brussels', name: null, share: null, favorite: false, icon: false }],
    });
  });

  it('can only run once', async () => {
    await setup();
    const again = await call('/api/setup', {
      body: { email: 'intruder@example.com', password: 'another long password', domain: 'evil.example', timezone: 'UTC' },
    });
    expect(again.status).toBe(409);
    const users = await env.DB.prepare('SELECT email FROM users').all();
    expect(users.results).toEqual([{ email: OWNER.email }]);
  });

  it.each([
    ['a short password', { password: 'short' }],
    ['an unknown time zone', { timezone: 'Mars/Olympus' }],
    ['a malformed email', { email: 'nope' }],
    ['a domain with a path', { domain: 'example.com/blog' }],
  ])('refuses %s', async (_label, override) => {
    const response = await call('/api/setup', { body: { ...OWNER, domain: 'example.com', timezone: 'UTC', ...override } });
    expect(response.status).toBe(400);
    expect((await (await call('/api/me')).json() as { needsSetup: boolean }).needsSetup).toBe(true);
  });

  it('never stores the password itself', async () => {
    await setup();
    const row = await env.DB.prepare('SELECT password FROM users').first<{ password: string }>();
    expect(row!.password).toMatch(/^pbkdf2\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(row!.password).not.toContain(OWNER.password);
  });
});

describe('sessions', () => {
  it('signs in with the right password', async () => {
    await setup();
    const response = await call('/api/login', { body: OWNER });
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(response.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
    expect(response.headers.get('set-cookie')).toMatch(/Secure/i);
    const me = (await (await call('/api/me', { cookie: cookieOf(response) })).json()) as { user: unknown };
    expect(me.user).toEqual({ email: OWNER.email, role: 'owner' });
  });

  it('rejects a wrong password and an unknown email the same way', async () => {
    await setup();
    const wrong = await call('/api/login', { body: { ...OWNER, password: 'not the password' } });
    const unknown = await call('/api/login', { body: { email: 'ghost@example.com', password: 'not the password' } });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.text()).toBe(await unknown.text());
  });

  it('treats a missing or forged cookie as signed out', async () => {
    const cookie = await setup();
    const forged = cookie.replace(/=1\./, '=2.');
    for (const candidate of [undefined, 'passant_session=garbage', forged]) {
      const me = (await (await call('/api/me', { cookie: candidate })).json()) as { user: unknown };
      expect(me.user).toBeNull();
    }
  });

  it('signs every device out when the token version changes', async () => {
    const cookie = await setup();
    await env.DB.prepare('UPDATE users SET token_version = token_version + 1').run();
    const me = (await (await call('/api/me', { cookie })).json()) as { user: unknown };
    expect(me.user).toBeNull();
  });

  it('signs out', async () => {
    const cookie = await setup();
    const response = await call('/api/logout', { method: 'POST', cookie });
    expect(response.headers.get('set-cookie')).toMatch(/passant_session=;/);
  });

  it('makes the cookie useless after signing out', async () => {
    const cookie = await setup();
    await call('/api/logout', { method: 'POST', cookie });
    const me = (await (await call('/api/me', { cookie })).json()) as { user: unknown };
    expect(me.user).toBeNull();
  });

  it('rejects a cookie from before the instance was wiped and set up again', async () => {
    const stolen = await setup();
    for (const table of ['memberships', 'sites', 'users', 'orgs', 'settings']) await env.DB.exec(`DELETE FROM ${table}`);
    await setup();
    const me = (await (await call('/api/me', { cookie: stolen })).json()) as { user: unknown };
    expect(me.user).toBeNull();
  });

  it('upgrades the stored hash when the iteration count has been raised', async () => {
    await setup();
    await env.DB.prepare('UPDATE users SET password = ?').bind(await hashPassword(OWNER.password, 2000)).run();
    expect((await call('/api/login', { body: OWNER })).status).toBe(200);
    const stored = await env.DB.prepare('SELECT password FROM users').first<string>('password');
    expect(stored).toMatch(/^pbkdf2\$15000\$/);
    expect((await call('/api/login', { body: OWNER })).status).toBe(200);
  });

  it('refuses an oversized request body', async () => {
    await setup();
    const response = await call('/api/login', { body: { email: OWNER.email, password: 'x'.repeat(5000) } });
    expect(response.status).toBe(413);
  });

  it('sends security headers and forbids caching of API answers', async () => {
    const response = await call('/api/me');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a cross-site form post', async () => {
    await setup();
    const response = await call('/api/login', {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'text/plain' },
      body: OWNER,
    });
    expect(response.status).toBe(403);
  });
});

describe('login throttling', () => {
  const attempt = (password: string, email = OWNER.email, ip = '192.0.2.10') =>
    call('/api/login', { body: { email, password }, headers: { 'cf-connecting-ip': ip } });

  it('locks an account after five failures, even for the right password', async () => {
    await setup();
    for (let i = 0; i < 5; i++) expect((await attempt('wrong password')).status).toBe(401);

    const locked = await attempt(OWNER.password);
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('does not let a stranger lock the owner out with a handful of failures', async () => {
    await setup();
    for (let i = 0; i < 5; i++) await attempt('wrong password', OWNER.email, '198.51.100.1');
    expect((await attempt(OWNER.password, OWNER.email, '198.51.100.1')).status).toBe(429);
    expect((await attempt(OWNER.password)).status).toBe(200);
  });

  it('locks an account that is attacked from many addresses', async () => {
    await setup();
    for (let i = 0; i < 50; i++) await attempt('wrong password', OWNER.email, `198.51.100.${i}`);
    expect((await attempt(OWNER.password, OWNER.email, '198.51.100.99')).status).toBe(429);
  });

  it('does not let parallel guesses beat the limit', async () => {
    await setup();
    const responses = await Promise.all(Array.from({ length: 12 }, () => attempt('wrong password')));
    expect(responses.filter((response) => response.status === 401)).toHaveLength(5);
  });

  it('does not count successful sign-ins', async () => {
    await setup();
    for (let i = 0; i < 7; i++) expect((await attempt(OWNER.password)).status).toBe(200);
  });

  it('does not let one machine lock the owner out, however often it is refused', async () => {
    await setup();
    for (let i = 0; i < 60; i++) await attempt('wrong password', OWNER.email, '198.51.100.1');
    expect((await attempt(OWNER.password)).status).toBe(200);
    // What is refused is not written down: it would cost more with each try.
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM login_failures').first('n')).toBe(15);
  });

  it('takes a whole IPv6 network for one machine', async () => {
    await setup();
    for (let i = 0; i < 60; i++) await attempt('wrong password', OWNER.email, `2001:db8:1:2::${i.toString(16)}`);
    expect((await attempt(OWNER.password)).status).toBe(200);
    expect((await attempt(OWNER.password, OWNER.email, '2001:0db8:0001:0002:ffff:1:2:3')).status).toBe(429);
    expect((await attempt(OWNER.password, OWNER.email, '2001:db8:1:3::1')).status).toBe(200);
  });

  it('locks an address that sprays many accounts', async () => {
    await setup();
    for (let i = 0; i < 20; i++) await attempt('wrong password', `user${i}@example.com`);
    expect((await attempt(OWNER.password)).status).toBe(429);
  });

  it('does not lock other accounts or other addresses', async () => {
    await setup();
    for (let i = 0; i < 5; i++) await attempt('wrong password', 'someone@example.com', '198.51.100.1');
    expect((await attempt(OWNER.password)).status).toBe(200);
  });

  it('forgets failures after fifteen minutes', async () => {
    await setup();
    for (let i = 0; i < 5; i++) await attempt('wrong password');
    await env.DB.prepare('UPDATE login_failures SET ts = ts - 901').run();
    expect((await attempt(OWNER.password)).status).toBe(200);
  });

  it('stores no IP address', async () => {
    await setup();
    await attempt('wrong password', OWNER.email, '198.51.100.77');
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM login_failures').all()).results);
    expect(dump).not.toContain('198.51.100.77');
  });
});

describe('password stretching in the browser', () => {
  it('derives the same key for the same account and password', async () => {
    const key = await stretchPassword(' Owner@Example.com', OWNER.password);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await stretchPassword('owner@example.com', OWNER.password)).toBe(key);
  });

  it('derives another key for another account or password', async () => {
    const key = await stretchPassword(OWNER.email, OWNER.password);
    expect(await stretchPassword('other@example.com', OWNER.password)).not.toBe(key);
    expect(await stretchPassword(OWNER.email, `${OWNER.password}!`)).not.toBe(key);
  });
});

describe('what a stranger may send', () => {
  it('is refused, not failed on, when it is not an object', async () => {
    await setup();
    for (const path of ['/api/login', '/api/invites/open', '/api/invites/accept', '/api/reset/open', '/api/reset', '/api/share/site', '/api/share/stats']) {
      expect((await call(path, { body: null })).status, path).toBeLessThan(500);
    }
  });

  it('cannot put a link or a second address in the place of one', async () => {
    const cookie = await setup();
    for (const email of ['https://evil.example/win@x.example', 'n1<victim@example.com>', 'a,b@example.com', 'a@x.example/win']) {
      expect((await call('/api/invites', { cookie, body: { email, role: 'owner' } })).status, email).toBe(400);
    }
    expect((await call('/api/invites', { cookie, body: { email: "o'neil+web_1@sub.example.com", role: 'owner' } })).status).toBe(200);
  });
});
