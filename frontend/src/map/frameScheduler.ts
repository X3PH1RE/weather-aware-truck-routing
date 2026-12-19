/**
 * Coalesces rapid updates (a dragged slider can fire many per frame) so that only the
 * latest value is applied, once per animation frame.
 */
export interface FrameScheduler<T> {
  schedule: (value: T) => void;
  cancel: () => void;
}

export function createFrameScheduler<T>(
  apply: (value: T) => void,
  request: (callback: () => void) => number = (callback) => requestAnimationFrame(callback),
  cancelFrame: (id: number) => void = (id) => cancelAnimationFrame(id),
): FrameScheduler<T> {
  let pending: { value: T } | null = null;
  let frame: number | null = null;

  return {
    schedule(value) {
      pending = { value };
      if (frame !== null) return;
      frame = request(() => {
        frame = null;
        const next = pending;
        pending = null;
        if (next) apply(next.value);
      });
    },
    cancel() {
      if (frame !== null) cancelFrame(frame);
      frame = null;
      pending = null;
    },
  };
}
