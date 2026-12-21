import { Suspense, lazy, useEffect, useState } from "react";
import type { AnalyzeRequest } from "./api/types";
import { HeatmapControl } from "./components/HeatmapControl";
import { Results } from "./components/Results";
import { SearchForm } from "./components/SearchForm";
import { useAnalysis } from "./useAnalysis";
import { useTimeline } from "./useTimeline";
import "./App.css";

// MapLibre is large; load it after the form is already usable.
const MapView = lazy(() => import("./components/MapView").then((module) => ({ default: module.MapView })));

export function App() {
  const { state, run, retry, showSaved } = useAnalysis();
  const demo = new URLSearchParams(window.location.search).get("demo") === "storm";
  const [demoError, setDemoError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [heatVisible, setHeatVisible] = useState(true);

  useEffect(() => {
    if (!demo) return;
    fetch("/demo/storm.json")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("demo missing"))))
      .then((saved) => showSaved(saved))
      .catch(() => setDemoError(true));
  }, [demo, showSaved]);

  const data = state.status === "success" ? state.data : null;
  const timeline = useTimeline(data?.heatmap.hours ?? 49, 700);
  const { reset: resetTimeline } = timeline;
  useEffect(() => resetTimeline(), [data, resetTimeline]);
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

        {demo && (
          <p className="panel__demo" role="note">
            {demoError
              ? "The storm demo could not be loaded."
              : "Demo: a simulated winter storm on real routes, Chicago to Denver at 42,000 lb. This is not live weather."}{" "}
            <a href={window.location.pathname}>Exit demo</a>
          </p>
        )}

        <SearchForm onSubmit={handleSubmit} busy={state.status === "loading"} />

        <section className="panel__results" aria-label="Routes">
          <Results state={state} selectedId={activeId} onSelect={setSelectedId} onRetry={retry} />
        </section>

        <footer className="panel__footer">
          Weather data by Open-Meteo.com and, as a backup, MET Norway (both CC BY 4.0). Routing by TomTom.
          Map data from OpenStreetMap contributors, served by OpenFreeMap.
        </footer>
      </aside>

      <main className="stage">
        <Suspense fallback={<p className="stage__loading">Loading map</p>}>
          <MapView
            data={data}
            selectedId={activeId}
            onSelect={setSelectedId}
            heat={{ visible: heatVisible, hour: timeline.hour }}
          />
        </Suspense>
        {data && (
          <HeatmapControl
            heatmap={data.heatmap}
            hour={timeline.hour}
            playing={timeline.playing}
            visible={heatVisible}
            onHourChange={timeline.setHour}
            onTogglePlay={timeline.togglePlay}
            onToggleVisible={() => {
              if (heatVisible && timeline.playing) timeline.togglePlay();
              setHeatVisible(!heatVisible);
            }}
          />
        )}
      </main>
    </div>
  );
}
