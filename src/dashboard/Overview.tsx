import { type FormEvent, Fragment, useState } from 'react';

import { MAX_SITE_NAME, type Period, type SiteInfo, type SiteSummary } from '../shared/types';
import { ApiError, api } from './api';
import { fmt, t } from './i18n';
import { Icon } from './icons';
import { SORTS, type Sort, type SortBy, arrange, pathOf } from './order';
import { Field, PageHead, SiteMark, Star, Tiles, changeOf, TimezoneSelect, localTimezone, refreshOf, usePolled } from './parts';

/** Where the form to add a site opens, on top of this page: the bar's + leads here from anywhere. */
export const NEW_SITE = '#/sites/new';

/** Every site of the account on one page: the totals, then a card per site. */
export function Overview(props: {
  period: Period;
  onPeriod: (period: Period) => void;
  /** The reader's sites, with their favourites and icons. */
  known: SiteInfo[];
  onFavorite: () => Promise<unknown>;
  canAdd: boolean;
  mayAdd: boolean;
  adding: boolean;
  onAdded: (site: SiteInfo) => void;
}) {
  const { period } = props;
  const { data, stale, failed } = usePolled(period, () => api.overview(period), refreshOf(period));
  const known = new Map(props.known.map((site) => [site.id, site]));
  const sites = (data?.sites ?? []).map((summary) => ({ ...summary, site: known.get(summary.site.id) ?? summary.site }));
  const sum = (key: 'live' | 'visitors' | 'sessions' | 'pageviews' | 'events') => sites.reduce((total, s) => total + s[key], 0);
  const [sort, setSort] = useState(storedSort);
  const [search, setSearch] = useState('');
  const pick = (next: Sort) => {
    setSort(next);
    storeSort(next);
  };
  const quiet = sites.filter((s) => s.quietSince !== null);
  const withGoals = sites.filter((s) => s.goals !== null);
  // The totals compare only when every site has a period before to compare with.
  const comparable = sites.length > 0 && sites.every((s) => s.previous !== null);
  const before = (figure: (s: SiteSummary) => number | null | undefined, among = sites) =>
    comparable ? among.reduce((total, s) => total + (figure(s) ?? 0), 0) : null;
  const shown = arrange(sites, sort, search);
  const sortLabel: Record<SortBy, string> = { name: t.sortName, visitors: t.visitors, change: t.sortChange, sessions: t.visits, pageviews: t.pageviews, goals: t.goal, events: t.event };
  const order = sort.by === 'name' ? (sort.desc ? t.orderZA : t.orderAZ) : sort.desc ? t.orderHigh : t.orderLow;

  return (
    <>
      <PageHead
        title={t.allSites}
        live={data ? sum('live') : null}
        period={period}
        onPeriod={props.onPeriod}
        action={
          props.mayAdd && (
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
          {/* For those who can do something about it; everyone sees it on the card. */}
          {props.canAdd && quiet.length > 0 && (
            <p className="notice alert">
              {t.quietSites(quiet.length)}{' '}
              {quiet.map(({ site }, index) => (
                <Fragment key={site.id}>{index > 0 && ', '}<a href={pathOf(site)}>{site.domain}</a></Fragment>
              ))}
            </p>
          )}
          <Tiles
            tiles={[
              { label: t.visitors, value: fmt.int(sum('visitors')), change: changeOf(sum('visitors'), before((s) => s.previous?.visitors)), note: period === 'today' ? undefined : t.visitorsNote },
              { label: t.visits, value: fmt.int(sum('sessions')), change: changeOf(sum('sessions'), before((s) => s.previous?.sessions)) },
              { label: t.pageviews, value: fmt.int(sum('pageviews')), change: changeOf(sum('pageviews'), before((s) => s.previous?.pageviews)) },
              withGoals.length > 0
                ? {
                    label: t.goal,
                    value: fmt.int(withGoals.reduce((total, s) => total + s.goals!, 0)),
                    change: changeOf(withGoals.reduce((total, s) => total + s.goals!, 0), before((s) => s.previous?.goals, withGoals)),
                    note: withGoals.length < sites.length ? `${t.goalsNote} ${t.goalsSitesNote(withGoals.length)}` : t.goalsNote,
                    key: true,
                  }
                : { label: t.event, value: fmt.int(sum('events')), change: changeOf(sum('events'), before((s) => s.previous?.events)), key: true },
            ]}
          />
          {sites.length > 1 && (
            <div className="site-tools" role="search">
              <input type="search" placeholder={t.searchSites} aria-label={t.searchSites} value={search} onChange={(e) => setSearch(e.target.value)} />
              <label>
                {t.sortBy}
                <select
                  value={sort.by}
                  // A figure reads best from the highest; a name from A.
                  onChange={(e) => pick({ by: e.target.value as SortBy, desc: e.target.value !== 'name' })}
                >
                  {SORTS.filter((by) => (by !== 'goals' || withGoals.length > 0) && (by !== 'change' || sites.some((s) => s.previous)) || sort.by === by).map((by) => (
                    <option key={by} value={by}>{sortLabel[by]}</option>
                  ))}
                </select>
              </label>
              <button type="button" title={t.reverseOrder} aria-label={`${order}, ${t.reverseOrder}`} onClick={() => pick({ ...sort, desc: !sort.desc })}>
                {order}
              </button>
            </div>
          )}
          {shown.length === 0 && sites.length > 0 && <p className="center">{t.noSiteMatch(search.trim())}</p>}
          <ul className="sites">
            {shown.map((summary) => (
              <li key={summary.site.id}>
                <SiteCard summary={summary} />
                <Star site={summary.site} onChanged={props.onFavorite} />
              </li>
            ))}
          </ul>
        </main>
      )}
    </>
  );
}

