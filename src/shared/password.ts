/**
 * Password stretching done by the dashboard, in the browser, before a password
 * is sent.
 *
 * The Workers free plan allows 10 ms of CPU per request, which is far too
 * little for a slow password hash. So the slow part runs on the visitor's
 * device: the dashboard sends this derived key instead of the password, and the
 * Worker hashes it once more with its own random salt before storing it.
 * A stolen database then costs 600,000 iterations per guess, not 15,000.
 */
const ITERATIONS = 600_000;

export async function stretchPassword(email: string, password: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  // The salt must be known before sign-in, hence the account's own address.
  const salt = encoder.encode(`passant:${email.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
