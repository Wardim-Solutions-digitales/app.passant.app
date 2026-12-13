import { type FormEvent, useEffect, useState } from 'react';

import type { Me } from '../shared/types';
import { ApiError, api } from './api';
import { Dashboard } from './Dashboard';
import { Globe } from './Globe';
import { t } from './i18n';
import { Logo } from './Logo';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = () =>
    api
      .me()
      .then(setMe)
      .catch(() => setFailed(true));
  useEffect(() => void refresh(), []);

  if (failed) return <p className="center" role="alert">{t.error}</p>;
  if (!me) return <p className="center">{t.loading}</p>;
  if (me.needsSetup) return <Setup onDone={refresh} />;
  if (!me.user) return <Login onDone={refresh} />;
  return <Dashboard me={me} onSignOut={() => api.logout().then(refresh)} />;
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
  children: React.ReactNode;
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

function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.children}
      {props.hint && <small className="muted">{props.hint}</small>}
    </label>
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
    </AuthForm>
  );
}

const timezones = Intl.supportedValuesOf('timeZone');

function Setup({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [domain, setDomain] = useState('');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);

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
        <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
          {(timezones.includes(timezone) ? timezones : [timezone, ...timezones]).map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </select>
      </Field>
    </AuthForm>
  );
}
