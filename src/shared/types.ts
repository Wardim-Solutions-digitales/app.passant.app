/** JSON shapes exchanged between the Worker API and the dashboard. */

export interface SiteInfo {
  id: number;
  domain: string;
  timezone: string;
}

export interface Me {
  /** True until the first-run wizard has created the owner. */
  needsSetup: boolean;
  user: { email: string } | null;
  sites: SiteInfo[];
}

export interface SetupInput {
  email: string;
  password: string;
  domain: string;
  timezone: string;
}

export const PERIODS = ['today', '7d', '30d'] as const;
export type Period = (typeof PERIODS)[number];

export const DIMENSIONS = [
  'page',
  'entry',
  'exit',
  'referrer',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'country',
  'browser',
  'os',
  'device',
  'event',
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export interface Metrics {
  /** Unique per day; over several days, the sum of the daily figures. */
  visitors: number;
  sessions: number;
  pageviews: number;
  /** Sessions with a single pageview and no custom event. */
  bounces: number;
  /** Total seconds between the first and last event of each session. */
  duration: number;
}

export interface Row extends Metrics {
  val: string;
}

export interface Stats {
  site: SiteInfo;
  period: Period;
  /** Site-local days, inclusive. */
  from: string;
  to: string;
  /** Visitors with an event in the last five minutes. */
  live: number;
  totals: Metrics;
  /** One point per hour (`t` = "00".."23") for a single day, else one per day. */
  series: Array<{ t: string; visitors: number; pageviews: number }>;
  /** Top ten values per dimension. For `event`, pageviews is the event count. */
  breakdowns: Record<Dimension, Row[]>;
}
