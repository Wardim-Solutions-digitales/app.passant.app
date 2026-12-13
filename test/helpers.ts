import { env } from 'cloudflare:workers';

import { collect } from '../src/worker/ingest';

export const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

export interface Site {
  id: number;
  domain: string;
  timezone: string;
}

let counter = 0;

/** A site on its own organisation. Domains are unique per call on purpose:
 *  the Worker caches site lookups per isolate, across tests. */
export async function seedSite(timezone = 'UTC'): Promise<Site> {
  counter += 1;
  const domain = `site${counter}-${crypto.randomUUID().slice(0, 8)}.example`;
  const org = await env.DB.prepare('INSERT INTO orgs (name, created_at) VALUES (?, 0) RETURNING id')
    .bind(domain)
    .first<{ id: number }>();
  const site = await env.DB.prepare(
    'INSERT INTO sites (org_id, domain, timezone, created_at) VALUES (?, ?, ?, 0) RETURNING id',
  )
    .bind(org!.id, domain, timezone)
    .first<{ id: number }>();
  return { id: site!.id, domain, timezone };
}

export interface HitOptions {
  at: string;
  path?: string;
  name?: string;
  ip?: string;
  ua?: string;
  referrer?: string;
  country?: string;
  query?: string;
  /** The Origin header a browser adds to a cross-site beacon. */
  origin?: string;
}

/** Send one event through the real ingestion code at a chosen instant. */
export function hit(site: Site, o: HitOptions, db: D1Database = env.DB): Promise<Response> {
  const request = new Request('https://passant.test/api/e', {
    method: 'POST',
    headers: { 'user-agent': o.ua ?? CHROME, 'cf-connecting-ip': o.ip ?? '203.0.113.1', ...(o.origin ? { origin: o.origin } : {}) },
    body: JSON.stringify({
      n: o.name ?? 'pageview',
      u: `https://${site.domain}${o.path ?? '/'}${o.query ?? ''}`,
      r: o.referrer ?? '',
    }),
    cf: { country: o.country ?? 'BE' } as never,
  });
  return collect(db, request, Date.parse(o.at));
}

export interface SessionRow {
  site_id: number;
  day: string;
  visitor: string;
  start_ts: number;
  last_ts: number;
  hour: number;
  entry_path: string;
  exit_path: string;
  referrer: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  country: string;
  browser: string;
  os: string;
  device: string;
  pageviews: number;
  events: number;
  paths: string;
  event_names: string;
}

export async function sessionsOf(site: Site): Promise<SessionRow[]> {
  const { results } = await env.DB.prepare(
    'SELECT * FROM sessions WHERE site_id = ? ORDER BY start_ts, visitor',
  )
    .bind(site.id)
    .all<SessionRow>();
  return results;
}

/** The real database, with a running total of what its statements cost. */
export function metered(db: D1Database): { db: D1Database; cost: { written: number; read: number; queries: number } } {
  const cost = { written: 0, read: 0, queries: 0 };
  const real = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = wrapOne(statement);
    real.set(wrapped, statement);
    return wrapped;
  };
  const wrapOne = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        if (property === 'bind') return (...values: unknown[]) => wrap(target.bind(...values));
        if (property === 'run' || property === 'all') {
          return async () => {
            const result = await target[property]();
            cost.written += result.meta.rows_written;
            cost.read += result.meta.rows_read;
            cost.queries += 1;
            return result;
          };
        }
        if (property === 'first') {
          return async (column?: string) => {
            const result = await target.all();
            cost.read += result.meta.rows_read;
            cost.queries += 1;
            const row = (result.results[0] ?? null) as Record<string, unknown> | null;
            return column && row ? row[column] : row;
          };
        }
        return Reflect.get(target, property);
      },
    });
  const proxy = new Proxy(db, {
    get(target, property) {
      if (property === 'prepare') return (sql: string) => wrap(target.prepare(sql));
      if (property === 'batch') {
        // Cloudflare counts a batch as one query against the per-invocation allowance.
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements.map((statement) => real.get(statement) ?? statement));
          for (const result of results) {
            cost.written += result.meta.rows_written;
            cost.read += result.meta.rows_read;
          }
          cost.queries += 1;
          return results;
        };
      }
      return Reflect.get(target, property);
    },
  });
  return { db: proxy, cost };
}

import { app } from '../src/worker/app';

export const ORIGIN = 'https://passant.test';

export interface CallOptions {
  method?: string;
  body?: unknown;
  /** A body sent as is, instead of `body` as JSON. */
  raw?: string;
  cookie?: string;
  headers?: Record<string, string>;
}

/** Call the Worker's HTTP API the way the dashboard does. */
export async function call(path: string, o: CallOptions = {}): Promise<Response> {
  // Like a browser: same-origin requests carry the dashboard's own Origin.
  const headers: Record<string, string> = { 'cf-connecting-ip': '192.0.2.10', origin: ORIGIN };
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  Object.assign(headers, o.headers);
  if (o.cookie) headers.cookie = o.cookie;
  return app.request(
    ORIGIN + path,
    { method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) },
    env,
  );
}

export const OWNER = { email: 'owner@example.com', password: 'correct horse battery' };

/** Run the first-run wizard and return the owner's session cookie. */
export async function setup(domain = 'example.com', timezone = 'Europe/Brussels'): Promise<string> {
  const response = await call('/api/setup', { body: { ...OWNER, domain, timezone } });
  if (response.status !== 200) throw new Error(`setup failed: ${response.status} ${await response.text()}`);
  return cookieOf(response);
}

export function cookieOf(response: Response): string {
  return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
}
