# Passant

Privacy-friendly web analytics that runs entirely on Cloudflare: one Worker and
one D1 database. Deploy it on your own account, free plan included.

- **No cookies, nothing stored in the browser, no IP address kept.**
- **Real sessions**, entry and exit pages, sources, UTM, countries, devices.
- **A tracker under 1 kB** gzipped, single-page apps included.
- **One row written per event**, so a small site fits the D1 free plan.
- Interface in English and French.

> **Status: phase 2 in progress.** Several sites on one instance, with a page
> that shows them all; six periods from today to twelve months, each compared
> with the one before; filters; owners and viewers, invited by link. Goals,
> public dashboards, CSV export, e-mail reports and the hosted service come in
> later phases.

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Wardim-Solutions-digitales/app.passant.app)

The button creates the Worker and its database on your account, and a copy of
this repository on your Git account. There is no API token or secret to paste.

For a second instance on the same account, change the project name and choose
**Create new** in the database list with another name: the form otherwise
selects the database that already carries the default name.

Or from a terminal:

```bash
git clone https://github.com/Wardim-Solutions-digitales/app.passant.app && cd app.passant.app
npm install
npx wrangler login
npm run deploy
```

Then open the Worker's URL **straight away** and complete the setup form: it
creates the owner account and your first site, and it only works once. Until
you do, anyone who finds the URL could claim the instance.

## Add the script to your site

The dashboard shows the exact line to paste before `</head>`:

```html
<script defer src="https://YOUR-PASSANT-HOST/p.js"></script>
```

The site's domain must match the one you registered (`www.` is ignored). Visits
appear in the dashboard within a minute.

To follow another site, use the **+** in the top bar, or **Add a site** at the
head of **All sites**: the same
line goes on that site too, and each site keeps its own time zone. The
overview reads every site in one D1 batch, which counts as a single query on
the free plan; it has been tried with about fifty sites on a local instance.

Custom events:

```js
passant('signup');
```

To leave your own visits out, run this once in your browser's console on your
site. The script only ever reads this flag; it never writes anything:

```js
localStorage.passant_ignore = 1;
```

Bots and automated browsers are dropped. Pages opened on `localhost` are
ignored unless the script tag has a `data-local` attribute.

## Coming from Edgemetry

