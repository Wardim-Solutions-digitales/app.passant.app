# Passant

Privacy-friendly web analytics that runs entirely on Cloudflare: one Worker and
one D1 database. Deploy it on your own account, free plan included.

- **No cookies, nothing stored in the browser, no IP address kept.**
- **Real sessions**, entry and exit pages, sources, UTM, countries, devices.
- **A tracker under 1 kB** gzipped, single-page apps included.
- **One row written per event**, so a small site fits the D1 free plan.
- Interface in English, French and Dutch, chosen from the browser's language.

> **Status: phase 2 in progress.** Several sites on one instance, with a page
> that shows them all; six periods from today to twelve months, each compared
> with the one before; filters; goals; owners and viewers, invited by link; a
> public link per site; CSV export. The hosted service comes in a later
> phase.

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

Until a site has had its first visit, its page shows these first steps in order:
the line to paste, the check below, and, for owners, a link to choose a goal.

**Check the installation**, under that line in the site's settings, opens the
home page of the site from your instance and says whether the line is there, or
a Passant script of another address, or none. Anyone who can read the site can
use it, so a developer invited as a viewer can check their own work. A script
added by a tag manager is not in the page itself: open the site, and your visit
should show.

**Favourites and site icons.** The star on a site puts it first in All sites and
in the site switcher; each person has their own, viewers included. Each site also
shows its own icon: once a week the hourly task opens the site's home page from
your instance, as the installation check does, and keeps the icon it names (an
image of 100 kB at most). The dashboard then asks only your instance for it.

To follow another site, use the **+** in the top bar, or **Add a site** at the
head of **All sites**: the same
line goes on that site too, and each site keeps its own time zone. The
overview reads every site in one D1 batch, which counts as a single query on
the free plan; a test reads fifty sites that way.
A site can also have a name, such as the client it is for, in its settings.
**All sites** can be sorted by domain or by any of its figures, and searched by
domain or name; the order chosen is kept in your browser. A site's page has its domain in
the address (`#/site/example.com`), so it can be bookmarked; links with the
site's number, made before 0.4.2, still work.

Clicks on a phone number, an email address or a WhatsApp number are counted
without adding anything to the page. The script sends what kind of link it was,
never the number or the address. Share buttons, which use the same kinds of
link with nobody to write to, are left out, and a click your page already names
with `passant('call')` is counted under that name only.

For anything else, send a custom event:

```js
passant('signup');
```

Then say which of them matter. In a site's **Settings**, **Goals** gives a
readable name to an event (`signup`) or to a page (`/thank-you`), up to twenty
per site. Goals come first in the figures, for viewers and on the public link
too, and a site without goals keeps showing its events. They are counted when
the figures are read: a goal added today also counts the past, and changing or
removing one loses nothing.

Under the goals, **Where results come from** gives each source, campaign and
entry page its own rate: of the visitors who came that way, how many reached a
goal during that visit. Click a goal to look at it alone.

A site that stops receiving visits is pointed out on **All sites** and on its
own page: the script often disappears when a site is redesigned. How long
Passant waits depends on the site: two whole days for one visited every day,
about five for one that is empty at weekends, longer for a quiet one. A site
with fewer than three days of visits in its last two weeks is never pointed
out.

To leave your own visits out, run this once in your browser's console on your
site. The script only ever reads this flag; it never writes anything:

```js
localStorage.passant_ignore = 1;
```

Bots and automated browsers are dropped. Pages opened on `localhost` are
ignored unless the script tag has a `data-local` attribute.

A site's **Settings** section, which only owners see, also changes its time
zone (days already counted stay in the zone they were counted in) and deletes
it, with everything counted for it. Deleting cannot be undone.

**Export CSV**, next to the periods, saves the figures on screen, filters
included: the totals, one line per point of the chart, then every row of every
table.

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
- For Edgemetry, a visit is everything a visitor read in one day. Someone who
  comes in the morning and again in the evening makes one visit of several hours:
  the average visit length of imported days is far too long to be compared.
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
- **Bounce**: a visit with a single pageview and no event, a click on a phone
  number included.
