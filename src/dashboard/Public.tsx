import { useEffect, useState } from 'react';

import type { Period, SiteInfo } from '../shared/types';
import { api } from './api';
import { t } from './i18n';
import { Logo } from './Logo';
import { SiteMark } from './parts';
import { SitePage, TABS, type Tab } from './SitePage';

// Everything but the settings, which are the owners' business.
const PUBLIC_TABS = TABS.filter((name) => name !== 'settings');

/** A site's figures behind a public link (#/share/<token>): read-only, no account. */
export function PublicSite({ token, tab }: { token: string; tab: string | undefined }) {
  const [site, setSite] = useState<SiteInfo | null>(null);
  const [gone, setGone] = useState(false);
  const [period, setPeriod] = useState<Period>('7d');
  useEffect(() => {
    api
      .sharedSite(token)
      .then((answer) => setSite(answer.site))
      .catch(() => setGone(true));
  }, [token]);

  const base = `#/share/${token}`;
  return (
    <>
      <header className="appbar night">
        <div className="appbar-inner">
          <a className="wordmark" href={base}><Logo size={24} /> Passant</a>
          <span className="crumb">{t.readOnly}</span>
        </div>
      </header>
      <div className="page">
        {gone ? (
          <main className="people">
            <h1>{t.shareGoneTitle}</h1>
            <p className="muted">{t.shareGone}</p>
          </main>
        ) : site ? (
          <SitePage
            site={site}
            heading={<><SiteMark site={site} />{site.domain}</>}
            tab={PUBLIC_TABS.find((name) => name === tab) ?? PUBLIC_TABS[0]!}
            tabs={PUBLIC_TABS as readonly Tab[]}
            base={base}
            period={period}
            onPeriod={setPeriod}
            load={(chosen, filters) => api.sharedStats(token, chosen, filters)}
            loadOrigins={(chosen, filters) => api.sharedOrigins(token, chosen, filters)}
          />
        ) : (
          <p className="center">{t.loading}</p>
        )}
      </div>
    </>
  );
}
