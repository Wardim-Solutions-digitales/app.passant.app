/**
 * What an owner does with a site once it exists: change its time zone and name, delete
 * it, and give it a public link; and what that link opens, for anyone.
 */

import type { Context } from 'hono';

import { DIMENSIONS, type Dimension, type Filters, MAX_SITE_NAME, PERIODS, type Period } from '../shared/types';
import { MAY_READ, owner } from './access';
import { type AppEnv, bodyOf, currentUser, sourceOf, text } from './auth';
import { GOALS, type SiteRow, type getOrigins, type getStats } from './stats';
import { isTimezone, localParts, shiftDay } from './time';
import { hex } from './visitor';

type AppContext = Context<AppEnv>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A site of the signed-in owner's organisation, or the answer to send instead. */
export async function ownSite(c: AppContext): Promise<{ id: number; domain: string; rolled_day: string } | Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const site = await c.env.DB.prepare('SELECT id, domain, rolled_day FROM sites WHERE id = ? AND org_id = ?')
    .bind(Number(c.req.param('id')) || 0, who.org)
    .first<{ id: number; domain: string; rolled_day: string }>();
  return site ?? c.json({ error: 'not_found' }, 404);
}

/** A site's name as sent: undefined when none was sent, null to have none, false when it cannot be one. */
export function nameOf(value: unknown): string | null | undefined | false {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return false;
  const name = value.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return name.length > MAX_SITE_NAME ? false : name || null;
}

/** A new time zone, and a name if one is sent. Days already counted stay in the zone they were counted in. */
export async function updateSite(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  const body = await bodyOf(c);
  const timezone = text(body.timezone);
  if (!isTimezone(timezone)) return c.json({ error: 'timezone' }, 400);
  const name = nameOf(body.name);
  if (name === false) return c.json({ error: 'site_name' }, 400);

  // In a zone behind the old one, new visits can land on a day already folded
  // into stats_daily: open that day again, the cron folds it anew from sessions.
  const lastClosed = shiftDay(localParts(timezone, nowSeconds()).day, -1);
  const rolled = site.rolled_day > lastClosed ? lastClosed : site.rolled_day;
  await c.env.DB.prepare('UPDATE sites SET timezone = ?1, rolled_day = ?2, name = IIF(?4, ?5, name) WHERE id = ?3')
    .bind(timezone, rolled, site.id, name === undefined ? 0 : 1, name ?? null)
    .run();
  return c.json({ ok: true });
}

/** Delete a site and everything counted for it. The caller checks whose it is. */
export async function eraseSite(db: D1Database, id: number): Promise<void> {
  // shortcut: every deleted row counts as a D1 write (100,000 a day on the free
  // plan), so a site with a very long history may need a quieter day; batch by
  // day if that ever bites.
  await db.batch(
    ['sessions', 'stats_daily', 'site_access', 'goals', 'favorites', 'site_icons', 'sites'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE ${table === 'sites' ? 'id' : 'site_id'} = ?`).bind(id),
    ),
  );
}

/** Mark a site as a favourite of whoever reads it (PUT), or take the mark off (DELETE). */
export async function favorite(c: AppContext): Promise<Response> {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = Number(c.req.param('id')) || 0;
  const site = await c.env.DB.prepare(`SELECT s.id FROM sites s JOIN memberships m ON m.org_id = s.org_id WHERE s.id = ? AND m.user_id = ? AND ${MAY_READ}`)
    .bind(id, user.id)
    .first();
  if (!site) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare(c.req.method === 'PUT' ? 'INSERT OR IGNORE INTO favorites (user_id, site_id) VALUES (?, ?)' : 'DELETE FROM favorites WHERE user_id = ? AND site_id = ?')
    .bind(user.id, id)
    .run();
  return c.json({ ok: true });
}

/** The site and everything counted for it. Cannot be undone. */
export async function deleteSite(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  await eraseSite(c.env.DB, site.id);
  return c.json({ ok: true });
}

/** A new public link, which replaces the previous one. */
export async function shareSite(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await c.env.DB.prepare('UPDATE sites SET share_token = ? WHERE id = ?').bind(token, site.id).run();
  return c.json({ token });
}

export async function unshareSite(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  await c.env.DB.prepare('UPDATE sites SET share_token = NULL WHERE id = ?').bind(site.id).run();
  return c.json({ ok: true });
}

/** The site a public link opens, after a per-address brake: the link needs no account. */
async function sharedSite(c: AppContext, token: unknown): Promise<SiteRow | Response> {
  if (c.env.EVENTS && !(await c.env.EVENTS.limit({ key: `share:${sourceOf(c)}` })).success) return c.json({ error: 'too_many_requests' }, 429);
  const value = typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? token : null;
  const site = value
    ? await c.env.DB.prepare(`SELECT s.id, s.domain, s.timezone, s.rolled_day, s.name, ${GOALS} FROM sites s WHERE s.share_token = ?`).bind(value).first<SiteRow>()
    : null;
  return site ?? c.json({ error: 'share' }, 404);
}

export async function readShared(c: AppContext): Promise<Response> {
  const site = await sharedSite(c, (await bodyOf(c)).token);
  if (site instanceof Response) return site;
  // The page has no account to fetch the icon with: it comes inside the answer.
  const icon = await c.env.DB.prepare('SELECT type, body FROM site_icons WHERE site_id = ? AND body IS NOT NULL').bind(site.id).first<{ type: string; body: ArrayBuffer | number[] }>();
  return c.json({ site: { id: site.id, domain: site.domain, timezone: site.timezone, name: site.name, ...(icon ? { iconData: `data:${icon.type};base64,${base64(new Uint8Array(icon.body))}` } : {}) } });
}

function base64(bytes: Uint8Array): string {
  let text = '';
  // In slices: spreading 100 kB at once would overflow the call stack.
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

/** The same figures as for an account (app.ts), opened by the link. */
export const sharedFigures = (read: typeof getStats | typeof getOrigins) => async (c: AppContext): Promise<Response> => {
  const body = await bodyOf(c);
  const site = await sharedSite(c, body.token);
  if (site instanceof Response) return site;
  const period = body.period as Period;
  if (!PERIODS.includes(period)) return c.json({ error: 'period' }, 400);
  const given = body.filters ?? {};
  if (typeof given !== 'object' || Array.isArray(given)) return c.json({ error: 'filter' }, 400);
  const filters = filtersFrom(given as Record<string, unknown>);
  if (!filters) return c.json({ error: 'filter' }, 400);
  return c.json(await read(c.env.DB, site, period, nowSeconds(), filters));
};

/** Filters as sent, if every key is a dimension and every value a short string; null otherwise. */
export function filtersFrom(given: Record<string, unknown>): Filters | null {
  const filters: Filters = {};
  for (const [dim, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (!DIMENSIONS.includes(dim as Dimension) || typeof value !== 'string' || value.length > 1000) return null;
    filters[dim as Dimension] = value;
  }
  return filters;
}
