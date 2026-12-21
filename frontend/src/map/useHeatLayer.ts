import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { createFrameScheduler, type FrameScheduler } from "./frameScheduler";
import { setHeatHour, setHeatVisible } from "./setup";

/**
 * Keeps the heatmap layer in step with the forecast controls. Scrubbing only swaps one paint
 * expression, at most once per animation frame, and never re-sends data.
 */
export function useHeatLayer(map: MapLibreMap | null, ready: boolean, hour: number, visible: boolean): void {
  const scheduler = useRef<FrameScheduler<number> | null>(null);

  useEffect(() => {
    if (!ready || !map) return;
    scheduler.current = createFrameScheduler<number>((next) => setHeatHour(map, next));
    return () => scheduler.current?.cancel();
  }, [map, ready]);

  useEffect(() => {
    scheduler.current?.schedule(hour);
  }, [ready, hour]);

  useEffect(() => {
    if (ready && map) setHeatVisible(map, visible);
  }, [map, ready, visible]);
}
