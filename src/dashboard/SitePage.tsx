import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from 'react';

import { toCsv } from '../shared/csv';
import { DIMENSIONS, type Dimension, type Filters, type GoalFigures, ORIGINS, type Origin, type Origins, type Period, type SiteInfo, type Stats } from '../shared/types';
import { riffle } from '@lucasmarkes/hairline';

import { Chart } from './Chart';
import { Globe, type Mark } from './Globe';
import { fmt, t } from './i18n';
import { RowMark } from './icons';
import { markOf } from './marks';
import { Loading, PageHead, Snippet, Tiles, SLOW_REFRESH_MS, changeOf as change, refreshOf, usePolled } from './parts';
import { placeOf } from './places';
import { CheckInstall, toGoals } from './SiteSettings';

/** The sections of a site, in the order of the bar. The first is the home of the site. */
export const TABS = ['overview', 'pages', 'sources', 'geo', 'tech', 'events', 'settings'] as const;
export type Tab = (typeof TABS)[number];

/** The filters in force, and how a row of any table sets or lifts one. */
const FilterContext = createContext<{ filters: Filters; toggle: (dim: Dimension, val: string) => void }>({ filters: {}, toggle: () => undefined });

/** The address of a section, under the address of the site's page (#/site/example.com, or a public link). */
const hrefOf = (base: string, tab: Tab) => (tab === 'overview' ? base : `${base}/${tab}`);

/**
 * One site: its sections, all drawn from a single answer so switching is
 * instant. The caller says where the figures come from, which sections there
 * are and, for an owner, what the settings section holds.
 */
export function SitePage(props: {
  site: SiteInfo;
  /** What the page is titled, the domain by default. */
  heading?: ReactNode;
  tab: Tab;
  tabs: readonly Tab[];
  /** Only an owner chooses the goals. */
  owner?: boolean;
  base: string;
  period: Period;
  onPeriod: (period: Period) => void;
  load: (period: Period, filters: Filters) => Promise<Stats>;
  loadOrigins: (period: Period, filters: Filters) => Promise<Origins>;
  /** Told what to call when the goals change, for the figures to follow. */
  settings?: (onGoals: () => void) => ReactNode;
}) {
  const { site, tab, period, base } = props;
  // Kept while the reader changes section or period; a new site starts without any.
  const [filters, setFilters] = useState<Filters>({});
  const filtered = Object.keys(filters).length > 0;
  const [goalsVersion, setGoalsVersion] = useState(0);
  const { data, stale, failed } = usePolled(
    `${site.id}/${period}/${JSON.stringify(filters)}/${goalsVersion}`,
    () => props.load(period, filters),
    refreshOf(period, filtered),
  );
  // One value per table: picking the value in force lifts the filter.
  const toggle = (dim: Dimension, val: string) =>
    setFilters(({ [dim]: current, ...others }) => (current === val ? others : { ...others, [dim]: val }));

  return (
    <FilterContext value={{ filters, toggle }}>
      <PageHead
        title={props.heading ?? site.domain}
        subtitle={site.name}
        live={data ? data.live : null}
        period={period}
        onPeriod={props.onPeriod}
        action={data && tab !== 'settings' && <button type="button" onClick={() => download(data)}>{t.exportCsv}</button>}
      />
      <SiteTabs base={base} tabs={props.tabs} tab={tab} />
      {filtered && tab !== 'settings' && <ActiveFilters stats={data} onClear={() => setFilters({})} />}
      {failed && <p role="alert" className="form-error">{t.error}</p>}

      {tab === 'settings' ? (
        <main key={tab} className="panel">{props.settings?.(() => setGoalsVersion((version) => version + 1))}</main>
      ) : data ? (
        // Keyed by section: a new section fades in, a refresh of the figures does not.
        <main key={tab} className={stale ? 'panel stale' : 'panel'} aria-busy={stale}>
          {tab === 'overview' && <OverviewTab base={base} site={site} owner={!!props.owner} canSetUp={props.tabs.includes('settings')} stats={data} />}
          {tab === 'pages' && <Detail stats={data} dims={['page', 'entry', 'exit']} />}
          {tab === 'sources' && <Detail stats={data} dims={['referrer', 'utm_source', 'utm_medium', 'utm_campaign']} />}
          {tab === 'geo' && <Geography stats={data} />}
          {tab === 'tech' && (
            <div className="trio">
              {(['device', 'browser', 'os'] as const).map((dim) => (
                <Detail key={dim} stats={data} dims={[dim]} narrow />
              ))}
            </div>
          )}
          {tab === 'events' && (
            <>
              {data.goals.length > 0 && (
                <section className="card">
                  <h2>{t.goal}</h2>
                  <p className="muted">{t.goalsNote}</p>
                  <Rows stats={data} dim="goal" full />
                </section>
              )}
              <Detail stats={data} dims={['event']} />
              {/* Without goals, an event or a page has to be picked: there is nothing to look for yet. */}
              {(data.goals.length > 0 || filters.event !== undefined || filters.page !== undefined) && (
                <OriginsCard stats={data} load={() => props.loadOrigins(period, filters)} id={`${site.id}/${period}/${JSON.stringify(filters)}/${goalsVersion}`} />
              )}
              {data.goals.length === 0 && data.events > 0 && props.owner && (
                <p className="notice">{t.goalsInvite} <a href={hrefOf(base, 'settings')} onClick={toGoals}>{t.goalsChoose}</a></p>
              )}
              <section className="card">
                <h2>{t.eventsTitle}</h2>
                <p className="muted">{t.eventsHint}</p>
                <Snippet code={`passant('${t.eventsExample}')`} />
              </section>
            </>
          )}
        </main>
      ) : (
        !failed && <Loading />
      )}
    </FilterContext>
  );
}

