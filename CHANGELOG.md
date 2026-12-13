# Changelog

All notable changes to Passant are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Database changes ship as numbered
files in `migrations/` and are applied by `npm run deploy`.

## [Unreleased]

### Added

- Several sites on one account: `POST /api/sites` lets an owner add a site,
  and the product bar switches between them.
- An "All sites" page with the totals and one card per site (visitors, visits,
  events, who is there now), served by `GET /api/overview`.
- The events of a site are totalled (`events` in the statistics) and shown in
  a headline tile with the most frequent names.

### Changed

- A site's page opens on four headline figures; pages per visit, bounce rate
  and average visit sit on a line under them.
- Dashboard restyled after the public site: Inter and Fraunces typefaces, an
  ink product bar holding the account, pill buttons and period selector.
- Breakdowns grouped into five tabbed cards instead of twelve. Events sit next
  to the pages and stay visible when empty, with the line to paste.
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

[Unreleased]: https://github.com/Wardim-Solutions-digitales/app.passant.app/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Wardim-Solutions-digitales/app.passant.app/releases/tag/v0.1.0
