import type { StyleSpecification } from "maplibre-gl";
import { MAP_STYLE_URL } from "./config";

let cached: Promise<StyleSpecification | string> | null = null;

async function fetchJson(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Style request failed: ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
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
      return { ...style, sources } as unknown as StyleSpecification;
    } catch {
      cached = null;
      return MAP_STYLE_URL;
    }
  })();
  return cached;
}
