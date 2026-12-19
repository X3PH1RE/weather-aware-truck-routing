/** Shapes returned by the Django API. Keep in step with backend/routing/analysis.py. */

export type LevelNumber = 0 | 1 | 2 | 3 | 4;
export type LevelKey = "low" | "moderate" | "high" | "severe" | "no_travel";
export type IntervalMiles = 10 | 25 | 50;

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export interface AnalyzeRequest {
  origin: Place;
  destination: Place;
  /** ISO 8601 with a timezone offset. */
  departure: string;
  load_lbs: number;
  interval_miles: IntervalMiles;
}

export interface Checkpoint {
  index: number;
  lat: number;
  lng: number;
  mile: number;
  /** ISO 8601, UTC. */
  eta: string;
  level: LevelNumber | null;
  level_label: string;
  wind_mph: number | null;
  gust_mph: number | null;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
  reasons: string[];
}

export interface Segment {
  level: LevelNumber | null;
  /** [lng, lat] pairs. */
  coordinates: [number, number][];
}

export interface RouteSummary {
  miles_by_level: Record<LevelKey, number>;
  unknown_miles: number;
  avg_risk: number;
}

export interface Route {
  id: string;
  distance_mi: number;
  duration_s: number;
  /** [lng, lat] pairs. */
  geometry: [number, number][];
  checkpoints: Checkpoint[];
  segments: Segment[];
  summary: RouteSummary;
}

export interface HeatmapPoint {
  lat: number;
  lng: number;
  /** One risk level per hour from `Heatmap.start`; -1 means unknown. */
  risk: number[];
}

export interface Heatmap {
  /** ISO 8601, UTC: the clock time of hour 0. */
  start: string;
  hours: number;
  points: HeatmapPoint[];
}

export interface AnalyzeResponse {
  routes: Route[];
  recommended_route_id: string;
  recommendation_reason: string;
  heatmap: Heatmap;
  warnings: string[];
  departure: string;
  load_lbs: number;
  interval_miles: IntervalMiles;
}
