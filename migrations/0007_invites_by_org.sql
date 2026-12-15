-- One open invitation per address and organisation, instead of one per address
-- on the whole instance: an organisation's invitation no longer replaces
-- another's. SQLite cannot drop a UNIQUE constraint, so the table is remade.
CREATE TABLE invites_by_org (
  token_hash TEXT PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES orgs(id),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'viewer')),
  -- JSON array of site ids, for a viewer.
  sites TEXT NOT NULL DEFAULT '[]',
  expires_at INTEGER NOT NULL,
  -- Inviting again replaces the link.
  UNIQUE (org_id, email)
) WITHOUT ROWID;

INSERT INTO invites_by_org (token_hash, org_id, email, role, sites, expires_at)
SELECT token_hash, org_id, email, role, sites, expires_at FROM invites;

DROP TABLE invites;
ALTER TABLE invites_by_org RENAME TO invites;
