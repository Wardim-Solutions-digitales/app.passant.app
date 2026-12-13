import { useState, useSyncExternalStore } from 'react';

import type { Me, Period } from '../shared/types';
import { t } from './i18n';
import { Logo } from './Logo';
import { Overview } from './Overview';
import { People } from './People';
import { SitePage, TABS } from './SitePage';
import { SiteSwitcher } from './SiteSwitcher';
import { THEMES, setTheme, storedTheme } from './theme';

// The page shown lives in the address (#/sites, #/site/3/pages), so the back button
// and a bookmark work, without the server knowing about pages.
const onHashChange = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const ALL = '#/sites';
const PEOPLE = '#/people';
const pathOf = (siteId: number) => `#/site/${siteId}`;

export function Dashboard(props: { me: Me; onSignOut: () => void; onSitesChanged: () => Promise<unknown> }) {
  const { me } = props;
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  // Kept here so the period survives a move from one page to another.
  const [period, setPeriod] = useState<Period>('today');
  const [theme, pickTheme] = useState(storedTheme);

  const owner = me.user?.role === 'owner';
  const people = owner && hash === PEOPLE;

  const [, wantedId, wantedTab] = /^#\/site\/(\d+)(?:\/(\w+))?$/.exec(hash) ?? [];
  const wanted = Number(wantedId);
  const tab = TABS.find((name) => name === wantedTab) ?? TABS[0];
  // With a single site and no page asked for, its figures are the home page.
  const site = me.sites.find((s) => s.id === wanted) ?? (hash === '' && me.sites.length === 1 ? me.sites[0] : undefined);

  return (
    <>
      <header className="appbar night">
        <div className="appbar-inner">
          <a className="wordmark" href={ALL}><Logo size={24} /> Passant</a>
          {/* Read as a path: every site, then the one being read. */}
          <a className="crumb" href={ALL} aria-current={site || people ? undefined : 'page'}>{t.allSites}</a>
          <span className="crumb-sep" aria-hidden="true">/</span>
          <SiteSwitcher
            sites={me.sites}
            current={site}
            onPick={(picked) => {
              // Changing site keeps the section being read.
              window.location.hash = !picked ? ALL : tab === TABS[0] ? pathOf(picked.id) : `${pathOf(picked.id)}/${tab}`;
            }}
          />
          <div className="account">
            {owner && <a className="crumb" href={PEOPLE} aria-current={people ? 'page' : undefined}>{t.access}</a>}
            <span className="muted">{me.user?.email}</span>
            <button type="button" className="quiet" onClick={props.onSignOut}>{t.signOut}</button>
          </div>
        </div>
      </header>

      <div className="page">
        {people ? (
          <People sites={me.sites} me={me.user!.email} />
        ) : site ? (
          <SitePage key={site.id} site={site} tab={tab} period={period} onPeriod={setPeriod} />
        ) : (
          <Overview
            period={period}
            onPeriod={setPeriod}
            canAdd={owner}
            // The new site opens on its own page, where the script to paste is waiting.
            onAdded={(added) => props.onSitesChanged().then(() => void (window.location.hash = pathOf(added.id)))}
          />
        )}
      </div>

      <footer className="foot">
        <span id="theme-label" className="muted">{t.theme}</span>
        <div className="segmented" role="group" aria-labelledby="theme-label">
          {THEMES.map((name) => (
            <button key={name} type="button" aria-pressed={name === theme} onClick={() => (setTheme(name), pickTheme(name))}>
              {t[`theme_${name}`]}
            </button>
          ))}
        </div>
      </footer>
    </>
  );
}
