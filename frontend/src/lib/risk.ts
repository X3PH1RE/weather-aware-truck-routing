import type { LevelKey } from "../api/types";

export interface LevelInfo {
  key: LevelKey | "unknown";
  name: string;
  colour: string;
}

/** Index equals the API's level number. No Travel is deep purple so it stays distinct from red. */
export const LEVELS: readonly LevelInfo[] = [
  { key: "low", name: "Low", colour: "#2E8B72" },
  { key: "moderate", name: "Moderate", colour: "#E3B32F" },
  { key: "high", name: "High", colour: "#E8782F" },
  { key: "severe", name: "Severe", colour: "#C23A2E" },
  { key: "no_travel", name: "No Travel", colour: "#2A1238" },
];

export const UNKNOWN_LEVEL: LevelInfo = { key: "unknown", name: "Unknown", colour: "#9AA5B1" };

export const LEVEL_KEYS: readonly LevelKey[] = ["low", "moderate", "high", "severe", "no_travel"];

export function levelInfo(level: number | null): LevelInfo {
  if (level === null) return UNKNOWN_LEVEL;
  return LEVELS[level] ?? UNKNOWN_LEVEL;
}
