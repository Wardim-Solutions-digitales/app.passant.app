import type { Mark } from './marks';

// Drawn for this dashboard, on a 24 px grid: no icon set to install or to credit.
const PATHS = {
  system: 'M3.5 5h17v11h-17zM8.5 20h7M12 16v4',
  light:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  dark: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a8 8 0 0 0 10.5 10.5Z',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16.5 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.6a6.5 6.5 0 0 1 3 5.4',
  plus: 'M12 5v14M5 12h14',
  card: 'M3 5.5h18v13H3zM3 10h18',
  out: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9',
  lock: 'M5.5 11h13v9.5h-13zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  desktop: 'M3.5 5h17v11h-17zM8.5 20h7M12 16v4',
  mobile: 'M7.5 2.5h9v19h-9zM11 18.5h2',
  tablet: 'M4.5 3.5h15v17h-15zM11 17.5h2',
  direct: 'M5 19 19 5M9 5h10v10',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
};

/** Decoration only: the control it sits in carries the name. */
export function Icon({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The logo, flag or initial before the name of a row. Decoration only: the name follows it. */
export function RowMark({ mark }: { mark: Mark | undefined }) {
  if (!mark) return null;
  if (mark.kind === 'flag') return <img className="mark flag" src={mark.url} alt="" width={20} height={15} />;
  if (mark.kind === 'icon') return <span className="mark"><Icon name={mark.name} /></span>;
  if ('path' in mark && mark.path)
    return (
      <svg className="mark" viewBox="0 0 24 24" width={16} height={16} aria-hidden="true">
        <path fill={mark.color} d={mark.path} />
      </svg>
    );
  return <span className="mark letter" style={{ background: mark.color }} aria-hidden="true">{mark.letter}</span>;
}
