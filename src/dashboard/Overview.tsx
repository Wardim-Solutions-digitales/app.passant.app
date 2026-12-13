import { type FormEvent, useState } from 'react';

import type { Period, SiteInfo, SiteSummary } from '../shared/types';
import { ApiError, api } from './api';
import { fmt, t } from './i18n';
import { Icon } from './icons';
import { Field, PageHead, Tiles, TimezoneSelect, localTimezone, refreshOf, usePolled } from './parts';

/** Where the form to add a site opens, on top of this page: the bar's + leads here from anywhere. */
export const NEW_SITE = '#/sites/new';

/** Every site of the account on one page: the totals, then a card per site. */
export function Overview(props: { period: Period; onPeriod: (period: Period) => void; canAdd: boolean; adding: boolean; onAdded: (site: SiteInfo) => void }) {
  const { period } = props;
  const { data, stale, failed } = usePolled(period, () => api.overview(period), refreshOf(period));
  const sites = data?.sites ?? [];
  const sum = (key: 'live' | 'visitors' | 'sessions' | 'pageviews' | 'events') => sites.reduce((total, s) => total + s[key], 0);

  return (
    <>
      <PageHead
        title={t.allSites}
        live={data ? sum('live') : null}
        period={period}
        onPeriod={props.onPeriod}
        action={
          props.canAdd && (
            <a className="add-link" href={NEW_SITE}>
              <Icon name="plus" />
              {t.addSite}
            </a>
          )
        }
      />
      {props.adding && <AddSite onAdded={props.onAdded} />}
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {!data && !failed && <p className="center">{t.loading}</p>}

      {data && (
        <main className={stale ? 'stale' : undefined} aria-busy={stale}>
          <Tiles
            tiles={[
              { label: t.visitors, value: fmt.int(sum('visitors')), note: period === 'today' ? undefined : t.visitorsNote },
              { label: t.visits, value: fmt.int(sum('sessions')) },
              { label: t.pageviews, value: fmt.int(sum('pageviews')) },
              { label: t.event, value: fmt.int(sum('events')), key: true },
            ]}
          />
          <ul className="sites">
            {sites.map((summary) => (
              <li key={summary.site.id}>
                <SiteCard summary={summary} />
              </li>
            ))}
          </ul>
        </main>
      )}
    </>
  );
}

function SiteCard({ summary }: { summary: SiteSummary }) {
  const max = Math.max(1, ...summary.series);
  const figures: Array<[string, number]> = [
    [t.visitors, summary.visitors],
    [t.visits, summary.sessions],
    [t.event, summary.events],
  ];
  return (
    <a className="card site" href={`#/site/${summary.site.id}`}>
      <span className="site-head">
        <strong>{summary.site.domain}</strong>
        {summary.live > 0 && (
          <span className="live">
            <span className="dot on" aria-hidden="true" />
            {t.live(summary.live)}
          </span>
        )}
      </span>
      {/* Decorative: the same figures are on the site's own page, bar by bar. */}
      <span className="spark" aria-hidden="true">
        {summary.series.map((visitors, index) => (
          <i key={index} style={{ height: `${(visitors / max) * 100}%` }} />
        ))}
      </span>
      <dl className="site-figures">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{fmt.int(value)}</dd>
          </div>
        ))}
      </dl>
    </a>
  );
}

function AddSite({ onAdded }: { onAdded: (site: SiteInfo) => void }) {
  const [domain, setDomain] = useState('');
  const [timezone, setTimezone] = useState(localTimezone);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    api
      .addSite({ domain, timezone })
      .then(({ site }) => onAdded(site))
      .catch((e: unknown) =>
        setError((e instanceof ApiError && (t as unknown as Record<string, string>)[`invalid_${e.code}`]) || t.error),
      )
      .finally(() => setBusy(false));
  };

  return (
    <section className="card add-site">
      <h2>{t.addSite}</h2>
      <form onSubmit={onSubmit}>
        <Field label={t.domain} hint={t.domainHint}>
          <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} required autoFocus value={domain} onChange={(e) => setDomain(e.target.value)} />
        </Field>
        <Field label={t.timezone} hint={t.timezoneHint}>
          <TimezoneSelect value={timezone} onChange={setTimezone} />
        </Field>
        <p role="alert" className="form-error">{error}</p>
        <p className="add-site-end">
          <button type="submit" className="primary" disabled={busy}>{t.add}</button>
          <a href="#/sites">{t.cancel}</a>
        </p>
      </form>
    </section>
  );
}
