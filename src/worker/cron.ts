import { pruneLoginFailures } from './auth';
import { rollup } from './stats';
import { shiftDay, utcDay } from './time';
import { pruneSalts } from './visitor';

/** Everything the single hourly trigger does. Safe to run at any time, twice. */
export async function runCron(env: Env, nowMs: number): Promise<void> {
  const now = Math.floor(nowMs / 1000);
  await rollup(env.DB, now);
  // Yesterday's salt is still needed to continue sessions across midnight UTC.
  await pruneSalts(env.DB, shiftDay(utcDay(now), -1));
  await pruneLoginFailures(env.DB, now);
}