Passant can take over the history of an
[Edgemetry](https://github.com/hayaran/Edgemetry) instance: its daily
aggregates, for every site. Set up your Passant instance first, then, from a
clone of this repository (Node 24 or later):

```bash
npm install
npm run import:edgemetry -- <edgemetry-database>
```

`<edgemetry-database>` is the name of Edgemetry's D1 database, as listed by
`npx wrangler d1 list`. With several Cloudflare accounts, set
`CLOUDFLARE_ACCOUNT_ID` for each command to the account it talks to. The
command only reads: it prints a summary per site and writes
`edgemetry-import.sql`, which you then apply yourself, first to a local
database if you want to look at the result:

```bash
npx wrangler d1 execute passant --local --file edgemetry-import.sql
npx wrangler d1 execute passant --remote --file edgemetry-import.sql
```

What to expect:

- Sites that Passant does not follow yet are created, in the time zone given
  with `--timezone` (default: the one of your computer).
- For each site, only the days before Passant's own first visit are written,
  so nothing Passant measured is replaced. Run both scripts side by side for
  a few days, import, then remove Edgemetry's. The import can be run again.
- Visitors, visits, pageviews, bounces and durations come over as they are,
  with pages, entry and exit pages, sources, UTM tags, countries, browsers,
  systems, devices and events. Screen sizes are left out.
- Edgemetry keeps no row for visits without a referrer: the "Direct / none"
  row of an imported day is what is left once the known sources are taken
  away. For those days, the pageviews of a source are the pages opened from
  it, not every page of the visit.
- Edgemetry's days are UTC days, so a visit close to midnight can sit on the
  neighbouring day.

The file holds the figures of your sites: it is ignored by git, delete it
once applied.

## What the numbers mean

- **Visitor**: a hash of a daily random salt, the site, the IP address and the
  user agent. The salt changes at midnight UTC and is deleted a day later, so a
  visitor cannot be followed from one UTC day to the next. Over several days,
  the figure is the sum of each day's visitors.
- **Visit**: a visitor's events with less than 30 minutes between them.
- **Bounce**: a visit with a single pageview and no custom event.
- **Average visit**: time between the first and last event of a visit. A
  one-page visit lasts zero seconds.
- Days and hours follow the site's time zone. A visit belongs to the day and
  hour it started.
- **Periods**: today, the last 7, 30 or 90 days (today included), last month
  (the whole calendar month before this one) and 12 months (twelve calendar
  months, this one included, drawn month by month).
- **Change** ("+12%"): against the period of the same length just before, or
  for 12 months against the same days a year earlier. The period in progress
  is compared as it stands, so early in the day it runs a little low. No
  change is shown when the site's history does not cover the whole earlier
  period.

- **Filters**: click a row of any table (a source, a country, a page, an
  event) and every figure of the site is counted over the visits that match.
  Filtering on a page keeps the visits that read it; on an event, the visits
  that sent it, which answers "where do the visits that asked for a quote
  come from?". Filters read the visits Passant counted itself: days imported
  from another tool hold sums only, and the dashboard says from which day the
  filtered figures start.

More in [docs/architecture.md](docs/architecture.md).

## Giving someone access

An **owner** reads every site, adds sites and decides who else comes in. A
**viewer** reads the sites you choose for them and nothing else, which is
what a client needs.

Open **Access** from the round button at the end of the top bar, enter the
person's email address, choose the role and, for a
viewer, the sites. Passant gives you a link to send yourself: a self-hosted
instance sends no email. The link works once, for seven days; the person
chooses their own password. From the same page you can change a viewer's
sites, cancel an invitation, or remove someone, which deletes their account
and ends their session.

There is no "forgot my password" yet: remove the person and invite them
again.

## Security and privacy

- The tracker sends the page path, the three `utm_` tags and the referring
  site's host. Other query parameters and the URL fragment never leave the page.
- An event is refused when the browser says it comes from a page of another
  site, and each address is limited to 120 events per minute.
- Per-request Worker logs are turned off, so Cloudflare does not keep visitors'
  IP addresses in logs either.
- Your password never leaves the browser: the dashboard sends a key derived
  from it with 600,000 PBKDF2 iterations, which the Worker hashes again.
- Sign-in attempts are throttled without storing IP addresses, and signing out
  ends the session on every device.
- An invitation link carries a random token of which the database keeps only a
  hash. The token sits after the `#` of the link, so it is not sent to the
  server when the page is opened and does not appear in logs.

Found a problem? See [SECURITY.md](SECURITY.md).

## Free plan limits

| Limit | What it means here |
|---|---|
| 100,000 Worker requests per day | One per event. The dashboard and the script are static assets and do not count. |
| 100,000 D1 rows written per day | One per event, plus a few dozen per site per day for the daily rollup. |
| 500 MB per database | About two million visits. |
| 5 cron triggers per account | Passant uses one. |
| 50 D1 queries per Worker invocation | A page or the hourly job uses a handful, whatever the number of sites: a batch counts as one query. The hourly job folds at most 40 site-days per run and takes the rest an hour later. |
| 10 ms CPU per request | Why the slow part of password hashing runs in the browser. The Worker adds 15,000 PBKDF2 iterations of its own; on the paid plan you can raise `PBKDF2_ITERATIONS` in `wrangler.jsonc`, and passwords are re-hashed at the next sign-in. |

## Development

```bash
npm install
npx wrangler d1 migrations apply DB --local   # create the local database
npm run build                                 # dashboard and tracker into dist/client
npm run dev                                   # http://localhost:8787
```

`npm run dev:ui` serves the dashboard with hot reload on top of `npm run dev`.
Register the site `localhost` in the setup form to try the tracker locally.

```bash
npm test            # Vitest in the Workers runtime, against a real local D1
npm run typecheck
```

### Checking the write budget

The test suite asserts one row written and one query per event. To confirm it
on a deployed instance:

```bash
node scripts/loadtest.mjs https://YOUR-PASSANT-HOST your-site.example 300
npx wrangler d1 insights passant --time-period 1h --sort-type sum
```

The session upsert should show as many rows written as events sent.

## Credits and licence

Passant is licensed under the [GNU AGPL v3](LICENSE).

The user-agent parsing and the daily-salt approach are adapted from
[Edgemetry](https://github.com/hayaran/Edgemetry) by Nitin Hayaran (MIT). See
[NOTICE](NOTICE).
