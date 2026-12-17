import { useState, useSyncExternalStore } from 'react';

import type { Me, Period } from '../shared/types';
import { Account } from './Account';
import { AccountMenu } from './AccountMenu';
import { t } from './i18n';
import { Icon } from './icons';
import { Logo } from './Logo';
import { api } from './api';
import { pathOf, siteFromPath } from './order';
import { NEW_SITE, Overview } from './Overview';
import { People } from './People';
import { SiteMark, Star } from './parts';
import { SitePage, TABS } from './SitePage';
import { SiteSettings } from './SiteSettings';
import { SiteSwitcher } from './SiteSwitcher';
import { THEMES, setTheme, storedTheme } from './theme';

// The page shown lives in the address (#/sites, #/site/example.com/pages), so the back button
// and a bookmark work, without the server knowing about pages.
export const onHashChange = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const ALL = '#/sites';
const PEOPLE = '#/people';
const ACCOUNT = '#/account';

export function Dashboard(props: { me: Me; onSignOut: () => void; onSitesChanged: () => Promise<unknown> }) {
  const { me } = props;
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  // Kept here so the period survives a move from one page to another.
  const [period, setPeriod] = useState<Period>('today');

  const owner = me.user?.role === 'owner';
  const mayAdd = owner && !me.addingClosed;
  const people = owner && hash === PEOPLE;
  const account = hash === ACCOUNT;

  const [, wantedSite, wantedTab] = /^#\/site\/([^/]+)(?:\/(\w+))?$/.exec(hash) ?? [];
  const tab = TABS.find((name) => name === wantedTab) ?? TABS[0];
  // With a single site and no page asked for, its figures are the home page.
  const site = siteFromPath(me.sites, wantedSite) ?? (hash === '' && me.sites.length === 1 ? me.sites[0] : undefined);

  return (
    <>
      <header className="appbar night">
        <div className="appbar-inner">
          <a className="wordmark" href={ALL}><Logo size={24} /> Passant</a>
          {/* Read as a path: every site, then the one being read. */}
          <a className="crumb" href={ALL} aria-current={site || people || account ? undefined : 'page'}>{t.allSites}</a>
          <span className="crumb-sep" aria-hidden="true">/</span>
          <SiteSwitcher
            sites={me.sites}
            current={site}
            onPick={(picked) => {
              // Changing site keeps the section being read.
              window.location.hash = !picked ? ALL : tab === TABS[0] ? pathOf(picked) : `${pathOf(picked)}/${tab}`;
            }}
          />
          {mayAdd && (
            <a className="bar-add" href={NEW_SITE} title={t.addSite}>
              <Icon name="plus" />
              <span className="sr-only">{t.addSite}</span>
            </a>
          )}
          <div className="bar-end">
            <ThemeSwitch />
            <AccountMenu email={me.user!.email} role={me.user!.role} onSignOut={props.onSignOut}>
              <a href={ACCOUNT} aria-current={account ? 'page' : undefined}>
                <Icon name="lock" />
                {t.password}
              </a>
              {owner && (
                <a href={PEOPLE} aria-current={people ? 'page' : undefined}>
                  <Icon name="people" />
                  {t.access}
                </a>
              )}
              {me.menuLink && (
                <a href={me.menuLink.href}>
                  <Icon name="card" />
                  {me.menuLink.text}
                </a>
              )}
            </AccountMenu>
          </div>
        </div>
      </header>

      <div className="page">
        {me.notice && (
          <p className={me.notice.alert ? 'notice alert' : 'notice'} role="status">
            {me.notice.text} <a href={me.notice.link.href}>{me.notice.link.text}</a>
          </p>
        )}
        {account ? (
          <Account email={me.user!.email} />
        ) : people ? (
          <People sites={me.sites} me={me.user!.email} />
        ) : site ? (
          <SitePage
            key={site.id}
            site={site}
            heading={<><SiteMark site={site} />{site.domain}<Star site={site} onChanged={props.onSitesChanged} /></>}
            tab={tab}
            tabs={TABS}
            owner={owner}
            base={pathOf(site)}
            period={period}
            onPeriod={setPeriod}
            load={(chosen, filters) => api.stats(site.id, chosen, filters)}
            loadOrigins={(chosen, filters) => api.origins(site.id, chosen, filters)}
            settings={(onGoals) => <SiteSettings site={site} owner={owner} onChanged={props.onSitesChanged} onGoals={onGoals} />}
          />
        ) : (
          <Overview
            period={period}
            onPeriod={setPeriod}
            known={me.sites}
            onFavorite={props.onSitesChanged}
            canAdd={owner}
            mayAdd={mayAdd}
            adding={mayAdd && hash === NEW_SITE}
            // The new site opens on its own page, where the script to paste is waiting.
            onAdded={(added) => props.onSitesChanged().then(() => void (window.location.hash = pathOf(added)))}
          />
        )}
      </div>
    </>
  );
}

/** Light, dark, or as the device says: three icons, the one in force pressed. */
function ThemeSwitch() {
  const [theme, pickTheme] = useState(storedTheme);
  return (
    <div className="theme-switch" role="group" aria-label={t.theme}>
      {THEMES.map((name) => (
        <button key={name} type="button" aria-pressed={name === theme} title={t[`theme_${name}`]} onClick={() => (setTheme(name), pickTheme(name))}>
          <Icon name={name} />
          <span className="sr-only">{t[`theme_${name}`]}</span>
        </button>
      ))}
    </div>
  );
}
