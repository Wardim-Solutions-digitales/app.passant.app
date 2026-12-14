import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';

import type { Me } from '../shared/types';
import { ApiError, api } from './api';
import { Dashboard, onHashChange } from './Dashboard';
import { Globe } from './Globe';
import { t } from './i18n';
import { Logo } from './Logo';
import { Field, TimezoneSelect, localTimezone } from './parts';
import { PublicSite } from './Public';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  // An invitation or reset link: #/invite/<token>, #/reset/<token>. The part after # is never sent to a server.
  const [link, setLink] = useState(() => {
    const [, kind, token] = /^#\/(invite|reset)\/([0-9a-f]{64}|\d+\.\d+\.[0-9a-f]{64})$/.exec(window.location.hash) ?? [];
    return token ? { kind: kind as LinkKind, token } : undefined;
  });

  const refresh = () =>
    api
      .me()
      .then(setMe)
      .catch(() => setFailed(true));
  useEffect(() => void refresh(), []);
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);

  // A public link (#/share/<token>[/<section>]) needs no account, and no answer from /api/me.
  const [, shared, section] = /^#\/share\/([0-9a-f]{64})(?:\/(\w+))?$/.exec(hash) ?? [];
  if (shared) return <PublicSite token={shared} tab={section} />;
  if (failed) return <p className="center" role="alert">{t.error}</p>;
  if (!me) return <p className="center">{t.loading}</p>;
  if (me.needsSetup) return <Setup onDone={refresh} />;
  if (link) {
    // The link has done its job, or cannot: back to the plain address either way.
    const leave = () => {
      window.location.hash = '';
      setLink(undefined);
      return refresh();
    };
    return <LinkPage {...link} onDone={leave} />;
  }
  if (!me.user) return <Login onDone={refresh} />;
  return <Dashboard me={me} onSignOut={() => api.logout().then(refresh)} onSitesChanged={refresh} />;
}

const SOURCE = 'https://github.com/Wardim-Solutions-digitales/app.passant.app';

/** Shared shell for the two forms: runs the action, shows its error. */
function AuthForm(props: {
  title: string;
  intro?: string;
  submit: string;
  action: () => Promise<unknown>;
  message: (error: ApiError) => string;
  onDone: () => void;
  children: ReactNode;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    props
      .action()
      .then(props.onDone)
      .catch((e: unknown) => setError(e instanceof ApiError ? props.message(e) : t.error))
      .finally(() => setBusy(false));
  };

  return (
    <div className="auth">
      <main className="auth-main">
        <p className="wordmark"><Logo size={28} /> Passant</p>
        <form onSubmit={onSubmit}>
          <h1>{props.title}</h1>
          {props.intro && <p className="muted">{props.intro}</p>}
          {props.children}
          <p role="alert" className="form-error">{error}</p>
          <button type="submit" className="primary" disabled={busy}>{props.submit}</button>
        </form>
        <p className="auth-foot muted">
          {t.openSource} · <a href={SOURCE}>{t.sourceCode}</a>
        </p>
      </main>
      {/* What the product is, for whoever lands here from a shared link. */}
      <aside className="auth-side night">
        <Globe />
        <div>
          <p className="auth-claim">{t.claim}</p>
          <ul className="auth-facts">
            {t.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <AuthForm
      title={t.signIn}
      intro={t.signInIntro}
      submit={t.signIn}
      action={() => api.login(email, password)}
      message={(e) => (e.status === 429 ? t.tooManyAttempts : t.invalidLogin)}
      onDone={onDone}
    >
      <Field label={t.email}>
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label={t.password}>
        <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <p className="muted forgot">
        {t.forgotPassword} <a href={`${SOURCE}#forgotten-password`}>{t.forgotOwner}</a>
      </p>
    </AuthForm>
  );
}

type LinkKind = 'invite' | 'reset';

/** The page behind an invitation or reset link: the address is given, the person chooses a password. */
function LinkPage({ kind, token, onDone }: { kind: LinkKind; token: string; onDone: () => void }) {
  const [email, setEmail] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [password, setPassword] = useState('');
  const page =
    kind === 'invite'
      ? { open: api.openInvite, accept: api.acceptInvite, title: t.inviteTitle, intro: t.inviteIntro, submit: t.createAccess, goneTitle: t.inviteGoneTitle, gone: t.inviteGone }
      : { open: api.openReset, accept: api.acceptReset, title: t.resetTitle, intro: t.resetIntro, submit: t.savePassword, goneTitle: t.resetGoneTitle, gone: t.resetGone };
  useEffect(() => {
    page
      .open(token)
      .then((answer) => setEmail(answer.email))
      .catch(() => setGone(true));
  }, [token]);

  if (gone) {
    return (
      <AuthForm title={page.goneTitle} intro={page.gone} submit={t.signIn} action={async () => undefined} message={() => t.error} onDone={onDone}>
        {null}
      </AuthForm>
    );
  }
  if (email === null) return <p className="center">{t.loading}</p>;
  return (
    <AuthForm
      title={page.title}
      intro={page.intro}
      submit={page.submit}
      action={() => page.accept(token, email, password)}
      message={(e) => (e.code === kind ? page.gone : e.code === 'password' ? t.invalid_password : t.error)}
      onDone={onDone}
    >
      <Field label={t.email}>
        <input type="email" autoComplete="username" readOnly value={email} />
      </Field>
      <Field label={t.password} hint={t.passwordHint}>
        <input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
    </AuthForm>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [domain, setDomain] = useState('');
  const [timezone, setTimezone] = useState(localTimezone);

  // People paste full URLs; keep only the host.
  const host = domain.trim().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');

  return (
    <AuthForm
      title={t.setupTitle}
      intro={t.setupIntro}
      submit={t.createAccount}
      action={() => api.setup({ email, password, domain: host, timezone })}
      message={(e) => (t as unknown as Record<string, string>)[`invalid_${e.code}`] ?? t.error}
      onDone={onDone}
    >
      <Field label={t.email}>
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label={t.password} hint={t.passwordHint}>
        <input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label={t.domain} hint={t.domainHint}>
        <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} required value={domain} onChange={(e) => setDomain(e.target.value)} />
      </Field>
      <Field label={t.timezone} hint={t.timezoneHint}>
        <TimezoneSelect value={timezone} onChange={setTimezone} />
      </Field>
    </AuthForm>
  );
}
