/**
 * Reading statistics, and folding finished days into stats_daily.
 *
 * Both use the same SQL to turn sessions into per-day rows (`fromSessions`).
 * The cron stores those rows for closed days; a read takes stored rows up to
 * the site's `rolled_day` and computes the rest on the fly. A figure is
 * therefore the same before and after its day is folded.
 */

import { DIMENSIONS, type Dimension, type Filters, GOAL_KINDS, type Goal, type GoalFigures, type GoalKind, type Metrics, ORIGINS, type Origin, type OriginRow, type Origins, type Overview, type Period, type Range, type Row, type Stats, type Step } from '../shared/types';
import { MAY_READ } from './access';
import { SESSION_GAP } from './ingest';
import { localParts, monthStart, shiftDay, yearBefore } from './time';

export interface SiteRow {
  id: number;
  domain: string;
  timezone: string;
  rolled_day: string;
  name?: string | null;
  /** The site's goals as JSON, for a row read with `GOALS`. */
  goals?: string;
}

/** For a query on `sites s`: its goals come with the row, so the figures still take one round trip. */
export const GOALS = `(SELECT json_group_array(json_object('id', g.id, 'name', g.name, 'kind', g.kind, 'target', g.target))
  FROM goals g WHERE g.site_id = s.id) AS goals`;

export const goalsOf = (site: SiteRow) => JSON.parse(site.goals ?? '[]') as Goal[];
const kindsOf = (goals: Goal[]) => GOAL_KINDS.filter((kind) => goals.some((goal) => goal.kind === kind));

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
function storedOrLive(dim: Dim): string {
  return `SELECT ${COLUMNS} FROM stats_daily
          WHERE site_id = ?1 AND dim = '${dim}' AND day BETWEEN ?2 AND ?3 AND day <= ?4
          UNION ALL
          SELECT ${COLUMNS} FROM (${fromSessions(dim, 'AND day > ?4')})`;
}

// shortcut: the first 100 values of each table, read in one request so the
// tabs of a site switch without waiting; page the lists if a site needs more.
const TOP = 100;

const DAYS: Partial<Record<Period, number>> = { '7d': 7, '30d': 30, '90d': 90 };

/** What figures are asked over: a named period, or any days. */
export type Asked = Period | Range;

const monthsBetween = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/** The days a period covers today in a time zone, and the days to compare them with. */
export function resolvePeriod(period: Asked, timezone: string, now: number): Range & { previous: Range | null } {
  const today = localParts(timezone, now).day;
  if (typeof period === 'object') {
    const { from } = period;
    // Days to come would be compared with days that are over.
    const to = period.to > today && from <= today ? today : period.to;
    if (from === today) return { from, to, previous: null };
    const next = shiftDay(to, 1);
    const whole = from === monthStart(from) && next === monthStart(next);
    const before = whole ? monthStart(from, -monthsBetween(from, next)) : shiftDay(from, -daysIn({ from, to }));
    return { from, to, previous: { from: before, to: shiftDay(from, -1) } };
  }
  if (period === 'today') return { from: today, to: today, previous: null };
  if (period === 'last_month') {
    const from = monthStart(today, -1);
    return { from, to: shiftDay(monthStart(today), -1), previous: { from: monthStart(today, -2), to: shiftDay(from, -1) } };
  }
  if (period === '12m') {
    const from = monthStart(today, -11);
    return { from, to: today, previous: { from: yearBefore(from), to: yearBefore(today) } };
  }
  const days = DAYS[period]!;
  const from = shiftDay(today, 1 - days);
  return { from, to: today, previous: { from: shiftDay(from, -days), to: shiftDay(from, -1) } };
}

const daysIn = ({ from, to }: Range) => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

/** One point per hour for a single day, per month beyond about three months, else per day. */
const stepOf = (range: Range): Step => (range.from === range.to ? 'hour' : daysIn(range) > 92 ? 'month' : 'day');