- **Goal**: the visitors who sent its event or read its page, each counted once
  a day. Someone who sends the form twice in a day is one visitor, and the
  table also says how many times it happened. The total of a site adds its
  goals up, so a visitor who reaches two of them counts in both.
- **Conversion**: the visitors who did it, out of all the visitors of the
  period. The same rule holds for goals and for events.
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
**viewer** reads the sites you choose for them, which is what a client needs.
A viewer also sees how to install the script on those sites, so a developer
invited as a viewer can put it in place without seeing anything else.

Open **Access** from the round button at the end of the top bar, enter the
person's email address, choose the role and, for a
viewer, the sites. Passant gives you a link to send yourself: a self-hosted
instance sends no email. The link works once, for seven days; the person
chooses their own password. From the same page you can change a viewer's
sites, cancel an invitation, or remove someone, which deletes their account
and ends their session.

### A public link for a client

In a site's **Settings**, **Create a public link** gives an address that shows
that site's figures to anyone who has it: no account, nothing to change, no
settings. Send it to a client who only wants to look. **Replace the link** or
**Cut the link** stops the old one at once.

## Reading the figures from another tool

A client portal or a report generator can read the figures through a small
read-only API. In **Access**, an owner creates an **API key**: it is shown once,
reads every site of the instance, and changes nothing. Delete it there to cut
the tool off at once; the list shows the day each key was last used.

```bash
curl -H "Authorization: Bearer $PASSANT_KEY" https://YOUR-PASSANT-HOST/api/v1/sites
curl -H "Authorization: Bearer $PASSANT_KEY" "https://YOUR-PASSANT-HOST/api/v1/sites/example.com/days?from=2026-11-01&to=2026-11-30"
curl -H "Authorization: Bearer $PASSANT_KEY" "https://YOUR-PASSANT-HOST/api/v1/sites/example.com/breakdowns?from=2026-11-01&to=2026-11-30"
```

| Call | Answer |
|---|---|
| `GET /api/v1/sites` | Each site: `domain`, `name` (or `null`), `timezone`, and `firstDay`, the first day it has figures for (or `null`). |
| `GET /api/v1/sites/<domain>/days` | One row per closed day: `visitors`, `sessions`, `pageviews`, `bounces`, `duration` (seconds, all visits together), `events`, and `byEvent`, each event name with its `count` and `visitors` (`click:phone`, `click:email` and `click:whatsapp` are the clicks counted without code). Days run from `firstDay` on, with zeros for a day without visits; the day in progress is never given. |
| `GET /api/v1/days` | The same days for every site at once, under `sites`, each with its `domain`, `timezone` and `firstDay`: one call for a tool that reads them all each morning. |
| `GET /api/v1/sites/<domain>/breakdowns` | The totals, the events and the first 100 rows of each table (`page`, `entry`, `exit`, `referrer`, `utm_*`, `country`, `browser`, `os`, `device`, `event`) over the days asked. |

Days are the site's own, `YYYY-MM-DD`, `from` and `to` included, 400 days at
most. A wrong key answers `401`, a site of another organisation or an unknown
one `404`, a bad range `400`.

## Letting an AI assistant read the figures

Passant is also an MCP server, at `https://YOUR-PASSANT-HOST/mcp`: an assistant
such as Claude can read the figures of your sites and write a client's monthly
report from them. It uses an **API key** from the **Access** page. Give the
assistant a key of its own, so that you can delete it alone.

In Claude, add a custom connector named “Passant” with that address; in its request headers,
choose `authorization` and enter `Bearer`, a space, then the key. In Claude Code:

```bash
claude mcp add --transport http passant https://YOUR-PASSANT-HOST/mcp --header "Authorization: Bearer $PASSANT_KEY"
```

