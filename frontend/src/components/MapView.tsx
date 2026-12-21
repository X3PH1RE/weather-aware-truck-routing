import "maplibre-gl/dist/maplibre-gl.css";
import { useRef } from "react";
import type { AnalyzeResponse } from "../api/types";
import { useHeatLayer } from "../map/useHeatLayer";
import { useMapInstance, type MapCallbacks } from "../map/useMapInstance";
import { useRouteOverlay } from "../map/useRouteOverlay";
import "./MapView.css";

interface Props {
  data: AnalyzeResponse | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  heat: { visible: boolean; hour: number };
}

export function MapView({ data, selectedId, onSelect, heat }: Props) {
  const container = useRef<HTMLDivElement>(null);

  const selectedRoute = data?.routes.find((route) => route.id === selectedId) ?? null;
  const callbacks = useRef<MapCallbacks>({ onSelect, selectedRoute, selectedIndex: 0 });
  callbacks.current = {
    onSelect,
    selectedRoute,
    selectedIndex: data && selectedRoute ? data.routes.indexOf(selectedRoute) : 0,
  };

  const { map, ready, failed, painting } = useMapInstance(container, callbacks);
  useHeatLayer(map, ready, heat.hour, heat.visible);
  useRouteOverlay(map, ready, data, selectedRoute, callbacks);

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
