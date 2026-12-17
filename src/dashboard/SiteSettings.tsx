import { type FormEvent, useEffect, useRef, useState } from 'react';

import { CLICKS, GOAL_KINDS, type Goal, MAX_SITE_NAME, type GoalInput, type GoalKind, type InstallCheck, type SiteInfo } from '../shared/types';
import { ApiError, api } from './api';
import { fmt, t } from './i18n';
import { Field, Snippet, TimezoneSelect } from './parts';

/**
 * The settings section of a site. Everyone who reads the site sees how to install the script, so a
 * developer invited to read can put it in place; only owners see the goals, the time zone, the
 * public link and deletion.
 */
export function SiteSettings({ site, owner, onChanged, onGoals }: { site: SiteInfo; owner: boolean; onChanged: () => Promise<unknown>; onGoals: () => void }) {
  return (
    <>
      <section className="card">
        <h2>{t.installTitle}</h2>
        <p className="muted">{t.installIntro} <strong>{site.domain}</strong>{t.colon}</p>
        <Snippet code={`<script defer src="${location.origin}/p.js"></script>`} />
        <CheckInstall site={site} />
      </section>
      <section className="card">
        <h2>{t.eventsTitle}</h2>
        <p className="muted">{t.eventsHint}</p>
        <Snippet code={`passant('${t.eventsExample}')`} />
      </section>
      {owner && <Goals site={site} onGoals={onGoals} />}
      <section className="card">
        <h2>{t.ignoreTitle}</h2>
        <p className="muted">{t.ignoreIntro}</p>
        <Snippet code="localStorage.passant_ignore = 1" />
      </section>
      {owner && (
        <>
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
      )}
    </>
  );
}

/** A button that asks first, runs its action once, and says if it failed. */
/** Opens the site's home page from Passant, and says whether the script is there. */
export function CheckInstall({ site }: { site: SiteInfo }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [answer, setAnswer] = useState<InstallCheck | null>(null);
  const run = () => {
    setBusy(true);
    setFailed(false);
    api
      .checkInstall(site.id)
      .then(setAnswer, () => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <p><button type="button" disabled={busy} onClick={run}>{busy ? t.installChecking : t.installCheck}</button></p>
      {failed && <p role="alert" className="form-error">{t.error}</p>}
      {answer && <p role="status" className={answer.result === 'here' ? 'notice' : 'notice alert'}>{t.installResult[answer.result](site.domain, answer.status)}</p>}
    </>
  );
}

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

const EMPTY: GoalInput = { name: '', kind: 'event', target: '' };

/** What this site should bring in: the goals, and one form to add or change one. */
/** Set by a link that sends to the goals: the settings then open on them, not on the script. */
let goalsWanted = false;
export const toGoals = () => void (goalsWanted = true);

function Goals({ site, onGoals }: { site: SiteInfo; onGoals: () => void }) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (goalsWanted) card.current?.scrollIntoView({ block: 'start' });
    goalsWanted = false;
  }, []);
  const [data, setData] = useState<{ goals: Goal[]; events: string[] } | null>(null);
  const [draft, setDraft] = useState<GoalInput & { id?: number }>(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.goals(site.id).then(setData);
  useEffect(() => void load().catch(() => setError(t.error)), []);
  // The list on screen is always the stored one, and the figures are read again.
  const change = (action: Promise<unknown>) => {
    setBusy(true);
    setError('');
    action
      .then(() => (setDraft(EMPTY), onGoals(), load()))
      .catch((e: unknown) => setError((e instanceof ApiError && (t as unknown as Record<string, string>)[`invalid_${e.code}`]) || t.error))
      .finally(() => setBusy(false));
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const { id, ...goal } = draft;
    change(id === undefined ? api.createGoal(site.id, goal) : api.updateGoal(site.id, { id, ...goal }));
  };
  const isEvent = draft.kind === 'event';
  // An event picked gives its name to the goal, unless one was typed.
  const suggest = (target: string) =>
    setDraft({ ...draft, target, name: draft.name === '' || draft.name === fmt.event(draft.target) ? fmt.event(target) : draft.name });
  const unused = [...new Set([...CLICKS, ...(data?.events ?? [])])].filter((name) => !data?.goals.some((goal) => goal.kind === 'event' && goal.target === name));

  return (
    <section className="card" ref={card}>
      <h2>{t.goal}</h2>
      <p className="muted">{t.goalsIntro}</p>
      {data && data.goals.length > 0 && (
        <ul className="people-list">
          {data.goals.map((goal) => (
            <li key={goal.id}>
              <div>
                <strong>{goal.name}</strong>
                <p className="muted">{goal.kind === 'event' ? t.goalEvent : t.goalPage} · {goal.kind === 'page' ? fmt.path(goal.target) : fmt.event(goal.target)}</p>
              </div>
              <div className="people-actions">
                <button type="button" disabled={busy} onClick={() => (setDraft(goal), setError(''))}>
                  {t.goalEdit}<span className="sr-only"> : {goal.name}</span>
                </button>
                <button type="button" disabled={busy} onClick={() => window.confirm(t.goalRemoveConfirm(goal.name)) && change(api.deleteGoal(site.id, goal.id))}>
                  {t.remove}<span className="sr-only"> : {goal.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="invite" onSubmit={onSubmit}>
        <Field label={t.goalName} hint={t.goalNameHint}>
          <input type="text" autoComplete="off" required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label={t.goalKind}>
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as GoalKind, target: '' })}>
            {GOAL_KINDS.map((kind) => (
              <option key={kind} value={kind}>{t[`goalKind_${kind}`]}</option>
            ))}
          </select>
        </Field>
        <Field label={isEvent ? t.goalEvent : t.goalPage} hint={isEvent ? t.goalEventHint : t.goalPageHint}>
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={draft.target}
            onChange={(e) => setDraft({ ...draft, target: e.target.value })}
          />
        </Field>
        {/* The clicks counted without code and the events already received; one not sent yet can be typed. */}
        {isEvent && unused.length > 0 && (
          <div className="filters" role="group" aria-label={t.goalReceived}>
            <span className="muted" aria-hidden="true">{t.goalReceived}</span>
            {unused.map((name) => (
              <button key={name} type="button" className="chip" aria-pressed={draft.target === name} onClick={() => suggest(name)}>{fmt.event(name)}</button>
            ))}
          </div>
        )}
        <p role="alert" className="form-error">{error}</p>
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>{draft.id === undefined ? t.goalAdd : t.save}</button>
          {draft.id !== undefined && <button type="button" onClick={() => setDraft(EMPTY)}>{t.cancel}</button>}
        </div>
      </form>
    </section>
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
  const [name, setName] = useState(site.name ?? '');
  const [error, setError] = useState(false);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(false);
    api
      .updateSite(site.id, { timezone, name })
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
        <Field label={t.siteName} hint={t.siteNameHint}>
          <input type="text" maxLength={MAX_SITE_NAME} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t.timezone} hint={t.timezoneChangeHint}>
          <TimezoneSelect value={timezone} onChange={setTimezone} />
        </Field>
        {error && <p role="alert" className="form-error">{t.error}</p>}
        <button type="submit" disabled={timezone === site.timezone && name.trim() === (site.name ?? '')}>{t.save}</button>
      </form>
    </section>
  );
}
