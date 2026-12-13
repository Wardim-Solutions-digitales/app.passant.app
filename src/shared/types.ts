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

export interface SiteInput {
  domain: string;
  timezone: string;
}

export interface SetupInput extends SiteInput {
  email: string;
  password: string;
}

/** `12m` is twelve calendar months, the current one included; `last_month` the whole month before this one. */
export const PERIODS = ['today', '7d', '30d', 'last_month', '90d', '12m'] as const;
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

export type Step = 'hour' | 'day' | 'month';

/** Site-local days, inclusive. */
export interface Range {
  from: string;
  to: string;
}

export interface Row extends Metrics {
  val: string;
}

export interface Stats extends Range {
  site: SiteInfo;
  period: Period;
  /** Visitors with an event in the last five minutes. */
  live: number;
  totals: Metrics;
  /** Custom events of every name, counted once each time they are sent. */
  events: number;
  /** What one point of `series` covers. */
  step: Step;
  /** `t` is an hour ("00".."23"), a day ("2026-03-10") or a month ("2026-03"). */
  series: Array<{ t: string; visitors: number; pageviews: number }>;
  /**
   * The same figures for the period just before (for `12m`, the same days a
   * year earlier). Null for a single day, and when the site's history does
   * not go back to the first day of that period.
   */
  previous: (Range & Pick<Metrics, 'visitors' | 'sessions' | 'pageviews'> & { events: number }) | null;
  /** Top ten values per dimension. For `event`, pageviews is the event count. */
  breakdowns: Record<Dimension, Row[]>;
}

/** One site on the page that shows them all. */
export interface SiteSummary {
  site: SiteInfo;
  live: number;
  visitors: number;
  sessions: number;
  pageviews: number;
  events: number;
  /** Visitors per hour for a single day, per month for `12m`, else per day; in the site's time zone. */
  series: number[];
}

export interface Overview {
  period: Period;
  sites: SiteSummary[];
}
