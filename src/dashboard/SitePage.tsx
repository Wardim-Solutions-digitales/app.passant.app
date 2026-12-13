import { useState } from 'react';

import type { Dimension, Period, Row, SiteInfo, Stats } from '../shared/types';
import { api } from './api';
import { Chart } from './Chart';
import { fmt, t } from './i18n';
import { PageHead, Tiles, usePolled } from './parts';

/** The figures of one site. */
export function SitePage({ site, period, onPeriod }: { site: SiteInfo; period: Period; onPeriod: (period: Period) => void }) {
  const { data: shown, failed } = usePolled(`${site.id}/${period}`, () => api.stats(site.id, period));

  return (
    <>
      <PageHead title={site.domain} live={shown ? shown.live : null} period={period} onPeriod={onPeriod} />
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {!shown && !failed && <p className="center">{t.loading}</p>}

      {shown && (
        <main>
          <Headline stats={shown} />
          {shown.totals.sessions === 0 && <p className="notice">{t.installWaiting}</p>}
          <Chart series={shown.series} hourly={shown.from === shown.to} />
          <div className="cards">
            {GROUPS.map((dims) => (
              <Breakdown key={dims[0]} dims={dims} breakdowns={shown.breakdowns} />
            ))}
          </div>
          <Install domain={site.domain} open={shown.totals.sessions === 0} />
        </main>
      )}
    </>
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
  return (
    <>
      <Tiles
        tiles={[
          { label: t.visitors, value: fmt.int(visitors), note: stats.from === stats.to ? undefined : t.visitorsNote },
          { label: t.visits, value: fmt.int(sessions) },
          { label: t.pageviews, value: fmt.int(pageviews) },
          { label: t.event, value: fmt.int(stats.events), sub: named.join(' · ') || t.noneYet, key: true },
        ]}
      />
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

function rowLabel(dim: Dimension, val: string): string {
  if (dim === 'referrer' && val === '') return t.direct;
  if (dim === 'country') return fmt.country(val);
  if (dim === 'page' || dim === 'entry' || dim === 'exit') return fmt.path(val);
  return val;
}

// Related breakdowns share a card. Events sit next to the pages: they are what
// the site is there for (a quote request, a call), not a detail at the bottom.
const GROUPS: Dimension[][] = [
  ['page', 'entry', 'exit'],
  ['event'],
  ['referrer', 'utm_source', 'utm_medium', 'utm_campaign'],
  ['country'],
  ['device', 'browser', 'os'],
];

function Breakdown({ dims, breakdowns }: { dims: Dimension[]; breakdowns: Record<Dimension, Row[]> }) {
  // Tabs most sites never use (the UTM ones) stay hidden until they have data.
  const tabs = dims.filter((d, index) => index === 0 || breakdowns[d].length > 0);
  const [picked, setPicked] = useState(dims[0]!);
  const dim = tabs.includes(picked) ? picked : tabs[0]!;
  const rows = breakdowns[dim];
  const max = Math.max(1, ...rows.map((row) => row.visitors));
  return (
    <section className="card">
      {tabs.length === 1 ? (
        <h2>{t[dim]}</h2>
      ) : (
        <div className="tabs" role="group">
          {tabs.map((d) => (
            <button key={d} type="button" aria-pressed={d === dim} onClick={() => setPicked(d)}>
              {t[d]}
            </button>
          ))}
        </div>
      )}
      <table>
        <caption className="sr-only">{t[dim]}</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">{t[dim]}</span></th>
            <th scope="col">{t.visitors}</th>
            <th scope="col">{dim === 'event' ? t.count : t.pageviews}</th>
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
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 &&
        (dim === 'event' ? (
          <p className="muted empty">{t.eventsHint} <code>passant('{t.eventsExample}')</code></p>
        ) : (
          <p className="muted empty">{t.noData}</p>
        ))}
    </section>
  );
}

function Install({ domain, open }: { domain: string; open: boolean }) {
  const snippet = `<script defer src="${location.origin}/p.js"></script>`;
  const [copied, setCopied] = useState(false);
  return (
    <details className="card install" open={open}>
      <summary>{t.installTitle}</summary>
      <p>{t.installIntro} <strong>{domain}</strong> :</p>
      <div className="snippet">
        <code>{snippet}</code>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(snippet).then(() => setCopied(true))}
        >
          {copied ? t.copied : t.copy}
        </button>
      </div>
    </details>
  );
}
