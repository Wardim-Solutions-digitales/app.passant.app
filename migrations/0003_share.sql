-- A public, read-only link to one site's figures: #/share/<token>. Kept in
-- clear, unlike invitations, so the owner can find the link again; it opens
-- one site's figures and nothing else. NULL: no link.
ALTER TABLE sites ADD COLUMN share_token TEXT;
CREATE UNIQUE INDEX sites_share_token ON sites (share_token);
