# Weather-Aware Truck Routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A React + Django app that returns three truck routes, classifies weather risk at each ETA-timed checkpoint, recommends the safest route, and shows routes, checkpoints and a 0 to 48 hour heatmap on a map.

**Architecture:** Stateless Django REST backend holds the TomTom key and all logic (pure `risk`, `sampling`, `recommend` modules, thin HTTP clients for TomTom and Open-Meteo). A Vite React TypeScript frontend renders everything with MapLibre GPU layers; the heatmap ships 49 precomputed hourly risk values per point so the slider never refetches.

**Tech Stack:** Python 3.12, Django 5, DRF, pytest, ruff, requests; Node 20, Vite, React, TypeScript, MapLibre GL JS, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-weather-aware-truck-routing-design.md`

## Global Constraints

- Levels: Low 0, Moderate 1, High 2, Severe 3, No Travel 4.
- Wind mph: <25 Low, 25 to <35 Moderate, 35 to <45 High, 45 to <55 Severe, >=55 No Travel.
- Rain in/hr: <0.10 Low, 0.10 to <0.25 Moderate, 0.25 to <0.50 High, 0.50 to 1.00 Severe, >1.00 No Travel.
- Snow in/hr: <0.5 Low, 0.5 to <1.0 Moderate, 1.0 to <2.0 High, 2.0 to 3.0 Severe, >3.0 No Travel.
- Load rules (wind only, weight strictly greater than): wind 45 to 54 and load >30,000 lb is No Travel; wind 35 to 44 and load >40,000 lb is Severe.
- Checkpoint level = max(adjusted wind, rain, snow). Missing weather is `None`, never Low.
- Ranking tuple, smaller wins: (No Travel miles, Severe miles, High miles, average risk, duration_s); miles rounded to 0.1.
- Interval choices 10, 25, 50 (default 25). Load 1 to 80,000 lb. Departure not in the past, within 14 days.
- Snowfall cm divided by 2.54 for in/hr; rain = `rain` + `showers` mm divided by 25.4; wind from `wind_speed_10m` in mph.
- TomTom key only in server env (`TOMTOM_API_KEY`); `.env` gitignored, `.env.example` committed.
- No em dashes in docs or copy. No co-author or Claude attribution in commits or PRs.
- Git flow: one branch per task off `main`, named `feat/<task-slug>`, PR to `main`, squash merge, delete branch. No `dev` branch.

## Review Focus

1. Trip shorter than the interval, or origin equal to destination: still yields origin and destination checkpoints, owned miles sum to route length (Task 3).
2. ETA beyond the forecast window (long trips, late departures): checkpoint is `unknown` with a warning, not clamped to the last hour (Task 7).
3. Open-Meteo returns `null` entries or a chunk fails: affected checkpoints `unknown`, others unaffected (Task 7).
4. TomTom returns one or two routes, or duplicates: fallback yields distinct routes or a warning, never duplicated routes presented as options (Task 6).
5. Geocode with no results, TomTom 429 or 5xx: friendly 4xx/5xx JSON error, no stack trace, UI shows a retryable message (Tasks 6, 8, 11).

---

## File Structure

```
backend/
  manage.py, pyproject.toml, .env.example
  config/            settings.py, urls.py
  routing/
    risk.py          thresholds, Level, Weather, Assessment, assess()
    sampling.py      haversine, build_checkpoints(), eta_at()
    recommend.py     summarize_route(), rank_routes()
    tomtom_client.py   suggest(), fetch_routes(), RawRoute
    route_service.py get_routes() (dedupe + via-waypoint fallback)
    weather_client.py fetch_hourly(), weather_at()
    heatmap.py       build_heatmap()
    analysis.py      analyze() orchestrator
    views.py, serializers.py, urls.py
  tests/             one test file per module, fixtures/ for recorded JSON
frontend/
  src/api/           client.ts, types.ts
  src/components/    SearchForm, RouteCards, MapView, HeatmapControl, Footer
  src/map/           layers.ts (sources, layers, colours), useMapData.ts
  src/lib/           risk.ts (level names/colours), format.ts
