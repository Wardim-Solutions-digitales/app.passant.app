import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import type { SiteInfo } from '../shared/types';
import { t } from './i18n';
import { SiteMark } from './parts';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Goes to a site by typing a few letters of its name: with thirty sites a
 * plain list is a long scroll. Opens on a click or on Ctrl/⌘ K; `null` is the
 * page that shows every site.
 */
export function SiteSwitcher(props: { sites: SiteInfo[]; current?: SiteInfo; onPick: (site: SiteInfo | null) => void }) {
  const { sites, current } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();

  const wanted = query.trim().toLowerCase();
  const matches = sites.filter((site) => site.domain.includes(wanted) || site.name?.toLowerCase().includes(wanted));
  // "All sites" leads the list until something is typed.
  const options: Array<SiteInfo | null> = wanted ? matches : [null, ...matches];

  const show = () => {
    setQuery('');
    // Start on the site being read, so the arrows move from there.
    setActive(Math.max(0, current ? sites.indexOf(current) + 1 : 0));
    setOpen(true);
  };
  const pick = (option: SiteInfo | null) => {
    setOpen(false);
    trigger.current?.focus();
    props.onPick(option);
  };

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step && options.length) {
      event.preventDefault();
      setActive((active + step + options.length) % options.length);
    } else if (event.key === 'Enter' && options[active] !== undefined) {
      event.preventDefault();
      pick(options[active]!);
    } else if (event.key === 'Escape') {
      setOpen(false);
      trigger.current?.focus();
    }
  };

  return (
    <div className="switch" onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <button ref={trigger} type="button" className="switcher" aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}>
        <span className="switcher-name">{current ? <><SiteMark site={current} />{current.domain}</> : t.goToSite}</span>
        <kbd aria-hidden="true">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && (
        <div className="switch-panel">
          <input
            type="text"
            role="combobox"
            aria-label={t.findSite}
            aria-expanded="true"
            aria-controls={id}
            aria-autocomplete="list"
            aria-activedescendant={options.length ? `${id}-${active}` : undefined}
            placeholder={t.findSite}
            autoFocus
            autoCapitalize="none"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          {/* Keeps the focus in the field while an option is clicked. */}
          <ul ref={list} id={id} role="listbox" aria-label={t.site} onMouseDown={(event) => event.preventDefault()}>
            {options.map((option, index) => (
              <li
                key={option ? option.id : 'all'}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                className={option === null ? 'all' : undefined}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(option)}
              >
                <span className="switcher-name">{option ? <><SiteMark site={option} />{option.domain}</> : t.allSites}{option?.name && <span className="muted"> · {option.name}</span>}</span>
                {(option ? option.id === current?.id : !current) && <span className="here" aria-hidden="true">✓</span>}
              </li>
            ))}
          </ul>
          {options.length === 0 && <p className="muted">{t.noSiteFound}</p>}
        </div>
      )}
    </div>
  );
}
