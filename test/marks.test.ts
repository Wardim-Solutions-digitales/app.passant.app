import { describe, expect, it } from 'vitest';

import { markOf } from '../src/dashboard/marks';

const brand = (dim: Parameters<typeof markOf>[0], val: string) => {
  const mark = markOf(dim, val);
  return mark?.kind === 'brand' ? mark.name : mark?.kind;
};

describe('the mark beside a row', () => {
  it('knows the common sources by their host', () => {
    expect(brand('referrer', 'google.be')).toBe('google');
    expect(brand('referrer', 'google.com.br')).toBe('google');
    expect(brand('referrer', 'mail.google.com')).toBe('gmail');
    expect(brand('referrer', 'l.facebook.com')).toBe('facebook');
    expect(brand('referrer', 'm.youtube.com')).toBe('youtube');
    expect(brand('referrer', 't.co')).toBe('x');
    expect(brand('referrer', 'lnkd.in')).toBe('linkedin');
    expect(brand('referrer', 'chatgpt.com')).toBe('chatgpt');
    expect(brand('referrer', 'be.search.yahoo.com')).toBe('yahoo');
  });

  it('gives any other source its initial, always in the same colour', () => {
    const mark = markOf('referrer', 'garage-dupont.be');
    expect(mark).toMatchObject({ kind: 'letter', letter: 'G' });
    expect(markOf('referrer', 'garage-dupont.be')).toEqual(mark);
    expect(markOf('referrer', 'google.evil.com')).toMatchObject({ kind: 'letter', letter: 'E' });
    expect(markOf('utm_source', 'newsletter')).toMatchObject({ kind: 'letter', letter: 'N' });
  });

  it('reads a campaign source by its name, and marks a direct visit', () => {
    expect(brand('utm_source', 'facebook')).toBe('facebook');
    expect(brand('utm_source', 'LinkedIn')).toBe('linkedin');
    expect(markOf('referrer', '')).toEqual({ kind: 'icon', name: 'direct' });
  });

  it('draws a dark brand in the colour of the text, to be seen on a dark theme', () => {
    expect(markOf('referrer', 'x.com')).toMatchObject({ color: 'currentColor' });
    expect(markOf('referrer', 'google.be')).toMatchObject({ color: '#4285F4' });
  });

  it('flags a country, devices, browsers and systems, and nothing else', () => {
    expect(markOf('country', 'BE')).toMatchObject({ kind: 'flag', url: expect.stringMatching(/be.*\.svg/) });
    expect(markOf('country', 'XX')).toBeUndefined();
    expect(markOf('device', 'Mobile')).toEqual({ kind: 'icon', name: 'mobile' });
    expect(markOf('device', 'Other')).toBeUndefined();
    expect(brand('browser', 'Safari')).toBe('safari');
    expect(brand('browser', 'Edge')).toBe('edge');
    expect(brand('os', 'iOS')).toBe('apple');
    expect(brand('os', 'Windows')).toBe('windows');
    expect(markOf('browser', 'Other')).toBeUndefined();
    expect(markOf('page', '/')).toBeUndefined();
  });
});
