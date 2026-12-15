/**
 * Who may read what. An owner reads every site of the organisation and decides
 * who else comes in; a viewer reads the sites they were given.
 *
 * People join through an invitation link that the owner passes on: a
 * self-hosted instance has no way to send an email. A forgotten password is
 * handled the same way, with a reset link (reset-token.ts).
 */

import type { Context } from 'hono';

import type { Invite, People, Person, Role } from '../shared/types';
import { type AppEnv, EMAIL, type User, cookieSecret, currentUser, hashPassword, iterationsOf, signIn, text } from './auth';
import { RESET_TTL, checkResetToken, parseResetToken, resetToken } from './reset-token';
import { hex } from './visitor';

type AppContext = Context<AppEnv>;

/** For a query that joins `sites s` to `memberships m`: the sites that member may read. */
export const MAY_READ = `(m.role = 'owner' OR EXISTS (SELECT 1 FROM site_access a WHERE a.user_id = m.user_id AND a.site_id = s.id))`;

const INVITE_TTL = 7 * 24 * 60 * 60;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const bodyOf = async (c: AppContext) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

/** The signed-in owner and their organisation, or the answer to send instead. */
export async function owner(c: AppContext): Promise<{ user: User; org: number } | Response> {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const org = await c.env.DB.prepare("SELECT org_id FROM memberships WHERE user_id = ? AND role = 'owner' ORDER BY org_id LIMIT 1")
    .bind(user.id)
    .first<number>('org_id');
  return org ? { user, org } : c.json({ error: 'forbidden' }, 403);
}

/** The ids, sorted, if each one is a site of the organisation; null otherwise. */
async function ownSites(db: D1Database, org: number, value: unknown): Promise<number[] | null> {
  if (!Array.isArray(value) || !value.every((id) => Number.isInteger(id))) return null;
  const ids = [...new Set(value as number[])].sort((a, b) => a - b);
  if (ids.length === 0) return ids;
  const found = await db
    .prepare('SELECT COUNT(*) AS n FROM sites JOIN json_each(?1) j ON j.value = sites.id WHERE sites.org_id = ?2')
    .bind(JSON.stringify(ids), org)
    .first<number>('n');
  return found === ids.length ? ids : null;
}

/** Give a user these sites of the organisation, whatever they had before. */
const grant = (db: D1Database, org: number, sites: number[], who: string, bound: unknown) => [
  db.prepare(`DELETE FROM site_access WHERE user_id IN (${who}) AND site_id IN (SELECT id FROM sites WHERE org_id = ?2)`).bind(bound, org),
  db
    .prepare(
      `INSERT INTO site_access (user_id, site_id)
       SELECT u.id, s.id FROM (${who}) u JOIN json_each(?3) j JOIN sites s ON s.id = j.value AND s.org_id = ?2`,
    )
    .bind(bound, org, JSON.stringify(sites)),
];

