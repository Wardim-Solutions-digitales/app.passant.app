/**
 * Event ingestion.
 *
 * One event is one SQL statement: it extends the visitor's open session or
 * starts a new one. That keeps the cost at one row written per event, and
 * makes sessions, entry/exit pages and live numbers true the moment an event
 * lands, with no raw event table to roll up.
 */

import { localParts, shiftDay, utcDay } from './time';
import { isBot, parseUa } from './ua';
import { dailySalts, visitorHash } from './visitor';

/** A session ends after this many seconds without an event. */
export const SESSION_GAP = 1800;

const MAX_BODY = 4096;
// Small on purpose: these bound what an anonymous request can make a row weigh.
const MAX_PATH = 256;
const MAX_FIELD = 255;
const MAX_TAG = 64;
// Beyond this many pageviews (or events) a session keeps counting but stops
// listing them per path, so a runaway client cannot grow a row without bound.
const MAX_LISTED = 100;

// ?1 site  ?2 local day  ?3 visitor  ?4 now  ?5 local hour  ?6 path
// ?7 referrer  ?8-?10 utm  ?11 country  ?12 browser  ?13 os  ?14 device
// ?15 1 for a pageview, 0 for a custom event  ?16 event name
// ?17 visitor hash under yesterday's salt  ?18 previous local day  ?19 domain
//
// The open session may have started yesterday (local day ?18) or under
// yesterday's salt (?17); either way it is continued under its own key.
const jsonKey = (param: string) => `'$.' || json_quote(${param})`;
const bump = (column: string, param: string) =>
  `json_set(${column}, ${jsonKey(param)}, COALESCE(json_extract(${column}, ${jsonKey(param)}), 0) + 1)`;

const UPSERT = `
INSERT INTO sessions (site_id, day, visitor, start_ts, last_ts, hour, entry_path, exit_path,
                      referrer, utm_source, utm_medium, utm_campaign, country, browser, os, device,
                      pageviews, events, paths, event_names)
SELECT ?1, COALESCE(open.day, ?2), COALESCE(open.visitor, ?3), COALESCE(open.start_ts, ?4), ?4, ?5, ?6, ?6,
       ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
       ?15, 1 - ?15,
       CASE WHEN ?15 = 1 THEN json_object(?6, 1) ELSE '{}' END,
       CASE WHEN ?15 = 1 THEN '{}' ELSE json_object(?16, 1) END
FROM (SELECT 1) LEFT JOIN (
  SELECT day, visitor, start_ts FROM sessions
  WHERE site_id = ?1 AND day IN (?2, ?18) AND visitor IN (?3, ?17) AND last_ts >= ?4 - ${SESSION_GAP}
  ORDER BY last_ts DESC LIMIT 1
) AS open
-- Not for a site deleted since it was looked up: its number may be another site's by now.
WHERE EXISTS (SELECT 1 FROM sites WHERE id = ?1 AND domain = ?19)
ON CONFLICT (site_id, day, visitor, start_ts) DO UPDATE SET
  last_ts = MAX(last_ts, excluded.last_ts),
  exit_path = CASE WHEN excluded.pageviews = 1 THEN excluded.exit_path ELSE exit_path END,
  paths = CASE WHEN excluded.pageviews = 1 AND pageviews < ${MAX_LISTED} THEN ${bump('paths', '?6')} ELSE paths END,
  event_names = CASE WHEN excluded.events = 1 AND events < ${MAX_LISTED} THEN ${bump('event_names', '?16')} ELSE event_names END,
  pageviews = pageviews + excluded.pageviews,
  events = events + excluded.events`;

interface SiteRef {
  id: number;
  timezone: string;
}

// Site lookups are cached per isolate for a minute: it saves a D1 round trip
// on every event, and a new site still works immediately (misses are not cached).
const SITE_TTL = 60_000;
const sites = new Map<string, SiteRef & { until: number }>();

async function findSite(db: D1Database, domain: string, nowMs: number): Promise<SiteRef | null> {
  const hit = sites.get(domain);
  if (hit && hit.until > nowMs) return hit;

  const row = await db.prepare('SELECT id, timezone FROM sites WHERE domain = ?').bind(domain).first<SiteRef>();
  if (!row) return null;
  if (sites.size > 1000) sites.clear();
  sites.set(domain, { ...row, until: nowMs + SITE_TTL });
  return row;
}

