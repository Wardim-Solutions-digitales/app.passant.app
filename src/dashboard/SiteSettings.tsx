import { type FormEvent, useState } from 'react';

import type { SiteInfo } from '../shared/types';
import { api } from './api';
import { t } from './i18n';
import { Field, Snippet, TimezoneSelect } from './parts';

/** The settings section of a site, for owners: the script, the time zone, the public link, deletion. */
export function SiteSettings({ site, onChanged }: { site: SiteInfo; onChanged: () => Promise<unknown> }) {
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
      <PublicLink site={site} onChanged={onChanged} />
      <Details key={site.timezone} site={site} onChanged={onChanged} />
      <section className="card">
        <h2>{t.deleteTitle}</h2>
        <p className="muted">{t.deleteIntro}</p>
        <Act
          label={t.deleteSite}
          confirm={t.deleteConfirm(site.domain)}
          // Back to every site first: this page has nothing left to show.
          run={() => api.deleteSite(site.id).then(() => void (window.location.hash = '#/sites')).then(onChanged)}
        />
      </section>
    </>
  );
}

/** A button that asks first, runs its action once, and says if it failed. */
function Act(props: { label: string; confirm?: string; run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const onClick = () => {
    if (props.confirm && !window.confirm(props.confirm)) return;
    setBusy(true);
    setFailed(false);
    props
      .run()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <>
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      <button type="button" disabled={busy} onClick={onClick}>{props.label}</button>
    </>
  );
}

function PublicLink({ site, onChanged }: { site: SiteInfo; onChanged: () => Promise<unknown> }) {
  return (
    <section className="card">
      <h2>{t.shareTitle}</h2>
      <p className="muted">{t.shareIntro}</p>
      {site.share ? (
        <>
          <Snippet code={`${location.origin}/#/share/${site.share}`} />
          <div className="actions">
            <Act label={t.shareRenew} confirm={t.shareRenewConfirm} run={() => api.share(site.id).then(onChanged)} />
            <Act label={t.shareCut} confirm={t.shareCutConfirm} run={() => api.unshare(site.id).then(onChanged)} />
          </div>
        </>
      ) : (
        <Act label={t.shareCreate} run={() => api.share(site.id).then(onChanged)} />
      )}
    </section>
  );
}

function Details({ site, onChanged }: { site: SiteInfo; onChanged: () => Promise<unknown> }) {
  const [timezone, setTimezone] = useState(site.timezone);
  const [error, setError] = useState(false);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(false);
    api
      .updateSite(site.id, timezone)
      .then(onChanged)
      .catch(() => setError(true));
  };
  return (
    <section className="card">
      <h2>{t.siteDetails}</h2>
      <dl className="facts">
        <div><dt>{t.domain}</dt><dd>{site.domain}</dd></div>
      </dl>
      <form className="invite" onSubmit={onSubmit}>
        <Field label={t.timezone} hint={t.timezoneChangeHint}>
          <TimezoneSelect value={timezone} onChange={setTimezone} />
        </Field>
        {error && <p role="alert" className="form-error">{t.error}</p>}
        <button type="submit" disabled={timezone === site.timezone}>{t.save}</button>
      </form>
    </section>
  );
}
