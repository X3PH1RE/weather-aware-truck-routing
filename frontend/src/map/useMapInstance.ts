import { Map as MapLibreMap, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { MapGeoJSONFeature } from "maplibre-gl";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Route } from "../api/types";
import { routeLetter } from "../lib/route";
import { INITIAL_VIEW } from "./config";
import { LAYER } from "./layers";
import { buildCheckpointPopup } from "./popup";
import { addRouteLayers } from "./setup";
import { loadStyle } from "./style";

// Vite does not bundle MapLibre's worker on its own; point the library at the emitted file.
setWorkerUrl(workerUrl);

/** What the map's click handlers need to know. Read through a ref so the map is built once. */
export interface MapCallbacks {
  onSelect: (routeId: string) => void;
  selectedRoute: Route | null;
  selectedIndex: number;
}

export interface MapInstance {
  map: MapLibreMap | null;
  /** The style is loaded and the data layers exist; safe to add data. */
  ready: boolean;
  /** The style itself could not load (a failed tile is not fatal). */
  failed: boolean;
  /** Tiles are still being fetched or drawn. */
  painting: boolean;
}

/**
 * Creates the MapLibre map once, wires its click and hover behaviour, and reports its state.
 * Routes need only the style, not every basemap tile, so `ready` does not wait for `load`:
 * a slow tile server would otherwise hide the routes as well.
 */
export function useMapInstance(
  container: RefObject<HTMLDivElement | null>,
  callbacks: RefObject<MapCallbacks>,
): MapInstance {
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [painting, setPainting] = useState(true);

  useEffect(() => {
    if (!container.current) return;
    let styleLoaded = false;
    let cancelled = false;
    let popup: Popup | null = null;

    // The style is usually already downloaded: main.tsx starts it before this code loads.
    void loadStyle().then((style) => {
      if (cancelled || !container.current) return;
      const map = new MapLibreMap({
        container: container.current,
        style,
        center: INITIAL_VIEW.center,
        zoom: INITIAL_VIEW.zoom,
        attributionControl: { compact: true },
      });
      mapRef.current = map;
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");

      map.once("style.load", () => {
        styleLoaded = true;
        addRouteLayers(map);

        map.on("click", LAYER.routes, (event) => {
          const id = (event.features?.[0] as MapGeoJSONFeature | undefined)?.properties?.id;
          if (typeof id === "string") callbacks.current.onSelect(id);
        });
        map.on("click", LAYER.checkpoints, (event) => {
          const feature = event.features?.[0] as MapGeoJSONFeature | undefined;
          const { selectedRoute, selectedIndex } = callbacks.current;
          const checkpoint = selectedRoute?.checkpoints[Number(feature?.properties?.index)];
          if (!feature || !checkpoint) return;
          popup?.remove();
          popup = new Popup({ maxWidth: "280px", offset: 12 })
            .setLngLat([checkpoint.lng, checkpoint.lat])
            .setDOMContent(buildCheckpointPopup(checkpoint, routeLetter(selectedIndex)))
            .addTo(map);
        });
        for (const layer of [LAYER.routes, LAYER.checkpoints]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
        }
        setReady(true);
      });
      // `idle` fires once the visible tiles have all been drawn.
      map.on("idle", () => setPainting(false));
      map.on("dataloading", () => setPainting(true));
      map.on("error", (event) => {
        // A failed tile or glyph names its source; only a style that cannot load is fatal.
        const sourceId = (event as { sourceId?: string }).sourceId;
        if (!styleLoaded && !sourceId) setFailed(true);
      });
    });

    return () => {
      cancelled = true;
      popup?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [container, callbacks]);

  return { map: mapRef.current, ready, failed, painting };
}
