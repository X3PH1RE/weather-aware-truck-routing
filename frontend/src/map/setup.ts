import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { LAYER, SOURCE, heatmapWeightExpr, levelColourExpression } from "./layers";

const EMPTY = { type: "FeatureCollection", features: [] } as const;
const UNSELECTED_GREY = "#8795a1";

/** Add the empty sources and layers once the style has loaded. Data is filled in later. */
export function addRouteLayers(map: MapLibreMap): void {
  for (const id of [SOURCE.heat, SOURCE.routes, SOURCE.segments, SOURCE.checkpoints]) {
    map.addSource(id, { type: "geojson", data: EMPTY });
  }
  const line = { "line-cap": "round", "line-join": "round" } as const;

  // Added first so the heat sits beneath every route line.
  map.addLayer({
    id: LAYER.heat,
    type: "heatmap",
    source: SOURCE.heat,
    paint: {
      "heatmap-weight": heatmapWeightExpr(0),
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 12, 6, 26, 9, 60, 12, 120],
      "heatmap-intensity": 1,
      "heatmap-opacity": 0.8,
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0, "rgba(46,139,114,0)",
        0.1, "rgba(46,139,114,0.35)",
        0.3, "#E3B32F",
        0.55, "#E8782F",
        0.8, "#C23A2E",
        1, "#2A1238",
      ],
    },
  });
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
  for (const id of [SOURCE.heat, SOURCE.routes, SOURCE.segments, SOURCE.checkpoints]) setData(map, id, EMPTY);
}

export function setHeatHour(map: MapLibreMap, hour: number): void {
  if (map.getLayer(LAYER.heat)) map.setPaintProperty(LAYER.heat, "heatmap-weight", heatmapWeightExpr(hour));
}

export function setHeatVisible(map: MapLibreMap, visible: boolean): void {
  if (map.getLayer(LAYER.heat)) map.setLayoutProperty(LAYER.heat, "visibility", visible ? "visible" : "none");
}
