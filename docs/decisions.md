# Design decisions

The full design is in `docs/superpowers/specs/` and the build plan in `docs/superpowers/plans/`. This page lists the choices a reviewer is most likely to ask about, and why.

## Risk logic

- **Boundaries.** A value exactly on a lower bound belongs to the higher level (25 mph is Moderate). The top edge for rain and snow is strict: exactly 1.00 in/hr rain and 3.0 in/hr snow are Severe, because the brief says "greater than". Wind No Travel is "55 or more".
- **Worst condition wins.** A checkpoint's level is the highest of its wind, rain and snow levels, after the load rules raise the wind level.
- **Unknown is not safe.** Missing weather is `null`, shown grey and reported in the summary. A route with less than 80% known weather ranks last, so a route with no forecast can never win.
- **Gusts are shown, not scored.** The rules in the brief speak of wind speed. Gusts appear in checkpoint details only.

## Recommendation

The brief's order is Severe miles, High miles, average risk, then time. I rank **No Travel miles first**, because a No Travel stretch is worse than any amount of Severe. The rest follows the brief. The reason line compares the winner with the runner-up and names the first criterion that separated them.

## Sampling and ETAs

- ETAs come from the routing provider's own time profile along the road, scaled to the route's length, not from a flat average speed.
- Each checkpoint "owns" the road halfway to its neighbours. Miles by level add up to the route length, with no gaps or overlaps.
- A regular mark within 0.5 mile of the destination is dropped, so the destination is not sampled twice.

## Three distinct routes

TomTom returns up to three alternatives. Routes sharing more than 90% of their road are treated as duplicates. If fewer than three remain, the service tries detours through a point 8% of the trip length off the line, on both sides, and rejects any that take more than 1.6 times the fastest route. If it still cannot find three, it returns what it has with a warning.

## Weather data

- Open-Meteo, batched: points are snapped to a 0.05 degree grid, sent in chunks of 100 with four workers, and cached for 30 minutes. A cross-country trip needs a handful of requests.
- **Backup source.** Open-Meteo's free service limits each caller by address, and a shared host can run out of allowance. When a request is refused after one retry, those locations are fetched from MET Norway instead (no key, one request per location, so slower). MET Norway reports liquid water, so precipitation at or below 1 degree C is treated as snow at a 10:1 ratio. The driver is told when the backup was used. If neither source answers, the stretch is unknown, never Low.
- The heatmap corridor is sampled at the checkpoint spacing (at most 25 miles), so its points share forecasts with checkpoints and add almost no requests.
- The forecast at a checkpoint is the hour nearest the ETA, accepted only within 30 minutes of a data point.
- Open-Meteo reports rain and showers in mm and snowfall in cm. They are converted to inches per hour before the rules apply.

## Heatmap

The server sends all 49 hours for each corridor point once. The map reads one property per hour from a single GeoJSON source, so moving the slider swaps one paint expression and makes no request. Updates are coalesced to one per animation frame.

## Map startup

The basemap tiles come from a free public server and can be slow. To keep the map from looking empty or broken:

1. The style and its tile index are fetched at page load, in parallel with the map code, and passed to MapLibre already combined.
2. A coarse land, lakes and state-border layer is bundled with the app and paints at once. It fades out by zoom 6.5, where the detailed tiles take over.
3. Routes and pins are added when the style is ready, not when every tile has finished.
4. A small service worker keeps tiles, fonts, sprites and the style on the device, so return visits are near instant.

## Statelessness

There is no database. Each request is self-contained, and the only server state is a cache of provider responses. This keeps the free-tier deployment simple and safe to restart at any time.

## Security and cost control

- API keys live only in server environment variables. Upstream error text is never forwarded to the browser.
- Analyze and search are rate limited per client address, because each analysis spends third-party quota.
- Input is validated before any provider call: coordinates, load range, interval choice, departure window.

## Known limits

Forecast resolution is about 10 km. There is no rest-break or hours-of-service modelling. Times display in the browser's time zone. A cross-country analysis takes about 7 seconds, mostly in the two providers.
