/**
 * The icon of each site, shown before its name in the dashboard. This server
 * fetches it from the site itself, as a browser would, keeps it, and looks
 * again a week later: the dashboard asks no one else.
 */

import type { Context } from 'hono';

import { MAY_READ } from './access';
import { type AppEnv, currentUser } from './auth';
import { firstBytes } from './install';

const MAX_PAGE = 1_000_000;
const MAX_ICON = 100_000;
const WEEK = 7 * 24 * 60 * 60;
// shortcut: five sites an hour, up to four requests each, is 840 sites a week; raise it for more.
const PER_RUN = 5;
const IMAGE = /^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|gif|jpeg|webp)$/;

/** An attribute of a tag, quoted or not. */
const attribute = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((value) => value !== undefined);

/** The icons a page names, best first, then the address browsers try on their own. */
export function iconLinks(html: string, page: string): string[] {
  const icons: string[] = [];
  const touch: string[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attribute(tag, 'rel') ?? '').toLowerCase().split(/\s+/);
    const href = attribute(tag, 'href');
    const url = href ? URL.parse(href, page) : null;
    if (!url || !/^https?:$/.test(url.protocol)) continue;
    if (rel.includes('icon')) icons.push(url.href);
    else if (rel.includes('apple-touch-icon')) touch.push(url.href);
  }
  return [...new Set([...icons, ...touch, new URL('/favicon.ico', page).href])];
}

async function open(url: string, accept: string): Promise<Response | null> {
  try {
    const response = await fetch(url, { headers: { accept, 'user-agent': 'Passant icon fetch' }, signal: AbortSignal.timeout(10_000) });
    if (response.ok) return response;
    await response.body?.cancel();
  } catch {
    // Unreachable: as if there were nothing.
  }
  return null;
}

/** The first of the site's icons that is a small image, or null. */
async function findIcon(domain: string): Promise<{ type: string; body: Uint8Array } | null> {
  const page = `https://${domain}/`;
  const home = await open(page, 'text/html');
  const html = home ? new TextDecoder().decode(await firstBytes(home, MAX_PAGE)) : '';
  for (const url of iconLinks(html, home?.url || page).slice(0, 3)) {
    const icon = await open(url, 'image/*');
    if (!icon) continue;
    const type = (icon.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!IMAGE.test(type)) {
      await icon.body?.cancel();
      continue;
    }
    const body = await firstBytes(icon, MAX_ICON + 1);
    if (body.length > 0 && body.length <= MAX_ICON) return { type, body };
  }
  return null;
}

/** Fetch the icons not looked for in a week, new sites first. Called by the hourly cron. */
export async function refreshIcons(db: D1Database, now: number): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.domain FROM sites s LEFT JOIN site_icons i ON i.site_id = s.id
       WHERE i.fetched_at IS NULL OR i.fetched_at <= ? ORDER BY i.fetched_at IS NOT NULL, i.fetched_at LIMIT ${PER_RUN}`,
    )
    .bind(now - WEEK)
    .all<{ id: number; domain: string }>();
  for (const site of results) {
    const icon = await findIcon(site.domain);
    await (icon
      ? db
          .prepare('INSERT INTO site_icons (site_id, type, body, fetched_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (site_id) DO UPDATE SET type = ?2, body = ?3, fetched_at = ?4')
          .bind(site.id, icon.type, icon.body, now)
      : // None found, or the site is down for now: the icon it had stays.
        db.prepare('INSERT INTO site_icons (site_id, fetched_at) VALUES (?1, ?2) ON CONFLICT (site_id) DO UPDATE SET fetched_at = ?2').bind(site.id, now)
    ).run();
  }
}

/** A site's icon, for whoever may read the site. */
export async function serveIcon(c: Context<AppEnv>): Promise<Response> {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const icon = await c.env.DB.prepare(
    `SELECT i.type, i.body FROM site_icons i JOIN sites s ON s.id = i.site_id JOIN memberships m ON m.org_id = s.org_id
     WHERE i.site_id = ? AND m.user_id = ? AND ${MAY_READ} AND i.body IS NOT NULL`,
  )
    .bind(Number(c.req.param('id')) || 0, user.id)
    .first<{ type: string; body: ArrayBuffer | number[] }>();
  if (!icon) return c.json({ error: 'not_found' }, 404);
  return c.body(new Uint8Array(icon.body), 200, {
    'content-type': icon.type,
    'cache-control': 'private, max-age=86400',
    // An SVG opened on its own, outside an <img>, runs nothing.
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
}
