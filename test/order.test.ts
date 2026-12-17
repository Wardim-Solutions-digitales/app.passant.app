import { describe, expect, it } from 'vitest';

import { arrange, siteFromPath } from '../src/dashboard/order';
import type { SiteSummary } from '../src/shared/types';

const summary = (id: number, domain: string, visitors: number, events = 0): SiteSummary => ({
  site: { id, domain, timezone: 'UTC', name: null },
  range: { from: '2026-03-05', to: '2026-03-11' },
  live: 0,
  previous: null,
  visitors,
  sessions: visitors,
  pageviews: visitors * 2,
  events,
  goals: null,
  quietSince: null,
  series: [],
});

const list = [summary(1, 'garage-lambert.example', 30, 1), summary(2, 'boulangerie-martin.example', 50), summary(3, 'atelier.example', 30, 4)];
const domains = (sites: SiteSummary[]) => sites.map((s) => s.site.domain);

describe('arrange', () => {
  it('sorts by name, A to Z or Z to A', () => {
    expect(domains(arrange(list, { by: 'name', desc: false }, ''))).toEqual(['atelier.example', 'boulangerie-martin.example', 'garage-lambert.example']);
    expect(domains(arrange(list, { by: 'name', desc: true }, ''))[0]).toBe('garage-lambert.example');
  });

  it('puts the favourites first, each group in the order asked', () => {
    const marked = list.map((s) => (s.site.id === 1 ? { ...s, site: { ...s.site, favorite: true } } : s));
    expect(domains(arrange(marked, { by: 'name', desc: false }, ''))).toEqual(['garage-lambert.example', 'atelier.example', 'boulangerie-martin.example']);
    expect(domains(arrange(marked, { by: 'visitors', desc: true }, ''))).toEqual(['garage-lambert.example', 'boulangerie-martin.example', 'atelier.example']);
  });

  it('sorts by a figure, ties by name', () => {
    expect(domains(arrange(list, { by: 'visitors', desc: true }, ''))).toEqual(['boulangerie-martin.example', 'atelier.example', 'garage-lambert.example']);
    expect(domains(arrange(list, { by: 'visitors', desc: false }, ''))).toEqual(['atelier.example', 'garage-lambert.example', 'boulangerie-martin.example']);
    expect(domains(arrange(list, { by: 'events', desc: true }, ''))).toEqual(['atelier.example', 'garage-lambert.example', 'boulangerie-martin.example']);
  });

  it('sorts by goals, the sites without any after those at zero', () => {
    const goals = [{ ...list[0]!, goals: null }, { ...list[1]!, goals: 0 }, { ...list[2]!, goals: 3 }];
    expect(domains(arrange(goals, { by: 'goals', desc: true }, ''))).toEqual(['atelier.example', 'boulangerie-martin.example', 'garage-lambert.example']);
  });

  it('sorts by how visitors moved against the period before, the sites without a comparison last', () => {
    const then = (s: SiteSummary, visitors: number | null): SiteSummary => ({ ...s, previous: visitors === null ? null : { visitors, sessions: 0, pageviews: 0, events: 0, goals: null } });
    // 30 from 20 is +50 %; 50 from 100 is -50 %; 30 from nothing has no comparison.
    const moved = [then(list[0]!, 20), then(list[1]!, 100), then(list[2]!, null)];
    expect(domains(arrange(moved, { by: 'change', desc: true }, ''))).toEqual(['garage-lambert.example', 'boulangerie-martin.example', 'atelier.example']);
    expect(domains(arrange(moved, { by: 'change', desc: false }, ''))).toEqual(['boulangerie-martin.example', 'garage-lambert.example', 'atelier.example']);
    // A site that had no visitor before rose more than any other.
    expect(domains(arrange([then(list[0]!, 20), then(list[1]!, 0)], { by: 'change', desc: true }, ''))[0]).toBe('boulangerie-martin.example');
  });

  it('keeps the sites whose name holds the search, whatever the case', () => {
    expect(domains(arrange(list, { by: 'name', desc: false }, '  BOUL '))).toEqual(['boulangerie-martin.example']);
    expect(arrange(list, { by: 'name', desc: false }, 'nothing')).toEqual([]);
  });

  it('finds a site by the name its owner gave it too', () => {
    const named = [{ ...list[0]!, site: { ...list[0]!.site, name: 'Client Dupont' } }, list[1]!, list[2]!];
    expect(domains(arrange(named, { by: 'name', desc: false }, 'dupont'))).toEqual(['garage-lambert.example']);
  });

  it('leaves the list it was given untouched', () => {
    arrange(list, { by: 'visitors', desc: true }, '');
    expect(list[0]!.site.id).toBe(1);
  });
});

describe('siteFromPath', () => {
  const sites = list.map((s) => s.site);

  it('finds a site by its domain, or by its number for older links', () => {
    expect(siteFromPath(sites, 'atelier.example')?.id).toBe(3);
    expect(siteFromPath(sites, '2')?.domain).toBe('boulangerie-martin.example');
    expect(siteFromPath(sites, 'unknown.example')).toBeUndefined();
    expect(siteFromPath(sites, undefined)).toBeUndefined();
  });
});
