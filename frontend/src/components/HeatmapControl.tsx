import type { Heatmap } from "../api/types";
import { formatHourLabel } from "../lib/format";
import { levelInfo } from "../lib/risk";
import { worstLevelAt } from "../map/layers";
import "./HeatmapControl.css";

interface Props {
  heatmap: Heatmap;
  hour: number;
  playing: boolean;
  visible: boolean;
  onHourChange: (hour: number) => void;
  onTogglePlay: () => void;
  onToggleVisible: () => void;
}

export function HeatmapControl({
  heatmap,
  hour,
  playing,
  visible,
  onHourChange,
  onTogglePlay,
  onToggleVisible,
}: Props) {
  const worst = worstLevelAt(heatmap, hour);

  return (
    <section className="heat" aria-label="Weather heatmap">
      <div className="heat__top">
        <label className="heat__toggle">
          <input type="checkbox" checked={visible} onChange={onToggleVisible} />
          Weather heatmap
        </label>
        <span className="heat__worst">Worst on the corridor: {levelInfo(worst).name}</span>
      </div>
      <div className="heat__row">
        <button type="button" className="heat__play" onClick={onTogglePlay} disabled={!visible}>
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          className="heat__slider"
          aria-label="Forecast hour"
          min={0}
          max={heatmap.hours - 1}
          step={1}
          value={hour}
          disabled={!visible}
          onChange={(event) => onHourChange(Number(event.target.value))}
        />
      </div>
      <p className="heat__time" aria-live="polite">
        {formatHourLabel(heatmap.start, hour)}
      </p>
    </section>
  );
}