/** The points of a chart: the 24 hours of a day, each day, or each month. */
function ticksOf(step: Step, { from, to }: Range): string[] {
  if (step === 'hour') return Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
  const ticks: string[] = [];
  if (step === 'day') for (let day = from; day <= to; day = shiftDay(day, 1)) ticks.push(day);
  else for (let month = monthStart(from); month <= to; month = monthStart(month, 1)) ticks.push(month.slice(0, 7));
  return ticks;
}

const eventsOf = (source: string) => `SELECT COALESCE(SUM(pageviews), 0) AS events FROM (${source})`;
const EVENTS = eventsOf(storedOrLive('event'));

/** What the goals of site ?1 look for, with who reached it. Only the kinds in use are read. */
const reached = (kinds: GoalKind[], rows: (dim: Dim) => string) =>
  kinds
    .map(
      (kind) => `SELECT '${kind}' AS kind, val, SUM(visitors) AS visitors, SUM(pageviews) AS count FROM (${rows(kind)})
                 WHERE val IN (SELECT target FROM goals WHERE site_id = ?1 AND kind = '${kind}') GROUP BY val`,
    )
    .join(' UNION ALL ');

/** How a filter on each dimension narrows the visits. `p` is the placeholder of its value. */
const MATCH: Record<Dimension, (p: string) => string> = {
  page: (p) => `EXISTS (SELECT 1 FROM json_each(sessions.paths) WHERE key = ${p})`,
  entry: (p) => `sessions.entry_path = ${p}`,
  exit: (p) => `sessions.exit_path = ${p}`,
  referrer: (p) => `sessions.referrer = ${p}`,
  utm_source: (p) => `sessions.utm_source = ${p}`,
  utm_medium: (p) => `sessions.utm_medium = ${p}`,
  utm_campaign: (p) => `sessions.utm_campaign = ${p}`,
  country: (p) => `sessions.country = ${p}`,
  browser: (p) => `sessions.browser = ${p}`,
  os: (p) => `sessions.os = ${p}`,
  device: (p) => `sessions.device = ${p}`,
  event: (p) => `EXISTS (SELECT 1 FROM json_each(sessions.event_names) WHERE key = ${p})`,
};

/** The first day a site has visits for, and the first it has stored sums for. ?1 site. */
const FIRST_DAYS = `SELECT (SELECT MIN(day) FROM sessions WHERE site_id = ?1) AS visit,
  (SELECT MIN(day) FROM stats_daily WHERE site_id = ?1 AND dim = 'total') AS stored`;

interface FirstDays {
  visit: string | null;
  stored: string | null;
}

/** Where the visits start when the site has older days that hold sums only: a day, '' if it has no visit. Null otherwise. */
const visitsFrom = ({ visit, stored }: FirstDays) => (stored !== null && (visit === null || stored < visit) ? (visit ?? '') : null);

/** The last day with a visit, and how many of the fourteen days up to the last stored one had any. `id` is the site. */
export const pulse = (id: string) => {
  const days = `FROM stats_daily WHERE site_id = ${id} AND dim = 'total' AND visitors > 0`;
  const stored = `(SELECT day ${days} ORDER BY day DESC LIMIT 1)`;
  return `MAX(COALESCE((SELECT MAX(day) FROM sessions WHERE site_id = ${id}), ''), COALESCE(${stored}, '')) AS lastDay,
    (SELECT COUNT(DISTINCT day) ${days} AND day > date(${stored}, '-14 days')) AS busyDays`;
};
export interface Pulse {
  lastDay: string;
  busyDays: number;
}

/**
 * The last day with a visit, if the silence since is unlike this site. With b
 * busy days out of 14, a day is empty by chance about 1 - b/15 of the time; a
 * run of empty days says something once it had less than one chance in a
 * hundred. That is two whole days for a site visited every day, five for one
 * that rests at weekends, and over a week for one visited every other day.
 */
export function quietSince({ lastDay, busyDays }: Pulse, today: string): string | null {
  if (lastDay === '' || busyDays < 3) return null;
  const silent = (Date.parse(today) - Date.parse(lastDay)) / 86_400_000 - 1;
  return (1 - busyDays / 15) ** silent < 0.01 ? lastDay : null;
}

