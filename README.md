# Weather-Aware Truck Routing

A truck driver enters an origin, a destination, a departure time and a load weight. The app returns three route options, checks the weather at the truck's estimated arrival at each checkpoint, scores the risk, and recommends the safest route. A heatmap with a 0 to 48 hour forecast slider shows how conditions along the corridor change.

Live app: https://spotter-eight-steel.vercel.app
Storm demo (simulated weather, labelled on screen): https://spotter-eight-steel.vercel.app/?demo=storm

The API runs on Render's free tier, so the first request after a quiet period can take a while. A long trip takes 10 to 30 seconds to analyze, and up to a minute if the weather service is busy and the backup source is needed.

## How it works

1. **Routes.** TomTom Routing returns up to three truck routes (`travelMode=truck`, with the load weight). If TomTom returns fewer than three distinct routes, detour via-points fill the gap. Near-duplicates (more than 90% shared road) are dropped, and the response says when fewer than three distinct routes exist.
2. **Checkpoints.** A checkpoint is placed every 10, 25 or 50 miles (your choice) along each route. Each gets an ETA from the route's own time profile.
3. **Weather.** Open-Meteo hourly forecasts (wind, rain, snowfall) are read at the hour nearest each checkpoint's ETA. Locations are snapped to a 0.05 degree grid and batched, so a cross-country trip needs a handful of requests.
4. **Risk.** Each checkpoint takes the worst of its wind, rain and snow levels, after the load rules below. Missing data is shown as Unknown. It is never treated as Low.
5. **Recommendation.** Routes are ranked by, in order: fewest No Travel miles, fewest Severe miles, fewest High miles, lowest average risk, shortest time. A route with under 80% known weather is ranked last. The reason line compares the winner with the runner-up.
6. **Heatmap.** The corridor is sampled every 10 miles. The server sends 49 hourly risk values per point once. The slider only swaps a paint expression on the map, so scrubbing makes no network calls.

### Risk rules

| Level | Wind mph | Rain in/hr | Snow in/hr |
|---|---|---|---|
| Low | under 25 | under 0.10 | under 0.5 |
| Moderate | 25 to 34 | 0.10 to 0.25 | 0.5 to 1.0 |
| High | 35 to 44 | 0.25 to 0.50 | 1.0 to 2.0 |
| Severe | 45 to 54 | 0.50 to 1.00 | 2.0 to 3.0 |
| No Travel | 55 or more | over 1.00 | over 3.0 |

Load rules: wind of 55 mph or more is No Travel for any load. Wind of 45 to 54 mph with a load over 30,000 lb is No Travel. Wind of 35 to 44 mph with a load over 40,000 lb is Severe.

Boundary decisions: a value exactly on a lower bound belongs to the higher level (25 mph is Moderate). Rain of exactly 1.00 in/hr is Severe and snow of exactly 3.0 in/hr is Severe, so No Travel needs to be strictly above. Wind speed uses the 10 m hourly mean. Gusts are shown in checkpoint details but do not change the risk level.

## Architecture

```
frontend/  React 19, TypeScript, Vite, MapLibre GL (OpenFreeMap basemap, no key)
backend/   Django 5 + DRF, stateless (no database), in-memory cache
  routing/risk.py          thresholds and load rules (pure functions)
  routing/sampling.py      checkpoints, ETAs, owned miles per checkpoint
  routing/recommend.py     ranking and summaries
  routing/tomtom_client.py routing and place search
  routing/route_service.py three distinct routes
  routing/weather_client.py Open-Meteo batching, snapping, caching
  routing/heatmap.py       49-hour corridor grid
  routing/analysis.py      one call that builds the whole response
```

API: `POST /api/routes/analyze`, `GET /api/geocode/suggest?q=`, `GET /api/health`. Full request and response shapes are in [docs/api.md](docs/api.md). Upstream errors are mapped to plain messages, and upstream text and API keys are never passed to the browser.

The browser side is split the same way:

```
frontend/src/
  api/         typed client and response types
  lib/         pure helpers: risk levels, formatting, validation, route maths
  components/  form, route cards, results states, heatmap control, map shell
  map/         MapLibre code: style loading, layers, and three hooks
               (useMapInstance, useRouteOverlay, useHeatLayer)
  useAnalysis.ts, useTimeline.ts   state for the analysis and the forecast clock
frontend/e2e/  Playwright smoke tests (API mocked)
```

Why things are built this way, including the ranking tweak and the map startup work, is written down in [docs/decisions.md](docs/decisions.md).

Weather comes from Open-Meteo. If it refuses a request, the same locations are fetched from MET Norway, with snowfall estimated from temperature, and the app says so. Set `WEATHER_USER_AGENT` to name your deployment to MET Norway (optional).

## Run it locally

Needs Python 3.12+ and Node 22+, and a free TomTom API key (Routing and Search).

```bash
# backend
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                # then set TOMTOM_API_KEY
python manage.py runserver

# frontend, in a second terminal
cd frontend
npm ci
npm run dev                                         # http://localhost:5173, /api is proxied to :8000
```

## Storm demo

Live weather is usually calm, so the app ships a saved demo: open `http://localhost:5173/?demo=storm`. It shows real Chicago to Denver routes with a simulated winter storm crossing the Plains, so every risk level and the moving heatmap are visible. It is labelled as simulated on screen. To rebuild it (needs a TomTom key), run `python scripts/make_demo.py` from `backend/`.

## Tests

```bash
cd backend && ruff check . && pytest
cd frontend && npm test && npm run build && npm run e2e
```

The backend suite never calls a real provider. It runs on recorded fixtures, so it passes without an API key. The end-to-end test drives the real UI in a browser with the API mocked (`npm run e2e`; it needs Chrome locally). CI runs all of it on every pull request.

## Deploy

- **API on Render:** create a Blueprint from `render.yaml`. Set `TOMTOM_API_KEY`, `ALLOWED_HOSTS` (the Render hostname) and `ALLOWED_ORIGINS` (the Vercel URL, no trailing slash). `NUM_PROXIES=1` is already in the blueprint so per-IP rate limits (12 analyses and 90 searches per minute) see the real client address.
- **Frontend on Vercel:** set the project root to `frontend` and add `VITE_API_URL` with the Render URL.

## Known limits

- Forecast resolution is Open-Meteo's grid (about 10 km), so very local storms can be missed.
- Weather is available up to 15 days ahead, and departures are limited to 14 days.
- No rest breaks or hours-of-service rules: ETAs assume continuous driving.
- Times display in the browser's time zone, not the destination's.
- A cross-country analysis takes about 7 seconds, mostly waiting on TomTom and Open-Meteo.
- The free Render tier sleeps when idle, so the first request after a pause is slow.

## Attributions

Weather data by [Open-Meteo.com](https://open-meteo.com/) and, as a backup source, [MET Norway](https://api.met.no/) (both CC BY 4.0). Routing and search by TomTom. Map data from OpenStreetMap contributors, served by OpenFreeMap.
