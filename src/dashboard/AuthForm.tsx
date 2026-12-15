import { type FormEvent, type ReactNode, useState } from 'react';

import { ApiError } from './api';
import { Globe } from './Globe';
import { t } from './i18n';
import { Logo } from './Logo';

export const SOURCE = 'https://github.com/Wardim-Solutions-digitales/app.passant.app';

/** Shared shell for the forms of someone who is not signed in: runs the action, shows its error. */
export function AuthForm(props: {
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
