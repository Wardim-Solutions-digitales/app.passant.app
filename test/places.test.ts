import { describe, expect, it } from 'vitest';

import { PLACES, placeOf } from '../src/dashboard/places';

describe('where a country sits on the globe', () => {
  it('gives the latitude and longitude of a country', () => {
    expect(placeOf('BE')).toEqual([51, 5]);
    expect(placeOf('AU')).toEqual([-26, 134]);
    expect(placeOf('US')).toEqual([40, -99]);
  });

  it('has nothing for a code that is not a country', () => {
    expect(placeOf('XX')).toBeUndefined();
    expect(placeOf('')).toBeUndefined();
  });

  it('only holds places that exist', () => {
    const codes = PLACES.split(' ').map((entry) => entry.slice(0, 2));
    expect(codes.length).toBeGreaterThan(200);
    for (const code of codes) {
      const [lat, lon] = placeOf(code)!;
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    }
  });
});
