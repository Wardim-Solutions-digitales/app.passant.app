# Architecture

Passant is one Cloudflare Worker and one D1 database. The same code runs a
self-hosted instance on the free plan and the hosted multi-tenant service.

## Storage

Every event runs a single SQL statement: it extends the visitor's open session
(less than 30 minutes of inactivity) or creates a new one. There is no raw
event table.

| Table | Role | Written |
|---|---|---|
| `sessions` | One row per visit: entry and exit page, source, UTM, country, device, page and event counts (JSON). | 1 row per event |
| `stats_daily` | Closed days, one row per dimension value. | Once per site per day, by the cron |
| `goals` | What a site should bring in: a name, and the event or the page it looks for. | Rarely |
| `sites`, `orgs`, `users`, `memberships`, `site_access`, `invites` | Configuration. Every table carries `org_id` or hangs off one that does. | Rarely |

Why this shape:

- **Real sessions and live numbers** come for free: the session row is current
  the moment an event lands.
- **Exact, stackable filters**: a session row holds every dimension, so any
  combination is one `WHERE` clause. A filtered read computes every figure
  from `sessions`, folded days included, so it costs one pass over the
  period's visits per table of the page; the dashboard refreshes it every
  five minutes rather than every thirty seconds.
- **One row written per event.** The D1 free plan allows 100,000 rows written
  per day, and an update costs the same as an insert.
- **Cheap long ranges**: twelve months read `stats_daily`, not `sessions`.
- **Tenant isolation**: every fact table is clustered by `site_id`, and access
  to a site goes through one authorisation rule (`MAY_READ` in
  `src/worker/access.ts`): the user owns the site's organisation, or has a
  row for that site in `site_access`.

Options that were rejected:

- *Hourly raw tables dropped by cron (Edgemetry).* No sessions, no time zones,
  unindexed scans across every site, and the cost of `DROP` is undocumented.
- *Workers Analytics Engine.* Three-month retention, sampling, unique counts
  only reliable on the index, and queries need an account API token over HTTP,
  which rules out one-click deploys and local tests.
- *One D1 database per customer.* D1 bindings are declared at deploy time, so a
  new customer would need a redeploy or an API token.

## Visitors and privacy

A visitor is `sha256(daily salt, site id, IP address, user agent)`, truncated
to 64 bits. The salt is random, rotates at 00:00 UTC, and is deleted the day
after it expires. The IP address is used in memory only and never stored. No
cookie and no browser storage is written.

A session that runs across midnight UTC is continued by also checking the
hash computed with the previous day's salt.

Unique visitors are counted per day, with one known gap: the salt changes at
midnight UTC while days follow the site's time zone, so someone who visits
before and after midnight UTC, in two separate visits, counts twice in that
local day. Over several days they are the sum of the
daily figures: the same person on two days counts twice, because nothing links
the two hashes.

## Time zones

Each site has an IANA time zone. The local day and hour of a session are
computed when it starts and stored on the row, so every query is a plain
`GROUP BY day`. Changing a site's time zone affects new sessions only.

## Aggregation

One cron trigger runs hourly. For each site it folds every finished local day
into `stats_daily`, but only once no session of that day is still open, so a
closed day never changes afterwards. `sites.rolled_day` records how far the
fold has got; reads take days up to it from `stats_daily` and later days from
`sessions`. Both sides are produced by the same SQL, so a figure is identical
before and after the fold.

Pageviews are attributed to the day and hour their session started.

Goals are never stored as figures. The site's row is read with its goals, and
their counts come out of the same single query as the tables, from the `event`
and `page` rows. They count visitors rather than visits because days imported
from another tool have no visit count for events.

Where results come from is the one table that needs two things about the same
visit, its source and what it did, so it cannot come from `stats_daily`. It
reads `sessions` in a single pass, on its own request, only while the Events
section is open, and leaves out days imported as sums.

