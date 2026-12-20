import type { StyleSpecification } from "maplibre-gl";
import { MAP_STYLE_URL } from "./config";

let cached: Promise<StyleSpecification | string> | null = null;

async function fetchJson(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Style request failed: ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

const OCEAN = "#c3cad0";
const LAND = "#f2f1ef";
const BORDER = "#cdd1d4";
const FADE_OUT = [5, 1, 6.5, 0] as const; // opacity by zoom: gone before the coarse shapes show

/**
 * Coarse, bundled land, lakes and state borders. They paint the moment the style is ready, so
 * the map is never blank while the detailed vector tiles download. The detail layers sit above
 * and take over as tiles arrive. The shapes are low resolution, so they fade out by zoom 6.5.
 */
async function withInstantBase(style: StyleSpecification): Promise<StyleSpecification> {
  const [land, lakes, states] = await Promise.all([
    import("./basemap/land.json"),
    import("./basemap/lakes.json"),
    import("./basemap/states.json"),
  ]);
  const fade = ["interpolate", ["linear"], ["zoom"], ...FADE_OUT.slice(0, 2), ...FADE_OUT.slice(2)];
  const geo = (data: unknown) => ({ type: "geojson" as const, data: data as never });
  const layers = [
    { id: "base-ocean", type: "background", paint: { "background-color": OCEAN, "background-opacity": fade } },
    { id: "base-land", type: "fill", source: "base-land", paint: { "fill-color": LAND, "fill-opacity": fade } },
    { id: "base-lakes", type: "fill", source: "base-lakes", paint: { "fill-color": OCEAN, "fill-opacity": fade } },
    {
      id: "base-states",
      type: "line",
      source: "base-states",
      paint: { "line-color": BORDER, "line-width": 1, "line-opacity": fade },
    },
  ];
  // Directly above the style's own background, below everything it draws.
  const first = style.layers.findIndex((layer) => layer.type === "background") + 1;
  return {
    ...style,
    sources: {
      ...style.sources,
      "base-land": geo(land.default),
      "base-lakes": geo(lakes.default),
      "base-states": geo(states.default),
    },
    layers: [...style.layers.slice(0, first), ...(layers as never[]), ...style.layers.slice(first)],
  };
}

/**
 * Fetch the basemap style and its tile index up front, in parallel with the map code.
 * MapLibre would otherwise request them one after another only once it has loaded.
 * Falls back to the plain style URL if anything goes wrong, so the map still works.
 */
export function loadStyle(): Promise<StyleSpecification | string> {
  cached ??= (async () => {
    try {
      const style = (await fetchJson(MAP_STYLE_URL)) as unknown as StyleSpecification;
      const sources = { ...style.sources } as Record<string, Record<string, unknown>>;
      await Promise.all(
        Object.entries(sources).map(async ([name, source]) => {
          if (source.type !== "vector" || typeof source.url !== "string") return;
          const { url: _url, ...rest } = source;
          const tileJson = await fetchJson(source.url as string);
          sources[name] = { ...rest, ...tileJson };
        }),
      );
      return await withInstantBase({ ...style, sources } as unknown as StyleSpecification);
    } catch {
      cached = null;
      return MAP_STYLE_URL;
    }
  })();
  return cached;
}
