import type { ExpressionSpecification } from "maplibre-gl";
import type { Checkpoint, Route } from "../api/types";
import { LEVELS, UNKNOWN_LEVEL } from "../lib/risk";

export const SOURCE = {
  routes: "routes",
  segments: "segments",
  checkpoints: "checkpoints",
  heat: "heat",
} as const;

export const LAYER = {
  heat: "heat",
  routesCasing: "routes-casing",
  routes: "routes-line",
  segmentsCasing: "segments-casing",
  segments: "segments-line",
  checkpoints: "checkpoints-dot",
} as const;

type Position = [number, number];
interface Feature<G, P> {
  type: "Feature";
  properties: P;
  geometry: G;
}
interface Collection<G, P> {
  type: "FeatureCollection";
  features: Feature<G, P>[];
}
type Line = { type: "LineString"; coordinates: Position[] };
type Dot = { type: "Point"; coordinates: Position };

/** All routes as lines. Unselected ones are drawn grey, the selected one by risk segments. */
export function routesToGeoJSON(
  routes: Route[],
  selectedId: string,
): Collection<Line, { id: string; selected: boolean }> {
  return {
    type: "FeatureCollection",
    features: routes.map((route) => ({
      type: "Feature",
      properties: { id: route.id, selected: route.id === selectedId },
      geometry: { type: "LineString", coordinates: route.geometry },
    })),
  };
}

/** The selected route cut into stretches by risk level; -1 means unknown. */
export function segmentsToGeoJSON(route: Route): Collection<Line, { level: number }> {
  return {
    type: "FeatureCollection",
    features: route.segments.map((segment) => ({
      type: "Feature",
      properties: { level: segment.level ?? -1 },
      geometry: { type: "LineString", coordinates: segment.coordinates },
    })),
  };
}

export function checkpointsToGeoJSON(
  route: Route,
): Collection<Dot, { index: number; level: number; eta: string }> {
  return {
    type: "FeatureCollection",
    features: route.checkpoints.map((checkpoint: Checkpoint) => ({
      type: "Feature",
      properties: {
        index: checkpoint.index,
        level: checkpoint.level ?? -1,
        eta: checkpoint.eta,
      },
      geometry: { type: "Point", coordinates: [checkpoint.lng, checkpoint.lat] },
    })),
  };
}

export function routeBounds(routes: Route[]): [Position, Position] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const route of routes) {
    for (const [lng, lat] of route.geometry) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  return [
    [west, south],
    [east, north],
  ];
}

export function midpoint(route: Route): Position {
  return route.geometry[Math.floor(route.geometry.length / 2)]!;
}

/** MapLibre expression: colour by the feature's numeric `level` property. */
export function levelColourExpression(): ExpressionSpecification {
  const pairs = LEVELS.flatMap((level, index) => [index, level.colour]);
  return ["match", ["get", "level"], ...pairs, UNKNOWN_LEVEL.colour] as unknown as ExpressionSpecification;
}
