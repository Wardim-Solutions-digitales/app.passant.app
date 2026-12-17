import { afterEach, describe, expect, it, vi } from 'vitest';

import { scriptIn } from '../src/worker/install';
import { ORIGIN, call, cookieOf, setup } from './helpers';

const HERE = `${ORIGIN}/p.js`;

describe('finding the script in a page', () => {
  it('finds this instance’s script, however the tag is written', () => {
    expect(scriptIn(`<head><script defer src="${HERE}"></script></head>`, 'https://garage.example/', ORIGIN)).toBe('here');
    expect(scriptIn(`<SCRIPT src='${HERE}' defer data-local>`, 'https://garage.example/', ORIGIN)).toBe('here');
    expect(scriptIn(`<script async src=${HERE}></script>`, 'https://garage.example/', ORIGIN)).toBe('here');
  });

  it('tells a script of another address from no script at all', () => {
    expect(scriptIn('<script defer src="https://old.example/p.js"></script>', 'https://garage.example/', ORIGIN)).toBe('elsewhere');
    expect(scriptIn('<script defer src="/p.js"></script>', 'https://garage.example/', ORIGIN)).toBe('elsewhere');
    expect(scriptIn('<script src="https://cdn.example/app.js"></script><p>p.js</p>', 'https://garage.example/', ORIGIN)).toBe('none');
  });
});

describe('checking a site’s installation', () => {
  afterEach(() => vi.restoreAllMocks());

  const page = (body: string, status = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status, headers: { 'content-type': 'text/html' } }));

  it('opens the home page of the site and says what it found', async () => {
    const owner = await setup('garage.example', 'UTC');
    const fetched = page(`<html><head><script defer src="${HERE}"></script></head></html>`);
    const answer = await call('/api/sites/1/install', { cookie: owner, body: {} });
    expect(await answer.json()).toEqual({ result: 'here' });
    expect(String(fetched.mock.calls[0]![0])).toBe('https://garage.example/');
  });

  it('says when the site cannot be opened', async () => {
    const owner = await setup('garage.example', 'UTC');
    page('gone', 404);
    expect(await (await call('/api/sites/1/install', { cookie: owner, body: {} })).json()).toEqual({ result: 'unreachable', status: 404 });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('timeout'));
    expect(await (await call('/api/sites/1/install', { cookie: owner, body: {} })).json()).toEqual({ result: 'unreachable' });
  });

  it('is open to whoever reads the site, and to no one else', async () => {
    const owner = await setup('garage.example', 'UTC');
    await call('/api/sites', { cookie: owner, body: { domain: 'other.example', timezone: 'UTC' } });
    const { token } = (await (await call('/api/invites', { cookie: owner, body: { email: 'dev@example.com', role: 'viewer', sites: [1] } })).json()) as { token: string };
    const viewer = cookieOf(await call('/api/invites/accept', { body: { token, password: 'a good long password' } }));
    const fetched = page('<html></html>');
    expect(await (await call('/api/sites/1/install', { cookie: viewer, body: {} })).json()).toEqual({ result: 'none' });
    expect((await call('/api/sites/2/install', { cookie: viewer, body: {} })).status).toBe(404);
    expect((await call('/api/sites/1/install', { body: {} })).status).toBe(401);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});
