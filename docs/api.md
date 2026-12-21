# API reference

Base path `/api`. JSON in, JSON out. No authentication. Analyze requests are limited to 12 per minute per client and place searches to 90 per minute. A limited request gets HTTP 429.

## `GET /api/health`

Returns `{"status": "ok"}`. Used by the host's health check.

## `GET /api/geocode/suggest?q=<text>`

Place suggestions for the origin and destination fields (US only, cached for 10 minutes). `q` is cut to 200 characters.

```json
{ "results": [ { "label": "Chicago, Illinois", "lat": 41.8781, "lng": -87.6298 } ] }
```

A query with no matches returns an empty `results` list, not an error.

## `POST /api/routes/analyze`

Request:

```json
{
  "origin":      { "lat": 41.8781, "lng": -87.6298, "label": "Chicago, IL" },
  "destination": { "lat": 39.7392, "lng": -104.9903, "label": "Denver, CO" },
  "departure": "2026-12-22T08:00:00-05:00",
  "load_lbs": 42000,
  "interval_miles": 25
}
```

| Field | Rule |
|---|---|
| `origin`, `destination` | `lat` -90 to 90, `lng` -180 to 180, `label` optional. They must be at least 0.1 mile apart. |
| `departure` | ISO 8601 **with a timezone offset**. Not more than 5 minutes in the past, and within 14 days (the forecast range). |
| `load_lbs` | Whole number from 1 to 80,000 (gross weight). |
| `interval_miles` | 10, 25 or 50. Defaults to 25. |

Response (trimmed):

```json
{
  "routes": [
    {
      "id": "route-1",
      "distance_mi": 1005.6,
      "duration_s": 50400,
      "geometry": [[-87.63, 41.88], "..."],
      "checkpoints": [
        {
          "index": 0, "lat": 41.8781, "lng": -87.6298, "mile": 0,
          "eta": "2026-12-22T12:00:00Z",
          "level": 0, "level_label": "Low",
          "wind_mph": 9.0, "gust_mph": 14.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0,
          "reasons": []
        }
      ],
      "segments": [ { "level": 0, "coordinates": [[-87.63, 41.88], "..."] } ],
      "summary": {
        "miles_by_level": { "low": 628.7, "moderate": 100.0, "high": 50.0, "severe": 50.0, "no_travel": 175.0 },
        "unknown_miles": 0.0,
        "avg_risk": 1.05
      }
    }
  ],
  "recommended_route_id": "route-3",
  "recommendation_reason": "Fewer Severe miles (0.0 vs 50.0)",
  "heatmap": {
    "start": "2026-12-22T12:00:00Z",
    "hours": 49,
    "points": [ { "lat": 41.88, "lng": -87.63, "risk": [0, 0, 1, "... 49 values"] } ]
  },
  "warnings": [],
  "departure": "2026-12-22T12:00:00Z",
  "load_lbs": 42000,
  "interval_miles": 25
}
```

- `geometry` and `segments[].coordinates` are `[lng, lat]` pairs (GeoJSON order). Geometry is capped at 1,500 points per route.
- `level` is 0 Low, 1 Moderate, 2 High, 3 Severe, 4 No Travel. `null` (checkpoints) or `-1` (heatmap) means the weather is unknown. Unknown is never treated as Low.
- `reasons` lists which conditions set the checkpoint's level, including any load rule that applied.
- `heatmap.risk[h]` is the risk `h` hours after `heatmap.start` (the departure hour in UTC). Hour 0 to 48.
- `warnings` is plain text for the driver: fewer than three distinct routes, unknown weather, or "delay your departure" when every route has No Travel miles.

### Errors

Every error body is `{"error": "<message>"}` (field validation errors are keyed by field name). Messages never contain upstream text, URLs or API keys.

| Status | Meaning |
|---|---|
| 400 | A field failed validation. The body names the field. |
| 422 | TomTom found no truck route between the places. |
| 429 | Rate limit hit. |
| 500 | The server is missing its routing API key. |
| 502 | Routing or weather service failed or returned unusable data. |
| 503 | The routing provider is rate limiting us. Try again in a minute. |
