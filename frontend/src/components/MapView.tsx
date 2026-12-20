import { Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { MapGeoJSONFeature } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { AnalyzeResponse, Route } from "../api/types";
import { routeLetter } from "../lib/route";
import { INITIAL_VIEW, fitPadding, prefersReducedMotion } from "../map/config";
import {
  LAYER,
  SOURCE,
  checkpointsToGeoJSON,
  heatmapToGeoJSON,
  midpoint,
  routeBounds,
  routesToGeoJSON,
  segmentsToGeoJSON,
} from "../map/layers";
import { buildCheckpointPopup } from "../map/popup";
import { loadStyle } from "../map/style";
import { createFrameScheduler } from "../map/frameScheduler";
import { addRouteLayers, clearData, setData, setHeatHour, setHeatVisible } from "../map/setup";
import "./MapView.css";

// Vite does not bundle MapLibre's worker on its own; point the library at the emitted file.
setWorkerUrl(workerUrl);

interface Props {
  data: AnalyzeResponse | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  heat: { visible: boolean; hour: number };
}

function pin(className: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function chip(className: string, label: string): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = label;
  node.setAttribute("aria-label", `Select route ${label}`);
  return node;
}

export function MapView({ data, selectedId, onSelect, heat }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const popup = useRef<Popup | null>(null);
  const fitted = useRef<AnalyzeResponse | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [painting, setPainting] = useState(true);

  // Handlers read the latest props through refs so the map is created only once.
  const onSelectRef = useRef(onSelect);
  const routeRef = useRef<Route | null>(null);
  const routeIndexRef = useRef(0);
  onSelectRef.current = onSelect;
  const selectedRoute = data?.routes.find((route) => route.id === selectedId) ?? null;
  routeRef.current = selectedRoute;
  routeIndexRef.current = data && selectedRoute ? data.routes.indexOf(selectedRoute) : 0;

  useEffect(() => {
    if (!container.current) return;
    let loaded = false;
    let cancelled = false;
    let map: MapLibreMap | null = null;

    // The style is usually already downloaded: main.tsx starts it before this code loads.
    void loadStyle().then((style) => {
      if (cancelled || !container.current) return;
      const created = new MapLibreMap({
        container: container.current,
        style,
        center: INITIAL_VIEW.center,
        zoom: INITIAL_VIEW.zoom,
        attributionControl: { compact: true },
      });
      map = created;
      mapRef.current = created;
      created.addControl(new NavigationControl({ showCompass: false }), "top-right");

      // Routes only need the style, not every basemap tile. `load` waits for the tiles, so a
      // slow tile server would otherwise hide the routes as well.
      created.once("style.load", () => {
        loaded = true;
        addRouteLayers(created);

        created.on("click", LAYER.routes, (event) => {
          const id = (event.features?.[0] as MapGeoJSONFeature | undefined)?.properties?.id;
          if (typeof id === "string") onSelectRef.current(id);
        });
        created.on("click", LAYER.checkpoints, (event) => {
          const feature = event.features?.[0] as MapGeoJSONFeature | undefined;
          const route = routeRef.current;
          const checkpoint = route?.checkpoints[Number(feature?.properties?.index)];
          if (!feature || !checkpoint) return;
          popup.current?.remove();
          popup.current = new Popup({ maxWidth: "280px", offset: 12 })
            .setLngLat([checkpoint.lng, checkpoint.lat])
            .setDOMContent(buildCheckpointPopup(checkpoint, routeLetter(routeIndexRef.current)))
            .addTo(created);
        });
        for (const layer of [LAYER.routes, LAYER.checkpoints]) {
          created.on("mouseenter", layer, () => (created.getCanvas().style.cursor = "pointer"));
          created.on("mouseleave", layer, () => (created.getCanvas().style.cursor = ""));
        }
        setReady(true);
      });
      // `idle` fires once the visible tiles have all been drawn.
      created.on("idle", () => setPainting(false));
      created.on("dataloading", () => setPainting(true));
      created.on("error", (event) => {
        // A failed tile or glyph names its source; only a style that cannot load is fatal.
        const sourceId = (event as { sourceId?: string }).sourceId;
        if (!loaded && !sourceId) setFailed(true);
      });
    });

    return () => {
      cancelled = true;
      popup.current?.remove();
      markers.current.forEach((m) => m.remove());
      markers.current = [];
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // Scrubbing only swaps one paint expression, at most once per frame. No data is re-sent.
  const heatScheduler = useRef<ReturnType<typeof createFrameScheduler<number>> | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    heatScheduler.current = createFrameScheduler<number>((hour) => setHeatHour(map, hour));
    return () => heatScheduler.current?.cancel();
  }, [ready]);
  useEffect(() => {
    heatScheduler.current?.schedule(heat.hour);
  }, [ready, heat.hour]);
  useEffect(() => {
    const map = mapRef.current;
    if (ready && map) setHeatVisible(map, heat.visible);
  }, [ready, heat.visible]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;

    popup.current?.remove();
    markers.current.forEach((m) => m.remove());
    markers.current = [];

    if (!data || !selectedRoute) {
      clearData(map);
      return;
    }

    setData(map, SOURCE.heat, heatmapToGeoJSON(data.heatmap));
    setData(map, SOURCE.routes, routesToGeoJSON(data.routes, selectedRoute.id));
    setData(map, SOURCE.segments, segmentsToGeoJSON(selectedRoute));
    setData(map, SOURCE.checkpoints, checkpointsToGeoJSON(selectedRoute));

    const first = data.routes[0]!;
    const start = first.geometry[0]!;
    const end = first.geometry[first.geometry.length - 1]!;
    markers.current.push(
      new Marker({ element: pin("pin pin--origin") }).setLngLat(start).addTo(map),
      new Marker({ element: pin("pin pin--destination") }).setLngLat(end).addTo(map),
    );
    data.routes.forEach((route, index) => {
      const element = chip(route.id === selectedRoute.id ? "chip is-selected" : "chip", routeLetter(index));
      element.addEventListener("click", () => onSelectRef.current(route.id));
      markers.current.push(new Marker({ element }).setLngLat(midpoint(route)).addTo(map));
    });

    if (fitted.current !== data) {
      fitted.current = data;
      map.fitBounds(routeBounds(data.routes), {
        padding: fitPadding(),
        duration: prefersReducedMotion() ? 0 : 900,
        maxZoom: 11,
      });
    }
  }, [ready, data, selectedRoute]);

  return (
    <div className="map">
      <div className="map__canvas" ref={container} />
      {painting && !failed && (
        <p className="map__status" role="status">
          <span className="map__spinner" aria-hidden="true" />
          Loading map details
        </p>
      )}
      {failed && (
        <p className="map__error" role="alert">
          The map could not load. Check your connection and reload the page.
        </p>
      )}
    </div>
  );
}
