import { Suspense, lazy, useState } from "react";
import type { AnalyzeRequest } from "./api/types";
import { Results } from "./components/Results";
import { SearchForm } from "./components/SearchForm";
import { useAnalysis } from "./useAnalysis";
import "./App.css";

// MapLibre is large; load it after the form is already usable.
const MapView = lazy(() => import("./components/MapView").then((module) => ({ default: module.MapView })));

export function App() {
  const { state, run, retry } = useAnalysis();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const data = state.status === "success" ? state.data : null;
  const activeId =
    data && data.routes.some((route) => route.id === selectedId) ? selectedId : (data?.recommended_route_id ?? null);

  function handleSubmit(request: AnalyzeRequest) {
    setSelectedId(null);
    run(request);
  }

  return (
    <div className="app">
      <aside className="panel">
        <header className="panel__header">
          <h1>Weather-aware truck routing</h1>
          <p>Compare three routes by weather risk, load and travel time.</p>
        </header>

        <SearchForm onSubmit={handleSubmit} busy={state.status === "loading"} />

        <section className="panel__results" aria-label="Routes">
          <Results state={state} selectedId={activeId} onSelect={setSelectedId} onRetry={retry} />
        </section>

        <footer className="panel__footer">
          Weather data by Open-Meteo.com (CC BY 4.0). Routing by TomTom. Map data from OpenStreetMap
          contributors, served by OpenFreeMap.
        </footer>
      </aside>

      <main className="stage">
        <Suspense fallback={<p className="stage__loading">Loading map</p>}>
          <MapView data={data} selectedId={activeId} onSelect={setSelectedId} />
        </Suspense>
      </main>
    </div>
  );
}
