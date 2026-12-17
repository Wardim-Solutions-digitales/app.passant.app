/**
 * The read API, for another tool (a client portal, a report): GET /api/v1/...
 * with `Authorization: Bearer <key>`. A key reads every site of the
 * organisation that made it, and nothing else; it changes nothing.
 *
 * Keys are made and deleted by owners, in the dashboard. Only a SHA-256 of a
 * key is stored, so it is shown once.
 */

import type { Context } from 'hono';

import { owner } from './access';
import { type AppEnv, bodyOf, text } from './auth';
import { normalizeDomain } from './ingest';
import type { Range } from '../shared/types';
import { type SiteRow, getBreakdowns, getDays, getDaysOfSites } from './stats';
import { shiftDay, utcDay } from './time';
import { hex } from './visitor';

type AppContext = Context<AppEnv>;

const PREFIX = 'passant_';
const MAX_KEYS = 20;
// A little over a year: enough for a twelve-month report and the month before.
export const MAX_DAYS = 400;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

export async function listKeys(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, hint, created_at AS createdAt, used_day AS usedDay FROM api_keys WHERE org_id = ? ORDER BY id',
  )
    .bind(who.org)
    .all();
  return c.json({ keys: results });
}

export async function createKey(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  const body = await bodyOf(c);
  const name = text(body.name);
  if (name.length < 1 || name.length > 60) return c.json({ error: 'name' }, 400);

  const key = PREFIX + hex(crypto.getRandomValues(new Uint8Array(32)));
  const made = await c.env.DB.prepare(
    `INSERT INTO api_keys (org_id, name, hash, hint, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM api_keys WHERE org_id = ?1) < ${MAX_KEYS}`,
  )
    .bind(who.org, name, await sha256(key), key.slice(-4), nowSeconds())
    .run();
  if (made.meta.changes !== 1) return c.json({ error: 'too_many' }, 400);
  return c.json({ key });
}

export async function deleteKey(c: AppContext): Promise<Response> {
  const who = await owner(c);
  if (who instanceof Response) return who;
  await c.env.DB.prepare('DELETE FROM api_keys WHERE id = ? AND org_id = ?').bind(Number(c.req.param('id')) || 0, who.org).run();
  return c.json({ ok: true });
}

/** The organisation a call's key belongs to, or the answer to send instead. */
export async function keyOrg(c: AppContext): Promise<number | Response> {
  const [, key] = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '') ?? [];
  // shortcut: no rate limit on wrong keys, since a 256-bit key cannot be
  // guessed; add one if bad calls ever cost noticeable reads.
  const row = key?.startsWith(PREFIX)
    ? await c.env.DB.prepare('SELECT id, org_id, used_day FROM api_keys WHERE hash = ?')
        .bind(await sha256(key))
        .first<{ id: number; org_id: number; used_day: string | null }>()
    : null;
  if (!row) return c.json({ error: 'key' }, 401);
  const today = utcDay(nowSeconds());
  // One write a day at most, so an owner can see which keys are still in use.
  if (row.used_day !== today) await c.env.DB.prepare('UPDATE api_keys SET used_day = ? WHERE id = ?').bind(today, row.id).run();
  return row.org_id;
}

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && DAY.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** The days asked for: real days, in order, 400 at most. */
function rangeOf(c: AppContext): Range | Response {
  const from = c.req.query('from');
  const to = c.req.query('to');
  if (!isDay(from) || !isDay(to) || from > to || shiftDay(from, MAX_DAYS - 1) < to) return c.json({ error: 'range' }, 400);
  return { from, to };
}

/** The key's site named in the address, and the days asked for; or the answer to send instead. */
async function siteAndRange(c: AppContext): Promise<{ site: SiteRow; from: string; to: string } | Response> {
  const org = await keyOrg(c);
  if (org instanceof Response) return org;
  const range = rangeOf(c);
  if (range instanceof Response) return range;
  const site = await c.env.DB.prepare('SELECT id, domain, timezone, rolled_day, name FROM sites WHERE domain = ? AND org_id = ?')
    .bind(normalizeDomain(c.req.param('domain') ?? ''), org)
    .first<SiteRow>();
  if (!site) return c.json({ error: 'not_found' }, 404);
  return { site, ...range };
}

/** The sites of an organisation, in domain order, with the first day each has figures for. `more` adds columns of `sites s`. */
export async function orgSites<T = unknown>(db: D1Database, org: number, more = '') {
  const { results } = await db
    .prepare(
      `SELECT id, domain, timezone, rolled_day, name,
              MIN(COALESCE((SELECT MIN(day) FROM sessions WHERE site_id = s.id), '9999'),
                  COALESCE((SELECT MIN(day) FROM stats_daily WHERE site_id = s.id AND dim = 'total'), '9999')) AS firstDay${more}
       FROM sites s WHERE org_id = ? ORDER BY domain`,
    )
    .bind(org)
    .all<SiteRow & { firstDay: string } & T>();
  return results.map((s) => ({ ...s, firstDay: s.firstDay === '9999' ? null : s.firstDay }));
}

export async function apiSites(c: AppContext): Promise<Response> {
  const org = await keyOrg(c);
  if (org instanceof Response) return org;
  const sites = await orgSites(c.env.DB, org);
  return c.json({ sites: sites.map(({ domain, name, timezone, firstDay }) => ({ domain, name: name ?? null, timezone, firstDay })) });
}

/** The closed days of every site of the organisation, for a tool that reads them all each day. */
export async function apiAllDays(c: AppContext): Promise<Response> {
  const org = await keyOrg(c);
  if (org instanceof Response) return org;
  const range = rangeOf(c);
  if (range instanceof Response) return range;
  return c.json({ ...range, sites: await getDaysOfSites(c.env.DB, await orgSites(c.env.DB, org), range, nowSeconds()) });
}

export async function apiDays(c: AppContext): Promise<Response> {
  const asked = await siteAndRange(c);
  if (asked instanceof Response) return asked;
  const { site, from, to } = asked;
  return c.json({ site: { domain: site.domain, timezone: site.timezone }, ...(await getDays(c.env.DB, site, { from, to }, nowSeconds())) });
}

export async function apiBreakdowns(c: AppContext): Promise<Response> {
  const asked = await siteAndRange(c);
  if (asked instanceof Response) return asked;
  const { site, from, to } = asked;
  return c.json({ site: { domain: site.domain, timezone: site.timezone }, ...(await getBreakdowns(c.env.DB, site, { from, to })) });
}
