import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import type { Role } from '../shared/types';
import { t } from './i18n';
import { Icon } from './icons';

/**
 * Who is signed in and what goes with it, behind one button: the bar keeps its
 * room for the sites. `children` are the links only some roles get.
 */
export function AccountMenu(props: { email: string; role: Role; onSignOut: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    // Safari does not focus a button that is clicked, so a blur alone would miss a click elsewhere.
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    // Tabbing past the last entry closes it; a null target is a click, handled above.
    <div ref={root} className="menu" onBlur={(event) => event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <button ref={trigger} type="button" className="avatar" aria-expanded={open} aria-controls={id} title={props.email} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{props.email.charAt(0).toUpperCase()}</span>
        <span className="sr-only">{t.account}</span>
      </button>
      {open && (
        <div id={id} className="menu-panel" onClick={() => setOpen(false)}>
          <p className="menu-who">
            <strong title={props.email}>{props.email}</strong>
            <small>{t[`role_${props.role}`]}</small>
          </p>
          {props.children}
          <button type="button" onClick={props.onSignOut}>
            <Icon name="out" />
            {t.signOut}
          </button>
        </div>
      )}
    </div>
  );
}
