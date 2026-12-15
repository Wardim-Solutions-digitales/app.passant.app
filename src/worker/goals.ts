/**
 * The goals of a site: what its owner wants from it, named. A goal points at
 * an event or a page; its figures are computed when they are read (stats.ts),
 * never stored, so it covers past days as soon as it exists.
 */

import type { Context } from 'hono';

import type { Goal, GoalInput, GoalKind } from '../shared/types';
import { type AppEnv, text } from './auth';
import { normalizeDomain, normalizeEvent, normalizePath } from './ingest';
import { ownSite } from './sites';

type AppContext = Context<AppEnv>;

const MAX_GOALS = 20;

/** The goals, and the events the site has already sent, most frequent first, to choose from. */
export async function listGoals(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  const [goals, events] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare('SELECT id, name, kind, target FROM goals WHERE site_id = ? ORDER BY id').bind(site.id),
    c.env.DB
      .prepare(
        `SELECT val FROM (
           SELECT val, SUM(pageviews) AS n FROM stats_daily WHERE site_id = ?1 AND dim = 'event' GROUP BY val
           UNION ALL
           SELECT j.key, SUM(j.value) FROM sessions, json_each(sessions.event_names) AS j WHERE site_id = ?1 AND day > ?2 GROUP BY j.key
         ) GROUP BY val ORDER BY SUM(n) DESC, val LIMIT 100`,
      )
      .bind(site.id, site.rolled_day),
  ]);
  return c.json({ goals: goals!.results as unknown as Goal[], events: events!.results.map((row) => row.val as string) });
}

export async function createGoal(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  const goal = await goalFrom(c, site.domain);
  if (goal instanceof Response) return goal;
  return unlessTaken(c, async () => {
    const made = await c.env.DB.prepare(
      `INSERT INTO goals (site_id, name, kind, target)
       SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM goals WHERE site_id = ?1) < ${MAX_GOALS}`,
    )
      .bind(site.id, goal.name, goal.kind, goal.target)
      .run();
    return made.meta.changes === 0 ? c.json({ error: 'too_many_goals' }, 400) : c.json({ ok: true });
  });
}

export async function updateGoal(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  const goal = await goalFrom(c, site.domain);
  if (goal instanceof Response) return goal;
  return unlessTaken(c, async () => {
    const changed = await c.env.DB.prepare('UPDATE goals SET name = ?, kind = ?, target = ? WHERE id = ? AND site_id = ?')
      .bind(goal.name, goal.kind, goal.target, goalId(c), site.id)
      .run();
    return changed.meta.changes === 0 ? c.json({ error: 'not_found' }, 404) : c.json({ ok: true });
  });
}

export async function deleteGoal(c: AppContext): Promise<Response> {
  const site = await ownSite(c);
  if (site instanceof Response) return site;
  await c.env.DB.prepare('DELETE FROM goals WHERE id = ? AND site_id = ?').bind(goalId(c), site.id).run();
  return c.json({ ok: true });
}

const goalId = (c: AppContext) => Number(c.req.param('goal')) || 0;

/** Two goals on the same thing would count it twice. */
async function unlessTaken(c: AppContext, write: () => Promise<Response>): Promise<Response> {
  try {
    return await write();
  } catch (error) {
    if (/constraint/i.test(String(error))) return c.json({ error: 'goal_taken' }, 409);
    throw error;
  }
}

/** The goal sent, its target written the way visits are stored, or the answer to send instead. */
async function goalFrom(c: AppContext, domain: string): Promise<GoalInput | Response> {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = text(body.name);
  if (name.length < 1 || name.length > 60) return c.json({ error: 'goal_name' }, 400);
  const kind = body.kind as GoalKind;
  const given = text(body.target);
  const target = kind === 'event' ? eventTarget(given) : kind === 'page' ? pageTarget(given, domain) : null;
  return target ? { name, kind, target } : c.json({ error: 'goal_target' }, 400);
}

function eventTarget(given: string): string | null {
  const event = normalizeEvent(given);
  // `pageview` is how the tracker names a page read: no event is stored under it.
  return given.length > 64 || event === 'pageview' ? null : event;
}

/** The path of a page of this site, given as a path or as the address copied from the browser. */
function pageTarget(given: string, domain: string): string | null {
  if (given === '') return null;
  const bare = given.replace(/^https?:\/\//i, '');
  const host = bare.split(/[/?#]/, 1)[0]!;
  const ours = normalizeDomain(host) === domain;
  if (bare !== given && !ours) return null;
  const path = ours ? bare.slice(host.length) : given;
  const url = URL.parse(`https://${domain}${path.startsWith('/') ? '' : '/'}${path}`);
  return url && normalizePath(url.pathname);
}