.github/workflows/ci.yml
```

---

### Task 1: Backend scaffold

**Files:** Create `backend/` skeleton above, `backend/pyproject.toml`, `backend/.env.example`, `backend/tests/test_health.py`.

**Interfaces:** Produces `GET /api/health` returning `{"status": "ok"}`; settings read `TOMTOM_API_KEY`, `ALLOWED_ORIGINS`, `DJANGO_SECRET_KEY`, `DEBUG` from env.

- [ ] **Step 1: Write failing test** `test_health_ok`: `client.get("/api/health")` is 200 with `{"status": "ok"}`.
- [ ] **Step 2: Run** `cd backend && python -m pytest tests/test_health.py -v`; expect FAIL (no project).
- [ ] **Step 3: Scaffold** Django project `config`, app `routing`, DRF, `django-cors-headers`, WhiteNoise, gunicorn, locmem cache; ruff config in `pyproject.toml`; `.env.example` lists the four vars with no real values.
- [ ] **Step 4: Run** the test and `ruff check .`; expect PASS and clean.
- [ ] **Step 5: Commit** on `feat/backend-scaffold`, open PR to `main`, squash merge.

### Task 2: Risk engine

**Files:** Create `backend/routing/risk.py`, `backend/tests/test_risk.py`.

**Interfaces:** Produces
```python
class Level(IntEnum): LOW=0; MODERATE=1; HIGH=2; SEVERE=3; NO_TRAVEL=4
@dataclass(frozen=True) class Weather: wind_mph: float; rain_in_hr: float; snow_in_hr: float; gust_mph: float | None = None
@dataclass(frozen=True) class Assessment: level: Level; wind: Level; rain: Level; snow: Level; reasons: tuple[str, ...]
def classify_wind(mph: float) -> Level
def classify_rain(in_hr: float) -> Level
def classify_snow(in_hr: float) -> Level
def assess(weather: Weather, load_lbs: int) -> Assessment
```
Thresholds live in module-level tables, not in `if` chains.

- [ ] **Step 1: Write failing tests**, parametrised at both sides of every edge: wind `24.9→LOW, 25→MODERATE, 34.9→MODERATE, 35→HIGH, 44.9→HIGH, 45→SEVERE, 54.9→SEVERE, 55→NO_TRAVEL`; rain `0.099→LOW, 0.10→MODERATE, 0.25→HIGH, 0.50→SEVERE, 1.00→SEVERE, 1.01→NO_TRAVEL`; snow `0.4→LOW, 0.5→MODERATE, 1.0→HIGH, 2.0→SEVERE, 3.0→SEVERE, 3.01→NO_TRAVEL`.
- [ ] **Step 2: Write failing load tests**: wind 50 with load 30,000 is SEVERE and with 30,001 is NO_TRAVEL; wind 40 with 40,000 is HIGH and with 40,001 is SEVERE; wind 55 with load 1 is NO_TRAVEL; wind 40 with 45,000 plus rain 0.3 is SEVERE and its `reasons` mention the load rule; rain 0.6 with load 80,000 stays SEVERE (no load effect); `assess` level equals max of components.
- [ ] **Step 3: Run** `python -m pytest tests/test_risk.py -v`; expect FAIL.
- [ ] **Step 4: Implement** per the interfaces; `reasons` holds human strings such as `"Wind 40 mph with 45,000 lb load: Severe"`.
- [ ] **Step 5: Run** tests; expect all PASS. Commit on `feat/risk-engine`, PR, merge.

### Task 3: Checkpoint sampling and owned miles

**Files:** Create `backend/routing/sampling.py`, `backend/tests/test_sampling.py`.

**Interfaces:** Produces
```python
Profile = list[tuple[float, float]]  # (cumulative_mile, cumulative_seconds), monotonic
@dataclass(frozen=True) class Checkpoint: index: int; lat: float; lng: float; mile: float; eta: datetime; owned_miles: float
def haversine_miles(a: tuple[float, float], b: tuple[float, float]) -> float
def route_length_miles(points: list[tuple[float, float]]) -> float
def eta_at(profile: Profile, mile: float, departure: datetime) -> datetime
def build_checkpoints(points: list[tuple[float, float]], profile: Profile, departure: datetime, interval_miles: int) -> list[Checkpoint]
```

- [ ] **Step 1: Write failing tests**: straight 100 mile line at 25 mile interval gives miles `[0,25,50,75,100]`; owned miles sum to route length within 0.01 and ends own half intervals (12.5); 60 mile route at interval 25 gives `[0,25,50,60]` with owned sums equal 60; route shorter than interval (8 miles) gives two checkpoints (origin, destination); zero-length route gives one checkpoint with `owned_miles == 0`; ETAs strictly non-decreasing; `eta_at` interpolates linearly between profile entries.
- [ ] **Step 2: Run** `python -m pytest tests/test_sampling.py -v`; expect FAIL.
- [ ] **Step 3: Implement.** Walk cumulative haversine distance, interpolate lat/lng on the segment, always append the destination. Owned miles run midpoint to midpoint.
- [ ] **Step 4: Run** tests; expect PASS. Commit on `feat/sampling`, PR, merge.

### Task 4: Route summary and recommendation

**Files:** Create `backend/routing/recommend.py`, `backend/tests/test_recommend.py`.

**Interfaces:** Consumes `Level`, `Checkpoint`. Produces
```python
@dataclass(frozen=True) class RouteSummary: route_id: str; miles_by_level: dict[Level, float]; unknown_miles: float; avg_risk: float; duration_s: int
def summarize_route(route_id: str, checkpoints: list[Checkpoint], levels: list[Level | None], duration_s: int) -> RouteSummary
def rank_routes(summaries: list[RouteSummary]) -> tuple[str, str]  # (winner route_id, reason)
```
Average risk is mile-weighted over known checkpoints; `unknown` checkpoints (None) count only in `unknown_miles`.

- [ ] **Step 1: Write failing tests**: one test per tuple position where only that position differs (No Travel, Severe, High, avg risk, duration) and the expected winner and a reason naming the criterion (for example `"Fewer Severe miles (0.0 vs 42.5)"`); a case where fewer Severe beats fewer High; all routes with No Travel still returns the least bad; identical risk, shorter duration wins; unknown miles excluded from average; miles within 0.04 of each other are treated as equal (rounding to 0.1).
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement** using a sort key tuple per Global Constraints; reason is built from the first position where winner and runner-up differ.
- [ ] **Step 4: Run**; expect PASS. Commit on `feat/recommendation`, PR, merge.

### Task 5: Spike TomTom and Open-Meteo (throwaway, needs the TomTom key)

**Files:** Create `backend/spike/spike.py` (not committed), save sanitised responses to `backend/tests/fixtures/`.

- [x] **Step 1 (done, see spec section 9):** Put the key in `backend/.env`. Call TomTom `calculateRoute` for a ~1,000 mile trip with `travelMode=truck`, `maxAlternatives=2`, `vehicleCommercial=true`, `vehicleWeight` in kg, `routeRepresentation=polyline`, `computeTravelTimeFor=all`, and `instructionsType=coded` to get route offsets with travel times.
- [ ] **Step 2:** Record: how many routes returned; whether guidance offsets or sections give per-point travel time (else interpolate by distance); point format; the exact weight parameter name and effect.
- [ ] **Step 3:** Call Open-Meteo with 3 points, `hourly=wind_speed_10m,wind_gusts_10m,rain,showers,snowfall`, `wind_speed_unit=mph`, `start_date`/`end_date`, `timezone=UTC`; record field names, units, and whether nulls appear.
- [ ] **Step 4:** Save trimmed responses as `tests/fixtures/tomtom_routes.json`, `tomtom_search.json`, `open_meteo.json`. Update the design doc section 9 and 6.4 with findings on a `docs/spike-findings` branch, PR, merge. Delete `spike/`.

### Task 6: TomTom client and three-route service

**Files:** Create `backend/routing/tomtom_client.py`, `backend/routing/route_service.py`, tests `test_tomtom_client.py`, `test_route_service.py`.

**Interfaces:** Consumes `Profile`, `haversine_miles`. Produces
```python
@dataclass(frozen=True) class Place: label: str; lat: float; lng: float
@dataclass(frozen=True) class RawRoute: id: str; points: list[tuple[float, float]]; profile: Profile; distance_mi: float; duration_s: int
class UpstreamError(Exception): status: int; message: str
def suggest(query: str) -> list[Place]
def fetch_routes(origin: tuple[float, float], dest: tuple[float, float], departure: datetime, gross_weight_lb: int, alternatives: int = 2, via: list[tuple[float, float]] | None = None) -> list[RawRoute]
def overlap_ratio(a: list[tuple[float, float]], b: list[tuple[float, float]]) -> float
def get_routes(origin, dest, departure, gross_weight_lb) -> tuple[list[RawRoute], list[str]]  # routes (up to 3), warnings
```
HTTP is called through one `_get(url, params)` function so tests patch a single seam.

- [ ] **Step 1: Write failing tests** against the fixtures: `fetch_routes` extracts the points and builds a monotonic profile; `suggest` maps items and returns `[]` for no results; TomTom 429 and 500 raise `UpstreamError`; `get_routes` with three distinct routes returns them with no warnings; with two routes triggers one via-waypoint call and returns three; when the fallback returns only duplicates, returns two routes plus a warning (never duplicates); `overlap_ratio` is above 0.9 for identical lines and below 0.5 for disjoint lines; routes above 0.9 overlap are dropped.
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement** using the field names confirmed in Task 5. Fallback waypoint is the route midpoint offset perpendicular by about 8 percent of trip length, tried on both sides.
- [ ] **Step 4: Run**; expect PASS. Commit on `feat/tomtom-routing`, PR, merge.

### Task 7: Weather client

**Files:** Create `backend/routing/weather_client.py`, `backend/tests/test_weather_client.py`.

**Interfaces:** Consumes `Weather`. Produces
```python
@dataclass(frozen=True) class HourlySeries: times: list[datetime]; wind_mph: list[float | None]; gust_mph: list[float | None]; rain_in: list[float | None]; snow_in: list[float | None]
def snap(lat: float, lng: float) -> tuple[float, float]   # rounds to 0.05 degrees
def fetch_hourly(points: list[tuple[float, float]], start: datetime, end: datetime) -> dict[tuple[float, float], HourlySeries | None]
def weather_at(series: HourlySeries | None, when: datetime) -> Weather | None
```

- [ ] **Step 1: Write failing tests**: unit conversion (rain 2.54 mm gives 0.1 in; showers added; snowfall 2.54 cm gives 1.0 in); `snap(40.123, -75.987)` equals `(40.1, -76.0)`; points are deduped by snap and chunked at 100 per request (assert the call count for 250 distinct points); one failing chunk yields `None` for its points only; `weather_at` picks the nearest hour, returns `None` when `when` is more than 30 minutes beyond the last hour or before the first (an hourly value covers the half hour either side), and `None` when the chosen hour has any null wind, rain or snow value; results cached for 30 minutes (second call makes no HTTP request).
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement** with concurrent chunk fetches (thread pool of 4) and Django cache keyed by snapped coordinate.
- [ ] **Step 4: Run**; expect PASS. Commit on `feat/weather-client`, PR, merge.

### Task 8: Analysis service, heatmap and API

**Files:** Create `backend/routing/heatmap.py`, `analysis.py`, `serializers.py`, `views.py`, `urls.py`; tests `test_heatmap.py`, `test_analysis.py`, `test_api.py`.

**Interfaces:** Consumes everything above. Produces
```python
def build_heatmap(corridor_points: list[tuple[float, float]], series: dict, departure: datetime, load_lbs: int) -> list[dict]  # [{"lat","lng","risk":[49 ints, -1 for unknown]}]
def analyze(req: AnalyzeRequest) -> dict   # response shape from spec section 5
```
Endpoints: `GET /api/geocode/suggest`, `POST /api/routes/analyze` (shape in spec section 5). `UpstreamError` becomes JSON `{"error": str}` with 502 (429 maps to 503 with retry hint).

- [ ] **Step 1: Write failing tests**: `build_heatmap` returns 49 values per point, departure hour is index 0, and a point with a wind of 60 mph is 4 at every hour; unknown hours are -1; `analyze` with mocked clients returns three routes, a `recommended_route_id`, per-checkpoint `{lat,lng,mile,eta,level,wind_mph,rain_in_hr,snow_in_hr,reasons}`, and a warning when a checkpoint is unknown; a trip with an ETA past the forecast marks those checkpoints `unknown`; API validation rejects past departure, load 0, load 80,001, interval 30, departure 15 days out, each with 400 and a field-level message; upstream failure returns the JSON error.
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement.** One batched weather fetch over the union of checkpoint and corridor points (corridor sampled about every 10 miles, merged on the snap grid).
- [ ] **Step 4: Run** the full backend suite with `python -m pytest -q`; expect PASS. Commit on `feat/analyze-api`, PR, merge.

### Task 9: Frontend scaffold and API client

**Files:** Create `frontend/` (Vite React TS), `src/api/types.ts`, `src/api/client.ts`, `src/lib/risk.ts`, `src/lib/format.ts`, tests `src/lib/risk.test.ts`, `src/api/client.test.ts`.

**Interfaces:** Produces `types.ts` mirroring the analyze response (`Route`, `Checkpoint`, `HeatmapPoint`, `AnalyzeResponse`); `analyze(req): Promise<AnalyzeResponse>`; `suggest(q): Promise<Place[]>`; `LEVELS: {name, colour}[]` indexed 0 to 4 plus unknown; `formatEta(iso): string`. Dev server proxies `/api` to Django; `VITE_API_URL` for production.

- [ ] **Step 1: Write failing tests**: `LEVELS[4].name === "No Travel"`; `formatEta` renders local time with a timezone label; `analyze` surfaces the server `error` text in a thrown `ApiError`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run`; expect FAIL.
- [ ] **Step 3: Scaffold and implement.** Palette must be distinguishable for colour-blind users (use a sequential scale plus distinct dark grey for No Travel and light grey for unknown).
- [ ] **Step 4: Run** tests and `npm run build`; expect PASS. Commit on `feat/frontend-scaffold`, PR, merge.

