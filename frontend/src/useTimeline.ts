import { useCallback, useEffect, useState } from "react";

export interface Timeline {
  hour: number;
  playing: boolean;
  setHour: (hour: number) => void;
  togglePlay: () => void;
  reset: () => void;
}

/** The forecast clock: an hour index that can be scrubbed by hand or played one hour per tick. */
export function useTimeline(hours: number, stepMs: number): Timeline {
  const last = Math.max(0, hours - 1);
  const [hour, setHourState] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setHourState((current) => Math.min(last, current + 1)), stepMs);
    return () => clearInterval(timer);
  }, [playing, last, stepMs]);

  useEffect(() => {
    if (playing && hour >= last) setPlaying(false);
  }, [playing, hour, last]);

  const setHour = useCallback(
    (next: number) => {
      setPlaying(false);
      setHourState(Math.min(last, Math.max(0, Math.round(next))));
    },
    [last],
  );

  const togglePlay = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (hour >= last) setHourState(0);
    setPlaying(true);
  }, [playing, hour, last]);

  const reset = useCallback(() => {
    setPlaying(false);
    setHourState(0);
  }, []);

  return { hour, playing, setHour, togglePlay, reset };
}
