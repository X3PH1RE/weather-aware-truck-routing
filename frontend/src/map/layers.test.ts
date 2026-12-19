import { makeResponse, makeRoute } from "../test/fixtures";
import { LEVELS, UNKNOWN_LEVEL } from "../lib/risk";
import {
  checkpointsToGeoJSON,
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
