/**
 * Turns the daily aggregates of an Edgemetry instance (github.com/hayaran/Edgemetry)
 * into SQL for Passant's database. No dependency and nothing but erasable type
 * syntax: `scripts/import-edgemetry.mjs` runs this file with Node as it is.
 *
 * The SQL decides at the moment it runs which days to write: only those before
 * the first day Passant counted for the site, so a figure Passant measured is
 * never replaced. It can be run again; it gives the same result.
 */

/** A row of Edgemetry's `stats_daily`. Its days are UTC days. */
export interface EdgemetryRow {
  site_id: number;
  day: string;
  dim: string;
  val: string;
  pageviews: number;
  visitors: number;
  sessions: number;
  bounces: number;
  duration: number;
}

export interface EdgemetrySite {
  id: number;
  domain: string;
}

export interface ImportOptions {
  /** IANA time zone given to the sites the import creates. */
  timezone: string;
  /** The UTC day in progress (YYYY-MM-DD): not over at the source, so left out. */
  today: string;
  /** Unix seconds, for the creation date of new sites. */
  now: number;
}

export interface ImportReport {
  sites: number;
  days: number;
  from: string;
  to: string;
  rows: number;
  /** Source rows left out, by reason. */
  skipped: Record<string, number>;
  perSite: Array<{ domain: string; days: number; from: string; to: string; visitors: number; pageviews: number }>;
}

/** Edgemetry's name for each table Passant has. Anything else (screen sizes) is left out. */
const DIMS: Record<string, string> = {
  _total: 'total',
  path: 'page',
  entry: 'entry',
  exit: 'exit',
  referrer: 'referrer',
  utm_source: 'utm_source',
  utm_medium: 'utm_medium',
  utm_campaign: 'utm_campaign',
  country: 'country',
  browser: 'browser',
  os: 'os',
  device: 'device',
  event: 'event',
};

// The same rule as the dashboard's "Add a site" form.
const DOMAIN = /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLAIN = /^[A-Za-z0-9 /_.-]*$/;
// D1 refuses a statement over 100 kB.
const STATEMENT_BUDGET = 50_000;
const COLUMNS = 'day, dim, val, visitors, sessions, pageviews, bounces, duration';

/**
 * A text value as a SQL literal. Page names and campaign tags were typed by
 * strangers: anything beyond plain characters goes in as hexadecimal, so no
 * value can end its literal or the statement.
 */
function text(value: string): string {
  if (PLAIN.test(value)) return `'${value}'`;
  const hex = Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `CAST(X'${hex}' AS TEXT)`;
}