const KEY = 'passant_sort';

/** The reader's last choice, kept in this browser like the theme. */
function storedSort(): Sort {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Sort> | null;
    const by = SORTS.find((name) => name === stored?.by);
    if (by) return { by, desc: stored?.desc === true };
  } catch {
    // Storage blocked or unreadable: the default below.
  }
  return { by: 'name', desc: false };
}

function storeSort(sort: Sort): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sort));
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

function SiteCard({ summary }: { summary: SiteSummary }) {
  const max = Math.max(1, ...summary.series);
  const then = summary.previous;
  const figures: Array<[string, number, number | null | undefined]> = [
    [t.visitors, summary.visitors, then?.visitors],
    [t.visits, summary.sessions, then?.sessions],
    [t.pageviews, summary.pageviews, then?.pageviews],
    summary.goals === null ? [t.event, summary.events, then?.events] : [t.goal, summary.goals, then?.goals],
  ];
  return (
    <a className="card site" href={pathOf(summary.site)}>
      <span className="site-head">
        <strong><SiteMark site={summary.site} />{summary.site.domain}</strong>
        {summary.live > 0 && (
          <span className="live">
            <span className="dot on" aria-hidden="true" />
            {t.live(summary.live)}
          </span>
        )}
        {summary.quietSince && <span className="quiet-since">{t.quiet(fmt.fullDay(summary.quietSince))}</span>}
      </span>
      {summary.site.name && <span className="site-name muted">{summary.site.name}</span>}
      {/* Decorative: the same figures are on the site's own page, bar by bar. */}
      <span className="spark" aria-hidden="true">
        {summary.series.map((visitors, index) => (
          <i key={index} style={{ height: `${(visitors / max) * 100}%` }} />
        ))}
      </span>
      <dl className="site-figures">
        {figures.map(([label, value, before]) => {
          const change = changeOf(value, before);
          return (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {fmt.int(value)}
                {change && (
                  <small className="change" title={change.label}>
                    {change.text}
                    <span className="sr-only"> {change.label}</span>
                  </small>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </a>
  );
}

// Where to write when a domain is already taken, if the instance gives an address at build time.
const HELP = (import.meta.env as Record<string, string | undefined>).VITE_HELP_EMAIL;

function AddSite({ onAdded }: { onAdded: (site: SiteInfo) => void }) {
  const [domain, setDomain] = useState('');
  const [timezone, setTimezone] = useState(localTimezone);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    api
      .addSite({ domain, timezone, name })
      .then(({ site }) => onAdded(site))
      .catch((e: unknown) => {
        const message = (e instanceof ApiError && ((t as unknown as Record<string, string>)[`invalid_${e.code}`] || e.detail)) || t.error;
        setError(HELP && e instanceof ApiError && e.code === 'domain_taken' ? `${message} ${t.askHelp(HELP)}` : message);
      })
      .finally(() => setBusy(false));
  };

  return (
    <section className="card add-site">
      <h2>{t.addSite}</h2>
      <form onSubmit={onSubmit}>
        <Field label={t.domain} hint={t.domainHint}>
          <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} required autoFocus value={domain} onChange={(e) => setDomain(e.target.value)} />
        </Field>
        <Field label={t.siteName} hint={t.siteNameHint}>
          <input type="text" maxLength={MAX_SITE_NAME} value={name} onChange={(e) => setName(e.target.value)} />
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
