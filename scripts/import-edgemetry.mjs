// Brings the history of an Edgemetry instance (github.com/hayaran/Edgemetry)
// into Passant. This script only reads: it writes a SQL file and changes
// neither database. You apply the file yourself, once you have read the summary.
//
//   node scripts/import-edgemetry.mjs <edgemetry-database> [--timezone Europe/Brussels] [--out edgemetry-import.sql]
//
// --timezone is the time zone of the sites the import creates; without it, the
// one of this computer.
// <edgemetry-database> is the name of Edgemetry's D1 database, as shown by
// `npx wrangler d1 list`. With several Cloudflare accounts, set
// CLOUDFLARE_ACCOUNT_ID to the account that holds it. Needs Node 24 or later.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { importSql } from '../src/import/edgemetry.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { timezone: { type: 'string', default: Intl.DateTimeFormat().resolvedOptions().timeZone }, out: { type: 'string', default: 'edgemetry-import.sql' } },
});
const [database] = positionals;
if (!database) {
  console.error('usage: node scripts/import-edgemetry.mjs <edgemetry-database> [--timezone Europe/Brussels] [--out edgemetry-import.sql]');
  process.exit(1);
}

/** One read-only query on the Edgemetry database, through wrangler's own sign-in. */
function read(sql) {
  // No shell: the database name and the query are passed as they are.
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', database, '--remote', '--json', '--command', sql], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out)[0].results;
}

const sites = read('SELECT id, domain FROM sites ORDER BY id');
const PAGE = 5000;
const rows = [];
for (let offset = 0; ; offset += PAGE) {
  const page = read(
    `SELECT site_id, day, dim, val, pageviews, visitors, sessions, bounces, duration FROM stats_daily ORDER BY site_id, day, dim, val LIMIT ${PAGE} OFFSET ${offset}`,
  );
  rows.push(...page);
  process.stderr.write(`read ${rows.length} rows\r`);
  if (page.length < PAGE) break;
}

const now = Date.now();
const { statements, report } = importSql(sites, rows, {
  timezone: values.timezone,
  today: new Date(now).toISOString().slice(0, 10),
  now: Math.floor(now / 1000),
});
writeFileSync(values.out, `${statements.join(';\n')};\n`);

const int = (n) => n.toLocaleString('en');
console.log(`\n${report.sites} sites, ${report.days} days from ${report.from} to ${report.to}, ${int(report.rows)} rows to write.\n`);
console.table(Object.fromEntries(report.perSite.map(({ domain, ...rest }) => [domain, rest])));
const left = Object.entries(report.skipped);
if (left.length > 0) console.log(`Left out: ${left.map(([reason, n]) => `${int(n)} × ${reason}`).join(', ')}.`);
console.log(`
Written to ${values.out}. Nothing has been changed yet.

Sites that Passant does not follow yet will be created in the ${values.timezone} time zone.
For each site, only the days before Passant's own first visit are written.

Try it on your local database first, then on the real one:

  npx wrangler d1 execute passant --local --file ${values.out}
  npx wrangler d1 execute passant --remote --file ${values.out}
`);