function count(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Edgemetry row with a ${what} that is not a count: ${JSON.stringify(value)}`);
  }
  return value;
}

type Figures = Pick<EdgemetryRow, 'visitors' | 'sessions' | 'pageviews' | 'bounces' | 'duration'>;

export function importSql(sites: EdgemetrySite[], rows: EdgemetryRow[], options: ImportOptions): { statements: string[]; report: ImportReport } {
  if (!DAY.test(options.today)) throw new Error(`not a day: ${options.today}`);
  // Throws a RangeError on a name that is not a time zone.
  new Intl.DateTimeFormat('en', { timeZone: options.timezone });
  const createdAt = count(options.now, 'creation date');

  const skipped: Record<string, number> = {};
  const skip = (reason: string) => void (skipped[reason] = (skipped[reason] ?? 0) + 1);

  const domains = new Map<number, string>();
  for (const site of sites) {
    const domain = String(site.domain).toLowerCase().replace(/^www\./, '');
    if (!DOMAIN.test(domain)) throw new Error(`not a domain: ${JSON.stringify(site.domain)}`);
    domains.set(site.id, domain);
  }

  // Per site, then per day: the tuples to write, and what is needed to work out the direct visits.
  const bySite = new Map<string, Map<string, { tuples: string[]; total?: Figures; referred: { visitors: number; pageviews: number }; direct: boolean }>>();
  const tuple = (day: string, dim: string, val: string, f: Figures) =>
    `('${day}', '${dim}', ${text(val)}, ${f.visitors}, ${f.sessions}, ${f.pageviews}, ${f.bounces}, ${f.duration})`;

  for (const row of rows) {
    const domain = domains.get(row.site_id);
    if (!domain) { skip('unknown site'); continue; }
    if (typeof row.day !== 'string' || !DAY.test(row.day)) throw new Error(`Edgemetry row with a day that is not one: ${JSON.stringify(row.day)}`);
    const figures: Figures = {
      visitors: count(row.visitors, 'visitors'),
      sessions: count(row.sessions, 'sessions'),
      pageviews: count(row.pageviews, 'pageviews'),
      bounces: count(row.bounces, 'bounces'),
      duration: count(row.duration, 'duration'),
    };
    if (row.day >= options.today) { skip('day not over'); continue; }
    const dim = DIMS[row.dim];
    if (!dim) { skip(row.dim); continue; }
    const val = String(row.val);
    // Passant keeps an empty value only for the direct visits and the totals.
    if (val === '' && dim !== 'total' && dim !== 'referrer') { skip('empty value'); continue; }

    let days = bySite.get(domain);
    if (!days) bySite.set(domain, (days = new Map()));
    let day = days.get(row.day);
    if (!day) days.set(row.day, (day = { tuples: [], referred: { visitors: 0, pageviews: 0 }, direct: false }));
    if (dim === 'total') day.total = figures;
    if (dim === 'referrer') {
      if (val === '') day.direct = true;
      day.referred.visitors += figures.visitors;
      day.referred.pageviews += figures.pageviews;
    }
    day.tuples.push(tuple(row.day, dim, val, figures));
  }

  const statements: string[] = [];
  const report: ImportReport = { sites: 0, days: 0, from: '', to: '', rows: 0, skipped, perSite: [] };

  for (const [domain, days] of bySite) {
    const name = text(domain);
    // Edgemetry keeps no row for visits without a referrer: they are what is
    // left of the day once the known sources are taken away.
    for (const [date, day] of days) {
      if (day.direct || !day.total) continue;
      const visitors = Math.max(0, day.total.visitors - day.referred.visitors);
      const pageviews = Math.max(0, day.total.pageviews - day.referred.pageviews);
      if (visitors + pageviews > 0) day.tuples.push(tuple(date, 'referrer', '', { visitors, sessions: 0, pageviews, bounces: 0, duration: 0 }));
    }

    // shortcut: new sites join the first organisation, the only one a
    // self-hosted instance has; take an organisation as an option for SaaS.
    // On an instance that is not set up there is none, and this fails on purpose.
    statements.push(
      `INSERT INTO sites (org_id, domain, timezone, created_at) SELECT (SELECT MIN(id) FROM orgs), ${name}, ${text(options.timezone)}, ${createdAt} WHERE NOT EXISTS (SELECT 1 FROM sites WHERE domain = ${name})`,
    );

    // shortcut: "before Passant's first visit" is read from `sessions`, which
    // keeps every visit today; if old sessions are ever deleted, keep the first day on the site instead.
    const insert = (tuples: string[]) =>
      `WITH v(${COLUMNS}) AS (VALUES ${tuples.join(', ')}) INSERT OR REPLACE INTO stats_daily (site_id, ${COLUMNS}) SELECT s.id, v.day, v.dim, v.val, v.visitors, v.sessions, v.pageviews, v.bounces, v.duration FROM v JOIN sites s ON s.domain = ${name} WHERE v.day < COALESCE((SELECT MIN(day) FROM sessions WHERE site_id = s.id), '9999-12-31')`;
    let chunk: string[] = [];
    let size = 0;
    const all = [...days.values()].flatMap((day) => day.tuples);
    for (const one of all) {
      if (size + one.length > STATEMENT_BUDGET && chunk.length > 0) {
        statements.push(insert(chunk));
        chunk = [];
        size = 0;
      }
      chunk.push(one);
      size += one.length + 2;
    }
    if (chunk.length > 0) statements.push(insert(chunk));

    // Stored days are read up to `rolled_day`; the hourly job folds Passant's own days after it.
    statements.push(
      `UPDATE sites SET rolled_day = MAX(rolled_day, COALESCE((SELECT MAX(day) FROM stats_daily WHERE site_id = sites.id), '')) WHERE domain = ${name}`,
    );

    const dates = [...days.keys()].sort();
    const totals = [...days.values()].map((day) => day.total);
    report.perSite.push({
      domain,
      days: dates.length,
      from: dates[0]!,
      to: dates.at(-1)!,
      visitors: totals.reduce((sum, total) => sum + (total?.visitors ?? 0), 0),
      pageviews: totals.reduce((sum, total) => sum + (total?.pageviews ?? 0), 0),
    });
    report.rows += all.length;
  }

  const everyDay = report.perSite.flatMap((site) => [site.from, site.to]).sort();
  report.sites = report.perSite.length;
  report.days = new Set([...bySite.values()].flatMap((days) => [...days.keys()])).size;
  report.from = everyDay[0] ?? '';
  report.to = everyDay.at(-1) ?? '';
  return { statements, report };
}
