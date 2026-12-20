import { vi } from "vitest";

const STYLE = {
  version: 8,
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.test/planet" },
    other: { type: "geojson", data: "x" },
  },
  layers: [
    { id: "background", type: "background" },
    { id: "water", type: "fill", source: "openmaptiles" },
  ],
};
const TILEJSON = { tiles: ["https://tiles.test/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };

function respond(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response;
}

async function freshLoadStyle() {
  vi.resetModules();
  return (await import("./style")).loadStyle;
}

afterEach(() => vi.unstubAllGlobals());

describe("loadStyle", () => {
  it("inlines the tile index so MapLibre needs no second round trip", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => respond(url.includes("/styles/") ? STYLE : TILEJSON)),
    );

    const style = (await (await freshLoadStyle())()) as unknown as typeof STYLE & {
      sources: Record<string, Record<string, unknown>>;
    };

    expect(style.sources.openmaptiles).toMatchObject(TILEJSON);
    expect(style.sources.openmaptiles).not.toHaveProperty("url");
    expect(style.sources.other).toEqual({ type: "geojson", data: "x" });
  });

  it("fetches only once however often it is called", async () => {
    const fetchMock = vi.fn(async (url: string) => respond(url.includes("/styles/") ? STYLE : TILEJSON));
    vi.stubGlobal("fetch", fetchMock);
    const loadStyle = await freshLoadStyle();

    await Promise.all([loadStyle(), loadStyle()]);

    expect(fetchMock).toHaveBeenCalledTimes(2); // the style and one tile index
  });

  it("falls back to the plain style URL when the download fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respond({}, false)));

    const result = await (await freshLoadStyle())();

    expect(result).toBe("https://tiles.openfreemap.org/styles/positron");
  });

  it("paints bundled land and borders above the background and below the tile layers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => respond(url.includes("/styles/") ? STYLE : TILEJSON)),
    );

    const style = (await (await freshLoadStyle())()) as unknown as { layers: { id: string }[]; sources: object };

    const ids = style.layers.map((layer) => layer.id);
    expect(ids).toEqual(["background", "base-ocean", "base-land", "base-lakes", "base-states", "water"]);
    expect(Object.keys(style.sources)).toEqual(
      expect.arrayContaining(["base-land", "base-lakes", "base-states"]),
    );
  });
});