### Task 10: Search form

**Files:** Create `src/components/SearchForm.tsx`, `SearchForm.test.tsx`.

**Interfaces:** Consumes `suggest`. Produces `<SearchForm onSubmit={(req: AnalyzeRequest) => void} busy={boolean} />`.

- [ ] **Step 1: Write failing tests**: submit is disabled until both places are chosen from suggestions; load below 1 or above 80,000 shows an inline error; departure in the past shows an error; interval selector offers 10, 25, 50 with 25 selected; suggestions are debounced (one call for fast typing); a suggest failure shows an inline retry message.
- [ ] **Step 2: Run**; expect FAIL. **Step 3: Implement** as an accessible form (labels, combobox roles, keyboard selection). **Step 4: Run**; expect PASS.
- [ ] **Step 5:** Commit on `feat/search-form`, PR, merge.

### Task 11: Map, routes and checkpoints

**Files:** Create `src/map/layers.ts`, `src/components/MapView.tsx`, `src/components/RouteCards.tsx`, `src/App.tsx` wiring, tests `RouteCards.test.tsx`, `layers.test.ts`.

**Interfaces:** Consumes `AnalyzeResponse`. Produces `routesToGeoJSON(routes)`, `checkpointsToGeoJSON(route)` (pure, tested); `<RouteCards routes recommendedId selectedId onSelect />`; `<MapView data selectedId />`.

