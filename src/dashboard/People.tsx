import { type FormEvent, useEffect, useState } from 'react';

import type { ApiKey, People as PeopleData, Person, Role, SiteInfo } from '../shared/types';
import { ApiError, api } from './api';
import { fmt, t } from './i18n';
import { Field, Snippet } from './parts';

/** Who reads what: the people, the invitations still open, and the form to invite. Owners only. */
export function People({ sites, me }: { sites: SiteInfo[]; me: string }) {
  const [data, setData] = useState<PeopleData | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () =>
    api
      .people()
      .then((answer) => (setData(answer), setFailed(false)))
      .catch(() => setFailed(true));
  useEffect(() => void load(), []);
  // Every change is followed by a fresh read: the list on screen is the stored one.
  const change = (action: Promise<unknown>) => action.then(load, () => setFailed(true));
  const names = (ids: number[]) => ids.flatMap((id) => sites.find((site) => site.id === id)?.domain ?? []).join(', ');

  return (
    <main className="people">
      <div className="top">
        <h1>{t.access}</h1>
      </div>
      <p className="muted">{t.accessIntro}</p>
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {!data && !failed && <p className="center wait">{t.loading}</p>}

      {data && (
        <>
          <section className="card">
            <h2>{t.people}</h2>
            <ul className="people-list">
              {data.people.map((person) => (
                <li key={person.id}>
                  <div>
                    <strong>{person.email}</strong>
                    {person.email === me && <span className="muted"> ({t.you})</span>}
                    <p className="muted">
                      {t[`role_${person.role}`]} · {person.role === 'owner' ? t.allSites : names(person.sites)}
                    </p>
                  </div>
                  {person.email !== me && (
                    <div className="people-actions">
                      {person.role === 'viewer' && <EditSites person={person} sites={sites} onSave={(ids) => change(api.updatePerson(person.id, ids))} />}
                      <ResetLink person={person} />
                      <button type="button" onClick={() => window.confirm(t.removeConfirm(person.email)) && change(api.removePerson(person.id))}>
                        {t.remove}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {data.invites.length > 0 && (
            <section className="card">
              <h2>{t.pendingInvites}</h2>
              <ul className="people-list">
                {data.invites.map((invite) => (
                  <li key={invite.email}>
                    <div>
                      <strong>{invite.email}</strong>
                      <p className="muted">
                        {t[`role_${invite.role}`]} · {invite.role === 'owner' ? t.allSites : names(invite.sites)} · {t.expiresOn(fmt.date(invite.expiresAt))}
                      </p>
                    </div>
                    <button type="button" onClick={() => change(api.cancelInvite(invite.email))}>
                      {t.cancel}<span className="sr-only"> : {invite.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <InviteForm sites={sites} onCreated={load} />
          <ApiKeys />
          <section className="card">
            <h2>{t.assistant}</h2>
            <p className="muted">{t.assistantIntro}</p>
            <Snippet code={`${location.origin}/mcp`} />
            <p className="muted">{t.assistantHow}</p>
            <p className="muted">{t.assistantNote}</p>
          </section>
        </>
      )}
    </main>
  );
}

function SitePicker({ sites, value, onChange }: { sites: SiteInfo[]; value: number[]; onChange: (ids: number[]) => void }) {
  return (
    <fieldset className="site-picker">
      <legend>{t.sitesToRead}</legend>
      {sites.map((site) => (
        <label key={site.id}>
          <input
            type="checkbox"
            checked={value.includes(site.id)}
            onChange={(event) => onChange(event.target.checked ? [...value, site.id] : value.filter((id) => id !== site.id))}
          />
          {site.domain}
        </label>
      ))}
    </fieldset>
  );
}

function EditSites({ person, sites, onSave }: { person: Person; sites: SiteInfo[]; onSave: (ids: number[]) => void }) {
  const [picked, setPicked] = useState(person.sites);
  return (
    <details>
      <summary>{t.editSites}<span className="sr-only"> : {person.email}</span></summary>
      <SitePicker sites={sites} value={picked} onChange={setPicked} />
      <button type="button" disabled={picked.length === 0} onClick={() => onSave(picked)}>{t.save}</button>
    </details>
  );
}

/** A link with which someone who forgot their password chooses a new one. Shown once. */
function ResetLink({ person }: { person: Person }) {
  const [link, setLink] = useState('');
  const [failed, setFailed] = useState(false);
  const create = () =>
    api
      .resetLink(person.id)
      .then(({ token }) => (setLink(`${location.origin}/#/reset/${token}`), setFailed(false)))
      .catch(() => setFailed(true));
  return (
    <details>
      <summary>{t.resetPassword}<span className="sr-only"> : {person.email}</span></summary>
      {link ? (
        <div role="status">
          <p>{t.resetLinkNote}</p>
          <Snippet code={link} />
        </div>
      ) : (
        <>
          <p className="muted">{t.resetExplain}</p>
          {failed && <p role="alert" className="form-error">{t.error}</p>}
          <button type="button" onClick={create}>{t.createResetLink}</button>
        </>
      )}
    </details>
  );
}

function InviteForm({ sites, onCreated }: { sites: SiteInfo[]; onCreated: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  // With a single site there is nothing to choose.
  const [picked, setPicked] = useState<number[]>(sites.length === 1 ? [sites[0]!.id] : []);
  const [link, setLink] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setLink('');
    api
      .invite({ email, role, sites: picked })
      .then(({ token, sent = false }) => {
        setLink(`${location.origin}/#/invite/${token}`);
        setSent(sent);
        setEmail('');
        onCreated();
      })
      .catch((e: unknown) => setError((e instanceof ApiError && (t as unknown as Record<string, string>)[`invalid_${e.code}`]) || t.error))
      .finally(() => setBusy(false));
  };

  return (
    <section className="card">
      <h2>{t.inviteSomeone}</h2>
      <form className="invite" onSubmit={onSubmit}>
        <Field label={t.email}>
          <input type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t.role}>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="viewer">{t.role_viewer}</option>
            <option value="owner">{t.role_owner}</option>
          </select>
        </Field>
        {role === 'viewer' && <SitePicker sites={sites} value={picked} onChange={setPicked} />}
        <p role="alert" className="form-error">{error}</p>
        <button type="submit" className="primary" disabled={busy}>{t.createInvite}</button>
      </form>
      {link && (
        <div className="invite-link" role="status">
          <p>{sent ? t.inviteSentNote : t.inviteLinkNote}</p>
          <Snippet code={link} />
        </div>
      )}
    </section>
  );
}

/** Keys another tool reads every site with. A new key is shown once; the list shows its last characters only. */
function ApiKeys() {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [name, setName] = useState('');
  const [made, setMade] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .keys()
      .then((answer) => setKeys(answer.keys))
      .catch(() => setError(t.error));
  useEffect(() => void load(), []);
  const day = (value: string) => fmt.date(Date.parse(`${value}T00:00:00Z`) / 1000);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMade('');
    api
      .createKey(name)
      .then(({ key }) => (setMade(key), setName(''), load()))
      .catch((e: unknown) => setError((e instanceof ApiError && (t as unknown as Record<string, string>)[`invalid_${e.code}`]) || t.error))
      .finally(() => setBusy(false));
  };

  return (
    <section className="card">
      <h2>{t.apiKeys}</h2>
      <p className="muted">{t.apiKeysIntro}</p>
      {keys && keys.length > 0 && (
        <ul className="people-list">
          {keys.map((key) => (
            <li key={key.id}>
              <div>
                <strong>{key.name}</strong>
                <p className="muted">{t.apiKeyMeta(key.hint, fmt.date(key.createdAt), key.usedDay && day(key.usedDay))}</p>
              </div>
              <button
                type="button"
                onClick={() => window.confirm(t.deleteApiKeyConfirm(key.name)) && api.deleteKey(key.id).then(load, () => setError(t.error))}
              >
                {t.remove}<span className="sr-only"> : {key.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="invite" onSubmit={onSubmit}>
        <Field label={t.apiKeyName} hint={t.apiKeyNameHint}>
          <input type="text" autoComplete="off" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <p role="alert" className="form-error">{error}</p>
        <button type="submit" className="primary" disabled={busy}>{t.createApiKey}</button>
      </form>
      {made && (
        <div className="invite-link" role="status">
          <p>{t.apiKeyNote}</p>
          <Snippet code={made} />
        </div>
      )}
    </section>
  );
}
