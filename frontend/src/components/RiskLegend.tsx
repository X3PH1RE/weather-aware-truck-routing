import { LEVELS, UNKNOWN_LEVEL } from "../lib/risk";
import "./RiskLegend.css";

export function RiskLegend() {
  return (
    <ul className="legend" aria-label="Risk levels">
      {[...LEVELS, UNKNOWN_LEVEL].map((level) => (
        <li key={level.key} className="legend__item">
          <span className="legend__swatch" style={{ background: level.colour }} aria-hidden="true" />
          {level.name}
        </li>
      ))}
    </ul>
  );
}
