import { useEffect, useState } from 'react';

import { DIMENSIONS, type Dimension, type Me, PERIODS, type Period, type Row, type Stats } from '../shared/types';
import { api } from './api';
import { Chart } from './Chart';
import { fmt, t } from './i18n';
import { Logo } from './Logo';

const REFRESH_MS = 30_000;

export function Dashboard({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const site = me.sites[0];
  const [period, setPeriod] = useState<Period>('today');
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!site) return;
    let current = true;
    const load = () => {
      // No point refreshing a tab nobody is looking at.
      if (document.hidden) return;
      api
        .stats(site.id, period)
        .then((result) => current && (setStats(result), setFailed(false)))
        .catch(() => current && setFailed(true));
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [site?.id, period]);

  if (!site) return <p className="center">{t.noData}</p>;
  const shown = stats?.period === period ? stats : null;

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <Logo />
          <div>
            <h1>{site.domain}</h1>
            {shown && (
              <p className="live">
                <span className={shown.live > 0 ? 'dot on' : 'dot'} aria-hidden="true" />
                {t.live(shown.live)}
              </p>
            )}
          </div>
        </div>
        <div className="actions">
          <div className="segmented" role="group" aria-label={t.period}>
            {PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>
                {t[p]}
              </button>
            ))}
          </div>
          <button type="button" className="quiet" onClick={onSignOut} title={me.user?.email}>
            {t.signOut}
          </button>
        </div>
      </header>

      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {!shown && !failed && <p className="center">{t.loading}</p>}

      {shown && (
        <main>
          <Tiles stats={shown} />
          {shown.totals.sessions === 0 && <p className="notice">{t.installWaiting}</p>}
          <Chart series={shown.series} hourly={shown.from === shown.to} />
          <div className="cards">
            {DIMENSIONS.map((dim) => (
              <Breakdown key={dim} dim={dim} rows={shown.breakdowns[dim]} />
            ))}
          </div>
          <Install domain={site.domain} open={shown.totals.sessions === 0} />
        </main>
      )}
    </div>
  );
}

function Tiles({ stats }: { stats: Stats }) {
  const { visitors, sessions, pageviews, bounces, duration } = stats.totals;
  const tiles: Array<[string, string, string?]> = [
    [t.visitors, fmt.int(visitors), stats.from === stats.to ? undefined : t.visitorsNote],
    [t.visits, fmt.int(sessions)],
    [t.pageviews, fmt.int(pageviews)],
    [t.viewsPerVisit, sessions ? fmt.dec(pageviews / sessions) : '–'],
    [t.bounceRate, sessions ? fmt.pct(bounces / sessions) : '–'],
    [t.visitDuration, sessions ? fmt.duration(duration / sessions) : '–'],
  ];
  return (
    <dl className="tiles">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="tile">
          <dt>
            {label}
            {note && <abbr title={note} aria-label={note}> ⓘ</abbr>}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function rowLabel(dim: Dimension, val: string): string {
  if (dim === 'referrer' && val === '') return t.direct;
  if (dim === 'country') return fmt.country(val);
  if (dim === 'page' || dim === 'entry' || dim === 'exit') return fmt.path(val);
  return val;
}

// Dimensions most sites never use stay hidden until they have data.
const OPTIONAL: Dimension[] = ['utm_source', 'utm_medium', 'utm_campaign', 'event'];

function Breakdown({ dim, rows }: { dim: Dimension; rows: Row[] }) {
  if (rows.length === 0 && OPTIONAL.includes(dim)) return null;
  const max = Math.max(1, ...rows.map((row) => row.visitors));
  return (
    <section className="card">
      <table>
        <caption>{t[dim]}</caption>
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
      {rows.length === 0 && <p className="muted empty">{t.noData}</p>}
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
