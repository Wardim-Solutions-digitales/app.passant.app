import { type KeyboardEvent, useState } from 'react';

import type { Stats, Step } from '../shared/types';
import { fmt, t } from './i18n';

/** Round an axis maximum up to 1, 2 or 5 times a power of ten (4 at least). */
function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * power).find((candidate) => candidate >= value)!;
}

/** Visitors per hour, per day or per month. One series, so no legend. */
export function Chart({ series, step }: { series: Stats['series']; step: Step }) {
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const max = niceMax(Math.max(...series.map((p) => p.visitors)));
  const label = (tick: string, long = false) => (step === 'hour' ? fmt.hour(tick) : step === 'day' ? fmt.day(tick, long) : fmt.month(tick, long));
  const per = { hour: t.perHour, day: t.perDay, month: t.perMonth }[step];
  // Label every bar when there are few, otherwise leave room between labels.
  const every = series.length <= 7 ? 1 : step === 'month' ? 2 : step === 'hour' ? 3 : series.length <= 31 ? 5 : 15;
  const point = active === null ? null : series[active];

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(series.length - 1, Math.max(0, focusIndex + step));
    setFocusIndex(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  };

  return (
    <figure className="chart">
      <figcaption>
        <h2>{t.chartTitle} <span className="muted">{per}</span></h2>
        <p className="chart-readout" aria-live="polite">
          {point && (
            <>
              <strong>{label(point.t, true)}</strong> · {fmt.int(point.visitors)} {t.visitors.toLowerCase()} ·{' '}
              {fmt.int(point.pageviews)} {t.pageviews.toLowerCase()}
            </>
          )}
        </p>
      </figcaption>

      <div className="plot">
        <div className="grid" aria-hidden="true">
          {[max, max / 2, 0].map((value) => (
            <span key={value}>{fmt.int(value)}</span>
          ))}
        </div>
        <div
          className="bars"
          style={{ gridTemplateColumns: `repeat(${series.length}, 1fr)` }}
          role="group"
          aria-label={`${t.chartTitle} ${per}. ${t.chartHelp}`}
          onKeyDown={onKeyDown}
          onMouseLeave={() => setActive(null)}
        >
          {series.map((p, index) => (
            <button
              key={p.t}
              type="button"
              className="bar-slot"
              tabIndex={index === focusIndex ? 0 : -1}
              aria-label={`${label(p.t, true)}: ${fmt.int(p.visitors)} ${t.visitors}, ${fmt.int(p.pageviews)} ${t.pageviews}`}
              onMouseEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
            >
              <span className="bar" style={{ height: `${(p.visitors / max) * 100}%` }} />
            </button>
          ))}
        </div>
        <div className={every === 1 ? 'ticks each' : 'ticks'} style={{ gridTemplateColumns: `repeat(${series.length}, 1fr)` }} aria-hidden="true">
          {series.map((p, index) => (
            <span key={p.t}>{index % every === 0 ? label(p.t) : ''}</span>
          ))}
        </div>
      </div>
    </figure>
  );
}
