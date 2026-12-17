/** JSON shapes exchanged between the Worker API and the dashboard. */

export interface SiteInfo {
  id: number;
  domain: string;
  timezone: string;
  /** Given by its owner, such as the client it is for; null without one. Up to MAX_SITE_NAME characters. */
  name: string | null;
  /** The token of the site's public link, null without one. Sent to owners only. */
  share?: string | null;
  /** Marked as a favourite by the person reading: it comes first. Sent with the reader's own sites. */
  favorite?: boolean;
  /** This server keeps the site's icon, at `/api/sites/:id/icon`. Sent with the reader's own sites. */
  icon?: boolean;
  /** The icon itself, as a data URL, for the public page, which has no account to fetch it with. */
  iconData?: string;
}

export interface Me {
  /** True until the first-run wizard has created the owner. */
  needsSetup: boolean;
  user: { email: string; role: Role } | null;
  /** The sites this user may read. */
  sites: SiteInfo[];
  /** One more entry in the account menu, for an instance that has a page of its own. This server never sends it. */
  menuLink?: Link;
  /** Something to tell this person at the top of every page, as a warning when `alert`. This server never sends it. */
  notice?: { text: string; link: Link; alert?: boolean };
  /** Adding a site is refused for now, and the notice says why: the way to it is hidden. This server never sends it. */
  addingClosed?: boolean;
}

export interface Link {
  text: string;
  href: string;
}

/** An owner reads every site and manages access; a viewer reads the sites they were given. */
export type Role = 'owner' | 'viewer';

export interface Person {
  id: number;
  email: string;
  role: Role;
  /** The sites a viewer reads. Empty for an owner, who reads them all. */
  sites: number[];
}

/** An invitation nobody has accepted yet. */
export interface Invite {
  email: string;
  role: Role;
  sites: number[];
  /** Unix seconds. */
  expiresAt: number;
}

export interface People {
  people: Person[];
  invites: Invite[];
}

export const MAX_SITE_NAME = 80;

export interface SiteInput {
  domain: string;
  timezone: string;
  name?: string;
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

/** The events the tracker sends on its own, for clicks on a link that contacts the site. */
export const CLICKS = ['click:phone', 'click:email', 'click:whatsapp'] as const;

/** One value per dimension; a visit must match them all. For `page` and `event`: visits that read the page, or sent the event. */
export type Filters = Partial<Record<Dimension, string>>;

/** What a goal can look for: an event sent, or a page read. Each is a dimension of the figures. */
export const GOAL_KINDS = ['event', 'page'] as const satisfies readonly Dimension[];
export type GoalKind = (typeof GOAL_KINDS)[number];

export interface GoalInput {
  name: string;
  kind: GoalKind;
  /** The name of the event, or the path of the page. */
  target: string;
}

export interface Goal extends GoalInput {
  id: number;
}

export interface GoalFigures extends Goal {
  /** Visitors who reached it, counted once per day. */
  visitors: number;
  /** Times it was reached: a double click or a reload counts again. */
  count: number;
}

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
  /** Null for days given as dates. */
  period: Period | null;
  /** Visitors with an event in the last five minutes. */
  live: number;
  totals: Metrics;
  /** Custom events of every name, counted once each time they are sent. */
  events: number;
  /** The site's goals, most reached first. */
  goals: GoalFigures[];
  /** The filters these figures were read with. */
  filters: Filters;
  /**
   * Set when filters are on and the site has days that hold sums only (an
   * import), which no filter can read: the first day it has visits for, or ''
   * if it has none. Null otherwise.
   */
  filteredFrom: string | null;
  /** The first day the site has figures for; before it, nothing was measured. Null if none. */
  firstDay: string | null;
  /** What one point of `series` covers. */
  step: Step;
  /** `t` is an hour ("00".."23"), a day ("2026-03-10") or a month ("2026-03"). */
  series: Array<{ t: string; visitors: number; pageviews: number }>;
  /**
   * The same figures for the period just before (for `12m`, the same days a
   * year earlier). Null for a single day, and when the site's history does
   * not go back to the first day of that period.
   */
  previous: (Range & Pick<Metrics, 'visitors' | 'sessions' | 'pageviews'> & { events: number; /** The visitors of every goal, added up. */ goals: number }) | null;
  /** Top ten values per dimension. For `event`, pageviews is the event count. */
  breakdowns: Record<Dimension, Row[]>;
  /** The last day with a visit, when the silence since is unlike this site; null otherwise. */
  quietSince: string | null;
}

/** What tells where a visit came from, and the page it started on. */
export const ORIGINS = ['referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'entry'] as const satisfies readonly Dimension[];
export type Origin = (typeof ORIGINS)[number];

export interface OriginRow {
  val: string;
  /** Visitors who came that way, counted once per day. */
  visitors: number;
  /** Those of them who reached a goal, or did what the filters ask, during that visit. */
  reached: number;
}

export interface Origins {
  rows: Record<Origin, OriginRow[]>;
  /** As `filteredFrom`: set when the site has days that hold sums only. */
  since: string | null;
}

/** A key of the read API, as its owners see it: never the key itself. */
export interface ApiKey {
  id: number;
  name: string;
  /** The last four characters of the key. */
  hint: string;
  createdAt: number;
  /** The last UTC day it was used (YYYY-MM-DD). */
  usedDay: string | null;
}

/** One site on the page that shows them all. */
export interface SiteSummary {
  site: SiteInfo;
  /** The days these figures cover, in the site's time zone. */
  range: Range;
  live: number;
  visitors: number;
  sessions: number;
  pageviews: number;
  events: number;
  /** The visitors of every goal, added up; null for a site without goals. */
  goals: number | null;
  /** As in `Stats`. */
  quietSince: string | null;
  /** Visitors per hour for a single day, per month for `12m`, else per day; in the site's time zone. */
  series: number[];
  /** The same sums over the period before; null for today, or for a site not yet followed then. */
  previous: { visitors: number; sessions: number; pageviews: number; events: number; goals: number | null } | null;
}

export interface Overview {
  /** Null for days given as dates. */
  period: Period | null;
  sites: SiteSummary[];
}

/** What Passant found on a site's home page: its script, another Passant script, none, or no page at all. */
export interface InstallCheck {
  result: 'here' | 'elsewhere' | 'none' | 'unreachable';
  /** The HTTP status, when the page answered with an error. */
  status?: number;
}
