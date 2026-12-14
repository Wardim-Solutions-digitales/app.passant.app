import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import type { Me } from '../src/shared/types';
import { RESET_TTL, resetToken } from '../src/worker/reset-token';
import { OWNER, call, cookieOf, setup } from './helpers';

const GUEST = 'guest@example.com';
const GUEST_PASSWORD = 'a password of the guest';
const NEW_PASSWORD = 'a brand new password';

const me = async (cookie: string) => (await (await call('/api/me', { cookie })).json()) as Me;
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error];
const login = (email: string, password: string) => call('/api/login', { body: { email, password } });
const change = (cookie: string, current: string, password = NEW_PASSWORD) => call('/api/password', { cookie, body: { current, password } });

/** An owner, and a viewer of the first site; both signed in. */
async function ownerAndViewer(): Promise<{ owner: string; viewer: string }> {
  const owner = await setup('first.example', 'UTC');
  const invited = await call('/api/invites', { cookie: owner, body: { email: GUEST, role: 'viewer', sites: [1] } });
  const { token } = (await invited.json()) as { token: string };
  return { owner, viewer: cookieOf(await call('/api/invites/accept', { body: { token, password: GUEST_PASSWORD } })) };
}

/** The owner asks for a reset link for the viewer, who has id 2. */
async function resetLinkForGuest(owner: string): Promise<string> {
  const response = await call('/api/people/2/reset', { cookie: owner, body: {} });
  if (response.status !== 200) throw new Error(`reset link failed: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { token: string }).token;
}

const useReset = (token: string, password = NEW_PASSWORD) => call('/api/reset', { body: { token, password } });

describe('changing one’s own password', () => {
  it('replaces the old password with the new one', async () => {
    const cookie = await setup();
    expect((await change(cookie, OWNER.password)).status).toBe(200);
    expect((await login(OWNER.email, OWNER.password)).status).toBe(401);
    expect((await login(OWNER.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('keeps this session and signs every other one out', async () => {
    const cookie = await setup();
    const elsewhere = cookieOf(await login(OWNER.email, OWNER.password));
    const response = await change(cookie, OWNER.password);

    expect((await me(cookieOf(response))).user?.email).toBe(OWNER.email);
    expect((await me(elsewhere)).user).toBeNull();
  });

  it('refuses a wrong current password and changes nothing', async () => {
    const cookie = await setup();
    expect(await errorOf(await change(cookie, 'not the password'))).toEqual([403, 'invalid']);
    expect((await login(OWNER.email, OWNER.password)).status).toBe(200);
  });

  it('counts wrong current passwords like failed sign-ins', async () => {
    const cookie = await setup();
    for (let i = 0; i < 5; i++) await change(cookie, 'not the password');
    expect((await change(cookie, OWNER.password)).status).toBe(429);
  });

  it('refuses a short new password', async () => {
    const cookie = await setup();
    expect(await errorOf(await change(cookie, OWNER.password, 'short'))).toEqual([400, 'password']);
  });

  it('needs a session', async () => {
    await setup();
    expect((await change('', OWNER.password)).status).toBe(401);
  });
});

describe('a reset link made by an owner', () => {
  it('tells the holder which account it is for', async () => {
    const { owner } = await ownerAndViewer();
    const response = await call('/api/reset/open', { body: { token: await resetLinkForGuest(owner) } });
    expect(await response.json()).toEqual({ email: GUEST });
  });

  it('sets a new password, signs the holder in and every old session out', async () => {
    const { owner, viewer } = await ownerAndViewer();
    const response = await useReset(await resetLinkForGuest(owner));

    expect(response.status).toBe(200);
    expect((await me(cookieOf(response))).user?.email).toBe(GUEST);
    expect((await me(viewer)).user).toBeNull();
    expect((await login(GUEST, GUEST_PASSWORD)).status).toBe(401);
    expect((await login(GUEST, NEW_PASSWORD)).status).toBe(200);
  });

  it('works only once', async () => {
    const { owner } = await ownerAndViewer();
    const token = await resetLinkForGuest(owner);
    expect((await useReset(token)).status).toBe(200);
    expect(await errorOf(await useReset(token, 'yet another password'))).toEqual([404, 'reset']);
    expect((await call('/api/reset/open', { body: { token } })).status).toBe(404);
  });

  it('stops working once the password has changed another way', async () => {
    const { owner, viewer } = await ownerAndViewer();
    const token = await resetLinkForGuest(owner);
    await change(viewer, GUEST_PASSWORD);
    expect((await useReset(token)).status).toBe(404);
  });

  it('refuses a link that was altered', async () => {
    const { owner } = await ownerAndViewer();
    const token = await resetLinkForGuest(owner);
    // The same signature with another account's id.
    expect((await useReset(token.replace(/^2\./, '1.'))).status).toBe(404);
    expect((await useReset(`${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`)).status).toBe(404);
  });

  it('refuses an expired link', async () => {
    await ownerAndViewer();
    const secret = (await env.DB.prepare("SELECT value FROM settings WHERE key = 'cookie_secret'").first<string>('value'))!;
    const hash = (await env.DB.prepare('SELECT password FROM users WHERE id = 2').first<string>('password'))!;
    const past = Math.floor(Date.now() / 1000) - 1;
    expect((await useReset(await resetToken(secret, 2, hash, past))).status).toBe(404);
  });

  it('refuses a short new password and keeps the link usable', async () => {
    const { owner } = await ownerAndViewer();
    const token = await resetLinkForGuest(owner);
    expect(await errorOf(await useReset(token, 'short'))).toEqual([400, 'password']);
    expect((await useReset(token)).status).toBe(200);
  });

  it('is for owners, about someone else', async () => {
    const { owner, viewer } = await ownerAndViewer();
    expect((await call('/api/people/1/reset', { cookie: viewer, body: {} })).status).toBe(403);
    expect(await errorOf(await call('/api/people/1/reset', { cookie: owner, body: {} }))).toEqual([400, 'self']);
    expect((await call('/api/people/9/reset', { cookie: owner, body: {} })).status).toBe(404);
  });
});

describe('a reset link made from the command line', () => {
  it('lets the owner back in with what the database holds', async () => {
    await setup();
    // What scripts/reset-link.mjs reads through wrangler.
    const secret = (await env.DB.prepare("SELECT value FROM settings WHERE key = 'cookie_secret'").first<string>('value'))!;
    const hash = (await env.DB.prepare('SELECT password FROM users WHERE id = 1').first<string>('password'))!;
    const token = await resetToken(secret, 1, hash, Math.floor(Date.now() / 1000) + RESET_TTL);

    const response = await useReset(token);
    expect(response.status).toBe(200);
    expect((await me(cookieOf(response))).user).toEqual({ email: OWNER.email, role: 'owner' });
  });
});
