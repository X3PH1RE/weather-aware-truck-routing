const LOCALE = "en-US";

export function formatEta(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone,
  }).format(new Date(iso));
}

export function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

export function formatMiles(miles: number): string {
  return `${Math.round(miles).toLocaleString(LOCALE)} mi`;
}

/** Clock time for heatmap hour `hour`, with its offset from the departure hour. */
export function formatHourLabel(startIso: string, hour: number, timeZone?: string): string {
  const moment = new Date(new Date(startIso).getTime() + hour * 3_600_000);
  const clock = new Intl.DateTimeFormat(LOCALE, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(moment);
  return `${clock} (${hour === 0 ? "departure" : `+${hour} h`})`;
}
