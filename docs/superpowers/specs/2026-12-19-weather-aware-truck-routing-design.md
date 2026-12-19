# Weather-Aware Truck Routing: Design

Date: 2026-12-19
Status: draft, awaiting approval

## 1. Intent

A truck driver enters an origin, a destination, a departure date/time and a load weight. The app returns three route options, samples weather along each one at the time the truck will actually be there, classifies risk using fixed rules, and recommends the safest route that does not ignore travel time. A map shows every route, its checkpoints, risk levels and ETAs, plus a 0 to 48 hour weather heatmap along the trip corridor.

This is a take-home assessment. Grading weights: 40% route, weather, risk and recommendation correctness; 40% UI, map and heatmap smoothness and performance; 15% code quality; 5% documentation and walkthrough. Deliverables: GitHub repo, hosted app, 5 to 10 minute Loom. The brief says to prioritise correctness and clarity over extra features.

## 2. Goals, non-goals, anti-goals

Goals
- Risk classification that matches the provided thresholds and load rules exactly, with every boundary covered by tests.
- Weather sampled at the ETA of each checkpoint, not at departure time.
- A recommendation that follows the stated priority order and can explain itself.
- A map and heatmap that stay smooth while the slider is dragged.
- A hosted app a reviewer can open and use without setup.

Non-goals
- Accounts, saved trips, a database, authentication.
- Hours-of-service, rest breaks, fuel stops, tolls.
- Live traffic beyond what TomTom already bakes into its durations.
- Native mobile.

Anti-goals (failure even if it technically works)
- Missing weather data silently treated as Low risk.
- The TomTom key reaching the browser or the repo.
- Slider dragging that refetches data or drops frames.
- Risk logic buried in views or UI code where it cannot be tested alone.

## 3. Approaches considered

Routing provider (chosen with the user):
- **A. TomTom truck routing plus a fallback that guarantees three routes. Chosen.** Real truck mode, accepts vehicle weight, one key also covers search and geocoding. Cost: a dedupe/fallback step and dependence on one vendor.
- B. Mapbox. Simpler, but car routing only and alternatives are not guaranteed. Rejected.
- C. Self-hosted OSRM. Too much ops for the value. Rejected.
- OpenRouteService (alternatives capped at 100 km) and Google large vehicle routing (gated access) were ruled out by research.

Weather: Open-Meteo (free, no key, batched, hourly). Non-commercial use with attribution is acceptable for this assessment.

Heatmap delivery:
- **Chosen:** one precomputed GeoJSON of corridor points with 49 hourly risk values each, rendered by a GPU heatmap layer. The slider only changes which property the layer reads, so there are no requests while dragging.
- Rejected: refetching per slider position (slow, wasteful); server-rendered tiles (overbuilt).

## 4. Architecture

Monorepo.

```
backend/    Django 5 + DRF, stateless, no database
frontend/   Vite + React + TypeScript + MapLibre GL JS
docs/       design, plan, README assets
```

Backend modules, each independently testable:
- `risk.py`: pure functions. Thresholds as data tables, `classify_wind/rain/snow`, load escalation, `checkpoint_level`. No I/O.
- `sampling.py`: walk cumulative distance, emit checkpoints every N miles including origin and destination, assign each checkpoint the road miles it owns and its ETA.
- `tomtom_client.py`: search suggestions and truck routing, point extraction, response normalisation.
- `weather_client.py`: Open-Meteo batch fetch, chunking, unit conversion, caching.
- `recommend.py`: ranking and explanation text.
- `views.py` / `serializers.py`: thin HTTP layer with input validation.

Frontend: a search form, route cards, a MapLibre map with route, checkpoint and heatmap layers, and a slider. Checkpoints render as a GeoJSON layer, not as DOM markers.

The browser only talks to our Django API. Django holds the TomTom key.

## 5. API

- `GET /api/geocode/suggest?q=` returns up to 5 `{label, lat, lng}`.
- `POST /api/routes/analyze`
  - Request: `origin`, `destination` (`{lat, lng, label}`), `departure` (ISO 8601 with offset), `load_lbs`, `interval_miles` in {10, 25, 50}, default 25.
  - Validation: departure not in the past and within the 14 day forecast horizon; load between 1 and 80,000 lb; interval from the allowed set.
  - Response: `routes[]` (id, geometry, distance_mi, duration_s, checkpoints[], summary with miles per risk level, average risk, rank explanation), `recommended_route_id`, `recommendation_reason`, `heatmap` (points with 49 hourly risk values, hour 0 is the departure hour), `warnings[]`.

## 6. Core logic

### 6.1 Risk levels
Low 0, Moderate 1, High 2, Severe 3, No Travel 4.

Thresholds (data table in `risk.py`):

