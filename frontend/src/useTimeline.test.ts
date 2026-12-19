import { act, renderHook } from "@testing-library/react";
import { useTimeline } from "./useTimeline";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useTimeline", () => {
  it("starts paused at hour 0", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    expect(result.current.hour).toBe(0);
    expect(result.current.playing).toBe(false);
  });

  it("advances one hour per tick while playing", () => {
    const { result } = renderHook(() => useTimeline(49, 700));

    act(() => result.current.togglePlay());
    act(() => void vi.advanceTimersByTime(700 * 3));

    expect(result.current.hour).toBe(3);
    expect(result.current.playing).toBe(true);
  });

  it("pauses when toggled again", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    act(() => result.current.togglePlay());
    act(() => void vi.advanceTimersByTime(1400));

    act(() => result.current.togglePlay());
    act(() => void vi.advanceTimersByTime(5000));

    expect(result.current.hour).toBe(2);
    expect(result.current.playing).toBe(false);
  });

  it("stops at the last hour", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    act(() => result.current.setHour(47));
    act(() => result.current.togglePlay());

    act(() => void vi.advanceTimersByTime(700 * 5));

    expect(result.current.hour).toBe(48);
    expect(result.current.playing).toBe(false);
  });

  it("restarts from hour 0 when played from the end", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    act(() => result.current.setHour(48));

    act(() => result.current.togglePlay());

    expect(result.current.hour).toBe(0);
    expect(result.current.playing).toBe(true);
  });

  it("pauses when the driver scrubs by hand", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    act(() => result.current.togglePlay());

    act(() => result.current.setHour(20));

    expect(result.current.hour).toBe(20);
    expect(result.current.playing).toBe(false);
  });

  it("clamps out-of-range hours", () => {
    const { result } = renderHook(() => useTimeline(49, 700));

    act(() => result.current.setHour(99));
    expect(result.current.hour).toBe(48);
    act(() => result.current.setHour(-4));
    expect(result.current.hour).toBe(0);
  });

  it("resets to hour 0 and paused", () => {
    const { result } = renderHook(() => useTimeline(49, 700));
    act(() => result.current.setHour(30));
    act(() => result.current.togglePlay());

    act(() => result.current.reset());

    expect(result.current.hour).toBe(0);
    expect(result.current.playing).toBe(false);
  });
});
