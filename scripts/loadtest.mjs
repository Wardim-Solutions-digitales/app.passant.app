// Simple load test: sends pageviews and custom events to an instance.
//
//   node scripts/loadtest.mjs <base-url> <site-domain> [events=300]
//
// Each simulated visitor has its own user agent, so the instance sees distinct
// visitors even though every request comes from this machine. Afterwards,
// compare the number of events with the rows D1 reports as written:
//
//   npx wrangler d1 insights passant --timePeriod 1h --sort-type sum --sort-by writes
const [base, domain, total = '300'] = process.argv.slice(2);
if (!base || !domain) {
  console.error('usage: node scripts/loadtest.mjs <base-url> <site-domain> [events=300]');
  process.exit(1);
}

const run = Date.now().toString(36);
const paths = ['/', '/pricing', '/blog', '/blog/hello-world', '/contact'];
const referrers = ['', '', 'https://www.google.com/', 'https://duckduckgo.com/', 'https://news.ycombinator.com/'];
const events = Number(total);
const visitors = Math.max(1, Math.round(events / 3));
const statuses = {};
const started = Date.now();

async function send(i) {
  const visitor = i % visitors;
  const body = JSON.stringify({
    // One event in ten is a custom event.
    n: i % 10 === 9 ? 'signup' : 'pageview',
    u: `https://${domain}${paths[(i + visitor) % paths.length]}`,
    r: referrers[visitor % referrers.length],
  });
  const response = await fetch(`${base}/api/e`, {
    method: 'POST',
    body,
    headers: {
      'content-type': 'text/plain',
      'user-agent': `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Load/${run}.${visitor}`,
    },
  });
  statuses[response.status] = (statuses[response.status] ?? 0) + 1;
}

// Ten requests in flight at a time, in order, so each visitor's events arrive in sequence.
const CONCURRENCY = 10;
for (let i = 0; i < events; i += CONCURRENCY) {
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, events - i) }, (_, k) => send(i + k)));
}

const seconds = (Date.now() - started) / 1000;
console.log(`${events} events from ${visitors} visitors in ${seconds.toFixed(1)} s (${Math.round(events / seconds)}/s)`);
console.log('responses by status:', statuses);
console.log('expected D1 rows written: one per accepted event (status 204).');
