import { useState, useSyncExternalStore } from 'react';

import type { Me, Period } from '../shared/types';
import { t } from './i18n';
import { Logo } from './Logo';
import { Overview } from './Overview';
import { SitePage } from './SitePage';

// The page shown lives in the address (#/sites, #/site/3), so the back button
// and a bookmark work, without the server knowing about pages.
const onHashChange = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const ALL = '#/sites';
const pathOf = (siteId: number) => `#/site/${siteId}`;

export function Dashboard(props: { me: Me; onSignOut: () => void; onSitesChanged: () => Promise<unknown> }) {
  const { me } = props;
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  // Kept here so the period survives a move from one page to another.
  const [period, setPeriod] = useState<Period>('today');

  const wanted = Number(/^#\/site\/(\d+)$/.exec(hash)?.[1]);
  // With a single site and no page asked for, its figures are the home page.
  const site = me.sites.find((s) => s.id === wanted) ?? (hash === '' && me.sites.length === 1 ? me.sites[0] : undefined);

  return (
    <>
      <header className="appbar night">
        <div className="appbar-inner">
          <a className="wordmark" href={ALL}><Logo size={24} /> Passant</a>
          <select
            className="switcher"
            aria-label={t.site}
            value={site ? pathOf(site.id) : ALL}
            onChange={(e) => {
              window.location.hash = e.target.value;
            }}
          >
            <option value={ALL}>{t.allSites}</option>
            {me.sites.map((s) => (
              <option key={s.id} value={pathOf(s.id)}>{s.domain}</option>
            ))}
          </select>
          <div className="account">
            <span className="muted">{me.user?.email}</span>
            <button type="button" className="quiet" onClick={props.onSignOut}>{t.signOut}</button>
          </div>
        </div>
      </header>

      <div className="page">
        {site ? (
          <SitePage key={site.id} site={site} period={period} onPeriod={setPeriod} />
        ) : (
          <Overview
            period={period}
            onPeriod={setPeriod}
            // The new site opens on its own page, where the script to paste is waiting.
            onAdded={(added) => props.onSitesChanged().then(() => void (window.location.hash = pathOf(added.id)))}
          />
        )}
      </div>
    </>
  );
}
