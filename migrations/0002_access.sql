-- Viewers and invitations.
--
-- An owner reads every site of the organisation. A viewer reads the sites
-- listed here, and nothing else.
CREATE TABLE site_access (
  user_id INTEGER NOT NULL REFERENCES users(id),
  site_id INTEGER NOT NULL REFERENCES sites(id),
  PRIMARY KEY (user_id, site_id)
) WITHOUT ROWID;

-- An invitation waiting to be accepted. The owner passes the link on; it
-- carries a random token of which only the SHA-256 is kept, so a copy of the
-- database does not let anyone in.
CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES orgs(id),
  -- One open invitation per address: inviting again replaces the link.
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'viewer')),
  -- JSON array of site ids, for a viewer.
  sites TEXT NOT NULL DEFAULT '[]',
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
