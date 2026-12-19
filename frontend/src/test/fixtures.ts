import type { AnalyzeResponse, Checkpoint, LevelNumber, Route } from "../api/types";

const MILES: Record<string, number> = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0 };
const KEYS = ["low", "moderate", "high", "severe", "no_travel"] as const;

export function makeCheckpoint(index: number, mile: number, level: LevelNumber | null): Checkpoint {
  return {
    index,
    lat: 40 + mile / 70,
    lng: -90 + index * 0.1,
    mile,
    eta: new Date(Date.UTC(2026, 11, 21, 13 + index)).toISOString(),
    level,
    level_label: level === null ? "Unknown" : ["Low", "Moderate", "High", "Severe", "No Travel"][level]!,
    wind_mph: level === null ? null : 12,
    gust_mph: level === null ? null : 20,
    rain_in_hr: level === null ? null : 0,
    snow_in_hr: level === null ? null : 0,
    reasons: level !== null && level >= 2 ? ["Wind 40 mph: High"] : [],
  };
}

export function makeRoute(id: string, levels: (LevelNumber | null)[], durationS = 36_000, lngOffset = 0): Route {
  const checkpoints = levels.map((level, index) => makeCheckpoint(index, index * 25, level));
  const miles = { ...MILES };
  levels.forEach((level) => {
    if (level !== null) miles[KEYS[level]!] = (miles[KEYS[level]!] ?? 0) + 25;
  });
  return {
    id,
    distance_mi: (levels.length - 1) * 25,
    duration_s: durationS,
    geometry: levels.map((_, i) => [-90 + i * 0.1 + lngOffset, 40 + i * 0.35] as [number, number]),
    checkpoints,
    segments: levels.map((level, i) => ({
      level,
      coordinates: [
        [-90 + i * 0.1 + lngOffset, 40 + i * 0.35],
        [-90 + (i + 1) * 0.1 + lngOffset, 40 + (i + 1) * 0.35],
      ] as [number, number][],
    })),
    summary: {
      miles_by_level: miles as Route["summary"]["miles_by_level"],
      unknown_miles: levels.filter((l) => l === null).length * 25,
      avg_risk: 0.4,
    },
  };
}

export function makeResponse(): AnalyzeResponse {
  return {
    routes: [
      makeRoute("route-1", [0, 0, 3, 3, 0], 36_000, 0),
      makeRoute("route-2", [0, 0, 0, 0, 0], 39_000, 1),
      makeRoute("route-3", [0, 1, 2, null, 0], 43_000, 2),
    ],
    recommended_route_id: "route-2",
    recommendation_reason: "Fewer Severe miles (0.0 vs 50.0)",
    heatmap: {
      start: "2026-12-21T13:00:00Z",
      hours: 49,
      points: [
        { lat: 40, lng: -90, risk: Array.from({ length: 49 }, (_, h) => (h < 24 ? 0 : 3)) },
        { lat: 40.5, lng: -89.5, risk: Array.from({ length: 49 }, () => 1) },
      ],
    },
    warnings: [],
    departure: "2026-12-21T13:00:00Z",
    load_lbs: 42_000,
    interval_miles: 25,
  };
}
