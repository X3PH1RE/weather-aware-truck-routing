import type { AnalysisState } from "../useAnalysis";
import { RiskLegend } from "./RiskLegend";
import { RouteCards } from "./RouteCards";
import "./Results.css";

interface Props {
  state: AnalysisState;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRetry: () => void;
}

export function Results({ state, selectedId, onSelect, onRetry }: Props) {
  switch (state.status) {
    case "idle":
      return (
        <p className="results__empty">
          Enter a trip to compare three routes by weather risk. Each route is checked for the conditions your
          truck will meet, at the time it gets there.
        </p>
      );

    case "loading":
      return (
        <div className="results__loading" role="status">
          <p>Analyzing routes. Long trips can take up to 10 seconds.</p>
          <div className="results__bar" aria-hidden="true" />
        </div>
      );

    case "error":
      return (
        <div className="results__error" role="alert">
          <p>{state.error.message}</p>
          <button type="button" className="results__retry" onClick={onRetry}>
            Try again
          </button>
        </div>
      );

    case "success": {
      const { data } = state;
      return (
        <div className="results">
          {data.warnings.map((warning) => (
            <p className="results__warning" key={warning}>
              {warning}
            </p>
          ))}
          <RouteCards
            routes={data.routes}
            recommendedId={data.recommended_route_id}
            reason={data.recommendation_reason}
            selectedId={selectedId ?? data.recommended_route_id}
            onSelect={onSelect}
          />
          <RiskLegend />
        </div>
      );
    }
  }
}
