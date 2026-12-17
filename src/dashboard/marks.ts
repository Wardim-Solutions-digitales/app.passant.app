/// <reference types="vite/client" />
import type { Dimension } from '../shared/types';
import { INITIALS, LOGOS } from './brands';

type Brand = keyof typeof LOGOS | keyof typeof INITIALS;

/** What is drawn before the name of a row: a logo, a flag, an icon, or an initial. */
export type Mark =
  | { kind: 'brand'; name: Brand; color: string; path?: string; letter?: string }
  | { kind: 'letter'; letter: string; color: string }
  | { kind: 'flag'; url: string }
  | { kind: 'icon'; name: 'direct' | 'desktop' | 'mobile' | 'tablet' };

// Flags from flag-icons (MIT, see flags/LICENSE), served by this instance as files, never inlined in the
// code: only those on screen are loaded.
const FLAGS = import.meta.glob<string>('./flags/*.svg', { query: '?url&no-inline', import: 'default', eager: true });

/** Hosts first, the more precise before the broader (gmail before google). */
const HOSTS: Array<[RegExp, Brand]> = [
  [/^mail\.google\.|^com\.google\.android\.gm$/, 'gmail'],
  [/^gemini\.google\./, 'gemini'],
  [/^maps\.google\.|^maps\.app\.goo\.gl$/, 'maps'],
  [/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$|^com\.google\.android/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)yahoo\.com$/, 'yahoo'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)ecosia\.org$/, 'ecosia'],
  [/(^|\.)qwant\.com$/, 'qwant'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$|^com\.facebook\./, 'facebook'],
  [/(^|\.)messenger\.com$/, 'messenger'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/, 'pinterest'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, 'chatgpt'],
  [/(^|\.)perplexity\.ai$/, 'perplexity'],
  [/(^|\.)claude\.ai$/, 'claude'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)github\.com$/, 'github'],
  [/(^|\.)(telegram\.org|t\.me)$/, 'telegram'],
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)bsky\.app$/, 'bluesky'],
  [/(^|\.)trustpilot\.com$/, 'trustpilot'],
];

/** Campaign sources are names people typed: "facebook", "fb", "LinkedIn"… */
const NAMES: Record<string, Brand> = { fb: 'facebook', ig: 'instagram', twitter: 'x', gmb: 'maps', 'google-maps': 'maps' };

const BROWSERS: Record<string, Brand> = {
  Chrome: 'chrome', Safari: 'safari', Firefox: 'firefox', Edge: 'edge', Opera: 'opera', Brave: 'brave', Vivaldi: 'vivaldi',
  'Samsung Internet': 'samsung', DuckDuckGo: 'duckduckgo',
};
const SYSTEMS: Record<string, Brand> = { iOS: 'apple', macOS: 'apple', Windows: 'windows', Android: 'android', ChromeOS: 'chrome' };
const DEVICES = { Desktop: 'desktop', Mobile: 'mobile', Tablet: 'tablet' } as const;

// Strong enough to carry a white letter, on a light or a dark theme.
const PALETTE = ['#2F6FDE', '#C2410C', '#0F766E', '#7C3AED', '#B91C1C', '#4D7C0F', '#A16207', '#BE185D'];

const brand = (name: Brand): Mark => ({ kind: 'brand', name, ...(name in LOGOS ? LOGOS[name as keyof typeof LOGOS] : INITIALS[name as keyof typeof INITIALS]) });

/** The initial of a name, in a colour that is always the same for it. */
function initial(name: string): Mark | undefined {
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0];
  if (!letter) return undefined;
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return { kind: 'letter', letter: letter.toUpperCase(), color: PALETTE[Math.abs(hash) % PALETTE.length]! };
}

function source(value: string, isHost: boolean): Mark | undefined {
  const name = value.toLowerCase();
  const known = HOSTS.find(([pattern]) => pattern.test(name))?.[1] ?? NAMES[name] ?? (name in LOGOS || name in INITIALS ? (name as Brand) : undefined);
  if (known) return brand(known);
  // shortcut: the label before the last dot, which is wrong for co.uk and the like; upgrade with a list of suffixes if it shows.
  return initial(isHost ? (name.split('.').at(-2) ?? name) : name);
}

export function markOf(dim: Dimension, val: string): Mark | undefined {
  if (dim === 'referrer') return val === '' ? { kind: 'icon', name: 'direct' } : source(val, true);
  if (dim === 'utm_source') return source(val, false);
  if (dim === 'country') {
    const url = FLAGS[`./flags/${val.toLowerCase()}.svg`];
    return url ? { kind: 'flag', url } : undefined;
  }
  if (dim === 'device') return val in DEVICES ? { kind: 'icon', name: DEVICES[val as keyof typeof DEVICES] } : undefined;
  const known = dim === 'browser' ? BROWSERS[val] : dim === 'os' ? SYSTEMS[val] : undefined;
  return known ? brand(known) : undefined;
}