A quiet site is found from the same stored days: with b days with visits out of
the fourteen up to the last one, a day is empty by chance about 1 - b/15 of the
time, and the silence is reported once its whole days had less than one chance
in a hundred of following each other. Nothing is stored or sent.

Once a day is folded, its sessions are kept for 13 months, for the filters,
then deleted by the same cron. The daily totals stay.

## Limits to know

- At roughly 250 bytes per session, the 500 MB free database holds about two
  million sessions, so about 150,000 visits a month over the 13 months kept.
- The Workers free plan allows 100,000 requests per day; each event is one
  request. Static assets (dashboard, tracker script) do not count.
- After 100 pageviews in one session, further pages are still counted in the
  session total but no longer listed per path.

## Abuse and accounts

The collection endpoint is public by nature, so it is bounded rather than
authenticated:

- An event whose `Origin` header names another site is refused. Browsers set
  that header themselves, so a third-party page cannot write into a site's
  statistics.
- The `EVENTS` rate-limit binding allows 120 events per minute per address and
  Cloudflare location. Its counters live in memory at the edge; no address is
  stored.
- Paths are cut at 256 characters, campaign tags and event names at 64, bodies
  at 4 kB, and a session details paths for its first 100 pageviews and names
  for its first 100 events.

A script that omits `Origin` and rotates addresses can still spend the daily
write quota. Nothing short of authentication stops that, and a tracker cannot
authenticate. Session rows are kept after the daily rollup because filters
read them, and deleted after 13 months.

People join by invitation. An owner creates a link for an email address, a
role and, for a viewer, a list of sites; the link holds a 256-bit random token
and the database its SHA-256, so a copy of the database opens nothing. The
link works once, for seven days, and the hourly job deletes the expired ones.
Removing someone deletes their account, which ends their session at once.

A site can have one public link, `#/share/<token>` with a 256-bit random token.
Unlike an invitation, the token is stored in clear (`sites.share_token`) so the
owner can find the link again; it opens the figures of that one site and
nothing else, through two calls that carry it in the body. Those calls need no
session, so they pass the same per-address rate limit as collection.

The read API (`/api/v1/...`) takes a key in the `Authorization` header
instead of a session. A key is 32 random bytes; only its SHA-256 is stored,
with its last four characters to tell keys apart. It reads every site of the
organisation that made it, through the same queries as the dashboard, and
writes nothing but the day it was last used, at most once a day.

The MCP server (`/mcp`, `src/worker/mcp.ts`) gives an AI assistant the same
figures with the same keys, through the functions the dashboard reads with, so
the numbers are the same. It is stateless: each POST gets one JSON answer. It
speaks the protocol versions that open with `initialize`; clients of the later,
handshake-free version fall back to it. Requests with an `Origin` are refused,
since no web page has business there.

A forgotten password is handled with a reset link, which an owner makes for
someone else or `npm run reset-link` makes from the command line. It needs no
table: the token is the user id, an expiry (24 hours) and an HMAC of both and of
the account's current password hash, keyed with the cookie signing key
(`src/worker/reset-token.ts`). Any new password changes the hash, so the link
works once, and making one needs the key, which only the Worker and whoever
holds the Cloudflare account can read. Setting a password through the link, or
changing one's own, bumps the token version, so every other session ends.

Dashboard passwords are stretched twice. The browser derives a key with 600,000
PBKDF2-SHA256 iterations, salted with the account's email (`src/shared/password.ts`),
and sends that instead of the password. The Worker hashes the key again with a
random salt and `PBKDF2_ITERATIONS` (15,000, what fits in the free plan's 10 ms
of CPU). The session is a signed cookie holding the user id, a token version
and an expiry; signing out bumps the version. The signing key is generated by
the setup form and read from D1 on every request.

Sign-in attempts are recorded before the password is checked and counted in the
same transaction: 5 per account and address, 20 per address, 50 per account,
over 15 minutes. A wrong current password on the change-password form counts
the same way. Addresses are stored only as a keyed hash.
