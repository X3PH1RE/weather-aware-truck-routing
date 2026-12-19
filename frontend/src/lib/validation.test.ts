import { MAX_DEPARTURE_DAYS, MAX_LOAD_LBS, validateDeparture, validateLoad } from "./validation";
import { fromLocalInputValue, toLocalInputValue } from "./datetime";

describe("validateLoad", () => {
  it.each([
    ["1", 1],
    ["42000", 42000],
    ["42,000", 42000],
    [" 80000 ", 80000],
  ])("accepts %s", (raw, value) => {
    expect(validateLoad(raw)).toEqual({ value });
  });

  it.each(["", "0", "-5", "80001", "abc", "42000.5", "1e5"])("rejects %j", (raw) => {
    const result = validateLoad(raw);
    expect(result.value).toBeUndefined();
    expect(result.error).toBe(`Enter a load between 1 and ${MAX_LOAD_LBS.toLocaleString("en-US")} lb.`);
  });
});

describe("validateDeparture", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const local = (date: Date) => toLocalInputValue(date);

  it("accepts a time in the future", () => {
    const result = validateDeparture(local(new Date(now.getTime() + 3_600_000)), now);
    expect(result.error).toBeUndefined();
    expect(result.iso).toBe("2026-12-21T13:00:00.000Z");
  });

  it("forgives a few minutes in the past", () => {
    expect(validateDeparture(local(new Date(now.getTime() - 3 * 60_000)), now).error).toBeUndefined();
  });

  it("rejects a departure in the past", () => {
    expect(validateDeparture(local(new Date(now.getTime() - 3_600_000)), now).error).toBe(
      "Departure can't be in the past.",
    );
  });

  it("rejects a departure beyond the forecast range", () => {
    const far = new Date(now.getTime() + (MAX_DEPARTURE_DAYS + 1) * 86_400_000);
    expect(validateDeparture(local(far), now).error).toBe(
      `Departure must be within ${MAX_DEPARTURE_DAYS} days, the range of the weather forecast.`,
    );
  });

  it("rejects an empty or invalid value", () => {
    expect(validateDeparture("", now).error).toBe("Choose a departure date and time.");
    expect(validateDeparture("nonsense", now).error).toBe("Choose a departure date and time.");
  });
});

describe("datetime-local helpers", () => {
  it("round-trips through the local input format", () => {
    const date = new Date(2026, 11, 21, 8, 45);
    expect(toLocalInputValue(date)).toBe("2026-12-21T08:45");
    expect(fromLocalInputValue("2026-12-21T08:45")?.getTime()).toBe(date.getTime());
  });

  it("returns null for garbage", () => {
    expect(fromLocalInputValue("")).toBeNull();
    expect(fromLocalInputValue("tomorrow")).toBeNull();
  });
});
