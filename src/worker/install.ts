/**
 * Whether a site carries the script: Passant opens its home page, as a browser
 * would without running it, and looks for this instance's `p.js`. A script added
 * by a tag manager is not in the page itself; the answer says so.
 */

import type { Context } from 'hono';

import type { InstallCheck } from '../shared/types';
import { MAY_READ } from './access';
import { type AppEnv, currentUser } from './auth';

/** Enough to reach the head of any page, and no more. */
const MAX_BYTES = 1_000_000;

/** What a page's script tags say: this instance's script, a Passant script of another address, or none. */
export function scriptIn(html: string, page: string, origin: string): 'here' | 'elsewhere' | 'none' {
  let elsewhere = false;
  for (const [, src] of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
    const url = URL.parse(src!, page);
    if (!url?.pathname.endsWith('/p.js')) continue;
    if (url.origin === origin) return 'here';
    elsewhere = true;
  }
  return elsewhere ? 'elsewhere' : 'none';
}

/** The first bytes of a page, as text. */
const headOf = async (response: Response) => new TextDecoder().decode(await firstBytes(response, MAX_BYTES));

/** The first `max` bytes of a body, or a few more: reading stops there. */
export async function firstBytes(response: Response, max: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  await reader.cancel();
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

// shortcut: no limit on how often someone who reads a site checks it; each check is one request
// to a domain its owner registered. Add one if checks are ever abused.
export async function checkInstall(c: Context<AppEnv>): Promise<Response> {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const site = await c.env.DB.prepare(
    `SELECT s.domain FROM sites s JOIN memberships m ON m.org_id = s.org_id WHERE s.id = ? AND m.user_id = ? AND ${MAY_READ}`,
  )
    .bind(Number(c.req.param('id')) || 0, user.id)
    .first<{ domain: string }>();
  if (!site) return c.json({ error: 'not_found' }, 404);

  const page = `https://${site.domain}/`;
  let answer: InstallCheck;
  try {
    const response = await fetch(page, { headers: { accept: 'text/html', 'user-agent': 'Passant install check' }, signal: AbortSignal.timeout(10_000) });
    answer = response.ok
      ? { result: scriptIn(await headOf(response), response.url || page, new URL(c.req.url).origin) }
      : { result: 'unreachable', status: response.status };
  } catch {
    answer = { result: 'unreachable' };
  }
  return c.json(answer);
}