- [ ] **Step 1: Write failing tests**: `checkpointsToGeoJSON` gives one feature per checkpoint with `level` and `eta` properties; cards render duration, distance, a stacked risk-miles bar summing to route length, and a Recommended badge on the right card with the reason text; selecting a card changes `selectedId`; an API error renders a retryable message and the form stays editable.
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement.** All routes drawn, selected route emphasised and coloured by segment risk; checkpoints are one circle layer coloured by `level`; click opens a popup with ETA, wind, rain, snow, level and reasons; fit bounds on new results; basemap is a free no-key style.
- [ ] **Step 4: Run** tests and `npm run build`; expect PASS. Commit on `feat/map-and-routes`, PR, merge.

### Task 12: Heatmap layer and slider

**Files:** Create `src/components/HeatmapControl.tsx`, extend `layers.ts`, tests `HeatmapControl.test.tsx`, `layers.test.ts`.

**Interfaces:** Produces `heatmapToGeoJSON(points)` giving properties `r0` to `r48`; `heatmapWeightExpr(hour: number)` returning a MapLibre expression reading `["get", "r" + hour]`; `<HeatmapControl hour onChange playing onTogglePlay baseTime />`.

- [ ] **Step 1: Write failing tests**: `heatmapToGeoJSON` maps -1 to 0 weight and 4 to max; `heatmapWeightExpr(12)` reads `r12`; slider spans 0 to 48, shows the clock time for the chosen hour; play advances one hour per step and stops at 48; changes are applied once per animation frame during a drag (spy on the layer update).
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement.** One source, one heatmap layer, slider changes `setPaintProperty("heatmap-weight", ...)` only. Heatmap toggle hides the layer without removing it.
- [ ] **Step 4: Run**; expect PASS. Manually drag the slider on a 1,000 mile result and confirm no network calls and no dropped frames in the browser performance panel. Commit on `feat/heatmap`, PR, merge.

