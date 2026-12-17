import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SiteInfo } from '../src/shared/types';
import { iconLinks, refreshIcons } from '../src/worker/icons';
import { call, setup } from './helpers';

const NOW = Date.parse('2026-12-17T10:00:00Z') / 1000;
const DAY = 24 * 60 * 60;
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe('finding the icons a page names', () => {
  it('lists the icons, then the touch icons, then /favicon.ico', () => {
    const html = '<link rel="stylesheet" href="/a.css"><link rel="apple-touch-icon" href="/t.png"><LINK href=/i.svg rel="icon" type="image/svg+xml"><link rel="shortcut icon" href=\'https://cdn.example/f.ico\'>';
    expect(iconLinks(html, 'https://garage.example/fr/')).toEqual([
      'https://garage.example/i.svg',
      'https://cdn.example/f.ico',
      'https://garage.example/t.png',
      'https://garage.example/favicon.ico',
    ]);
  });

  it('skips what is not an address on the web', () => {
    const html = '<link rel="icon" href="data:image/png;base64,AAAA"><link rel="icon"><link rel="icon" data-href="/x.png" href="javascript:alert(1)">';
    expect(iconLinks(html, 'https://garage.example/')).toEqual(['https://garage.example/favicon.ico']);
  });
});

describe('keeping the icon of each site', () => {
  afterEach(() => vi.restoreAllMocks());

  /** A site whose home page names `/i.png`, served as asked. */
  const site = (icon: () => Response) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === 'https://garage.example/') return new Response('<head><link rel="icon" href="/i.png"></head>', { headers: { 'content-type': 'text/html' } });
      if (url === 'https://garage.example/i.png') return icon();
      return new Response('not here', { status: 404 });
    });
  const hasIcon = async (cookie: string) => ((await (await call('/api/me', { cookie })).json()) as { sites: SiteInfo[] }).sites[0]!.icon;

  it('fetches it from the site and serves it to its readers only', async () => {
    const owner = await setup('garage.example', 'UTC');
    site(() => new Response(PNG, { headers: { 'content-type': 'image/png' } }));
    expect(await hasIcon(owner)).toBe(false);

    await refreshIcons(env.DB, NOW);
    expect(await hasIcon(owner)).toBe(true);
    const icon = await call('/api/sites/1/icon', { cookie: owner });
    expect([icon.status, icon.headers.get('content-type'), icon.headers.get('cache-control')]).toEqual([200, 'image/png', 'private, max-age=86400']);
    expect(new Uint8Array(await icon.arrayBuffer())).toEqual(PNG);
    expect((await call('/api/sites/1/icon')).status).toBe(401);
  });

  it('goes with the public link, inside its answer', async () => {
    const owner = await setup('garage.example', 'UTC');
    const { token } = (await (await call('/api/sites/1/share', { cookie: owner, method: 'PUT', body: {} })).json()) as { token: string };
    const shared = async () => ((await (await call('/api/share/site', { body: { token } })).json()) as { site: SiteInfo }).site;
    expect((await shared()).iconData).toBeUndefined();

    site(() => new Response(PNG, { headers: { 'content-type': 'image/png' } }));
    await refreshIcons(env.DB, NOW);
    expect((await shared()).iconData).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`);
  });

  it('keeps an svg from running anything when opened on its own', async () => {
    const owner = await setup('garage.example', 'UTC');
    site(() => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { headers: { 'content-type': 'image/svg+xml; charset=utf-8' } }));
    await refreshIcons(env.DB, NOW);
    const icon = await call('/api/sites/1/icon', { cookie: owner });
    expect(icon.headers.get('content-type')).toBe('image/svg+xml');
    expect(icon.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('takes nothing that is not a small image', async () => {
    const owner = await setup('garage.example', 'UTC');
    site(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    await refreshIcons(env.DB, NOW);
    vi.restoreAllMocks();
    site(() => new Response(new Uint8Array(200_000), { headers: { 'content-type': 'image/png' } }));
    await refreshIcons(env.DB, NOW + 8 * DAY);

    expect(await hasIcon(owner)).toBe(false);
    expect((await call('/api/sites/1/icon', { cookie: owner })).status).toBe(404);
  });

  it('looks again after a week, and keeps the icon it had when the site cannot be reached', async () => {
    const owner = await setup('garage.example', 'UTC');
    const fetched = site(() => new Response(PNG, { headers: { 'content-type': 'image/png' } }));
    await refreshIcons(env.DB, NOW);
    const calls = fetched.mock.calls.length;
    await refreshIcons(env.DB, NOW + 6 * DAY);
    expect(fetched.mock.calls.length).toBe(calls);

    fetched.mockRejectedValue(new Error('down'));
    await refreshIcons(env.DB, NOW + 8 * DAY);
    expect(fetched.mock.calls.length).toBeGreaterThan(calls);
    expect(await hasIcon(owner)).toBe(true);
  });
});
