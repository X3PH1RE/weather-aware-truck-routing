import { fromLocalInputValue } from "./datetime";

export const MAX_LOAD_LBS = 80_000;
export const MAX_DEPARTURE_DAYS = 14;
const PAST_GRACE_MS = 5 * 60_000; // same tolerance as the API

export const LOAD_ERROR = `Enter a load between 1 and ${MAX_LOAD_LBS.toLocaleString("en-US")} lb.`;

export function validateLoad(raw: string): { value?: number; error?: string } {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+$/.test(cleaned)) return { error: LOAD_ERROR };
  const value = Number(cleaned);
  if (value < 1 || value > MAX_LOAD_LBS) return { error: LOAD_ERROR };
  return { value };
}

export function validateDeparture(raw: string, now: Date): { iso?: string; error?: string } {
  const date = fromLocalInputValue(raw);
  if (!date) return { error: "Choose a departure date and time." };
  if (date.getTime() < now.getTime() - PAST_GRACE_MS) return { error: "Departure can't be in the past." };
  if (date.getTime() > now.getTime() + MAX_DEPARTURE_DAYS * 86_400_000) {
    return { error: `Departure must be within ${MAX_DEPARTURE_DAYS} days, the range of the weather forecast.` };
  }
  return { iso: date.toISOString() };
}
