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
| `sites`, `orgs`, `users`, `memberships` | Configuration. Every table carries `org_id` or hangs off one that does. | Rarely |

Why this shape:

- **Real sessions and live numbers** come for free: the session row is current
  the moment an event lands.
- **Exact, stackable filters**: a session row holds every dimension, so any
  combination is one `WHERE` clause (dashboard filters arrive in phase 2).
- **One row written per event.** The D1 free plan allows 100,000 rows written
  per day, and an update costs the same as an insert.
- **Cheap long ranges**: twelve months read `stats_daily`, not `sessions`.
- **Tenant isolation**: every fact table is clustered by `site_id`, and access
  to a site goes through one authorisation query (`sites` joined to
  `memberships`).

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

## Limits to know

- `sessions` grows forever. At roughly 250 bytes per session, the 500 MB free
  database holds about two million sessions. A retention setting comes with
  SaaS mode.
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
authenticate. Session rows are kept after the daily rollup because the filters
planned for the next phase need them; a retention period comes with those.

Dashboard passwords are stretched twice. The browser derives a key with 600,000
PBKDF2-SHA256 iterations, salted with the account's email (`src/shared/password.ts`),
and sends that instead of the password. The Worker hashes the key again with a
random salt and `PBKDF2_ITERATIONS` (15,000, what fits in the free plan's 10 ms
of CPU). The session is a signed cookie holding the user id, a token version
and an expiry; signing out bumps the version. The signing key is generated by
the setup form and read from D1 on every request.

Sign-in attempts are recorded before the password is checked and counted in the
same transaction: 5 per account and address, 20 per address, 50 per account,
over 15 minutes. Addresses are stored only as a keyed hash.
