import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';

import type { Me, SiteInfo } from '../shared/types';
import { type AppEnv, currentUser, login, setup, signOut } from './auth';
import { collect } from './ingest';

export const app = new Hono<AppEnv>();

// Event collection: called cross-site by the tracker, so it is registered
// before the same-origin check below and carries no cookie.
app.post(
  '/api/e',
  bodyLimit({ maxSize: 4096, onError: (c) => c.text('payload too large', 413) }),
  (c) => collect(c.env.DB, c.req.raw, Date.now()),
);

// Everything else is the dashboard's own API: same-origin only.
app.use('/api/*', csrf());

app.get('/api/me', async (c) => {
  const user = await currentUser(c);
  if (!user) {
    const anyone = await c.env.DB.prepare('SELECT 1 FROM users LIMIT 1').first();
    return c.json<Me>({ needsSetup: !anyone, user: null, sites: [] });
  }
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.domain, s.timezone FROM sites s
     JOIN memberships m ON m.org_id = s.org_id
     WHERE m.user_id = ? ORDER BY s.domain`,
  )
    .bind(user.id)
    .all<SiteInfo>();
  return c.json<Me>({ needsSetup: false, user: { email: user.email }, sites: results });
});

app.post('/api/setup', setup);
app.post('/api/login', login);
app.post('/api/logout', (c) => {
  signOut(c);
  return c.json({ ok: true });
});

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));
