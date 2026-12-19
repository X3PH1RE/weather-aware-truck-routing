const pad = (n: number) => String(n).padStart(2, "0");

/** Format a Date as the value a `datetime-local` input expects, in the browser's timezone. */
export function toLocalInputValue(date: Date): string {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** Parse a `datetime-local` value as local time. Returns null if it is not a valid date and time. */
export function fromLocalInputValue(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  const date = new Date(year!, month! - 1, day!, hour!, minute!);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The next quarter hour that is at least 30 minutes away. */
export function defaultDeparture(now: Date = new Date()): string {
  const quarter = 15 * 60_000;
  const earliest = now.getTime() + 30 * 60_000;
  return toLocalInputValue(new Date(Math.ceil(earliest / quarter) * quarter));
}
