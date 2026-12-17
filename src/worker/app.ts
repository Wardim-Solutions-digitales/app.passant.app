import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';

import { DIMENSIONS, type Me, PERIODS, type Period, type Role, type SiteInfo } from '../shared/types';
import { apiAllDays, apiBreakdowns, apiDays, apiSites, createKey, deleteKey, listKeys } from './api';
import { MAY_READ, acceptInvite, acceptReset, cancelInvite, createInvite, createReset, listPeople, owner, readInvite, readReset, removePerson, updatePerson } from './access';
import { type AppEnv, DOMAIN, bodyOf, changePassword, currentUser, login, setup, signOut, sourceOf, text } from './auth';
import { createGoal, deleteGoal, listGoals, updateGoal } from './goals';
import { collect, domainFrom } from './ingest';
import { serveIcon } from './icons';
import { checkInstall } from './install';
import { mcp } from './mcp';
import { deleteSite, favorite, filtersFrom, nameOf, readShared, shareSite, sharedFigures, unshareSite, updateSite } from './sites';
import { GOALS, type SiteRow, getOrigins, getOverview, getStats } from './stats';
import { isTimezone } from './time';

export const app = new Hono<AppEnv>();

app.use('/api/*', bodyLimit({ maxSize: 4096, onError: (c) => c.text('payload too large', 413) }));

// Event collection: called cross-site by the tracker, so it is registered
// before the same-origin check below and carries no cookie.
app.post('/api/e', async (c) => {
  // A per-address brake on floods. The counter lives in Cloudflare's memory
  // for a minute; nothing about the address is stored.
  if (c.env.EVENTS && !(await c.env.EVENTS.limit({ key: sourceOf(c) })).success) {
    return c.text('too many requests', 429, { 'cache-control': 'no-store' });
  }
  return collect(c.env.DB, c.req.raw, Date.now());
});

// Everything else is the dashboard's own API: same-origin only, never cached
// unless the answer says otherwise, as a site's icon does.
app.use('/api/*', csrf(), secureHeaders(), async (c, next) => {
  await next();
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});