/** The filters in force, each with its way out, and what they cannot see. */
function ActiveFilters({ stats, onClear }: { stats: Stats | null; onClear: () => void }) {
  const { filters, toggle } = useContext(FilterContext);
  const active = DIMENSIONS.filter((dim) => filters[dim] !== undefined);
  // Days brought in from another tool hold sums only: say where the filtered figures start.
  const since = stats?.filteredFrom;
  const blind = since != null && (since === '' || since > stats!.from);
  return (
    <>
      <div className="filters" role="group" aria-label={t.filters}>
        <span className="muted" aria-hidden="true">{t.filters}</span>
        {active.map((dim) => {
          const label = `${t[dim]}${t.colon} ${rowLabel(dim, filters[dim]!)}`;
          return (
            <button key={dim} type="button" className="chip" onClick={() => toggle(dim, filters[dim]!)}>
              <span className="sr-only">{t.removeFilter} </span>
              {label}
              <span aria-hidden="true"> ×</span>
            </button>
          );
        })}
        {active.length > 1 && <button type="button" className="quiet" onClick={onClear}>{t.clearFilters}</button>}
      </div>
      {blind && <p className="notice">{since ? t.filterNoticeFrom(fmt.fullDay(since)) : t.filterNoticeNone}</p>}
    </>
  );
}

