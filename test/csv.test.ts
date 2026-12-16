import { describe, expect, it } from 'vitest';

import { toCsv } from '../src/shared/csv';
import { DIMENSIONS, type Stats } from '../src/shared/types';

const metrics = (visitors: number) => ({ visitors, sessions: visitors, pageviews: visitors * 2, bounces: 0, duration: 60 });

function stats(): Stats {
  const breakdowns = Object.fromEntries(DIMENSIONS.map((dim) => [dim, []])) as unknown as Stats['breakdowns'];
  breakdowns.page = [{ val: '/pricing', ...metrics(3) }];
  breakdowns.event = [{ val: 'quote', ...metrics(1) }];
  breakdowns.utm_campaign = [{ val: '=HYPERLINK("http://evil.example")', ...metrics(1) }, { val: 'spring, "sale"', ...metrics(1) }, { val: 'a;=1+1;@x', ...metrics(1) }];
  return {
    site: { id: 1, domain: 'example.com', timezone: 'UTC' },
    period: '7d',
    from: '2026-03-04',
    to: '2026-03-10',
    live: 0,
    totals: metrics(5),
    events: 1,
    goals: [{ id: 1, name: 'Quote requests', kind: 'event', target: 'quote', visitors: 1, count: 2 }],
    filters: {},
    filteredFrom: null,
    step: 'day',
    series: [{ t: '2026-03-10', visitors: 5, pageviews: 10 }],
    previous: null,
    breakdowns,
  } as Stats;
}

describe('the CSV export', () => {
  const lines = () => toCsv(stats()).trimEnd().split('\r\n');

  it('starts with a header and the totals of the period', () => {
    expect(lines().slice(0, 2)).toEqual([
      'section,value,visitors,visits,pageviews,bounces,duration_seconds',
      'total,2026-03-04/2026-03-10,5,5,10,0,60',
    ]);
  });

  it('has one line per point of the chart and per row of each table', () => {
    expect(lines()).toContain('day,2026-03-10,5,,10,,');
    expect(lines()).toContain('page,/pricing,3,3,6,0,60');
    expect(lines()).toContain('event,quote,1,1,2,0,60');
    expect(lines()).toContain('goal,Quote requests,1,,2,,');
  });

  it('quotes commas and quotes, and keeps a spreadsheet from running what a visitor typed', () => {
    expect(lines()).toContain(`utm_campaign,"'=HYPERLINK(""http://evil.example"")",1,1,2,0,60`);
    expect(lines()).toContain('utm_campaign,"spring, ""sale""",1,1,2,0,60');
    // Many spreadsheets also split at semicolons.
    expect(lines()).toContain("utm_campaign,a;'=1+1;'@x,1,1,2,0,60");
  });
});
