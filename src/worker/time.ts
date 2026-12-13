/** Calendar helpers. Days are `YYYY-MM-DD` strings, which sort correctly. */

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day and hour (0-23) of an instant in an IANA time zone. */
export function localParts(timezone: string, unixSeconds: number): { day: string; hour: number } {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, formatter);
  }
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(new Date(unixSeconds * 1000))) parts[part.type] = part.value;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function utcDay(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The first day of the month of `day`, or of a month `months` away from it. */
export function monthStart(day: string, months = 0): string {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 10);
}

/** The same day a year earlier; 29 February gives the 28th. */
export function yearBefore(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const twin = new Date(Date.UTC(year - 1, month - 1, date));
  return (twin.getUTCMonth() === month - 1 ? twin : new Date(Date.UTC(year - 1, month, 0))).toISOString().slice(0, 10);
}

export function isTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}
