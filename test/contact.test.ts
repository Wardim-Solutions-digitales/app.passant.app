import { describe, expect, it } from 'vitest';

import { contactOf } from '../src/tracker/contact';

describe('links that contact the site', () => {
  it('knows a phone number, an email address and a WhatsApp number', () => {
    expect(contactOf('tel:+3281000000')).toBe('phone');
    expect(contactOf('mailto:info@example.com')).toBe('email');
    expect(contactOf('mailto:info@example.com?subject=Quote')).toBe('email');
    expect(contactOf('https://wa.me/32470000000')).toBe('whatsapp');
    expect(contactOf('https://wa.me/message/ABCDEF')).toBe('whatsapp');
    expect(contactOf('https://api.whatsapp.com/send?phone=32470000000&text=Hi')).toBe('whatsapp');
    expect(contactOf('https://api.whatsapp.com/send/?text=Hi&phone=32470000000')).toBe('whatsapp');
    expect(contactOf('whatsapp://send?phone=32470000000')).toBe('whatsapp');
  });

  it('leaves share buttons and every other link alone', () => {
    for (const href of [
      'mailto:?subject=Read%20this&body=https://example.com',
      'https://wa.me/?text=Read%20this',
      'https://api.whatsapp.com/send?text=Read%20this',
      'whatsapp://send?text=Read%20this',
      'https://example.com/tel:123',
      'https://example.com/?to=mailto:a@b.c',
      'https://notwa.me/32470000000',
      '',
    ])
      expect(contactOf(href), href).toBeUndefined();
  });
});
