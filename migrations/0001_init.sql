-- Passant schema, phase 1.
--
-- Fact tables are WITHOUT ROWID so the primary key *is* the table: one row
-- written per insert or update, no secondary index to pay for, and every read
-- is a range scan that starts with site_id (tenants never scan each other).

-- Instance-wide key/value: cookie signing secret and daily visitor salts.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- A self-hosted instance has exactly one organisation, created by the setup
-- wizard. SaaS mode has many. Every configuration table carries org_id.
CREATE TABLE orgs (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  -- pbkdf2$<iterations>$<salt hex>$<hash hex>
  password TEXT NOT NULL,
  -- Bumped to invalidate every outstanding session cookie of this user.
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE memberships (
  user_id INTEGER NOT NULL REFERENCES users(id),
  org_id INTEGER NOT NULL REFERENCES orgs(id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'viewer')),
  PRIMARY KEY (user_id, org_id)
) WITHOUT ROWID;

CREATE TABLE sites (
  id INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES orgs(id),
  domain TEXT NOT NULL UNIQUE,
  -- IANA name. Days and hours are bucketed in this zone at ingestion.
  timezone TEXT NOT NULL DEFAULT 'UTC',
  -- Last local day folded into stats_daily ('' = none yet).
  rolled_day TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- One row per visit, created and extended at ingestion by a single upsert.
-- `day` and `hour` are the site-local date and hour the session started.
-- `visitor` is a daily-salted hash; once the salt is deleted it is a random
-- number that cannot be linked to an IP address or to another day.
CREATE TABLE sessions (
  site_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  start_ts INTEGER NOT NULL,
  last_ts INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  entry_path TEXT NOT NULL,
  exit_path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  pageviews INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0,
  -- JSON objects: {"/pricing": 2} and {"signup": 1}.
  paths TEXT NOT NULL DEFAULT '{}',
  event_names TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (site_id, day, visitor, start_ts)
) WITHOUT ROWID;

-- Closed days, one row per dimension value. Written once per site per day by
-- the hourly cron; long date ranges read this instead of scanning sessions.
CREATE TABLE stats_daily (
  site_id INTEGER NOT NULL,
  dim TEXT NOT NULL,
  day TEXT NOT NULL,
  val TEXT NOT NULL,
  visitors INTEGER NOT NULL,
  sessions INTEGER NOT NULL,
  pageviews INTEGER NOT NULL,
  bounces INTEGER NOT NULL,
  duration INTEGER NOT NULL,
  PRIMARY KEY (site_id, dim, day, val)
) WITHOUT ROWID;

-- Failed logins, for throttling. `key` is 'e:<email>' or 'i:<hashed ip>'.
CREATE TABLE login_failures (
  key TEXT NOT NULL,
  ts INTEGER NOT NULL,
  nonce INTEGER NOT NULL,
  PRIMARY KEY (key, ts, nonce)
) WITHOUT ROWID;
