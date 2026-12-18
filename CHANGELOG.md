# Changelog

All notable changes to Passant are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Database changes ship as numbered
files in `migrations/` and are applied by `npm run deploy`.

## [Unreleased]

## [0.12.4] - 2026-12-18

Nothing to change in the database.

### Added

- A new site's first steps sit beside a line figure that answers the pointer while the first
  visit is awaited: Riffle, a tray of cards from [Hairline](https://github.com/lucasmarkes/hairline)
  (MIT, see NOTICE), in the dashboard's colours. It adds about 10 kB, compressed, to the dashboard.

## [0.12.3] - 2026-12-18

Nothing to change in the database.

### Changed

- The dashboard answers the hand better. Buttons, filter chips and site cards give a little when
  pressed; the site switcher and the account menu grow out of the control that opened them.
- While a page loads, grey shapes stand where the figures or the sites will be, instead of the
  word "Loading". They show only once the wait is long enough to notice.
- The copy button of the script comes back to "Copy" after two seconds, so a second copy is
  confirmed too.

## [0.12.2] - 2026-12-17

Nothing to change in the database.

### Changed

- The monthly report in Claude gives the change in visitors against the month before, in
  percent. `site_summary` computes it for each figure (`previous.changePercent`), null when the
  figure was zero before, so the assistant quotes it instead of working it out.

## [0.12.1] - 2026-12-17

Nothing to change in the database.

### Added

- All sites can be sorted by the change in visitors against the period before, to find first
  the sites that rise or fall the most. Sites without a period before to compare with come
  last, whichever way.

## [0.12.0] - 2026-12-17

Nothing to change in the database.

### Added

- All sites shows how each figure moved against the period before, in percent: on the totals
  and on each site's card, as a site's own page already did. A site not yet followed for the
  whole period before shows no change, and the totals show one only when every site has it.

## [0.11.2] - 2026-12-17

Nothing to change in the database.

### Fixed

- A dark site icon stays visible on a dark background: in dark mode and in the top bar it
  sits on a light tile.

## [0.11.1] - 2026-12-17

Nothing to change in the database.

### Added

- The site's icon on its public page too, sent with the page's answer: the page has no
  account to fetch it with.

### Changed

- `npm run deploy` applies the migrations before the new code goes live, so a new table is
  there when the code asks for it. On a first deploy, with no database yet, they still
  come right after it.
- On a phone, a site's sections wrap onto two lines instead of scrolling sideways.

### Fixed

- The public page shows the site's name under its domain, as 0.8.0 said it would.

## [0.11.0] - 2026-12-17

`npm run deploy` adds two tables, `favorites` and `site_icons`.

### Added

- A star on each site: a person's favourite sites come first in All sites and in the site
  switcher. Each person has their own, viewers included.
- Each site's own icon before its name. Once a week the hourly task opens the site's home
  page from the instance and keeps the icon it names, up to 100 kB; the dashboard asks only
  the instance for it. A site without one keeps its coloured initial.

## [0.10.0] - 2026-12-17

Nothing to change in the database.

### Added

- A logo before the common sources (Google, Facebook, Instagram, LinkedIn, ChatGPT…) and
  browsers, an initial in a colour of its own before any other, a flag before each country
  and an icon before each device. All are served by the instance itself: opening the
  dashboard asks nothing of another site.

## [0.9.5] - 2026-12-17

Nothing to change in the database.

### Fixed

- On a phone, the dates under a chart of a week no longer touch: one in two is shown,
  the last day included.

## [0.9.4] - 2026-12-17

Nothing to change in the database.

### Added

- Two options for an instance that adds its own rules, both unused by a
  self-hosted one: a notice at the top of every page is shown as a warning only
  when it says so, and the way to add a site can be hidden while adding is refused.

### Fixed

- Devices read in the language of the page ("Ordinateur", "Tablette", "Mobiel").
- No space before the colon of an active filter in English and Dutch.
- The links that invite to choose a goal open the settings on the goals.

## [0.9.3] - 2026-12-17

Nothing to change in the database.

### Added

- The dashboard in Dutch, for a browser set to Dutch. Not yet read by a native
  speaker.

### Fixed

- No space before the colon after a site's domain in English; long figure names
  on the site cards break instead of running into each other.

## [0.9.2] - 2026-12-17

Nothing to change in the database.

### Added

- A site that never had a visit shows its first steps on its page: the line to
  paste, the installation check, and for owners a link to choose a goal. They go
  away with the first visit.

## [0.9.1] - 2026-12-17

Nothing to change in the database.

### Added

- **Check the installation**, in a site's settings: Passant opens the site's home
  page and says whether this instance's script is on it, a Passant script of
  another address instead, or none, or that the page could not be opened. Viewers
  can use it too.

## [0.9.0] - 2026-12-17

Nothing to change in the database.

### Added

- The MCP server offers a prompt, `monthly_report`: given a site and a month, the
  assistant reads the figures with the existing tools and writes a client's report
  in the same eight lines every month. The Access page and the README say how to
  use it.

## [0.8.2] - 2026-12-17

Nothing to change in the database.

### Changed

- A viewer now sees the install part of a site's settings: the script, how to
  count an action, and how to exclude one's own visits. A developer invited as a
  viewer can put the script in place. Goals, the time zone, the public link and
  deletion stay with owners.

## [0.8.1] - 2026-12-17

Nothing to change in the database.

### Security

- A dashboard opened at its `http://` address now moves to `https://` before it
  shows anything, so a password is never typed on a page without encryption.
  Cloudflare serves these pages without running the Worker, which is why the page
  does it itself. Addresses on this computer (`localhost`) stay as they are.

## [0.8.0] - 2026-12-17

The database changes: sites get a column for their name. `npm run deploy` applies it.

### Added

- A site can have a name, such as the client it is for: given when it is added or
  later in its settings, up to 80 characters. It shows under the domain on **All
  sites** and on the site's page, and the search and the site switcher find it.
  Anyone who can read the site sees it, through its public link too.
- `GET /api/v1/sites` and the `list_sites` tool give each site's `name`, or `null`.

## [0.7.1] - 2026-12-16

Nothing to change in the database.

### Security

- For up to a minute after a site was deleted, its visits could be stored for the
  next site added, which is given the same number. They are now refused.
- One machine could keep an owner from signing in, by failing on their address often
  enough. Attempts that are refused no longer count, and each limit on a network
  address now covers a whole IPv6 network.
- An address that contains a link or a second address is refused.
- In the CSV export, what a visitor typed after a semicolon can no longer start a
  formula.

### Fixed

- A request whose body is `null` is refused instead of failing.

## [0.7.0] - 2026-12-15

The database changes: the invitations table is remade, open invitations are kept.
`npm run deploy` applies it.

### Added

- Three options for an instance that has such things, all off by default and read
  at build time: `VITE_SIGN_UP_URL` and `VITE_FORGOT_URL` add their links to the
  sign-in page, `VITE_HELP_EMAIL` says where to write when a domain is already
  taken. The invitation page also says so when the server sent the link by email.
- A server built on this one can send a link for the account menu, a message for
  the top of the dashboard and a sentence for a refused site. This one sends none.
- Tests with two organisations on one instance, which try every route of one on
  what belongs to the other.

### Fixed

- Two organisations of one instance can invite the same address: the second
  invitation no longer cancels the first. A self-hosted instance has a single
  organisation and was not affected.

## [0.6.2] - 2026-12-15

### Security

- The session of someone removed could open the account of the next person
  invited, for up to 30 days: SQLite gives the number of a deleted row to the next
  one, and a session was only that number and a counter starting at 1. Accounts now
  start at a random counter. People who were invited are signed out once when you
  update, which also closes any session left over from before. Versions 0.4.0 to
  0.6.1 are affected.

## [0.6.1] - 2026-12-15

### Fixed

- For an AI assistant, the days before a site was first followed were given as
  days without visits. `site_summary` now starts its series on the first day
  followed, and says which day that is, as does `compare_sites`.

### Changed

- The assistant is told not to quote the average visit length of imported days,
  and the README says why it is too long for days coming from Edgemetry.

## [0.6.0] - 2026-12-15

An AI assistant can read the figures. No database change, and nothing to change
on your sites.

### Added

- An MCP server at `/mcp`, for an AI assistant such as Claude to read the figures
  and prepare a client's report. Four tools, which only read: the list of sites,
  the summary of one, where its results come from, and all sites side by side. It
  uses the API keys of the Access page, which now shows the address to copy.

## [0.5.3] - 2026-12-15

Calls and e-mails counted without code, the rate of each source, and a word
when a site goes quiet. No database change, and nothing to paste again: the
script on your sites updates itself.

### Added

- Clicks on a phone number, an email address or a WhatsApp number are counted
  without code, as `click:phone`, `click:email` and `click:whatsapp`. The number
  or the address is never sent. A click the page already names with `passant()`
  is not counted twice, and share buttons are left out.
- These clicks are offered when choosing a goal, even before the first one.
- "Where results come from", in a site's Events section, for viewers and on the
  public link too: for each source, campaign and entry page, the visitors who
  reached a goal and their conversion rate.
- A site that stops receiving visits is pointed out on All sites and on its own
  page. The wait depends on how often the site is usually visited.

### Changed

- A one-page visit with a click on a phone number, an email address or a
  WhatsApp number is no longer a bounce, as with any event. On sites with such
  links, the bounce rate goes down and the number of events up.

## [0.5.2] - 2026-12-15

Goals: say which events and pages matter. Database change: `npm run deploy`
applies migration `0005_goals.sql`.

### Added

- Goals, set by owners in a site's Settings: a readable name for an event or a
  page, up to twenty per site. Events already received are offered to pick.
- Goals come first on a site's overview and Events tab, on its card in All
  sites, for viewers, on the public link and in the CSV export. A site without
  goals keeps showing its events. Past days are counted too.
- All sites can be sorted by goals.

### Changed

- The conversion rate of an event is now the visitors who sent it out of all
  the visitors. It was the number of times out of the visits, which counted a
  form sent twice as two. Rates show one decimal.
- The database gains a table (`goals`). `npm run deploy` applies the migration.
- On phones, the tables leave their room to the names: events no longer show
  the number of times there, which the overview still gives.

### Fixed

- A site's Settings no longer overflow the width of a phone.

## [0.5.1] - 2026-12-14

### Added

- `GET /api/v1/days` gives the closed days of every site in one call.
- Each day of the read API carries `byEvent`: every event name of the day
  with how many times it was sent and by how many visitors.

## [0.5.0] - 2026-12-14

A read-only API for other tools, with keys. Database change: `npm run deploy`
applies migration `0004_api_keys.sql`.

### Added

- A read-only API for other tools, such as a client portal: the sites, one
  row per closed day, and the tables over any range of days.
- API keys, made and deleted by owners in Access. A key is shown once and
  only its hash is stored; the list says when each was last used.

### Changed

- The database gains a table (`api_keys`). `npm run deploy` applies the
  migration.
- Visit rows (the `sessions` table, which holds the daily visitor id) are
  deleted after 13 months by the hourly task, once their day is folded into
  the daily totals. Daily totals are kept. No database change.

## [0.4.2] - 2026-12-14

All sites can be sorted and searched. No database change.

### Added

- All sites can be sorted by name, visitors, visits, pageviews or events, in
  either direction, and searched by name. The order chosen is kept in the
  browser.
- Each site card shows its pageviews too.

### Changed

- A site's address holds its domain (`#/site/example.com`) instead of its
  number. Links with the number still work.

## [0.4.1] - 2026-12-14

A way back in after a forgotten password, a public link per site, CSV export,
and sites that can be changed or deleted. Database change: `npm run deploy`
applies migration `0003_share.sql`.

### Added

- A public link per site, made in its Settings: anyone who has it reads that
  site's figures without an account. It can be replaced or cut at any time.
- Export CSV, next to the periods: the figures on screen, filters included.
  Values that a spreadsheet would run as a formula are escaped.
- An owner can change a site's time zone, and delete a site with everything
  counted for it.

- Everyone can change their own password from the account menu. Their other
  sessions end; a wrong current password counts as a failed sign-in.
- An owner can make a password reset link for someone else on the Access page.
  It works once, for 24 hours, and signs that account out everywhere.
- `npm run reset-link` prints such a link for any account, the owner's
  included, to whoever holds the Cloudflare account of the instance.
- The sign-in page says what to do after forgetting a password.
- README: "Updating" and "Forgotten password" sections.

### Changed

- Viewers no longer see a site's Settings section: it only held what an owner
  needs.
- The database gains a column (`sites.share_token`). `npm run deploy` applies
  the migration.

## [0.4.0] - 2026-12-13

Filters, viewers invited by link, longer periods and a new top bar.
Database change: `npm run deploy` applies migration `0002_access.sql`.

### Added

- Three more periods: last month, 90 days and 12 months, the last one drawn
  month by month.
- On a site's page, each headline figure shows its change against the period
  before, when the site's history covers that period; the dates of both
  periods are written under the figures.
- Filters: clicking a row of any table counts every figure of the site over
  the visits that match, and several filters combine. Filters read the visits
  Passant counted itself, not days imported from another tool; the dashboard
  says so when it matters.
- Viewers: an owner invites someone by link, as an owner or as a viewer of
  chosen sites, and manages it all on a new Access page. A viewer reads
  those sites and nothing else. See "Giving someone access" in the README.
- A choice of theme in the top bar: light, dark, or the one of the device.

### Changed

- Long periods (last month, 90 days, 12 months) and filtered figures refresh
  every five minutes instead of every thirty seconds, to spare the D1 rows
  read per day.
- The database gains two tables (`site_access`, `invites`). `npm run deploy`
  applies the migration.
- The top bar stays in place while the page scrolls, and the account (address,
  role, access page, sign out) sits behind one button.
- Adding a site is no longer at the bottom of the list of sites: a **+** in
  the top bar and a button at the head of All sites open the form.

### Fixed

- On a phone, the second card of a site's overview was half as wide as the
  others and its link spilled out of it.

## [0.3.0] - 2026-12-13

Import from Edgemetry, and an hourly job that holds with dozens of sites.
No database change: `npm run deploy` is enough to upgrade from 0.2.0.

### Added

- Import from Edgemetry: `npm run import:edgemetry` reads the daily aggregates
  of an Edgemetry instance and writes a SQL file that brings its history into
  Passant, creating the sites that are missing. Days Passant counted itself
  are never replaced. See "Coming from Edgemetry" in the README.

### Fixed

- The hourly job folds the finished days of every site with two D1 queries
  instead of two per site. With about 25 sites it went over the 50 queries a
  Worker may run on the free plan.

## [0.2.0] - 2026-12-13

Several sites on one account, and a dashboard in seven sections per site.
No database change: `npm run deploy` is enough to upgrade from 0.1.0.

### Added

- Several sites on one account: `POST /api/sites` lets an owner add a site,
  and the product bar switches between them.
- An "All sites" page with the totals and one card per site (visitors, visits,
  events, who is there now), served by `GET /api/overview`.
- The events of a site are totalled (`events` in the statistics) and shown in
  a headline tile with the most frequent names.
- A site has seven sections, each with its own address: overview, pages,
  sources, geography, tech, events and settings. The lists go up to 100 values
  instead of ten, with the share of visitors of each row; events show a
  conversion rate (times it happened, per visit). The settings hold the script,
  the event line and how to leave your own visits out.
- Changing the period dims the figures until the new ones arrive instead of
  emptying the page.
- Geography shows the countries on a globe that faces the first of them, next
  to their table. Country positions come from Natural Earth (public domain).
- The product bar reads as a path, "All sites / the site", and its site
  switcher is a search field with keyboard navigation (Ctrl or ⌘ K), made for
  accounts with dozens of sites.

### Changed

- A site's page opens on four headline figures; pages per visit, bounce rate
  and average visit sit on a line under them.
- Dashboard restyled after the public site: Inter and Fraunces typefaces, an
  ink product bar holding the account, pill buttons and period selector.
- The overview of a site shows five summary cards instead of twelve tables,
  each leading to its section. Events sit next to the pages.
- Sign-in and setup pages in two panes: the form, and an ink pane with a
  turning globe of dots drawn from Natural Earth land data (public domain).

## [0.1.0] - 2026-12-13

First deployable version: one site, one owner account.

### Added

- Tracking script (632 bytes gzipped): pageviews, single-page apps, custom
  events with `passant('name')`. No cookie, nothing written to the browser.
- Event ingestion into sessions, one D1 row written per event.
- Daily visitor hash with a salt that is deleted afterwards. No IP stored.
- Statistics per site time zone: visitors, visits, pageviews, bounce rate,
  visit duration, pages, entry and exit pages, sources, UTM, countries,
  browsers, operating systems, devices, events.
- Hourly cron that folds closed days into daily statistics.
- First-run setup form, password sign-in, throttled login attempts.
- Dashboard in English and French, light and dark.
- Deploy to Cloudflare button with automatic database creation.

### Security

- Events are refused when their `Origin` is another site, limited to 120 per
  minute per address, and capped in size.
- The tracker sends only the path, the `utm_` tags and the referrer's host.
- Passwords are stretched in the browser (600,000 PBKDF2 iterations) before
  the Worker hashes them, and re-hashed when the iteration count changes.
- Sign-in throttling counts per account and address, so a stranger cannot lock
  the owner out, and cannot be bypassed with parallel requests.
- Signing out invalidates the session everywhere.
- Security headers on the dashboard and the API; no per-request logs.

[Unreleased]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.12.4...HEAD
[0.12.4]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.12.3...v0.12.4
[0.12.3]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.12.2...v0.12.3
[0.12.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.11.2...v0.12.0
[0.11.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.5...v0.10.0
[0.9.5]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.8.2...v0.9.0
[0.8.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/releases/tag/v0.1.0
