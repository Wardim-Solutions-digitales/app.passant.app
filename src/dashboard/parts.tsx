import { type ReactNode, useEffect, useState } from 'react';

import { PERIODS, type Period, type SiteInfo } from '../shared/types';
import { api } from './api';
import { fmt, t } from './i18n';
import { Icon, RowMark } from './icons';
import { markOf } from './marks';

const REFRESH_MS = 30_000;
// A long period reads many stored days and hardly moves: refreshing it every
// thirty seconds would spend the D1 rows a free plan may read in a day.
export const SLOW_REFRESH_MS = 300_000;
const SLOW: Period[] = ['last_month', '90d', '12m'];
// A filtered read goes through the visits one by one: it is slow to refresh too.
export const refreshOf = (period: Period, filtered = false) => (filtered || SLOW.includes(period) ? SLOW_REFRESH_MS : REFRESH_MS);

/**
 * Loads now, then every 30 seconds while the tab is visible. `key` names what
 * is being loaded. When the key changes, the last answer stays in `data` with
 * `stale` set, so the page dims its figures instead of emptying itself.
 */
export function usePolled<T>(key: string, load: () => Promise<T>, every = REFRESH_MS): { data: T | null; stale: boolean; failed: boolean } {
  const [answer, setAnswer] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const run = () => {
      // No point refreshing a tab nobody is looking at.
      if (document.hidden) return;
      load()
        .then((data) => current && (setAnswer({ key, data }), setFailed(false)))
        .catch(() => current && setFailed(true));
    };
    run();
    const timer = setInterval(run, every);
    document.addEventListener('visibilitychange', run);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [key, every]);

  return { data: answer?.data ?? null, stale: answer !== null && answer.key !== key, failed };
}

/** Title of a page, who is there now, and the period the figures cover. */
export function PageHead(props: { title: ReactNode; subtitle?: string | null; live: number | null; period: Period; onPeriod: (period: Period) => void; action?: ReactNode }) {
  return (
    <div className="top">
      <div>
        <h1>{props.title}</h1>
        {props.subtitle && <p className="page-subtitle muted">{props.subtitle}</p>}
        {props.live !== null && (
          <p className="live">
            <span className={props.live > 0 ? 'dot on' : 'dot'} aria-hidden="true" />
            {t.live(props.live)}
          </p>
        )}
      </div>
      <div className="top-end">
        {props.action}
        <div className="segmented" role="group" aria-label={t.period}>
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={p === props.period} onClick={() => props.onPeriod(p)}>
              {t[p]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface Tile {
  label: string;
  value: string;
  /** Explains the figure, behind an information mark. */
  note?: string;
  /** How the figure moved since the period before: "+12 %", and the sentence behind it. */
  change?: { text: string; label: string } | null;
  /** A short line under the figure. */
  sub?: string;
  /** The tile that matters most on the page. */
  key?: boolean;
}

export function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <dl className="tiles">
      {tiles.map((tile) => (
        <div key={tile.label} className={tile.key ? 'tile key' : 'tile'}>
          <dt>
            {tile.label}
            {tile.note && <abbr title={tile.note} aria-label={tile.note}> ⓘ</abbr>}
          </dt>
          <dd>
            {tile.value}
            {tile.change && (
              <small className="change" title={tile.change.label}>
                {tile.change.text}
                <span className="sr-only"> {tile.change.label}</span>
              </small>
            )}
          </dd>
          {tile.sub && <dd className="tile-sub">{tile.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A line to copy: a script tag, a link. */
export function Snippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  // Back to "Copy" after a moment, so a second copy is confirmed too.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="snippet">
      <code>{code}</code>
      <button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}>
        {copied ? t.copied : t.copy}
      </button>
    </div>
  );
}

/** Grey shapes where the figures of a site, or the cards of all sites, will be. */
export function Loading({ sites = false }: { sites?: boolean }) {
  const shapes = (count: number) => Array.from({ length: count }, (_, i) => <i key={i} />);
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{t.loading}</span>
      {sites ? (
        <div className="sites">{shapes(3)}</div>
      ) : (
        <>
          <div className="tiles">{shapes(4)}</div>
          <b />
        </>
      )}
    </div>
  );
}

export function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.children}
      {props.hint && <small className="muted">{props.hint}</small>}
    </label>
  );
}

const timezones = Intl.supportedValuesOf('timeZone');
export const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function TimezoneSelect({ value, onChange }: { value: string; onChange: (timezone: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {(timezones.includes(value) ? timezones : [value, ...timezones]).map((zone) => (
        <option key={zone}>{zone}</option>
      ))}
    </select>
  );
}

/** How a figure moved since the period before; null when there is nothing to compare. */
export function changeOf(now: number, then: number | null | undefined): { text: string; label: string } | null {
  if (then == null || (then === 0 && now === 0)) return null;
  return { text: then === 0 ? t.wasZero : fmt.change(now / then - 1), label: t.vsBefore(fmt.int(then)) };
}

/** A site's own icon, kept by this server, or its initial while there is none. */
export function SiteMark({ site }: { site: SiteInfo }) {
  const src = site.iconData ?? (site.icon ? `/api/sites/${site.id}/icon` : undefined);
  return src ? <img className="mark site-icon" src={src} alt="" width={16} height={16} /> : <RowMark mark={markOf('referrer', site.domain)} />;
}

/** Marks a site as a favourite of the reader: it comes first in their lists. */
export function Star({ site, onChanged }: { site: SiteInfo; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const on = !!site.favorite;
  const toggle = () => {
    setBusy(true);
    api
      .favorite(site.id, !on)
      .then(onChanged)
      // Nothing changed: the star shows as it was.
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return (
    <button type="button" className="star" aria-pressed={on} aria-label={`${t.favorite} – ${site.domain}`} title={t.favorite} disabled={busy} onClick={toggle}>
      <Icon name="star" />
    </button>
  );
}
