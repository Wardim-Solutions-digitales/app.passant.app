/**
 * The same address in https, for a dashboard opened in plain http; null when it
 * already is in https, or runs on this computer. Cloudflare serves the page
 * without the Worker, so the page moves itself, before a password is typed.
 */
export function httpsOf(href: string): string | null {
  const url = new URL(href);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol !== 'http:' || local) return null;
  url.protocol = 'https:';
  return url.href;
}
