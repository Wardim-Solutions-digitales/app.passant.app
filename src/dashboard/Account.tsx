import { type FormEvent, useState } from 'react';

import { ApiError, api } from './api';
import { t } from './i18n';
import { Field } from './parts';

/** The signed-in person's own account: for now, their password. */
export function Account({ email }: { email: string }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setDone(false);
    api
      .changePassword(email, current, password)
      .then(() => {
        setCurrent('');
        setPassword('');
        setDone(true);
      })
      .catch((e: unknown) =>
        setError(
          !(e instanceof ApiError) ? t.error : e.status === 429 ? t.tooManyAttempts : e.code === 'invalid' ? t.invalid_current : e.code === 'password' ? t.invalid_password : t.error,
        ),
      )
      .finally(() => setBusy(false));
  };

  return (
    <main className="people">
      <div className="top">
        <h1>{t.account}</h1>
      </div>
      <section className="card">
        <h2>{t.changePasswordTitle}</h2>
        <p className="muted">{t.changePasswordIntro}</p>
        <form className="invite" onSubmit={onSubmit}>
          {/* Lets a password manager tie the new password to the right account. */}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <Field label={t.currentPassword}>
            <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label={t.newPassword} hint={t.passwordHint}>
            <input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <p role="alert" className="form-error">{error}</p>
          {done && <p role="status">{t.passwordChanged}</p>}
          <button type="submit" className="primary" disabled={busy}>{t.savePassword}</button>
        </form>
      </section>
    </main>
  );
}
