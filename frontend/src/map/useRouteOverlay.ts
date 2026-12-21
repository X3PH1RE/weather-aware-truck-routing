import { Marker } from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, type RefObject } from "react";
import type { AnalyzeResponse, Route } from "../api/types";
import { routeLetter } from "../lib/route";
import { fitPadding, prefersReducedMotion } from "./config";
import {
  SOURCE,
  checkpointsToGeoJSON,
  heatmapToGeoJSON,
  midpoint,
  routeBounds,
  routesToGeoJSON,
  segmentsToGeoJSON,
} from "./layers";
import { chip, pin } from "./markers";
import { clearData, setData } from "./setup";
import type { MapCallbacks } from "./useMapInstance";

/** Draws the analysis on the map: route data, pins, route chips, and a fit to the routes. */
export function useRouteOverlay(
  map: MapLibreMap | null,
  ready: boolean,
  data: AnalyzeResponse | null,
  selectedRoute: Route | null,
  callbacks: RefObject<MapCallbacks>,
): void {
  const markers = useRef<Marker[]>([]);
  const fitted = useRef<AnalyzeResponse | null>(null);

  const clearMarkers = () => {
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
  };

  useEffect(() => {
    if (!ready || !map) return;
    clearMarkers();

    if (!data || !selectedRoute) {
      clearData(map);
      return;
    }

    setData(map, SOURCE.heat, heatmapToGeoJSON(data.heatmap));
    setData(map, SOURCE.routes, routesToGeoJSON(data.routes, selectedRoute.id));
    setData(map, SOURCE.segments, segmentsToGeoJSON(selectedRoute));
    setData(map, SOURCE.checkpoints, checkpointsToGeoJSON(selectedRoute));

    const first = data.routes[0]!;
    markers.current.push(
      new Marker({ element: pin("pin pin--origin") }).setLngLat(first.geometry[0]!).addTo(map),
      new Marker({ element: pin("pin pin--destination") })
        .setLngLat(first.geometry[first.geometry.length - 1]!)
        .addTo(map),
    );
    data.routes.forEach((route, index) => {
      const element = chip(route.id === selectedRoute.id, routeLetter(index));
      element.addEventListener("click", () => callbacks.current.onSelect(route.id));
      markers.current.push(new Marker({ element }).setLngLat(midpoint(route)).addTo(map));
    });

    // Fit once per analysis, so picking another route does not move the camera.
    if (fitted.current !== data) {
      fitted.current = data;
      map.fitBounds(routeBounds(data.routes), {
        padding: fitPadding(),
        duration: prefersReducedMotion() ? 0 : 900,
        maxZoom: 11,
      });
    }
  }, [map, ready, data, selectedRoute, callbacks]);

  useEffect(() => clearMarkers, []);
}