const named = (period: Asked) => (typeof period === 'string' ? period : null);

export async function getStats(db: D1Database, site: SiteRow, period: Asked, now: number, filters: Filters = {}): Promise<Stats> {
  const { from, to, previous } = resolvePeriod(period, site.timezone, now);
  const step = stepOf({ from, to });

  // A stored day is a sum, and only the visits themselves can be filtered: a
  // filtered read computes every figure from `sessions`, folded days included.
  // shortcut: that is one pass over the period's visits per table of the
  // page; store filtered sums if a busy site makes it slow or costly in rows read.
  const active = DIMENSIONS.filter((dim) => filters[dim] !== undefined);
  const filtered = active.length > 0;
  const narrowed = active.map((dim, i) => `AND ${MATCH[dim](`?${i + 4}`)}`).join(' ');
  const rows = (dim: Dim) => (filtered ? fromSessions(dim, narrowed) : storedOrLive(dim));
  const bound = (days: Range) => [site.id, days.from, days.to, ...(filtered ? active.map((dim) => filters[dim]) : [site.rolled_day])];
  const range = bound({ from, to });
  const goals = goalsOf(site);
  const goalRows = reached(kindsOf(goals), rows);

  // One batch, one round trip to D1.
  const [totals, series, live, events, first, ...rest] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${SUMS} FROM (${rows('total')})`).bind(...range),
    db
      .prepare(
        `SELECT ${step === 'hour' ? 'val' : step === 'day' ? 'day' : 'substr(day, 1, 7)'} AS t,
                SUM(visitors) AS visitors, SUM(pageviews) AS pageviews
         FROM (${rows(step === 'hour' ? 'hour' : 'total')}) GROUP BY t`,
      )
      .bind(...range),
    db
      .prepare('SELECT COUNT(DISTINCT visitor) AS live FROM sessions WHERE site_id = ?1 AND day IN (?2, ?3) AND last_ts >= ?4')
      .bind(site.id, to, shiftDay(to, -1), now - 300),
    db.prepare(eventsOf(rows('event'))).bind(...range),
    db.prepare(`${FIRST_DAYS}, ${pulse('?1')}`).bind(site.id),
    ...DIMENSIONS.map((dim) =>
      db
        .prepare(`SELECT val, ${SUMS} FROM (${rows(dim)}) GROUP BY val ORDER BY visitors DESC, pageviews DESC, val LIMIT ${TOP}`)
        .bind(...range),
    ),
    ...(previous
      ? [
          db.prepare(`SELECT ${SUMS} FROM (${rows('total')})`).bind(...bound(previous)),
          db.prepare(eventsOf(rows('event'))).bind(...bound(previous)),
        ]
      : []),
    ...(goalRows ? [{ from, to }, ...(previous ? [previous] : [])].map((days) => db.prepare(goalRows).bind(...bound(days))) : []),
  ]);
  const breakdowns = rest.slice(0, DIMENSIONS.length);
  const tail = rest.slice(DIMENSIONS.length);
  const [totalsBefore, eventsBefore] = previous ? tail.splice(0, 2).map((piece) => piece.results[0]) : [];
  const [reachedNow, reachedBefore] = tail.map((piece) => piece.results as unknown as Array<{ kind: GoalKind; val: string; visitors: number; count: number }>);
  const { visit, stored, ...beat } = first!.results[0] as unknown as FirstDays & Pulse;
  // A filter reads visits only; without one, an imported day counts as history too.
  const firstDay = filtered ? visit : [visit, stored].filter((day) => day !== null).sort()[0];
  // A period the site was not yet followed for would read as a jump from nothing.
  const whole = previous && firstDay != null && firstDay <= previous.from;

  const points = new Map((series!.results as Array<{ t: string; visitors: number; pageviews: number }>).map((p) => [p.t, p]));
  const ticks = ticksOf(step, { from, to });

  return {
    site: { id: site.id, domain: site.domain, timezone: site.timezone, name: site.name ?? null },
    period: named(period),
    from,
    to,
    live: (live!.results[0]?.live as number | undefined) ?? 0,
    totals: totals!.results[0] as unknown as Metrics,
    events: (events!.results[0]?.events as number | undefined) ?? 0,
    goals: goals
      .map((goal): GoalFigures => {
        const row = reachedNow?.find(({ kind, val }) => kind === goal.kind && val === goal.target);
        return { ...goal, visitors: row?.visitors ?? 0, count: row?.count ?? 0 };
      })
      .sort((a, b) => b.visitors - a.visitors || b.count - a.count || a.name.localeCompare(b.name)),
    filters: Object.fromEntries(active.map((dim) => [dim, filters[dim]])),
    filteredFrom: filtered ? visitsFrom({ visit, stored }) : null,
    firstDay: firstDay ?? null,
    step,
    previous: whole
      ? {
          ...previous,
          visitors: totalsBefore!.visitors as number,
          sessions: totalsBefore!.sessions as number,
          pageviews: totalsBefore!.pageviews as number,
          events: eventsBefore!.events as number,
          goals: (reachedBefore ?? []).reduce((sum, row) => sum + row.visitors, 0),
        }
      : null,
    series: ticks.map((t) => ({ t, visitors: points.get(t)?.visitors ?? 0, pageviews: points.get(t)?.pageviews ?? 0 })),
    breakdowns: Object.fromEntries(DIMENSIONS.map((dim, i) => [dim, breakdowns[i]!.results as unknown as Row[]])) as Stats['breakdowns'],
    quietSince: quietSince(beat, localParts(site.timezone, now).day),
  };
}

/** What a visit did. The other dimensions say where it came from and with what. */
const DEEDS: readonly Dimension[] = GOAL_KINDS;

/**
 * Where the visitors who reached a goal came from, next to everyone who came
 * that way. A filter on an event or a page says what to look for, instead of
 * any goal; the other filters narrow the visits. A visit answers for what
 * happened during it, so this reads `sessions`, in a single pass.
 */
export async function getOrigins(db: D1Database, site: SiteRow, period: Asked, now: number, filters: Filters = {}): Promise<Origins> {
  const { from, to } = resolvePeriod(period, site.timezone, now);
  const values: string[] = [];
  const match = (dim: Dimension, value: string) => MATCH[dim](`?${values.push(value) + 3}`);
  const active = DIMENSIONS.filter((dim) => filters[dim] !== undefined);
  const narrowed = active.filter((dim) => !DEEDS.includes(dim)).map((dim) => `AND ${match(dim, filters[dim]!)}`).join(' ');
  const deeds = active.filter((dim) => DEEDS.includes(dim)).map((dim) => match(dim, filters[dim]!));
  const wanted = deeds.length > 0 ? deeds.join(' AND ') : goalsOf(site).map((goal) => match(goal.kind, goal.target)).join(' OR ');

  const empty = Object.fromEntries(ORIGINS.map((dim) => [dim, []])) as unknown as Origins['rows'];
  if (wanted === '') return { rows: empty, since: null };

  const [first, found] = await db.batch<Record<string, unknown>>([
    db.prepare(FIRST_DAYS).bind(site.id),
    db
      .prepare(
        `SELECT dim, val, SUM(visitors) AS visitors, SUM(reached) AS reached FROM (
           SELECT j.key AS dim, j.value AS val, COUNT(DISTINCT visitor) AS visitors,
                  COUNT(DISTINCT CASE WHEN ${wanted} THEN visitor END) AS reached
           FROM sessions, json_each(json_object(${ORIGINS.map((dim) => `'${dim}', ${SOURCES[dim].val}`).join(', ')})) AS j
           WHERE site_id = ?1 AND day BETWEEN ?2 AND ?3 ${narrowed} AND (j.value <> '' OR j.key = 'referrer')
           GROUP BY day, j.key, j.value
         ) GROUP BY dim, val ORDER BY reached DESC, visitors DESC, val`,
      )
      .bind(site.id, from, to, ...values),
  ]);
  const rows = found!.results as unknown as Array<OriginRow & { dim: Origin }>;
  return {
    rows: Object.fromEntries(
      ORIGINS.map((dim) => [dim, rows.filter((row) => row.dim === dim).slice(0, TOP).map(({ val, visitors, reached }) => ({ val, visitors, reached }))]),
    ) as unknown as Origins['rows'],
    since: visitsFrom(first!.results[0] as unknown as FirstDays),
  };
}

export interface Day extends Metrics {
  day: string;
  events: number;
  /** Each custom event of the day: how many times it was sent, and by how many visitors. */
  byEvent: Record<string, { count: number; visitors: number }>;
}

/** The first day a site has figures for, visits or imported sums; null if none. */
const firstOf = (row: Record<string, unknown>) =>
  ([row.visit, row.stored].filter((day) => typeof day === 'string') as string[]).sort()[0] ?? null;

/** A site's rows per day in one statement: the total (name '') and one row per event name. */
const DAY_ROWS = `SELECT '' AS name, day, ${SUMS} FROM (${storedOrLive('total')}) GROUP BY day
  UNION ALL SELECT val, day, ${SUMS} FROM (${storedOrLive('event')}) GROUP BY day, val`;

/**
 * A site's closed days in a range, one row each. A day without visits is a
 * row of zeros, but only from the site's first day: before it, nothing was
 * measured, and a zero would read as an empty day.
 */
function toDays(site: SiteRow, firstDay: string | null, rows: Record<string, unknown>[], range: Range, now: number): Day[] {
  if (firstDay === null) return [];
  const byDay = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) byDay.set(row.day as string, [...(byDay.get(row.day as string) ?? []), row]);
  const yesterday = shiftDay(localParts(site.timezone, now).day, -1);
  const last = range.to < yesterday ? range.to : yesterday;
  const days: Day[] = [];
  for (let day = range.from > firstDay ? range.from : firstDay; day <= last; day = shiftDay(day, 1)) {
    const named = byDay.get(day) ?? [];
    const m = named.find((row) => row.name === '') as unknown as Metrics | undefined;
    const events = named.filter((row) => row.name !== '');
    days.push({
      day,
      visitors: m?.visitors ?? 0,
      sessions: m?.sessions ?? 0,
      pageviews: m?.pageviews ?? 0,
      bounces: m?.bounces ?? 0,
      duration: m?.duration ?? 0,
      events: events.reduce((sum, row) => sum + (row.pageviews as number), 0),
      byEvent: Object.fromEntries(events.map((row) => [row.name as string, { count: row.pageviews as number, visitors: row.visitors as number }])),
    });
  }
  return days;
}

export async function getDays(db: D1Database, site: SiteRow, range: Range, now: number): Promise<{ firstDay: string | null; days: Day[] }> {
  const [first, rows] = await db.batch<Record<string, unknown>>([
    db.prepare(FIRST_DAYS).bind(site.id),
    db.prepare(DAY_ROWS).bind(site.id, range.from, range.to, site.rolled_day),
  ]);
  const firstDay = firstOf(first!.results[0]!);
  return { firstDay, days: toDays(site, firstDay, rows!.results, range, now) };
}

/** The closed days of several sites, in one request: one statement per site. */
export async function getDaysOfSites(db: D1Database, sites: Array<SiteRow & { firstDay: string | null }>, range: Range, now: number) {
  if (sites.length === 0) return [];
  // One statement per site in one batch, which D1 counts as a single query.
  // shortcut: one round trip for every site and the whole range; page by domain if it gets slow.
  const results = await db.batch<Record<string, unknown>>(sites.map((site) => db.prepare(DAY_ROWS).bind(site.id, range.from, range.to, site.rolled_day)));
  return sites.map((site, i) => ({ domain: site.domain, timezone: site.timezone, firstDay: site.firstDay, days: toDays(site, site.firstDay, results[i]!.results, range, now) }));
}

/** A site's totals and tables over any range of days: the dashboard's figures, without a period. */
export async function getBreakdowns(db: D1Database, site: SiteRow, range: Range) {
  const bound = [site.id, range.from, range.to, site.rolled_day];
  const [totals, events, ...tables] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${SUMS} FROM (${storedOrLive('total')})`).bind(...bound),
    db.prepare(EVENTS).bind(...bound),
    ...DIMENSIONS.map((dim) =>
      db.prepare(`SELECT val, ${SUMS} FROM (${storedOrLive(dim)}) GROUP BY val ORDER BY visitors DESC, pageviews DESC, val LIMIT ${TOP}`).bind(...bound),
    ),
  ]);
  return {
    ...range,
    totals: totals!.results[0] as unknown as Metrics,
    events: (events!.results[0]?.events as number | undefined) ?? 0,
    breakdowns: Object.fromEntries(DIMENSIONS.map((dim, i) => [dim, tables[i]!.results as unknown as Row[]])) as Stats['breakdowns'],
  };
}

