import type { Route } from "../api/types";
import { ribbonCells } from "../lib/route";
import { levelInfo } from "../lib/risk";
import "./RiskRibbon.css";

interface Props {
  route: Route;
  description: string;
}

/** The route as a strip of colour: one stretch per risk level, widths proportional to miles. */
export function RiskRibbon({ route, description }: Props) {
  return (
    <div className="ribbon" role="img" aria-label={description}>
      {ribbonCells(route).map((cell, index) => {
        const info = levelInfo(cell.level);
        return (
          <span
            key={index}
            className={cell.level === null ? "ribbon__cell ribbon__cell--unknown" : "ribbon__cell"}
            style={{ flexGrow: Math.max(cell.miles, 0.5), background: cell.level === null ? undefined : info.colour }}
          />
        );
      })}
    </div>
  );
}
