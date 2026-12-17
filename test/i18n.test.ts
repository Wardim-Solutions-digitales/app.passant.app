import { afterEach, describe, expect, it, vi } from 'vitest';

// Typed by hand: the dashboard is built for the browser, and these tests are not.
type I18n = { lang: string; t: Record<string, unknown>; fmt: { hour: (hh: string) => string; device: (name: string) => string } };
const page = { documentElement: { lang: '' } };
const I18N = '../src/dashboard/i18n';

/** The dashboard's strings, as a browser in that language loads them. */
async function load(language: string): Promise<I18n> {
  vi.resetModules();
  vi.stubGlobal('navigator', { language });
  vi.stubGlobal('document', page);
  return (await import(/* @vite-ignore */ I18N)) as I18n;
}

describe('the language of the dashboard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('speaks Dutch to a Dutch browser', async () => {
    const { lang, t, fmt } = await load('nl-BE');
    expect(lang).toBe('nl');
    expect(t.signIn).toBe('Aanmelden');
    expect(t.eventsExample).toBe('offerte');
    expect(fmt.hour('14')).toBe('14:00');
    expect(page.documentElement.lang).toBe('nl');
  });

  it('names the devices in the language of the page', async () => {
    const fr = (await load('fr-BE')).fmt;
    expect(['Desktop', 'Mobile', 'Tablet', 'Other'].map(fr.device)).toEqual(['Ordinateur', 'Mobile', 'Tablette', 'Other']);
    expect((await load('nl-BE')).fmt.device('Mobile')).toBe('Mobiel');
    expect((await load('en-GB')).fmt.device('Desktop')).toBe('Desktop');
  });

  it('keeps French and English, and English for any other language', async () => {
    expect((await load('fr-BE')).lang).toBe('fr');
    expect((await load('en-GB')).lang).toBe('en');
    expect((await load('de-DE')).lang).toBe('en');
  });
});
