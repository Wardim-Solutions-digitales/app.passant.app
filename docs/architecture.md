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

Unique visitors are exact per day. Over several days they are the sum of the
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
