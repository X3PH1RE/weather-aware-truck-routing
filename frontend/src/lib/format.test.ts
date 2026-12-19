import { formatDuration, formatEta, formatMiles, formatHourLabel } from "./format";

describe("formatEta", () => {
  it("renders local time with a timezone label", () => {
    const text = formatEta("2026-12-21T13:00:00Z", "America/New_York");
    expect(text).toContain("8:00");
    expect(text).toContain("AM");
    expect(text).toMatch(/EST/);
  });

  it("includes the weekday so overnight trips are readable", () => {
    expect(formatEta("2026-12-21T13:00:00Z", "UTC")).toMatch(/^Mon/);
  });
});

describe("formatDuration", () => {
  it("shows hours and minutes", () => {
    expect(formatDuration(50_151)).toBe("13 h 56 min");
  });
  it("omits hours under an hour", () => {
    expect(formatDuration(1_800)).toBe("30 min");
  });
  it("omits zero minutes", () => {
    expect(formatDuration(7_200)).toBe("2 h");
  });
});

describe("formatMiles", () => {
  it("rounds and groups digits", () => {
    expect(formatMiles(1006.4)).toBe("1,006 mi");
  });
});

describe("formatHourLabel", () => {
  it("shows the clock time and offset from departure", () => {
    const text = formatHourLabel("2026-12-21T13:00:00Z", 5, "UTC");
    expect(text).toContain("6:00");
    expect(text).toContain("+5 h");
  });
  it("labels hour zero as departure", () => {
    expect(formatHourLabel("2026-12-21T13:00:00Z", 0, "UTC")).toContain("departure");
  });
});
