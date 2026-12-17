import { pruneInvites } from './access';
import { refreshIcons } from './icons';
import { pruneLoginFailures } from './auth';
import { pruneSessions, rollup } from './stats';
import { shiftDay, utcDay } from './time';
import { pruneSalts } from './visitor';

/** Everything the single hourly trigger does. Safe to run at any time, twice. */
export async function runCron(env: Env, nowMs: number): Promise<void> {
  const now = Math.floor(nowMs / 1000);
  // Salts go first: deleting them is a privacy promise, and must not depend on
  // the rollup succeeding. Yesterday's is still needed to continue sessions
  // across midnight UTC.
  await pruneSalts(env.DB, shiftDay(utcDay(now), -1));
  await pruneLoginFailures(env.DB, now);
  await pruneInvites(env.DB, now);
  await rollup(env.DB, now);
  await pruneSessions(env.DB, now);
  // Last: it waits on other sites, and nothing above depends on it.
  await refreshIcons(env.DB, now);
}
