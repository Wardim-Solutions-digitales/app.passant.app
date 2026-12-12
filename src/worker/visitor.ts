/**
 * Visitor identification without cookies or stored identifiers.
 *
 *     visitor = sha256(daily salt, site id, IP address, user agent)[0..8]
 *
 * The salt is random, one per UTC day, and deleted the day after it expires
 * (see pruneSalts), after which that day's hashes are plain random numbers.
 * The IP address only ever exists in memory.
 *
 * Salts live in D1 rather than KV: INSERT OR IGNORE followed by a read is
 * strongly consistent, so every isolate agrees on the day's salt from the
 * first request. The approach follows Edgemetry (MIT, see NOTICE).
 */

const KEY = 'salt:';

// Salts never change once created, so an isolate can remember the pair it
// last used. `previous` is null when yesterday had no traffic at all.
let cached: { day: string; salt: string; previous: string | null } | undefined;

export async function dailySalts(
  db: D1Database,
  day: string,
  previousDay: string,
): Promise<{ salt: string; previous: string | null }> {
  if (cached?.day === day) return cached;

  const read = async () => {
    const { results } = await db
      .prepare('SELECT key, value FROM settings WHERE key IN (?, ?)')
      .bind(KEY + day, KEY + previousDay)
      .all<{ key: string; value: string }>();
    return new Map(results.map((row) => [row.key, row.value]));
  };

  let salts = await read();
  if (!salts.has(KEY + day)) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    // First writer wins; every other isolate reads this value back.
    await db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(KEY + day, hex(bytes)).run();
    salts = await read();
  }

  const salt = salts.get(KEY + day);
  if (!salt) throw new Error(`could not establish a salt for ${day}`);
  cached = { day, salt, previous: salts.get(KEY + previousDay) ?? null };
  return cached;
}

/** Delete every salt older than `keepFromDay`. */
export async function pruneSalts(db: D1Database, keepFromDay: string): Promise<void> {
  await db
    .prepare(`DELETE FROM settings WHERE key LIKE '${KEY}%' AND key < ?`)
    .bind(KEY + keepFromDay)
    .run();
}

export async function visitorHash(salt: string, siteId: number, ip: string, userAgent: string): Promise<string> {
  const material = new TextEncoder().encode(`${salt}\n${siteId}\n${ip}\n${userAgent}`);
  const digest = await crypto.subtle.digest('SHA-256', material);
  return hex(new Uint8Array(digest, 0, 8));
}

export function hex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}
