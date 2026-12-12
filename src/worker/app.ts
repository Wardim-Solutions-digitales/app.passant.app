import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';

import { type Me, PERIODS, type Period, type SiteInfo } from '../shared/types';
import { type AppEnv, currentUser, login, setup, signOut } from './auth';
import { collect } from './ingest';
import { type SiteRow, getStats } from './stats';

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

app.get('/api/sites/:id/stats', async (c) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);

  const period = c.req.query('period') as Period;
  if (!PERIODS.includes(period)) return c.json({ error: 'period' }, 400);

  // The only way to a site: it must belong to an organisation the user is in.
  const site = await c.env.DB.prepare(
    `SELECT s.id, s.domain, s.timezone, s.rolled_day FROM sites s
     JOIN memberships m ON m.org_id = s.org_id
     WHERE s.id = ? AND m.user_id = ?`,
  )
    .bind(Number(c.req.param('id')) || 0, user.id)
    .first<SiteRow>();
  if (!site) return c.json({ error: 'not_found' }, 404);

  return c.json(await getStats(c.env.DB, site, period, Math.floor(Date.now() / 1000)));
});

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));
