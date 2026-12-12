// The throwaway account used on a *local* instance (wrangler dev) only.
// Never use these values on a deployed instance.
export const DEV_ACCOUNT = {
  email: 'dev@passant.test',
  password: 'local-dev-only-password',
  domain: 'localhost',
  timezone: 'Europe/Brussels',
};

// `node scripts/dev-account.mjs [base-url]` runs the first-run setup with it.
if (import.meta.url === `file://${process.argv[1]}`) {
  const base = process.argv[2] ?? 'http://localhost:8787';
  const response = await fetch(`${base}/api/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(DEV_ACCOUNT),
  });
  console.log(response.status, await response.text());
}