app.get('/api/me', async (c) => {
  const user = await currentUser(c);
  if (!user) {
    const anyone = await c.env.DB.prepare('SELECT 1 FROM users LIMIT 1').first();
    return c.json<Me>({ needsSetup: !anyone, user: null, sites: [] });
  }
  const [sites, membership] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT s.id, s.domain, s.timezone, s.name, s.share_token AS share,
         EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = m.user_id AND f.site_id = s.id) AS favorite,
         EXISTS (SELECT 1 FROM site_icons i WHERE i.site_id = s.id AND i.body IS NOT NULL) AS icon
       FROM sites s JOIN memberships m ON m.org_id = s.org_id
       WHERE m.user_id = ? AND ${MAY_READ} ORDER BY favorite DESC, s.domain`,
    ).bind(user.id),
    // 'owner' sorts before 'viewer'.
    c.env.DB.prepare('SELECT role FROM memberships WHERE user_id = ? ORDER BY role LIMIT 1').bind(user.id),
  ]);
  const role = (membership!.results[0]?.role as Role | undefined) ?? 'viewer';
  // The public link of a site is the owners' business.
  type Row = Omit<SiteInfo, 'favorite' | 'icon'> & { share: string | null; favorite: number; icon: number };
  const list = (sites!.results as unknown as Row[]).map(({ share, favorite, icon, ...site }) => ({
    ...site,
    favorite: favorite === 1,
    icon: icon === 1,
    ...(role === 'owner' ? { share } : {}),
  }));
  return c.json<Me>({ needsSetup: false, user: { email: user.email, role }, sites: list });
});

app.post('/api/setup', setup);
app.post('/api/login', login);
app.post('/api/logout', async (c) => {
  await signOut(c);
  return c.json({ ok: true });
});
app.post('/api/password', changePassword);

/** Follow one more site. Only an owner can, and only in their own organisation. */
app.post('/api/sites', async (c) => {
  const who = await owner(c);
  if (who instanceof Response) return who;

  const body = await bodyOf(c);
  const domain = domainFrom(text(body.domain));
  const timezone = text(body.timezone);
  if (!DOMAIN.test(domain)) return c.json({ error: 'domain' }, 400);
  if (!isTimezone(timezone)) return c.json({ error: 'timezone' }, 400);
  const name = nameOf(body.name);
  if (name === false) return c.json({ error: 'site_name' }, 400);

  try {
    const site = await c.env.DB.prepare(
      'INSERT INTO sites (org_id, domain, timezone, name, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id, domain, timezone, name',
    )
      .bind(who.org, domain, timezone, name ?? null, Math.floor(Date.now() / 1000))
      .first<SiteInfo>();
    return c.json({ site });
  } catch (error) {
    // A domain belongs to one site on the whole instance.
    if (/constraint/i.test(String(error))) return c.json({ error: 'domain_taken' }, 409);
    throw error;
  }
});

app.get('/api/overview', async (c) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);

  const period = c.req.query('period') as Period;
  if (!PERIODS.includes(period)) return c.json({ error: 'period' }, 400);

  return c.json(await getOverview(c.env.DB, user.id, period, Math.floor(Date.now() / 1000)));
});

/** Figures of one site, for whoever may read it, over a period and through filters. */
const figures = (read: typeof getStats | typeof getOrigins) => async (c: Context<AppEnv>) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);

  const period = c.req.query('period') as Period;
  if (!PERIODS.includes(period)) return c.json({ error: 'period' }, 400);

  // The only way to a site: the user must own its organisation, or have been given it.
  const site = await c.env.DB.prepare(
    `SELECT s.id, s.domain, s.timezone, s.rolled_day, s.name, ${GOALS} FROM sites s
     JOIN memberships m ON m.org_id = s.org_id
     WHERE s.id = ? AND m.user_id = ? AND ${MAY_READ}`,
  )
    .bind(Number(c.req.param('id')) || 0, user.id)
    .first<SiteRow>();
  if (!site) return c.json({ error: 'not_found' }, 404);

  // A filter is a dimension given in the address: ?country=BE&referrer=google.com.
  const filters = filtersFrom(Object.fromEntries(DIMENSIONS.map((dim) => [dim, c.req.query(dim)])));
  if (!filters) return c.json({ error: 'filter' }, 400);

  return c.json(await read(c.env.DB, site, period, Math.floor(Date.now() / 1000), filters));
};
app.get('/api/sites/:id/stats', figures(getStats));
app.get('/api/sites/:id/origins', figures(getOrigins));
app.post('/api/sites/:id/install', checkInstall);
app.get('/api/sites/:id/icon', serveIcon);

// A site's settings, its deletion and its public link: owners only (sites.ts checks it).
app.put('/api/sites/:id', updateSite);
app.delete('/api/sites/:id', deleteSite);
app.put('/api/sites/:id/favorite', favorite);
app.delete('/api/sites/:id/favorite', favorite);
app.put('/api/sites/:id/share', shareSite);
app.delete('/api/sites/:id/share', unshareSite);
app.get('/api/sites/:id/goals', listGoals);
app.post('/api/sites/:id/goals', createGoal);
app.put('/api/sites/:id/goals/:goal', updateGoal);
app.delete('/api/sites/:id/goals/:goal', deleteGoal);
// What a public link opens, for anyone who holds it. The token travels in the body.
app.post('/api/share/site', readShared);
app.post('/api/share/stats', sharedFigures(getStats));
app.post('/api/share/origins', sharedFigures(getOrigins));

// Who has access: read and changed by owners only (access.ts checks it).
app.get('/api/people', listPeople);
app.put('/api/people/:id', updatePerson);
app.delete('/api/people/:id', removePerson);
app.post('/api/people/:id/reset', createReset);
app.post('/api/invites', createInvite);
app.delete('/api/invites', cancelInvite);
// The two calls of someone who holds an invitation link, before they have an account.
app.post('/api/invites/open', readInvite);
app.post('/api/invites/accept', acceptInvite);
// The same two calls for a password reset link.
app.post('/api/reset/open', readReset);
app.post('/api/reset', acceptReset);

// Keys for the read API: made and deleted by owners only (api.ts checks it).
app.get('/api/keys', listKeys);
app.post('/api/keys', createKey);
app.delete('/api/keys/:id', deleteKey);
// The read API, for another tool holding a key: no cookie, nothing written.
app.get('/api/v1/sites', apiSites);
app.get('/api/v1/days', apiAllDays);
app.get('/api/v1/sites/:domain/days', apiDays);
app.get('/api/v1/sites/:domain/breakdowns', apiBreakdowns);

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

// The same figures for an AI assistant, with the same keys (mcp.ts).
app.use('/mcp', bodyLimit({ maxSize: 65_536, onError: (c) => c.text('payload too large', 413) }), secureHeaders(), async (c, next) => {
  await next();
  c.header('cache-control', 'no-store');
});
app.post('/mcp', mcp);
// No stream to open and no session to close: the protocol asks for a 405.
app.all('/mcp', (c) => c.body(null, 405, { allow: 'POST' }));
// An assistant looks here for a sign-in page. Without this it would be served the dashboard.
app.all('/.well-known/*', (c) => c.json({ error: 'not_found' }, 404));
