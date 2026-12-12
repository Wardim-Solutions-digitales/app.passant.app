import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';

import { type Me, PERIODS, type Period, type SiteInfo } from '../shared/types';
import { type AppEnv, currentUser, login, setup, signOut } from './auth';
import { collect } from './ingest';
import { type SiteRow, getStats } from './stats';

export const app = new Hono<AppEnv>();

app.use('/api/*', bodyLimit({ maxSize: 4096, onError: (c) => c.text('payload too large', 413) }));

// Event collection: called cross-site by the tracker, so it is registered
// before the same-origin check below and carries no cookie.
app.post('/api/e', async (c) => {
  // A per-address brake on floods. The counter lives in Cloudflare's memory
  // for a minute; nothing about the address is stored.
  const ip = c.req.header('cf-connecting-ip') ?? '';
  if (c.env.EVENTS && !(await c.env.EVENTS.limit({ key: ip })).success) {
    return c.text('too many requests', 429, { 'cache-control': 'no-store' });
  }
  return collect(c.env.DB, c.req.raw, Date.now());
});

// Everything else is the dashboard's own API: same-origin only, never cached.
app.use('/api/*', csrf(), secureHeaders(), async (c, next) => {
  await next();
  c.header('cache-control', 'no-store');
});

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
app.post('/api/logout', async (c) => {
  await signOut(c);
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