/** Save the figures on screen as a CSV file. */
function download(stats: Stats) {
  const url = URL.createObjectURL(new Blob([toCsv(stats)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `passant-${stats.site.domain}-${stats.from}-${stats.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function SiteTabs({ base, tabs, tab }: { base: string; tabs: readonly Tab[]; tab: Tab }) {
  const current = useRef<HTMLAnchorElement>(null);
  // Where the bar scrolls sideways, keep the open section in view. The
  // braces matter: recent browsers return a promise, which is no cleanup.
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);
  return (
    <nav className="site-tabs" aria-label={t.sections}>
      {tabs.map((name) => (
        <a key={name} href={hrefOf(base, name)} ref={name === tab ? current : undefined} aria-current={name === tab ? 'page' : undefined}>
          {t[`tab_${name}`]}
        </a>
      ))}
    </nav>
  );
}

/** Four figures to read first, the events among them, then the ratios. */
function Headline({ stats }: { stats: Stats }) {
  const { visitors, sessions, pageviews, bounces, duration } = stats.totals;
  const ratios: Array<[string, string]> = [
    [t.viewsPerVisit, sessions ? fmt.dec(pageviews / sessions) : '–'],
    [t.bounceRate, sessions ? fmt.pct(bounces / sessions) : '–'],
    [t.visitDuration, sessions ? fmt.duration(duration / sessions) : '–'],
  ];
  const named = stats.breakdowns.event.slice(0, 3).map((row) => `${fmt.event(row.val)} ${fmt.int(row.pageviews)}`);
  const reached = stats.goals.reduce((sum, goal) => sum + goal.visitors, 0);
  const before = stats.previous;
  return (
    <>
      <Tiles
        tiles={[
          { label: t.visitors, value: fmt.int(visitors), change: change(visitors, before?.visitors), note: stats.from === stats.to ? undefined : t.visitorsNote },
          { label: t.visits, value: fmt.int(sessions), change: change(sessions, before?.sessions) },
          { label: t.pageviews, value: fmt.int(pageviews), change: change(pageviews, before?.pageviews) },
          stats.goals.length > 0
            ? {
                label: t.goal,
                value: fmt.int(reached),
                note: t.goalsNote,
                change: change(reached, before?.goals),
                sub: stats.goals.slice(0, 3).map((goal) => `${goal.name} ${fmt.int(goal.visitors)}`).join(' · '),
                key: true,
              }
            : { label: t.event, value: fmt.int(stats.events), change: change(stats.events, before?.events), sub: named.join(' · ') || t.noneYet, key: true },
        ]}
      />
      {stats.from !== stats.to && (
        <p className="range">
          {fmt.range(stats.from, stats.to)} · {before ? t.comparedWith(fmt.range(before.from, before.to)) : t.noComparison}
        </p>
      )}
      <dl className="ratios">
        {ratios.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** A table of the page: the values of a dimension, or the goals. */
type Table = Dimension | 'goal';

// What the overview shows of each section, and where "See all" leads. Events,
// or the goals when there are any, sit next to the pages: they are what the
// site is there for, not a detail.
const SUMMARY: Array<[Table, Tab]> = [
  ['page', 'pages'],
  ['event', 'events'],
  ['referrer', 'sources'],
  ['country', 'geo'],
  ['device', 'tech'],
];
const SUMMARY_ROWS = 5;

/** Hairline's tray of cards. The core function rather than the React entry, which bundles all its figures. */
function FirstFigure() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const figure = riffle(ref.current, { label: t.firstFigure });
    return () => figure.destroy();
  }, []);
  return <div ref={ref} className="first-figure" />;
}

function OverviewTab({ base, site, owner, canSetUp, stats }: { base: string; site: SiteInfo; owner: boolean; canSetUp: boolean; stats: Stats }) {
  return (
    <>
      <Headline stats={stats} />
      {/* A site that never had a visit: what to do, in order, until the first one comes. */}
      {stats.firstDay === null ? (
        <section className="card first-steps">
          {/* Something to look at while nothing has come yet: a tray of cards that answers the pointer. */}
          <FirstFigure />
          <div>
            <h2>{t.firstSteps}</h2>
            <ol className="steps">
              <li>
                {t.installIntro} <strong>{site.domain}</strong>{t.colon}
                <Snippet code={`<script defer src="${location.origin}/p.js"></script>`} />
              </li>
              <li>
                {t.stepCheck}
                <CheckInstall site={site} />
              </li>
              {owner && (
                <li>
                  {t.stepGoal} <a href={hrefOf(base, 'settings')} onClick={toGoals}>{t.stepGoalLink}</a>
                </li>
              )}
            </ol>
          </div>
        </section>
      ) : canSetUp && stats.quietSince ? (
        <p className="notice alert">{t.quietSite(fmt.fullDay(stats.quietSince))} <a href={hrefOf(base, 'settings')}>{t.seeScript}</a></p>
      ) : stats.totals.sessions === 0 && !stats.quietSince && (
        <p className="notice">{t.installWaiting} {canSetUp && <a href={hrefOf(base, 'settings')}>{t.seeScript}</a>}</p>
      )}
      <Chart series={stats.series} step={stats.step} />
      <div className="cards">
        {SUMMARY.map(([dim, tab]): [Table, Tab] => [dim === 'event' && stats.goals.length > 0 ? 'goal' : dim, tab]).map(([dim, tab]) => (
          <section key={dim} className="card">
            <div className="card-head">
              <h2>{t[dim]}</h2>
              <a href={hrefOf(base, tab)}>{t.seeAll}<span aria-hidden="true"> →</span><span className="sr-only">{t.colon} {t[dim]}</span></a>
            </div>
            <Rows stats={stats} dim={dim} limit={SUMMARY_ROWS} />
          </section>
        ))}
      </div>
    </>
  );
}

function rowLabel(dim: Dimension, val: string): string {
  if (dim === 'referrer' && val === '') return t.direct;
  if (dim === 'country') return fmt.country(val);
  if (dim === 'event') return fmt.event(val);
  if (dim === 'device') return fmt.device(val);
  if (dim === 'page' || dim === 'entry' || dim === 'exit') return fmt.path(val);
  return val;
}

/** The countries on a globe, in an ink card as on the sign-in page, next to their table. */
function Geography({ stats }: { stats: Stats }) {
  const rows = stats.breakdowns.country;
  const max = Math.max(1, ...rows.map((row) => row.visitors));
  // Largest first, as the table: the globe faces the first country.
  const marks = rows.flatMap((row): Mark[] => {
    const place = placeOf(row.val);
    return place ? [{ lat: place[0], lon: place[1], weight: row.visitors / max }] : [];
  });
  return (
    <div className="geo">
      <figure className="card night geo-globe">
        <Globe marks={marks} />
        <figcaption className="muted">{t.globeNote}</figcaption>
      </figure>
      <Detail stats={stats} dims={['country']} />
    </div>
  );
}

/** The whole list of one or several related tables, one shown at a time. */
function Detail({ stats, dims, narrow }: { stats: Stats; dims: Dimension[]; narrow?: boolean }) {
  // An event keeps its three figures everywhere: its count and its rate are the point.
  // Tables most sites never use (the UTM ones) stay hidden until they have data.
  const shown = dims.filter((d, index) => index === 0 || stats.breakdowns[d].length > 0);
  const [picked, setPicked] = useState(dims[0]!);
  const dim = shown.includes(picked) ? picked : shown[0]!;
  return (
    <section className="card">
      {shown.length === 1 ? (
        <h2>{t[dim]}</h2>
      ) : (
        <div className="tabs" role="group">
          {shown.map((d) => (
            <button key={d} type="button" aria-pressed={d === dim} onClick={() => setPicked(d)}>
              {t[d]}
            </button>
          ))}
        </div>
      )}
      <Rows key={dim} stats={stats} dim={dim} full narrow={narrow} />
    </section>
  );
}

/** Which sources, campaigns and entry pages bring the goals in, each with its own rate. */
function OriginsCard({ stats, load, id }: { stats: Stats; load: () => Promise<Origins>; id: string }) {
  const { filters } = useContext(FilterContext);
  // It goes through the visits one by one, like a filter: refreshed as rarely.
  const { data, stale, failed } = usePolled(id, load, SLOW_REFRESH_MS);
  const [picked, setPicked] = useState<Origin>('referrer');
  const named = (kind: 'event' | 'page') => {
    const value = filters[kind];
    return value === undefined ? [] : [stats.goals.find((goal) => goal.kind === kind && goal.target === value)?.name ?? rowLabel(kind, value)];
  };
  const deeds = [...named('event'), ...named('page')];
  const shown = ORIGINS.filter((dim) => dim === 'referrer' || (data && data.rows[dim].length > 0));
  const dim = shown.includes(picked) ? picked : 'referrer';
  const rows = data?.rows[dim] ?? [];
  const max = Math.max(1, ...rows.map((row) => row.reached));
  return (
    <section className={stale ? 'card stale' : 'card'} aria-busy={stale}>
      <h2>{t.origins}</h2>
      <p className="muted">{t.originsOf(deeds.join(' + ') || null)} {deeds.length === 0 && stats.goals.length > 1 && t.originsPick}</p>
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {data?.since != null && (data.since === '' || data.since > stats.from) && (
        <p className="notice">{data.since ? t.originsSince(fmt.fullDay(data.since)) : t.originsNone}</p>
      )}
      {shown.length > 1 && (
        <div className="tabs" role="group">
          {shown.map((d) => (
            <button key={d} type="button" aria-pressed={d === dim} onClick={() => setPicked(d)}>{t[d]}</button>
          ))}
        </div>
      )}
      {data && rows.length === 0 && <p className="muted empty">{t.noData}</p>}
      {rows.length > 0 && (
        <table className="full origins">
          <caption className="sr-only">{t.origins}</caption>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t[dim]}</span></th>
              <th scope="col">{t.visitors}</th>
              <th scope="col">{t.reached}</th>
              <th scope="col" className="weight"><abbr title={t.originsRate}>{t.conversion}</abbr></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.val}>
                <th scope="row">
                  <span className="share" style={{ width: `${(row.reached / max) * 100}%` }} aria-hidden="true" />
                  <span className="name"><RowMark mark={markOf(dim, row.val)} />{rowLabel(dim, row.val)}</span>
                </th>
                <td>{fmt.int(row.visitors)}</td>
                <td>{fmt.int(row.reached)}</td>
                <td className="weight">{fmt.rate(row.reached / row.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length >= 100 && <p className="muted empty">{t.firstRows}</p>}
    </section>
  );
}

/** One table. In full, it adds the weight of each row in the period. */
function Rows(props: { stats: Stats; dim: Table; limit?: number; full?: boolean; narrow?: boolean }) {
  const { stats, dim, limit, full } = props;
  // A goal filters on what it looks for: the event, or the page.
  const all =
    dim === 'goal'
      ? stats.goals.map((goal: GoalFigures) => ({ key: String(goal.id), on: goal.kind as Dimension, val: goal.target, label: goal.name, visitors: goal.visitors, times: goal.count }))
      : stats.breakdowns[dim].map((row) => ({ key: row.val, on: dim, val: row.val, label: rowLabel(dim, row.val), visitors: row.visitors, times: row.pageviews }));
  const rows = limit ? all.slice(0, limit) : all;
  const max = Math.max(1, ...rows.map((row) => row.visitors));
  // Actions: how many times they happened, and their share of the visitors read as a conversion rate.
  const isEvent = dim === 'event' || dim === 'goal';
  const { filters, toggle } = useContext(FilterContext);
  if (rows.length === 0) return <p className="muted empty">{isEvent ? t.noneYet : t.noData}</p>;
  return (
    <>
      <table className={full ? `full${isEvent ? ' events' : props.narrow ? ' narrow' : ''}` : undefined}>
        <caption className="sr-only">{t[dim]}</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">{t[dim]}</span></th>
            <th scope="col">{t.visitors}</th>
            <th scope="col">{isEvent ? t.count : t.pageviews}</th>
            {full && (
              <th scope="col" className="weight">
                <abbr title={isEvent ? t.conversionNote : t.shareNote}>{isEvent ? t.conversion : t.share}</abbr>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                <span className="share" style={{ width: `${(row.visitors / max) * 100}%` }} aria-hidden="true" />
                <button
                  type="button"
                  className="name"
                  aria-pressed={filters[row.on] === row.val}
                  title={t.filterOn(row.label)}
                  onClick={() => toggle(row.on, row.val)}
                >
                  <RowMark mark={markOf(row.on, row.val)} />
                  {row.label}
                </button>
              </th>
              <td>{fmt.int(row.visitors)}</td>
              <td>{fmt.int(row.times)}</td>
              {full && <td className="weight">{stats.totals.visitors > 0 ? (isEvent ? fmt.rate : fmt.pct)(row.visitors / stats.totals.visitors) : '–'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {full && rows.length >= 100 && <p className="muted empty">{t.firstRows}</p>}
    </>
  );
}
