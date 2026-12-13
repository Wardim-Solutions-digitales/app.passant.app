import { useEffect, useRef, useState } from 'react';

import type { Dimension, Period, SiteInfo, Stats } from '../shared/types';
import { api } from './api';
import { Chart } from './Chart';
import { Globe, type Mark } from './Globe';
import { fmt, t } from './i18n';
import { PageHead, Tiles, refreshOf, usePolled } from './parts';
import { placeOf } from './places';

/** The sections of a site, in the order of the bar. The first is the home of the site. */
export const TABS = ['overview', 'pages', 'sources', 'geo', 'tech', 'events', 'settings'] as const;
export type Tab = (typeof TABS)[number];

const hrefOf = (site: SiteInfo, tab: Tab) => (tab === 'overview' ? `#/site/${site.id}` : `#/site/${site.id}/${tab}`);

/** One site: its sections, all drawn from a single answer so switching is instant. */
export function SitePage(props: { site: SiteInfo; tab: Tab; period: Period; onPeriod: (period: Period) => void }) {
  const { site, tab, period } = props;
  const { data, stale, failed } = usePolled(`${site.id}/${period}`, () => api.stats(site.id, period), refreshOf(period));

  return (
    <>
      <PageHead title={site.domain} live={data ? data.live : null} period={period} onPeriod={props.onPeriod} />
      <SiteTabs site={site} tab={tab} />
      {failed && <p role="alert" className="form-error">{t.error}</p>}

      {tab === 'settings' ? (
        <main key={tab} className="panel"><Settings site={site} /></main>
      ) : data ? (
        // Keyed by section: a new section fades in, a refresh of the figures does not.
        <main key={tab} className={stale ? 'panel stale' : 'panel'} aria-busy={stale}>
          {tab === 'overview' && <OverviewTab site={site} stats={data} />}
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
              <Detail stats={data} dims={['event']} />
              <section className="card">
                <h2>{t.eventsTitle}</h2>
                <p className="muted">{t.eventsHint}</p>
                <Snippet code={`passant('${t.eventsExample}')`} />
              </section>
            </>
          )}
        </main>
      ) : (
        !failed && <p className="center">{t.loading}</p>
      )}
    </>
  );
}

function SiteTabs({ site, tab }: { site: SiteInfo; tab: Tab }) {
  const current = useRef<HTMLAnchorElement>(null);
  // On a phone the bar scrolls sideways: keep the open section in view. The
  // braces matter: recent browsers return a promise, which is no cleanup.
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);
  return (
    <nav className="site-tabs" aria-label={t.sections}>
      {TABS.map((name) => (
        <a key={name} href={hrefOf(site, name)} ref={name === tab ? current : undefined} aria-current={name === tab ? 'page' : undefined}>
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
  const named = stats.breakdowns.event.slice(0, 3).map((row) => `${row.val} ${fmt.int(row.pageviews)}`);
  const before = stats.previous;
  const change = (now: number, then: number | undefined) => {
    if (then === undefined || (then === 0 && now === 0)) return null;
    return { text: then === 0 ? t.wasZero : fmt.change(now / then - 1), label: t.vsBefore(fmt.int(then)) };
  };
  return (
    <>
      <Tiles
        tiles={[
          { label: t.visitors, value: fmt.int(visitors), change: change(visitors, before?.visitors), note: stats.from === stats.to ? undefined : t.visitorsNote },
          { label: t.visits, value: fmt.int(sessions), change: change(sessions, before?.sessions) },
          { label: t.pageviews, value: fmt.int(pageviews), change: change(pageviews, before?.pageviews) },
          { label: t.event, value: fmt.int(stats.events), change: change(stats.events, before?.events), sub: named.join(' · ') || t.noneYet, key: true },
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

// What the overview shows of each section, and where "See all" leads. Events
// sit next to the pages: they are what the site is there for, not a detail.
const SUMMARY: Array<[Dimension, Tab]> = [
  ['page', 'pages'],
  ['event', 'events'],
  ['referrer', 'sources'],
  ['country', 'geo'],
  ['device', 'tech'],
];
const SUMMARY_ROWS = 5;

function OverviewTab({ site, stats }: { site: SiteInfo; stats: Stats }) {
  return (
    <>
      <Headline stats={stats} />
      {stats.totals.sessions === 0 && (
        <p className="notice">{t.installWaiting} <a href={hrefOf(site, 'settings')}>{t.seeScript}</a></p>
      )}
      <Chart series={stats.series} step={stats.step} />
      <div className="cards">
        {SUMMARY.map(([dim, tab]) => (
          <section key={dim} className="card">
            <div className="card-head">
              <h2>{t[dim]}</h2>
              <a href={hrefOf(site, tab)}>{t.seeAll}<span aria-hidden="true"> →</span><span className="sr-only"> : {t[dim]}</span></a>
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

/** One table. In full, it adds the weight of each row in the period. */
function Rows(props: { stats: Stats; dim: Dimension; limit?: number; full?: boolean; narrow?: boolean }) {
  const { stats, dim, limit, full } = props;
  const all = stats.breakdowns[dim];
  const rows = limit ? all.slice(0, limit) : all;
  const max = Math.max(1, ...rows.map((row) => row.visitors));
  const isEvent = dim === 'event';
  // Events are weighed as a conversion rate: times it happened, per visit.
  const weight = (row: (typeof rows)[number]) =>
    isEvent ? row.pageviews / stats.totals.sessions : row.visitors / stats.totals.visitors;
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
            <tr key={row.val}>
              <th scope="row">
                <span className="share" style={{ width: `${(row.visitors / max) * 100}%` }} aria-hidden="true" />
                <span className="name" title={rowLabel(dim, row.val)}>{rowLabel(dim, row.val)}</span>
              </th>
              <td>{fmt.int(row.visitors)}</td>
              <td>{fmt.int(row.pageviews)}</td>
              {full && <td className="weight">{fmt.pct(weight(row))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {full && rows.length >= 100 && <p className="muted empty">{t.firstRows}</p>}
    </>
  );
}

function Snippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="snippet">
      <code>{code}</code>
      <button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}>
        {copied ? t.copied : t.copy}
      </button>
    </div>
  );
}

function Settings({ site }: { site: SiteInfo }) {
  return (
    <>
      <section className="card">
        <h2>{t.installTitle}</h2>
        <p className="muted">{t.installIntro} <strong>{site.domain}</strong> :</p>
        <Snippet code={`<script defer src="${location.origin}/p.js"></script>`} />
      </section>
      <section className="card">
        <h2>{t.eventsTitle}</h2>
        <p className="muted">{t.eventsHint}</p>
        <Snippet code={`passant('${t.eventsExample}')`} />
      </section>
      <section className="card">
        <h2>{t.ignoreTitle}</h2>
        <p className="muted">{t.ignoreIntro}</p>
        <Snippet code="localStorage.passant_ignore = 1" />
      </section>
      <section className="card">
        <h2>{t.siteDetails}</h2>
        <dl className="facts">
          <div><dt>{t.domain}</dt><dd>{site.domain}</dd></div>
          <div><dt>{t.timezone}</dt><dd>{site.timezone}</dd></div>
        </dl>
      </section>
    </>
  );
}