export async function listPeople(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;

  const [people, invites] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT u.id, u.email, m.role,
              (SELECT json_group_array(site_id) FROM (SELECT site_id FROM site_access WHERE user_id = u.id ORDER BY site_id)) AS sites
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY u.id`,
    ).bind(who.org),
    c.env.DB.prepare('SELECT email, role, sites, expires_at AS expiresAt FROM invites WHERE org_id = ? AND expires_at > ? ORDER BY email').bind(
      who.org,
      nowSeconds(),
    ),
  ]);
  const parsed = <T>(rows: Array<Record<string, unknown>>) => rows.map((row) => ({ ...row, sites: JSON.parse(row.sites as string) as number[] })) as T[];
  return c.json<People>({ people: parsed<Person>(people!.results), invites: parsed<Invite>(invites!.results) });
}

/** Create an invitation and hand its token to the owner. The token is shown once. */
export async function createInvite(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const db = c.env.DB;
  const body = await bodyOf(c);

  const email = text(body.email).toLowerCase();
  if (!EMAIL.test(email) || email.length > 255) return c.json({ error: 'email' }, 400);
  const role = body.role as Role;
  if (role !== 'owner' && role !== 'viewer') return c.json({ error: 'role' }, 400);
  const sites = role === 'owner' ? [] : await ownSites(db, who.org, body.sites);
  if (!sites || (role === 'viewer' && sites.length === 0)) return c.json({ error: 'sites' }, 400);
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return c.json({ error: 'email_taken' }, 409);

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  // shortcut: one open invitation per address on the whole instance, which is
  // right for one organisation; scope it by organisation before SaaS mode.
  await db
    .prepare('INSERT OR REPLACE INTO invites (token_hash, org_id, email, role, sites, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), who.org, email, role, JSON.stringify(sites), nowSeconds() + INVITE_TTL)
    .run();
  return c.json({ token });
}

export async function cancelInvite(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const email = text((await bodyOf(c)).email).toLowerCase();
  await c.env.DB.prepare('DELETE FROM invites WHERE email = ? AND org_id = ?').bind(email, who.org).run();
  return c.json({ ok: true });
}

const openInvite = async (db: D1Database, token: unknown) =>
  db
    .prepare('SELECT token_hash, org_id, email, role, sites FROM invites WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256(text(token)), nowSeconds())
    .first<{ token_hash: string; org_id: number; email: string; role: Role; sites: string }>();

/** Who an invitation is for, so the page can say so before a password is chosen. */
export async function readInvite(c: AppContext): Promise<Response> {
  const invite = await openInvite(c.env.DB, (await bodyOf(c)).token);
  return invite ? c.json({ email: invite.email }) : c.json({ error: 'invite' }, 404);
}

/** Turn an invitation into an account, and sign that account in. Works once. */
export async function acceptInvite(c: AppContext): Promise<Response> {
  const db = c.env.DB;
  const body = await bodyOf(c);
  // As at setup: the dashboard sends a stretched key, this guards direct calls.
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 10 || password.length > 200) return c.json({ error: 'password' }, 400);

  const invite = await openInvite(db, body.token);
  const secret = await cookieSecret(db);
  if (!invite || !secret) return c.json({ error: 'invite' }, 404);

  const account = 'SELECT id FROM users WHERE email = ?1';
  try {
    // One transaction: if the same link is used twice at once, the second
    // account collides on the address and nothing of it is kept.
    await db.batch([
      // SQLite gives the number of someone removed to the next account: a random
      // version keeps their old session from opening it.
      db.prepare('INSERT INTO users (email, password, created_at, token_version) VALUES (?, ?, ?, 1 + abs(random() % 1000000000000))').bind(
        invite.email,
        await hashPassword(password, iterationsOf(c.env)),
        nowSeconds(),
      ),
      db.prepare(`INSERT INTO memberships (user_id, org_id, role) SELECT id, ?2, ?3 FROM users WHERE email = ?1`).bind(invite.email, invite.org_id, invite.role),
      ...grant(db, invite.org_id, JSON.parse(invite.sites) as number[], account, invite.email),
      db.prepare('DELETE FROM invites WHERE token_hash = ?').bind(invite.token_hash),
    ]);
  } catch (error) {
    if (/constraint/i.test(String(error))) return c.json({ error: 'invite' }, 404);
    throw error;
  }

  const user = await db.prepare('SELECT id, token_version FROM users WHERE email = ?').bind(invite.email).first<{ id: number; token_version: number }>();
  await signIn(c, secret, user!);
  return c.json({ ok: true });
}

/** The role of someone else in the owner's organisation, or the answer to send instead. */
async function member(c: AppContext): Promise<{ id: number; org: number; role: Role; self: boolean } | Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const id = Number(c.req.param('id')) || 0;
  const role = await c.env.DB.prepare('SELECT role FROM memberships WHERE user_id = ? AND org_id = ?').bind(id, who.org).first<Role>('role');
  return role ? { id, org: who.org, role, self: id === who.user.id } : c.json({ error: 'not_found' }, 404);
}

/** Change the sites a viewer reads. */
export async function updatePerson(c: AppContext): Promise<Response> {
  const target = await member(c);
  if (target instanceof Response) return target;
  if (target.role !== 'viewer') return c.json({ error: 'role' }, 400);
  const sites = await ownSites(c.env.DB, target.org, (await bodyOf(c)).sites);
  if (!sites || sites.length === 0) return c.json({ error: 'sites' }, 400);

  await c.env.DB.batch(grant(c.env.DB, target.org, sites, 'SELECT id FROM users WHERE id = ?1', target.id));
  return c.json({ ok: true });
}

/** Take someone out. Their account goes with it, so their session stops at once. */
export async function removePerson(c: AppContext): Promise<Response> {
  const target = await member(c);
  if (target instanceof Response) return target;
  // Otherwise the last owner could lock the instance for good.
  if (target.self) return c.json({ error: 'self' }, 400);

  const db = c.env.DB;
  await db.batch([
    ...grant(db, target.org, [], 'SELECT id FROM users WHERE id = ?1', target.id),
    db.prepare('DELETE FROM memberships WHERE user_id = ? AND org_id = ?').bind(target.id, target.org),
    db.prepare('DELETE FROM users WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = ?1)').bind(target.id),
  ]);
  return c.json({ ok: true });
}

/** A link that lets someone else of the organisation choose a new password. Shown once. */
export async function createReset(c: AppContext): Promise<Response> {
  const target = await member(c);
  if (target instanceof Response) return target;
  // One's own password is changed from the account page, with the current one.
  if (target.self) return c.json({ error: 'self' }, 400);
  const db = c.env.DB;
  const hash = (await db.prepare('SELECT password FROM users WHERE id = ?').bind(target.id).first<string>('password'))!;
  return c.json({ token: await resetToken((await cookieSecret(db))!, target.id, hash, nowSeconds() + RESET_TTL) });
}

/** The account a reset link is for, if the link still works. */
async function openReset(db: D1Database, token: unknown): Promise<{ id: number; email: string; password: string; token_version: number } | null> {
  const claimed = parseResetToken(token);
  const secret = await cookieSecret(db);
  if (!claimed || !secret) return null;
  const user = await db
    .prepare('SELECT id, email, password, token_version FROM users WHERE id = ?')
    .bind(claimed.id)
    .first<{ id: number; email: string; password: string; token_version: number }>();
  return user && (await checkResetToken(token as string, secret, user.password, nowSeconds())) ? user : null;
}

/** Who a reset link is for, so the page can say so before a password is chosen. */
export async function readReset(c: AppContext): Promise<Response> {
  const user = await openReset(c.env.DB, (await bodyOf(c)).token);
  return user ? c.json({ email: user.email }) : c.json({ error: 'reset' }, 404);
}

/** Set the new password, end every session of the account, and sign the holder in. */
export async function acceptReset(c: AppContext): Promise<Response> {
  const db = c.env.DB;
  const body = await bodyOf(c);
  // As at setup: the dashboard sends a stretched key, this guards direct calls.
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 10 || password.length > 200) return c.json({ error: 'password' }, 400);

  const user = await openReset(db, body.token);
  if (!user) return c.json({ error: 'reset' }, 404);
  // Only if the password is still the one the link was made for: of two
  // uses at once, the second changes nothing.
  const done = await db
    .prepare('UPDATE users SET password = ?, token_version = token_version + 1 WHERE id = ? AND password = ?')
    .bind(await hashPassword(password, iterationsOf(c.env)), user.id, user.password)
    .run();
  if (done.meta.changes !== 1) return c.json({ error: 'reset' }, 404);

  await signIn(c, (await cookieSecret(db))!, { id: user.id, token_version: user.token_version + 1 });
  return c.json({ ok: true });
}

/** Called by the cron: an expired link opens nothing, so its row can go. */
export async function pruneInvites(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM invites WHERE expires_at <= ?').bind(now).run();
}
