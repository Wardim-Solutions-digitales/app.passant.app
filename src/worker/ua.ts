/**
 * Deliberately coarse user-agent parsing: a browser family, an OS family and a
 * three-way device class. Enough for a useful breakdown, far too little to
 * identify anyone.
 *
 * Adapted from Edgemetry (https://github.com/hayaran/Edgemetry),
 * Copyright (c) 2026 Nitin Hayaran, MIT License. See NOTICE.
 */

export interface UaInfo {
  browser: string;
  os: string;
  device: string;
}

const BOT_PATTERN =
  /bot|crawler|spider|crawl|slurp|headless|phantom|puppeteer|playwright|lighthouse|pingdom|uptime|monitor|scanner|curl\/|wget\/|python-requests|go-http-client|axios\/|node-fetch|okhttp|java\/|libwww|facebookexternalhit|embedly|quora link preview|preview|fetcher|archiver|validator|feedburner|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|ccbot|claudebot|perplexity|amazonbot|applebot/i;

export function isBot(ua: string): boolean {
  return ua === '' || BOT_PATTERN.test(ua);
}

// Order matters: many browsers impersonate the ones below them.
const BROWSERS: Array<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/\bVivaldi\//, 'Vivaldi'],
  [/\bBrave\//, 'Brave'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bYaBrowser\//, 'Yandex'],
  [/\bDuckDuckGo\//, 'DuckDuckGo'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\bCriOS\//, 'Chrome'],
  [/\bChrome\/|\bChromium\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

const SYSTEMS: Array<[RegExp, string]> = [
  [/\bWindows NT\b/, 'Windows'],
  [/\bAndroid\b/, 'Android'],
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b|\bX11\b/, 'Linux'],
];

export function parseUa(ua: string): UaInfo {
  const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? 'Other';
  const os = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1] ?? 'Other';

  let device = 'Desktop';
  if (/\biPad\b|\bTablet\b|\bPlayBook\b|\b(?:Android(?!.*Mobile))\b/.test(ua)) {
    device = 'Tablet';
  } else if (/\bMobi\b|\bMobile\b|\biPhone\b|\biPod\b|\bAndroid\b/.test(ua)) {
    device = 'Mobile';
  }

  return { browser, os, device };
}