| Tool | What it reads |
|---|---|
| `list_sites` | Every site, its first day, its goals, and whether it went quiet. |
| `site_summary` | One site over a period: visitors, visits, goals and their rate, events, the period before, and the first 15 rows of each table. |
| `result_origins` | For each source, campaign and entry page of a site, the visitors who reached a goal, or sent an event you name, and the rate. |
| `compare_sites` | The headline figures of every site over the same period. |

It also offers one prompt, `monthly_report` (“Monthly report of a site”): give the
site, by its domain or its name, and optionally the month (`YYYY-MM`, the month
before by default) and the language. The assistant calls the tools above and writes
the report in the same eight lines every month: the period, visitors, sources, most
read pages, requests received, clicks, what changed on the site (left for you to
fill in) and one action for the next month. In Claude
Code it is `/mcp__passant__monthly_report`.

A period is one of the dashboard's, or any days up to 400. Whole months are
compared with the whole months before. When a site was first followed during the
period, the answer says since when.

Good to know:

- The tools only read. A key reads **every site** of the instance: do not hand it
  to a client, who has the public link or a viewer account.
- What the assistant reads is sent to the company that runs it. These are totals
  per page, source or country, never one visitor's visit.
- Page addresses, sources and event names are written by whoever visits a site,
  so a visitor could hide a sentence meant for the assistant in one. Passant tells
  the assistant to treat them as data. Stay careful if the same conversation can
  also send messages or change things elsewhere.
- Assistants that only accept a sign-in page, and no key, cannot connect yet.

## Forgotten password

Everyone changes their own password under **Password**, in the round button at
the end of the top bar. Their other devices are then signed out.

Someone who forgot theirs asks an owner. On the **Access** page, the owner
opens **Reset the password** next to that person and sends them the link
Passant gives. It works once, for 24 hours, and stops working as soon as the
password changes by any other means. Using it signs the account out
everywhere.

An owner who forgot their own password, with no other owner to ask, makes the
link from a clone of this repository, signed in to the Cloudflare account
that holds the instance:

```bash
npm install
npx wrangler login
npm run reset-link -- https://<your-instance-address> <your-email>
```

The command only reads the database: it prints the link, which you open
within 24 hours. With several Cloudflare accounts, set
`CLOUDFLARE_ACCOUNT_ID` to the one that holds the instance.

## Updating

Each release is a tag (`v0.4.0`) with a section in
[CHANGELOG.md](CHANGELOG.md), which says when a release changes the database.
An update replaces the Worker's code and applies the new files of
`migrations/`. Your figures, accounts and sites stay where they are, and the
address of the script does not change: there is nothing to paste again on your
sites.

From the clone you deployed from:

```bash
git pull
npm install
npm run deploy
```

If you used the button, the copy on your Git account does not follow this
repository on its own. Bring the new commits into it and push: Cloudflare then
builds and deploys the push with the commands the button filled in from
`package.json` (`npm run build`, `npm run deploy`), unless you changed them.
`npm run deploy` is the one that applies migrations.

Two things to know:

- Migrations are applied before the new code goes live, so a new table is
  there when the code asks for it. They only add tables and columns, which the
  code still running meanwhile ignores. On the very first deploy there is no
  database yet: the deploy creates it, and its tables come right after.
- Migrations only go forward. To undo a release that changed the database,
  deploy the previous tag and restore the database with
  [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/),
  which keeps 7 days of history on the free plan. Restoring overwrites
  everything recorded since that point.

## Security and privacy

- The tracker sends the page path, the three `utm_` tags, the referring site's
  host and, for a click that contacts the site, its kind. Other query parameters and the URL fragment never leave the page.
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

The country flags come from [flag-icons](https://github.com/lipis/flag-icons) (MIT) and
the logos of sources and browsers from [Simple Icons](https://simpleicons.org) (CC0). The
dashboard serves them itself: opening it asks nothing of another site.