/**
 * Everything about one site in a single statement, one row per piece: its
 * days (`total`), its hours when the period is one day, its events, its goals and
 * who is there now. ?1 site, ?2..?3 days, ?4 rolled_day, ?5 the day before, ?6 five
 * minutes ago.
 */
const summary = (hourly: boolean, goals: string) => `
  SELECT 'total' AS k, day AS t, SUM(visitors) AS visitors, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews
    FROM (${storedOrLive('total')}) GROUP BY day
  ${hourly ? `UNION ALL SELECT 'hour', val, SUM(visitors), 0, 0 FROM (${storedOrLive('hour')}) GROUP BY val` : ''}
  UNION ALL SELECT 'event', '', 0, 0, events FROM (${EVENTS})
  ${goals ? `UNION ALL SELECT 'goal', '', SUM(visitors), 0, 0 FROM (${goals})` : ''}
  UNION ALL SELECT 'live', '', COUNT(DISTINCT visitor), 0, 0 FROM sessions
    WHERE site_id = ?1 AND day IN (?3, ?5) AND last_ts >= ?6`;

/** For a query on `sites s`: what `getOverview` needs of each site. */
const SITE_COLUMNS = `s.id, s.domain, s.timezone, s.rolled_day, s.name, ${GOALS}, ${pulse('s.id')},
  (SELECT MIN(d) FROM (SELECT MIN(day) AS d FROM sessions WHERE site_id = s.id
    UNION ALL SELECT MIN(day) FROM stats_daily WHERE site_id = s.id AND dim = 'total')) AS firstDay`;