### Task 13: CI, end-to-end smoke test, deployment

**Files:** Create `.github/workflows/ci.yml`, `frontend/e2e/smoke.spec.ts`, `render.yaml`, frontend deploy config.

- [ ] **Step 1: Write the smoke test**: with the API mocked at the network layer, fill the form, submit, see three cards, a Recommended badge, checkpoint popups, and the heatmap slider changing its label.
- [ ] **Step 2:** CI runs `ruff`, `pytest`, `vitest`, `npm run build` on every PR; Playwright runs on PRs to `main`.
- [ ] **Step 3:** Deploy Django to Render (gunicorn, WhiteNoise, env `TOMTOM_API_KEY`, `ALLOWED_ORIGINS`) and the frontend to Vercel (`VITE_API_URL`); run the smoke test against the hosted URL manually.
- [ ] **Step 4:** Commit on `feat/ci-deploy`, PR, merge once CI is green.

### Task 14: Documentation and walkthrough prep

**Files:** Modify `README.md`; create `docs/walkthrough-outline.md`.

- [ ] **Step 1:** README covers purpose, live URL, architecture diagram, the rule table and boundary decisions, recommendation logic and its strict priority order, setup and test commands, deployment, known limits (Open-Meteo resolution, no breaks or HOS, browser timezone), and API attributions.
- [ ] **Step 2:** Walkthrough outline: problem, risk rules and their tests, a calm versus storm recommendation demo, heatmap slider, code tour, tradeoffs; target 7 to 8 minutes.
- [ ] **Step 3:** Verify from a clean clone: follow the README setup literally, run all test suites, load the hosted app. Commit on `docs/readme`, PR, merge. Make the repo public or share access as the assessment requires.

---

## Self-Review Notes

- Spec coverage: sections 4 to 8 map to Tasks 1 to 12; section 9 is Task 5; sections 10 and 11 are Tasks 13 and 14.
- Types checked across tasks: `Level`, `Weather`, `Checkpoint`, `Profile`, `RawRoute`, `HourlySeries`, `RouteSummary` names and signatures are defined once and reused.
- Task 5 gates Tasks 6 and 7 field names; Tasks 2 to 4 need no key and can proceed first.
