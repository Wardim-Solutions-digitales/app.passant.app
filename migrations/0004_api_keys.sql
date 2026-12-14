-- Keys another tool reads an organisation's figures with (GET /api/v1/...).
-- Only a SHA-256 of the key is kept: it is shown once, when it is made.
-- `hint` is its last four characters, to tell keys apart in the list.
-- `used_day` is the last UTC day it was used, written at most once a day.
CREATE TABLE api_keys (
  id INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES orgs(id),
  name TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_day TEXT
);
CREATE INDEX api_keys_org ON api_keys (org_id);