type Listed = SiteRow & Pulse & { firstDay: string | null };

/** The sums of a site over the period before, to compare with. ?1 site, ?2..?3 days, ?4 rolled_day. */
const before = (goals: string) => `
  SELECT 'total' AS k, SUM(visitors) AS visitors, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews FROM (${storedOrLive('total')})
  UNION ALL SELECT 'event', 0, 0, events FROM (${EVENTS})
  ${goals ? `UNION ALL SELECT 'goal', SUM(visitors), 0, 0 FROM (${goals})` : ''}`;

/** The headline figures of every site the user may read, in name order. */
export async function getOverview(db: D1Database, userId: number, period: Period, now: number): Promise<Overview> {
  const { results } = await db
    .prepare(
      `SELECT ${SITE_COLUMNS} FROM sites s
       JOIN memberships m ON m.org_id = s.org_id
       WHERE m.user_id = ? AND ${MAY_READ} ORDER BY s.domain`,
    )
    .bind(userId)
    .all<Listed>();
  return overviewOf(db, results, period, now);
}

/** The same for every site of an organisation, over a period or any days. */
export async function getOrgOverview(db: D1Database, org: number, period: Asked, now: number): Promise<Overview> {
  const { results } = await db.prepare(`SELECT ${SITE_COLUMNS} FROM sites s WHERE s.org_id = ? ORDER BY s.domain`).bind(org).all<Listed>();
  return overviewOf(db, results, period, now);
}

