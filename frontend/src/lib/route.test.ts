import { makeRoute } from "../test/fixtures";
import { ownedMiles, ribbonCells, routeLetter } from "./route";

describe("routeLetter", () => {
  it("labels routes A, B, C", () => {
    expect([0, 1, 2].map(routeLetter)).toEqual(["A", "B", "C"]);
  });
});

describe("ownedMiles", () => {
  it("gives each checkpoint the stretch between its neighbours' midpoints", () => {
    const route = makeRoute("r", [0, 0, 0, 0]);
    route.checkpoints[3]!.mile = 60;

    expect(ownedMiles(route.checkpoints)).toEqual([12.5, 25, 17.5, 5]);
  });

  it("sums to the route length", () => {
    const route = makeRoute("r", [0, 1, 2, 3, 0, 0]);
    const total = ownedMiles(route.checkpoints).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(125);
  });

  it("handles a single checkpoint", () => {
    expect(ownedMiles(makeRoute("r", [0]).checkpoints)).toEqual([0]);
  });
});

describe("ribbonCells", () => {
  it("merges adjacent checkpoints with the same level", () => {
    const route = makeRoute("r", [0, 0, 3, 3, 3, 0]);

    const cells = ribbonCells(route);

    expect(cells.map((c) => c.level)).toEqual([0, 3, 0]);
    expect(cells.reduce((sum, c) => sum + c.miles, 0)).toBeCloseTo(125);
  });

  it("keeps unknown stretches as their own cells", () => {
    const cells = ribbonCells(makeRoute("r", [0, null, null, 0]));

    expect(cells.map((c) => c.level)).toEqual([0, null, 0]);
  });
});