| Level | Wind mph | Rain in/hr | Snow in/hr |
|---|---|---|---|
| Low | < 25 | < 0.10 | < 0.5 |
| Moderate | 25 to < 35 | 0.10 to < 0.25 | 0.5 to < 1.0 |
| High | 35 to < 45 | 0.25 to < 0.50 | 1.0 to < 2.0 |
| Severe | 45 to < 55 | 0.50 to 1.00 | 2.0 to 3.0 |
| No Travel | >= 55 | > 1.00 | > 3.0 |

My call on boundaries: lower bound inclusive, except where the brief says ">" (rain > 1.00, snow > 3.0), so exactly 1.00 in/hr rain is Severe. Each boundary value gets a test.

### 6.2 Load rules (wind only, strictly greater-than on weight)
- Wind >= 55: No Travel for any load.
- Wind 45 to 54 and load > 30,000 lb: No Travel.
- Wind 35 to 44 and load > 40,000 lb: Severe.

Checkpoint level = max(adjusted wind level, rain level, snow level). Rain and snow have no load rule.

### 6.3 Weather inputs
Per checkpoint, take the hourly forecast value nearest its ETA. Wind is `wind_speed_10m` (sustained) in mph, which matches the brief's "wind" threshold. Gusts are shown in the popup but do not drive risk (my call). Rain is `rain` plus `showers`, converted mm to inches. Snow is `snowfall` in cm, divided by 2.54 for in/hr. These unit assumptions are covered by tests.

If weather is missing for a checkpoint it is marked `unknown`, excluded from averages, listed in `warnings`, and drawn grey. It is never treated as Low.

### 6.4 Checkpoints, ETAs and owned miles
- Checkpoints every N miles along the route points, plus origin and destination.
- ETA = departure + travel time to that point. Source is the TomTom guidance instructions (`routeOffsetInMeters`, `travelTimeInSeconds`), interpolated linearly between maneuvers (section 9 findings). If guidance is missing, fall back to proportional by distance.
- Each checkpoint owns the road from the midpoint to the previous checkpoint to the midpoint to the next; ends own half an interval. Owned miles sum to route length. "Severe miles" is the sum of owned miles at that level.
- Average risk is the mile-weighted mean of level scores over known checkpoints.

### 6.5 Recommendation
Compare routes by this tuple, smaller is better: (No Travel miles, Severe miles, High miles, average risk, duration). Miles are rounded to 0.1 before comparing.

- "No Travel miles first" is my addition to the brief's order, because No Travel is worse than Severe.
- Weather coverage comes first (my call, added during build): a route with under 80% of its miles covered by known weather ranks after routes with better coverage, so unknown stretches can never make a route look safer. Among routes on the same side of that line, the tuple above applies. The reason text says when coverage decided it.
- If every route contains No Travel miles, still recommend the least bad and add a warning to consider delaying departure.
- The response includes which criterion decided the winner, for example "Fewer Severe miles (0 vs 42)".
- The brief says "balancing"; I follow its explicit priority order strictly, with duration as the final tiebreaker, and say so in the README.

### 6.6 Three routes
Request TomTom with `travelMode=truck`, `maxAlternatives=2` and `vehicleWeight` in kg (with `vehicleCommercial=true`). Drop near-duplicates by geometry overlap. If fewer than three distinct routes remain, synthesise more by routing via offset waypoints, deduping again. If three distinct routes are impossible (short trip), return what exists with a warning.

### 6.7 Heatmap
Corridor points are sampled along all routes about every 10 miles and merged on a 0.05 degree grid. They share one Open-Meteo batch with the checkpoints. Each point gets 49 integer risk values (hour 0 to 48), computed with the same `risk.py` including the load rules. Heatmap hour 0 is the departure hour. This shows conditions at a clock time, independent of where the truck is.

## 7. Frontend behaviour
- Left panel: autosuggest origin and destination, date/time, load (lb), interval selector. Results show three cards with duration, distance, a stacked risk-miles bar and a Recommended badge.
- Map: all routes drawn, selected route emphasised and coloured by risk, checkpoints coloured by level, popup per checkpoint with ETA, wind, rain, snow, level and the rule that triggered it.
- Heatmap: toggle, 0 to 48 hour slider with play, label showing the clock time for the chosen hour. Slider updates are coalesced with `requestAnimationFrame`.
- Times are shown in the browser's timezone and labelled as such (my call, for simplicity).
- Loading, empty and error states for every request. Keyboard-usable form.

## 8. Performance
- One TomTom call and one batched, chunked, concurrent Open-Meteo fetch per analysis.
- Weather cached by snapped coordinate for 30 minutes; TomTom suggest responses cached briefly.
- Checkpoints and heatmap are GPU layers fed by GeoJSON. Large payloads use compact integer arrays for the 49 hourly values.
- Target: analysis of a ~1,000 mile trip returns in a few seconds; slider drag stays at display refresh rate.

