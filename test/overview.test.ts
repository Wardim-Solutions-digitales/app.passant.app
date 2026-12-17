import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { getOverview } from '../src/worker/stats';
import { hit, setup } from './helpers';

const NOW = Date.parse('2026-03-12T12:00:00Z') / 1000;
const SITE = { id: 1, domain: 'garage.example', timezone: 'UTC' };
const visit = (day: string, ip: string, name?: string) => hit(SITE, { at: `${day}T10:00:00Z`, ip, ...(name ? { name } : {}) });

describe('All sites against the period before', () => {
  it('gives each site the figures of the period before', async () => {
    await setup('garage.example', 'UTC');
    // The 7 days are 6 to 12 March; the 7 before, 27 February to 5 March.
    await visit('2026-02-27', '203.0.113.1');
    await visit('2026-03-01', '203.0.113.1');
    await visit('2026-03-01', '203.0.113.2', 'quote');
    for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4']) await visit('2026-03-11', ip);

    const [site] = (await getOverview(env.DB, 1, '7d', NOW)).sites;
    expect(site!.visitors).toBe(4);
    expect(site!.previous).toEqual({ visitors: 3, sessions: 3, pageviews: 2, events: 1, goals: null });
  });

  it('has none for a site not followed for the whole period before', async () => {
    await setup('garage.example', 'UTC');
    await visit('2026-03-01', '203.0.113.1');
    await visit('2026-03-11', '203.0.113.1');
    expect((await getOverview(env.DB, 1, '7d', NOW)).sites[0]!.previous).toBeNull();
  });

  it('has none for today, as on a site’s page', async () => {
    await setup('garage.example', 'UTC');
    await visit('2026-02-27', '203.0.113.1');
    expect((await getOverview(env.DB, 1, 'today', NOW)).sites[0]!.previous).toBeNull();
  });
});
