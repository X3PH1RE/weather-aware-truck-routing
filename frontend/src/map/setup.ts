import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { LAYER, SOURCE, levelColourExpression } from "./layers";

const EMPTY = { type: "FeatureCollection", features: [] } as const;
const UNSELECTED_GREY = "#8795a1";

/** Add the empty sources and layers once the style has loaded. Data is filled in later. */
export function addRouteLayers(map: MapLibreMap): void {
  for (const id of [SOURCE.routes, SOURCE.segments, SOURCE.checkpoints]) {
    map.addSource(id, { type: "geojson", data: EMPTY });
  }
  const line = { "line-cap": "round", "line-join": "round" } as const;

  map.addLayer({
    id: LAYER.routesCasing,
    type: "line",
    source: SOURCE.routes,
    filter: ["==", ["get", "selected"], false],
    layout: line,
    paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 },
  });
  map.addLayer({
    id: LAYER.routes,
    type: "line",
    source: SOURCE.routes,
    filter: ["==", ["get", "selected"], false],
    layout: line,
    paint: { "line-color": UNSELECTED_GREY, "line-width": 5 },
  });
  map.addLayer({
    id: LAYER.segmentsCasing,
    type: "line",
    source: SOURCE.segments,
    layout: line,
    paint: { "line-color": "#ffffff", "line-width": 12 },
  });
  map.addLayer({
    id: LAYER.segments,
    type: "line",
    source: SOURCE.segments,
    layout: line,
    paint: { "line-color": levelColourExpression(), "line-width": 7 },
  });
  map.addLayer({
    id: LAYER.checkpoints,
    type: "circle",
    source: SOURCE.checkpoints,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 3.5, 8, 6, 12, 8],
      "circle-color": levelColourExpression(),
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2,
    },
  });
}

export function setData(map: MapLibreMap, sourceId: string, data: object): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData(data as never);
}

export function clearData(map: MapLibreMap): void {
  for (const id of [SOURCE.routes, SOURCE.segments, SOURCE.checkpoints]) setData(map, id, EMPTY);
}
