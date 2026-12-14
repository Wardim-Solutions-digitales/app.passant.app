/**
 * Password reset links, without a table: `<user id>.<expiry>.<signature>`.
 *
 * The signature covers the account's current password hash, so a link stops
 * working the moment the password changes, through this link or any other way:
 * it can be used once. It is signed with the instance's cookie key, which only
 * the Worker and whoever holds the Cloudflare account can read.
 *
 * No imports: scripts/reset-link.mjs runs this file in Node as it is.
 */

export const RESET_TTL = 24 * 60 * 60;

const toHex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function sign(secret: string, id: number, passwordHash: string, expires: number): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  // The prefix keeps this signature from ever matching one made for a cookie.
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(`password-reset\n${id}\n${expires}\n${passwordHash}`)));
}

export async function resetToken(secret: string, id: number, passwordHash: string, expires: number): Promise<string> {
  return `${id}.${expires}.${await sign(secret, id, passwordHash, expires)}`;
}

/** The user id and expiry a token claims, before its signature is checked. */
export function parseResetToken(token: unknown): { id: number; expires: number } | null {
  const match = typeof token === 'string' ? /^(\d{1,15})\.(\d{1,15})\.[0-9a-f]{64}$/.exec(token) : null;
  return match ? { id: Number(match[1]), expires: Number(match[2]) } : null;
}

/** Whether the token was made for this account as it stands, and is still in time. */
export async function checkResetToken(token: string, secret: string, passwordHash: string, now: number): Promise<boolean> {
  const claimed = parseResetToken(token);
  if (!claimed || claimed.expires <= now) return false;
  const expected = await resetToken(secret, claimed.id, passwordHash, claimed.expires);
  const a = new TextEncoder().encode(token);
  const b = new TextEncoder().encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}
