/**
 * Reading statistics, and folding finished days into stats_daily.
 *
 * Both use the same SQL to turn sessions into per-day rows (`fromSessions`).
 * The cron stores those rows for closed days; a read takes stored rows up to
 * the site's `rolled_day` and computes the rest on the fly. A figure is
 * therefore the same before and after its day is folded.
 */

import { DIMENSIONS, type Dimension, type Metrics, type Overview, type Period, type Row, type Stats } from '../shared/types';
import { SESSION_GAP } from './ingest';
import { localParts, shiftDay } from './time';

export interface SiteRow {
  id: number;
  domain: string;
  timezone: string;
  rolled_day: string;
}

type Dim = Dimension | 'total' | 'hour';

/** Where each dimension's value comes from on a session row. */
const SOURCES: Record<Dim, { val: string; from?: string; where?: string; pageviews?: string }> = {
  total: { val: "''" },
  hour: { val: "printf('%02d', hour)" },
  page: { val: 'j.key', from: ', json_each(sessions.paths) AS j', pageviews: 'SUM(j.value)' },
  entry: { val: 'entry_path' },
  exit: { val: 'exit_path' },
  // An empty referrer is kept: it is the "direct" row.
  referrer: { val: 'referrer' },
  utm_source: { val: 'utm_source', where: "utm_source <> ''" },
  utm_medium: { val: 'utm_medium', where: "utm_medium <> ''" },
  utm_campaign: { val: 'utm_campaign', where: "utm_campaign <> ''" },
  country: { val: 'country', where: "country <> ''" },
  browser: { val: 'browser' },
  os: { val: 'os' },
  device: { val: 'device' },
  event: { val: 'j.key', from: ', json_each(sessions.event_names) AS j', pageviews: 'SUM(j.value)' },
};

const ALL_DIMS = Object.keys(SOURCES) as Dim[];
const COLUMNS = 'day, val, visitors, sessions, pageviews, bounces, duration';
const SUMS =
  'COALESCE(SUM(visitors), 0) AS visitors, COALESCE(SUM(sessions), 0) AS sessions, COALESCE(SUM(pageviews), 0) AS pageviews, COALESCE(SUM(bounces), 0) AS bounces, COALESCE(SUM(duration), 0) AS duration';

/** Per-day rows of one dimension, computed from sessions. ?1 site, ?2..?3 days. */
function fromSessions(dim: Dim, extraWhere = ''): string {
  const source = SOURCES[dim];
  return `SELECT day, ${source.val} AS val,
            COUNT(DISTINCT visitor) AS visitors,
            COUNT(*) AS sessions,
            ${source.pageviews ?? 'SUM(pageviews)'} AS pageviews,
            SUM(pageviews <= 1 AND events = 0) AS bounces,
            SUM(last_ts - start_ts) AS duration
          FROM sessions${source.from ?? ''}
          WHERE site_id = ?1 AND day BETWEEN ?2 AND ?3
            ${source.where ? `AND ${source.where}` : ''} ${extraWhere}
          GROUP BY day, val`;
}

/** Per-day rows of one dimension: stored up to ?4 (rolled_day), live after it. */
function rows(dim: Dim): string {
  return `SELECT ${COLUMNS} FROM stats_daily
          WHERE site_id = ?1 AND dim = '${dim}' AND day BETWEEN ?2 AND ?3 AND day <= ?4
          UNION ALL
          SELECT ${COLUMNS} FROM (${fromSessions(dim, 'AND day > ?4')})`;
}

// shortcut: the first 100 values of each table, read in one request so the
// tabs of a site switch without waiting; page the lists if a site needs more.
const TOP = 100;

export function resolvePeriod(period: Period, timezone: string, now: number): { from: string; to: string } {
  const to = localParts(timezone, now).day;
  return { from: shiftDay(to, period === 'today' ? 0 : period === '7d' ? -6 : -29), to };
}

/** The points of a chart: the 24 hours of a single day, else each day. */
const ticksOf = (period: Period, from: string) =>
  period === 'today'
    ? Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
    : Array.from({ length: period === '7d' ? 7 : 30 }, (_, i) => shiftDay(from, i));

const EVENTS = `SELECT COALESCE(SUM(pageviews), 0) AS events FROM (${rows('event')})`;

