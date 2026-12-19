import { createFrameScheduler } from "./frameScheduler";

function fakeRaf() {
  const callbacks = new Map<number, () => void>();
  let next = 1;
  return {
    request: (cb: () => void) => {
      callbacks.set(next, cb);
      return next++;
    },
    cancel: (id: number) => void callbacks.delete(id),
    flush: () => {
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach((cb) => cb());
    },
    pending: () => callbacks.size,
  };
}

describe("createFrameScheduler", () => {
  it("applies only the latest value once per frame", () => {
    const raf = fakeRaf();
    const apply = vi.fn();
    const scheduler = createFrameScheduler(apply, raf.request, raf.cancel);

    [3, 4, 5, 6].forEach(scheduler.schedule);
    expect(apply).not.toHaveBeenCalled();
    expect(raf.pending()).toBe(1);

    raf.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(6);
  });

  it("schedules a new frame after the previous one ran", () => {
    const raf = fakeRaf();
    const apply = vi.fn();
    const scheduler = createFrameScheduler(apply, raf.request, raf.cancel);

    scheduler.schedule(1);
    raf.flush();
    scheduler.schedule(2);
    raf.flush();

    expect(apply.mock.calls).toEqual([[1], [2]]);
  });

  it("can be cancelled", () => {
    const raf = fakeRaf();
    const apply = vi.fn();
    const scheduler = createFrameScheduler(apply, raf.request, raf.cancel);

    scheduler.schedule(1);
    scheduler.cancel();
    raf.flush();

    expect(apply).not.toHaveBeenCalled();
  });
});
