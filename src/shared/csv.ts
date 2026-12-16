import { DIMENSIONS, type Metrics, type Stats } from './types';

/**
 * A site's figures for one period as CSV, built in the browser from the answer
 * already on screen: the totals, one line per point of the chart, the goals,
 * then every row of every table. For events and goals, `pageviews` is the
 * number of times.
 */
export function toCsv(stats: Stats): string {
  const line = (section: string, value: string, m: Partial<Metrics>) =>
    [section, value, m.visitors, m.sessions, m.pageviews, m.bounces, m.duration].map(cell).join(',');
  return [
    'section,value,visitors,visits,pageviews,bounces,duration_seconds',
    line('total', `${stats.from}/${stats.to}`, stats.totals),
    ...stats.series.map((point) => line(stats.step, point.t, point)),
    ...stats.goals.map((goal) => line('goal', goal.name, { visitors: goal.visitors, pageviews: goal.count })),
    ...DIMENSIONS.flatMap((dim) => stats.breakdowns[dim].map((row) => line(dim, row.val, row))),
  ]
    .map((text) => `${text}\r\n`)
    .join('');
}

function cell(value: string | number | undefined): string {
  if (value === undefined) return '';
  let text = String(value);
  // Referrers, UTM tags and event names come from visitors: a spreadsheet must
  // not take one for a formula. Many of them also split at semicolons.
  text = text.replace(/(^|[;\t\r\n])(?=[=+\-@\t\r])/g, "$1'");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
