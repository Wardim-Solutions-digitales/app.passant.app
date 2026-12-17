-- A site someone marked as a favourite: it comes first in their lists. Each
-- person has their own, viewers included.
CREATE TABLE favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, site_id)
) WITHOUT ROWID;

-- The icon of a site, fetched by this server from the site itself, so the
-- dashboard asks no one else. Looked for again a week after `fetched_at`;
-- `body` is NULL while none has been found.
CREATE TABLE site_icons (
  site_id INTEGER PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  type TEXT,
  body BLOB,
  fetched_at INTEGER NOT NULL
);
