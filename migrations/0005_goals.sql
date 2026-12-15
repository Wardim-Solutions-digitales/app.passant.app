-- What counts as a result on a site: an event sent, or a page read. Goals are
-- computed when the figures are read, so a new one covers past days too, and
-- changing or deleting one loses nothing that was counted.
CREATE TABLE goals (
  id INTEGER PRIMARY KEY,
  site_id INTEGER NOT NULL REFERENCES sites(id),
  name TEXT NOT NULL,
  -- The dimension it reads, and the value it looks for there.
  kind TEXT NOT NULL CHECK (kind IN ('event', 'page')),
  target TEXT NOT NULL,
  UNIQUE (site_id, kind, target)
);
