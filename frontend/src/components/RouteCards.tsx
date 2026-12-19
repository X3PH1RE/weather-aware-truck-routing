import type { Route } from "../api/types";
import { formatDuration, formatEta, formatMiles } from "../lib/format";
import { routeLetter } from "../lib/route";
import { RiskRibbon } from "./RiskRibbon";
import "./RouteCards.css";

interface Props {
  routes: Route[];
  recommendedId: string;
  reason: string;
  selectedId: string;
  onSelect: (id: string) => void;
}

const WORSE_LEVELS = [
  ["no_travel", "No Travel"],
  ["severe", "Severe"],
  ["high", "High"],
] as const;

/** "Severe 50 mi, High 12 mi", or a plain statement that there are none. */
export function riskSummary(route: Route): string {
  const parts = WORSE_LEVELS.flatMap(([key, name]) => {
    const miles = Math.round(route.summary.miles_by_level[key]);
    return miles > 0 ? [`${name} ${miles} mi`] : [];
  });
  return parts.length > 0 ? parts.join(", ") : "No High, Severe or No Travel stretches";
}

export function RouteCards({ routes, recommendedId, reason, selectedId, onSelect }: Props) {
  return (
    <ul className="routes">
      {routes.map((route, index) => {
        const isRecommended = route.id === recommendedId;
        const isSelected = route.id === selectedId;
        const summary = riskSummary(route);
        const unknown = Math.round(route.summary.unknown_miles);
        const arrival = route.checkpoints[route.checkpoints.length - 1]?.eta;

        return (
          <li key={route.id}>
            <button
              type="button"
              className={isSelected ? "route is-selected" : "route"}
              aria-pressed={isSelected}
              onClick={() => onSelect(route.id)}
            >
              <span className="route__letter" aria-hidden="true">
                {routeLetter(index)}
              </span>
              <span className="visually-hidden">Route {routeLetter(index)}</span>

              <span className="route__main">
                <span className="route__headline">
                  <span className="route__time figures">{formatDuration(route.duration_s)}</span>
                  {isRecommended && <span className="route__badge">Recommended</span>}
                </span>
                <span className="route__facts">
                  <span className="figures">{formatMiles(route.distance_mi)}</span>
                  {arrival && <span>Arrives {formatEta(arrival)}</span>}
                </span>
                <RiskRibbon route={route} description={`Risk along the route: ${summary}`} />
                <span className="route__risk">{summary}</span>
                {unknown > 0 && <span className="route__unknown">Weather unknown for {unknown} mi</span>}
                {isRecommended && <span className="route__reason">{reason}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