const reply = (status: number, message?: string) =>
  new Response(message ?? null, { status, headers: { 'cache-control': 'no-store' } });

const clamp = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);

/** `"` and `\` would need escaping inside a JSON path, so they never get in. */
const plain = (value: string) => value.replace(/["\\\u0000-\u001f]/g, '');

export const normalizeDomain = (host: string) => clamp(host.trim().toLowerCase().replace(/^www\./, ''), MAX_FIELD);

/** The domain in what someone typed: people paste full addresses, only the host is kept. */
export const domainFrom = (typed: string) => normalizeDomain(typed.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, ''));

export function normalizePath(pathname: string): string {
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return clamp(plain(trimmed) || '/', MAX_PATH);
}

/** An event's name as it is stored; '' if nothing is left of it. */
export const normalizeEvent = (name: string) => clamp(plain(name).trim(), MAX_TAG);

/** Only the referring host is kept: full URLs carry search terms and tokens. */
function referrerHost(referrer: unknown, siteDomain: string): string {
  if (typeof referrer !== 'string' || referrer === '') return '';
  try {
    const host = normalizeDomain(new URL(referrer).hostname);
    return host === siteDomain ? '' : host;
  } catch {
    return '';
  }
}

export async function collect(db: D1Database, request: Request, nowMs: number): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return reply(413, 'payload too large');

  let payload: { n?: unknown; u?: unknown; r?: unknown };
  try {
    payload = JSON.parse(raw);
  } catch {
    return reply(400, 'invalid payload');
  }
  if (typeof payload !== 'object' || payload === null || typeof payload.u !== 'string') {
    return reply(400, 'invalid payload');
  }

  const userAgent = request.headers.get('user-agent') ?? '';
  // Bots are dropped before any query so they never touch the row budget.
  if (isBot(userAgent)) return reply(204);

  let url: URL;
  try {
    url = new URL(payload.u);
  } catch {
    return reply(400, 'invalid url');
  }

  const domain = normalizeDomain(url.hostname);
  // Browsers add an Origin header to the beacon. If it names another site,
  // some other page is trying to write into this site's statistics.
  const origin = request.headers.get('origin');
  if (origin && normalizeDomain(URL.parse(origin)?.hostname ?? '') !== domain) return reply(403, 'origin mismatch');

  const site = await findSite(db, domain, nowMs);
  // A clear 404 is worth the enumeration risk: a domain mismatch is the usual
  // reason a freshly pasted snippet shows nothing.
  if (!site) return reply(404, `site not registered: ${domain}`);

  const now = Math.floor(nowMs / 1000);
  const today = utcDay(now);
  const salts = await dailySalts(db, today, shiftDay(today, -1));
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const visitor = await visitorHash(salts.salt, site.id, ip, userAgent);
  const previousVisitor = salts.previous ? await visitorHash(salts.previous, site.id, ip, userAgent) : '';

  const local = localParts(site.timezone, now);
  const { browser, os, device } = parseUa(userAgent);
  const isPageview = typeof payload.n !== 'string' || payload.n === '' || payload.n === 'pageview';
  const name = isPageview ? '' : normalizeEvent(String(payload.n)) || 'event';
  const utm = (key: string) => clamp(url.searchParams.get(key) ?? '', MAX_TAG);
  const country = (request.cf?.country as string | undefined) ?? '';

  const stored = await db
    .prepare(UPSERT)
    .bind(
      site.id,
      local.day,
      visitor,
      now,
      local.hour,
      normalizePath(url.pathname),
      referrerHost(payload.r, domain),
      utm('utm_source'),
      utm('utm_medium'),
      utm('utm_campaign'),
      clamp(country, 8),
      browser,
      os,
      device,
      isPageview ? 1 : 0,
      name,
      previousVisitor,
      shiftDay(local.day, -1),
      domain,
    )
    .run();
  if (!stored.meta.changes) {
    sites.delete(domain);
    return reply(404, `site not registered: ${domain}`);
  }

  return reply(204);
}
