/**
 * Passant tracker.
 *
 *   <script defer src="https://your-passant-host/p.js"></script>
 *
 * It sets no cookie and writes nothing to the browser. Custom events:
 * `passant('signup')`. Clicks on a phone number, an email address or a WhatsApp
 * number are sent on their own, as `click:phone`, `click:email` and
 * `click:whatsapp`; the number or the address itself never is.
 */

import { contactOf } from './contact';

declare global {
  interface Window {
    passant: (name: string) => void;
  }
}

const script = document.currentScript as HTMLScriptElement | null;

if (script) {
  const endpoint = new URL('/api/e', script.src).href;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  let lastPath: string | undefined;

  const ignored = () => {
    // Automated browsers, and local previews unless data-local is set.
    if (navigator.webdriver || (local && !script.hasAttribute('data-local'))) return true;
    // The site owner opts out by setting this flag by hand, in their own
    // browser: localStorage.passant_ignore = 1. The script only ever reads it.
    try {
      return !!localStorage.getItem('passant_ignore');
    } catch {
      return false;
    }
  };

  const send = (name: string) => {
    if (ignored()) return;
    // Only what is counted leaves the page: the path, the campaign tags and the
    // referring site. Other query parameters and the fragment can hold tokens.
    const tags = location.search.match(/[?&]utm_(source|medium|campaign)=[^&]*/g) || [];
    const body = JSON.stringify({
      n: name,
      u: location.origin + location.pathname + '?' + tags.join('').replace('?', '&'),
      r: (document.referrer.match(/^https?:\/\/[^/?#]+/) || [''])[0],
    });
    // A string body is sent as text/plain: no CORS preflight.
    if (!navigator.sendBeacon?.(endpoint, body)) {
      fetch(endpoint, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {});
    }
  };

  const pageview = () => {
    // Single-page apps can push the same route twice; count real changes only.
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    send('pageview');
  };

  let named = false;
  window.passant = (name) => {
    named = true;
    send(String(name));
  };

  // Seen before the page's own handlers, sent after them: a site that already
  // names this click with passant('call') must not count it twice.
  addEventListener(
    'click',
    (event) => {
      const link = event.composedPath().find((node) => (node as HTMLAnchorElement).href) as HTMLAnchorElement | undefined;
      const contact = link && contactOf(String(link.href));
      if (!contact) return;
      named = false;
      setTimeout(() => named || send('click:' + contact));
    },
    true,
  );

  const pushState = history.pushState;
  history.pushState = function (...args) {
    pushState.apply(this, args);
    pageview();
  };
  addEventListener('popstate', pageview);

  // A prerendered page counts when the visitor actually sees it.
  if ((document as Document & { prerendering?: boolean }).prerendering) {
    document.addEventListener('prerenderingchange', pageview, { once: true });
  } else {
    pageview();
  }
}

export {};