## 9. Spike before building (throwaway)
With the TomTom key, call truck routing on a long trip and confirm: how many alternatives return, which fields give per-point time (route sections or guidance offsets), the point format, and the exact weight parameter names. Confirm Open-Meteo field names and units on a live call. Results update this doc.

## 10. Testing
- `risk.py`: table-driven tests at every threshold boundary and every load rule, both sides of each edge.
- Sampling: owned miles sum to route length, ETAs monotonic, endpoints present.
- Recommendation: each tuple position decides a case, NT-first case, all-NT case, tie on everything but duration.
- Clients tested against recorded fixtures, plus a missing-data case.
- API tests for validation errors.
- Frontend: component tests for form and cards; one Playwright smoke test against the hosted app or a local run.
- GitHub Actions runs backend and frontend tests on every PR.

## 11. Delivery
- Hosting (my call): Django on Render (gunicorn, WhiteNoise), frontend on Vercel, CORS locked to the frontend origin. `TOMTOM_API_KEY` is a server env var only; `.env.example` is committed, `.env` is not.
- README: architecture, the rule table above, boundary decisions, how to run, how to test, deployment, known limits.
- Loom outline: problem, risk rules and tests, recommendation demo on two scenarios (calm vs storm), heatmap slider, code tour, tradeoffs.
- Open-Meteo and TomTom attribution in the app footer.

## 12. Left to the builder
Exact basemap (free, no key, such as OpenFreeMap or CARTO), colour palette, component structure, state library choice, chunk sizes and cache backend (local memory is fine).

## 13. Risks
- TomTom may return fewer than three alternatives; mitigated by the fallback in 6.6.
- Free-tier limits; mitigated by caching and snapped coordinates.
- Open-Meteo resolution is coarser than 10 miles, so adjacent checkpoints can share values; stated in the README.

## 14. Provider change (2026-12-20)

HERE was the first choice, but its platform requires billing details before any access, even on the free plan, and the user's card was rejected. Switched to TomTom (freemium, no card): it has a truck travel mode, vehicle weight and `maxAlternatives`, plus search for geocoding. Everything else in this design is unchanged. TomTom's docs disagree on whether the free allowance (about 2,500 requests a day) applies to the current routing product, so the spike checks the dashboard quota too.

## 9a. Spike findings (2026-12-20)

Live calls, Chicago to Denver (about 1,000 miles) and Philadelphia to Pittsburgh.

TomTom routing (`/routing/1/calculateRoute/{lat,lon}:{lat,lon}/json`, key as `key=` query param):
- `travelMode=truck`, `maxAlternatives=2`, `vehicleCommercial=true`, `vehicleWeight` (kg) and `departAt` (ISO) were all accepted. A long trip returned three distinct routes natively (1,618 / 1,873 / 2,154 km), so the via-waypoint fallback only matters for short trips or when fewer come back.
- `routes[i].summary` has `lengthInMeters`, `travelTimeInSeconds` (with traffic), `trafficDelayInSeconds`, `departureTime`, `arrivalTime`. Geometry is `routes[i].legs[0].points` as `{latitude, longitude}` objects, so no polyline decoding is needed.
- `instructionsType=coded` gives `routes[i].guidance.instructions[]` with cumulative `routeOffsetInMeters` and `travelTimeInSeconds`. On all three routes they were monotonic and the last entry matched the summary exactly. They are sparse on highways (up to about 1,000 km between maneuvers), so ETAs are linear between maneuvers. This is a stated limitation.
- The final few points of a route can be reported with `travelMode: other` in `sections`. We do not use sections.
- Rate limit headers are not returned; the quota is visible in the TomTom dashboard.

TomTom search (`/search/2/search/{query}.json`, `typeahead=true`, `countrySet=US`): results have `address.freeformAddress` for the label and `position.lat` / `position.lon`.

Open-Meteo (`/v1/forecast`):
- Multiple locations return a JSON list, one object per location. Hourly `time` strings have no offset and are UTC when `timezone=UTC`.
- Units with `wind_speed_unit=mph`: wind `mp/h`, rain and showers `mm`, snowfall `cm`, as assumed.
- `forecast_days` starts at 00:00 UTC today, so it cannot cover a departure several days out cheaply. The client uses `start_date` and `end_date` instead, spanning the earliest to latest ETA and the 48 hour heatmap window, capped at the 16 day horizon.
- No null values appeared in this sample; the client still guards against them.

Fixtures (downsampled, no secrets) are in `backend/tests/fixtures/`.