export async function getStats(db: D1Database, site: SiteRow, period: Period, now: number): Promise<Stats> {
  const { from, to } = resolvePeriod(period, site.timezone, now);
  const hourly = from === to;
  const range = [site.id, from, to, site.rolled_day];

  // One batch, one round trip to D1.
  const [totals, series, live, events, ...breakdowns] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${SUMS} FROM (${rows('total')})`).bind(...range),
    db
      .prepare(
        `SELECT ${hourly ? 'val' : 'day'} AS t, SUM(visitors) AS visitors, SUM(pageviews) AS pageviews
         FROM (${rows(hourly ? 'hour' : 'total')}) GROUP BY t`,
      )
      .bind(...range),
    db
      .prepare('SELECT COUNT(DISTINCT visitor) AS live FROM sessions WHERE site_id = ?1 AND day IN (?2, ?3) AND last_ts >= ?4')
      .bind(site.id, to, shiftDay(to, -1), now - 300),
    db.prepare(EVENTS).bind(...range),
    ...DIMENSIONS.map((dim) =>
      db
        .prepare(`SELECT val, ${SUMS} FROM (${rows(dim)}) GROUP BY val ORDER BY visitors DESC, pageviews DESC, val LIMIT ${TOP}`)
        .bind(...range),
    ),
  ]);

  const points = new Map((series!.results as Array<{ t: string; visitors: number; pageviews: number }>).map((p) => [p.t, p]));
  const ticks = ticksOf(period, from);

  return {
    site: { id: site.id, domain: site.domain, timezone: site.timezone },
    period,
    from,
    to,
    live: (live!.results[0]?.live as number | undefined) ?? 0,
    totals: totals!.results[0] as unknown as Metrics,
    events: (events!.results[0]?.events as number | undefined) ?? 0,
    series: ticks.map((t) => ({ t, visitors: points.get(t)?.visitors ?? 0, pageviews: points.get(t)?.pageviews ?? 0 })),
    breakdowns: Object.fromEntries(DIMENSIONS.map((dim, i) => [dim, breakdowns[i]!.results as unknown as Row[]])) as Stats['breakdowns'],
  };
}

/**
 * Everything about one site in a single statement, one row per piece: its
 * days (`total`), its hours when the period is one day, its events and who is
 * there now. ?1 site, ?2..?3 days, ?4 rolled_day, ?5 the day before, ?6 five
 * minutes ago.
 */
const summary = (hourly: boolean) => `
  SELECT 'total' AS k, day AS t, SUM(visitors) AS visitors, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews
    FROM (${rows('total')}) GROUP BY day
  ${hourly ? `UNION ALL SELECT 'hour', val, SUM(visitors), 0, 0 FROM (${rows('hour')}) GROUP BY val` : ''}
  UNION ALL SELECT 'event', '', 0, 0, events FROM (${EVENTS})
  UNION ALL SELECT 'live', '', COUNT(DISTINCT visitor), 0, 0 FROM sessions
    WHERE site_id = ?1 AND day IN (?3, ?5) AND last_ts >= ?6`;

/** The headline figures of every site the user can see, in name order. */
export async function getOverview(db: D1Database, userId: number, period: Period, now: number): Promise<Overview> {
  const { results: sites } = await db
    .prepare(
      `SELECT s.id, s.domain, s.timezone, s.rolled_day FROM sites s
       JOIN memberships m ON m.org_id = s.org_id
       WHERE m.user_id = ? ORDER BY s.domain`,
    )
    .bind(userId)
    .all<SiteRow>();
  if (sites.length === 0) return { period, sites: [] };

  const hourly = period === 'today';
  const ranges = sites.map((site) => resolvePeriod(period, site.timezone, now));
  // One statement per site in one batch, which D1 counts as a single query.
  // shortcut: not measured beyond thirty sites; page this list if it gets slow.
  const pieces = await db.batch<{ k: string; t: string; visitors: number; sessions: number; pageviews: number }>(
    sites.map((site, i) =>
      db.prepare(summary(hourly)).bind(site.id, ranges[i]!.from, ranges[i]!.to, site.rolled_day, shiftDay(ranges[i]!.to, -1), now - 300),
    ),
  );

  return {
    period,
    sites: sites.map((site, i) => {
      const rowsOf = (k: string) => pieces[i]!.results.filter((row) => row.k === k);
      const days = rowsOf('total');
      const points = new Map((hourly ? rowsOf('hour') : days).map((row) => [row.t, row.visitors]));
      const sum = (key: 'visitors' | 'sessions' | 'pageviews') => days.reduce((total, row) => total + row[key], 0);
      return {
        site: { id: site.id, domain: site.domain, timezone: site.timezone },
        live: rowsOf('live')[0]?.visitors ?? 0,
        visitors: sum('visitors'),
        sessions: sum('sessions'),
        pageviews: sum('pageviews'),
        events: rowsOf('event')[0]?.pageviews ?? 0,
        series: ticksOf(period, ranges[i]!.from).map((t) => points.get(t) ?? 0),
      };
    }),
  };
}

// shortcut: at most this many days folded per run, so the batch stays far
// from D1's 30-second limit; the next hourly run takes the rest. Raise it if
// an instance follows more than forty sites.
const MAX_FOLDS = 40;

/**
 * Fold finished local days into stats_daily, oldest first, for every site.
 *
 * A day is folded only when it is over in the site's time zone *and* none of
 * its sessions can still receive events, so a folded day never changes.
 * Returns the number of days folded.
 */
export async function rollup(db: D1Database, now: number): Promise<number> {
  // Every site's unfolded days in one query: the Workers free plan allows 50
  // D1 queries per invocation, and a query per site would spend them at 25 sites.
  const { results: days } = await db
    .prepare(
      `SELECT sites.id, sites.timezone, s.day, MAX(s.last_ts) AS last
       FROM sites JOIN sessions s ON s.site_id = sites.id AND s.day > sites.rolled_day
       GROUP BY sites.id, s.day ORDER BY sites.id, s.day`,
    )
    .all<{ id: number; timezone: string; day: string; last: number }>();

  const folds: Array<{ id: number; day: string }> = [];
  let waiting = 0;
  for (const { id, timezone, day, last } of days) {
    if (folds.length === MAX_FOLDS) break;
    if (id === waiting || day >= localParts(timezone, now).day) continue;
    // A session of that day is still open; the site's later days must wait their turn.
    if (last >= now - SESSION_GAP) waiting = id;
    else folds.push({ id, day });
  }
  if (folds.length === 0) return 0;

  // One batch, which counts as one query: every day is folded or none is.
  await db.batch(
    folds.flatMap(({ id, day }) => [
      ...ALL_DIMS.map((dim) =>
        db
          .prepare(
            `INSERT OR REPLACE INTO stats_daily (site_id, dim, ${COLUMNS})
             SELECT ?1, '${dim}', ${COLUMNS} FROM (${fromSessions(dim)})`,
          )
          .bind(id, day, day),
      ),
      db.prepare('UPDATE sites SET rolled_day = ?2 WHERE id = ?1').bind(id, day),
    ]),
  );
  return folds.length;
}
