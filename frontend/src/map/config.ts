/** Free, key-less vector basemap (OpenStreetMap data served by OpenFreeMap). */
export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const INITIAL_VIEW = { center: [-98, 39] as [number, number], zoom: 3.4 };

/** Left padding that keeps routes clear of the docked panel on wide screens. */
export function fitPadding(): { top: number; right: number; bottom: number; left: number } {
  const wide = window.matchMedia("(min-width: 900px)").matches;
  return wide ? { top: 70, right: 70, bottom: 130, left: 470 } : { top: 40, right: 30, bottom: 90, left: 30 };
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
