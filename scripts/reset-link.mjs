// Prints a link with which an account chooses a new password: the way back in
// for an owner who forgot theirs, when no other owner can make one for them.
// This script only reads; the account changes when the link is used.
//
//   node scripts/reset-link.mjs <instance-address> <email> [--local]
//
// It reads the account and the instance's signing key through wrangler's own
// sign-in, so only someone who holds the Cloudflare account can run it. With
// several Cloudflare accounts, set CLOUDFLARE_ACCOUNT_ID to the one that holds
// the instance. Needs Node 24 or later.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

import { RESET_TTL, resetToken } from '../src/worker/reset-token.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { local: { type: 'boolean', default: false } } });
const [address = '', given = ''] = positionals;
const email = given.trim().toLowerCase();
// No quotes in the address: it goes into the query as it is.
if (!/^https?:\/\/[^/]+/.test(address) || !/^[^\s@'"\\]+@[^\s@'"\\]+\.[^\s@'"\\]+$/.test(email)) {
  console.error('usage: node scripts/reset-link.mjs <instance-address> <email> [--local]');
  console.error('example: node scripts/reset-link.mjs https://passant.example.workers.dev you@example.com');
  process.exit(1);
}

const sql = `SELECT u.id, u.password, (SELECT value FROM settings WHERE key = 'cookie_secret') AS secret FROM users u WHERE u.email = '${email}'`;
const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', values.local ? '--local' : '--remote', '--json', '--command', sql], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
});
const [account] = JSON.parse(out)[0].results;
if (!account?.secret) {
  console.error(`No account with the address ${email} in this database.`);
  process.exit(1);
}

const token = await resetToken(account.secret, account.id, account.password, Math.floor(Date.now() / 1000) + RESET_TTL);
console.log(`
Open this link within 24 hours to choose a new password for ${email}:

  ${new URL(address).origin}/#/reset/${token}

It works once, and signs the account out everywhere else.
`);
