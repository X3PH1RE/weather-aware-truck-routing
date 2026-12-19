import { LEVELS, LEVEL_KEYS, UNKNOWN_LEVEL, levelInfo } from "./risk";

describe("risk levels", () => {
  it("names the five levels in order", () => {
    expect(LEVELS.map((l) => l.name)).toEqual(["Low", "Moderate", "High", "Severe", "No Travel"]);
    expect(LEVELS[4]?.name).toBe("No Travel");
  });

  it("uses the same keys as the API's miles_by_level", () => {
    expect(LEVEL_KEYS).toEqual(["low", "moderate", "high", "severe", "no_travel"]);
  });

  it("gives every level a distinct colour", () => {
    const colours = new Set([...LEVELS, UNKNOWN_LEVEL].map((l) => l.colour));
    expect(colours.size).toBe(6);
  });

  it("maps null and out-of-range levels to unknown", () => {
    expect(levelInfo(null)).toBe(UNKNOWN_LEVEL);
    expect(levelInfo(-1)).toBe(UNKNOWN_LEVEL);
    expect(levelInfo(9)).toBe(UNKNOWN_LEVEL);
    expect(levelInfo(3).name).toBe("Severe");
  });
});
