import { makeResponse, makeRoute } from "../test/fixtures";
import { LEVELS, UNKNOWN_LEVEL } from "../lib/risk";
import {
  HEAT_WEIGHTS,
  checkpointsToGeoJSON,
  heatWeight,
  heatmapToGeoJSON,
  heatmapWeightExpr,
  worstLevelAt,
  levelColourExpression,
  midpoint,
  routeBounds,
  routesToGeoJSON,
  segmentsToGeoJSON,
} from "./layers";

describe("routesToGeoJSON", () => {
  it("has one line per route and flags only the selected one", () => {
    const { routes } = makeResponse();

    const collection = routesToGeoJSON(routes, "route-2");

    expect(collection.features).toHaveLength(3);
    expect(collection.features.map((f) => f.properties.selected)).toEqual([false, true, false]);
    expect(collection.features[0]!.geometry.coordinates[0]).toEqual([-90, 40]);
  });
});

describe("segmentsToGeoJSON", () => {
  it("carries the level, using -1 for unknown", () => {
    const route = makeRoute("r", [0, null, 3]);

    expect(segmentsToGeoJSON(route).features.map((f) => f.properties.level)).toEqual([0, -1, 3]);
  });
});

describe("checkpointsToGeoJSON", () => {
  it("has one point per checkpoint with level, index and ETA", () => {
    const route = makeRoute("r", [0, 2, null]);

    const features = checkpointsToGeoJSON(route).features;

    expect(features).toHaveLength(3);
    expect(features.map((f) => f.properties.level)).toEqual([0, 2, -1]);
    expect(features.map((f) => f.properties.index)).toEqual([0, 1, 2]);
    expect(features[1]!.geometry.coordinates).toEqual([route.checkpoints[1]!.lng, route.checkpoints[1]!.lat]);
  });
});

describe("routeBounds", () => {
  it("covers every route", () => {
    const [[west, south], [east, north]] = routeBounds(makeResponse().routes);

    expect(west).toBeCloseTo(-90);
    expect(south).toBeCloseTo(40);
    expect(east).toBeGreaterThan(-88.5);
    expect(north).toBeCloseTo(41.4);
  });
});

describe("midpoint", () => {
  it("is a point on the route", () => {
    const route = makeRoute("r", [0, 0, 0, 0, 0]);
    expect(route.geometry).toContainEqual(midpoint(route));
  });
});

describe("levelColourExpression", () => {
  it("maps every level and unknown to its colour", () => {
    const text = JSON.stringify(levelColourExpression());

    for (const level of [...LEVELS, UNKNOWN_LEVEL]) expect(text).toContain(level.colour);
    expect(text).toContain('"match"');
  });
});


describe("heatmap helpers", () => {
  it("weights unknown as zero and No Travel as the maximum", () => {
    expect(heatWeight(-1)).toBe(0);
    expect(heatWeight(4)).toBe(1);
    expect(HEAT_WEIGHTS).toEqual([...HEAT_WEIGHTS].sort((a, b) => a - b));
  });

  it("turns each point into one feature carrying a property per hour", () => {
    const { heatmap } = makeResponse();

    const collection = heatmapToGeoJSON(heatmap);

    expect(collection.features).toHaveLength(2);
    const first = collection.features[0]!;
    expect(first.geometry.coordinates).toEqual([-90, 40]);
    expect(Object.keys(first.properties)).toHaveLength(49);
    expect(first.properties.r0).toBe(0);
    expect(first.properties.r30).toBe(3);
    expect(first.properties.r48).toBe(3);
  });

  it("reads the property for the chosen hour", () => {
    const text = JSON.stringify(heatmapWeightExpr(12));

    expect(text).toContain('"r12"');
    expect(text).not.toContain('"r13"');
    expect(text).toContain('"match"');
    for (const weight of HEAT_WEIGHTS) expect(text).toContain(String(weight));
  });

  it("finds the worst level at an hour", () => {
    const { heatmap } = makeResponse();

    expect(worstLevelAt(heatmap, 0)).toBe(1);
    expect(worstLevelAt(heatmap, 30)).toBe(3);
  });

  it("returns null when every point is unknown or there are no points", () => {
    expect(worstLevelAt({ start: "x", hours: 49, points: [] }, 0)).toBeNull();
    expect(
      worstLevelAt({ start: "x", hours: 49, points: [{ lat: 0, lng: 0, risk: Array(49).fill(-1) }] }, 3),
    ).toBeNull();
  });
});
