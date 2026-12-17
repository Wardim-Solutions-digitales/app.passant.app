import { describe, expect, it } from 'vitest';

import { httpsOf } from '../src/dashboard/secure';

describe('a dashboard opened without encryption', () => {
  it('moves to the same address in https, before anything is typed', () => {
    expect(httpsOf('http://passant.example.com/')).toBe('https://passant.example.com/');
    expect(httpsOf('http://passant.example.com/?x=1#/site/a.example/settings')).toBe('https://passant.example.com/?x=1#/site/a.example/settings');
  });

  it('stays where it is in https, and on this computer', () => {
    for (const href of ['https://passant.example.com/', 'http://localhost:8787/', 'http://127.0.0.1:8787/#/sites', 'http://[::1]:8787/', 'http://app.localhost/']) {
      expect(httpsOf(href)).toBe(null);
    }
  });
});