async function overviewOf(db: D1Database, sites: Array<Listed>, period: Asked, now: number): Promise<Overview> {
  if (sites.length === 0) return { period: named(period), sites: [] };

  const ranges = sites.map((site) => resolvePeriod(period, site.timezone, now));
  // The same for every site, whose days can only differ by one at the edges.
  const step = stepOf(ranges[0]!);
  const hourly = step === 'hour';
  // One statement per site in one batch, which D1 counts as a single query.
  // shortcut: tested with fifty sites; page this list if it gets slow.
  // A period the site was not yet followed for would read as a jump from nothing.
  const earlier = sites.map((site, i) => {
    const previous = ranges[i]!.previous;
    return previous && site.firstDay !== null && site.firstDay <= previous.from ? previous : null;
  });
  const pieces = await db.batch<{ k: string; t: string; visitors: number; sessions: number; pageviews: number }>([
    ...sites.map((site, i) =>
      db.prepare(summary(hourly, reached(kindsOf(goalsOf(site)), storedOrLive))).bind(site.id, ranges[i]!.from, ranges[i]!.to, site.rolled_day, shiftDay(ranges[i]!.to, -1), now - 300),
    ),
    ...sites.flatMap((site, i) => {
      const days = earlier[i];
      return days ? [db.prepare(before(reached(kindsOf(goalsOf(site)), storedOrLive))).bind(site.id, days.from, days.to, site.rolled_day)] : [];
    }),
  ]);
  let next = sites.length;
  const previousOf = (i: number) => {
    if (!earlier[i]) return null;
    const rows = pieces[next++]!.results;
    const row = (k: string) => rows.find((r) => r.k === k);
    return {
      visitors: row('total')?.visitors ?? 0,
      sessions: row('total')?.sessions ?? 0,
      pageviews: row('total')?.pageviews ?? 0,
      events: row('event')?.pageviews ?? 0,
      goals: goalsOf(sites[i]!).length > 0 ? (row('goal')?.visitors ?? 0) : null,
    };
  };

  return {
    period: named(period),
    sites: sites.map((site, i) => {
      const rowsOf = (k: string) => pieces[i]!.results.filter((row) => row.k === k);
      const days = rowsOf('total');
      const points = new Map<string, number>();
      for (const row of hourly ? rowsOf('hour') : days) {
        const t = step === 'month' ? row.t.slice(0, 7) : row.t;
        points.set(t, (points.get(t) ?? 0) + row.visitors);
      }
      const sum = (key: 'visitors' | 'sessions' | 'pageviews') => days.reduce((total, row) => total + row[key], 0);
      return {
        site: { id: site.id, domain: site.domain, timezone: site.timezone, name: site.name ?? null },
        range: { from: ranges[i]!.from, to: ranges[i]!.to },
        live: rowsOf('live')[0]?.visitors ?? 0,
        visitors: sum('visitors'),
        sessions: sum('sessions'),
        pageviews: sum('pageviews'),
        events: rowsOf('event')[0]?.pageviews ?? 0,
        goals: goalsOf(site).length > 0 ? (rowsOf('goal')[0]?.visitors ?? 0) : null,
        quietSince: quietSince(site, localParts(site.timezone, now).day),
        series: ticksOf(step, ranges[i]!).map((t) => points.get(t) ?? 0),
        previous: previousOf(i),
      };
    }),
  };
}

// shortcut: at most this many days folded per run, so the batch stays far
// from D1's 30-second limit; the next hourly run takes the rest. Raise it if
// an instance follows more than forty sites.
const MAX_FOLDS = 40;

/** How long visit rows are kept, in months. Daily totals (no visitor id) stay. */
export const SESSION_RETENTION_MONTHS = 13;

/**
 * Deletes visit rows older than SESSION_RETENTION_MONTHS, but only days already
 * folded into stats_daily, so the totals never change.
 */
export async function pruneSessions(db: D1Database, now: number): Promise<void> {
  const cutoff = new Date(now * 1000);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - SESSION_RETENTION_MONTHS);
  await db
    .prepare(
      `DELETE FROM sessions WHERE day < ?1
         AND day <= (SELECT rolled_day FROM sites WHERE sites.id = sessions.site_id)`,
    )
    .bind(cutoff.toISOString().slice(0, 10))
    .run();
}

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
