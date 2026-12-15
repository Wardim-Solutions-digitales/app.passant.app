-- An account made after someone was removed could get their number, and their
-- old session with it. New accounts now start at a random version; this does the
-- same once for those that exist, so invited people sign in again. Number 1, who
-- set the instance up, never had anyone's number before them.
UPDATE users SET token_version = 1 + abs(random() % 1000000000000) WHERE id > 1;
