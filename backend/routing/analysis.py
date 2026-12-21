"""Orchestrates one analysis: routes, checkpoints, weather, risk, recommendation, heatmap."""

from dataclasses import dataclass
from datetime import datetime, timedelta

from .heatmap import HEATMAP_HOURS, build_heatmap, iso_utc
from .recommend import RouteSummary, rank_routes, summarize_route
from .risk import Assessment, Level, assess
from .route_service import get_routes
from .sampling import Checkpoint, LatLng, RoutePath, build_checkpoints
from .tomtom_client import Place, RawRoute
from .weather_client import HourlySeries, fetch_hourly, snap, weather_at

# The heatmap reuses the checkpoint locations, so it adds almost no weather requests. The weather
# service limits requests per caller, and every extra location counts against that limit.
MAX_CORRIDOR_STEP_MILES = 25.0
GEOMETRY_MAX_POINTS = 1500
MIN_GEOMETRY_STEP_MILES = 0.1


@dataclass(frozen=True)
class AnalyzeRequest:
    origin: Place
    destination: Place
    departure: datetime
    load_lbs: int
    interval_miles: int


@dataclass(frozen=True)
class _BuiltRoute:
    raw: RawRoute
    path: RoutePath
    checkpoints: list[Checkpoint]


def _coords(points: list[LatLng]) -> list[list[float]]:
    """GeoJSON order, [lng, lat]."""
    return [[round(lng, 5), round(lat, 5)] for lat, lng in points]


def _segments(built: _BuiltRoute, levels: list[Level | None], step: float) -> list[dict]:
    """The route cut into the stretch each checkpoint owns, adjacent equal levels merged."""
    segments: list[dict] = []
    for checkpoint, level in zip(built.checkpoints, levels, strict=True):
        coordinates = _coords(built.path.slice(checkpoint.start_mile, checkpoint.end_mile, step))
        value = None if level is None else int(level)
        if segments and segments[-1]["level"] == value:
            segments[-1]["coordinates"].extend(coordinates[1:])
        else:
            segments.append({"level": value, "coordinates": coordinates})
    return segments


def _checkpoint_json(checkpoint: Checkpoint, assessment: Assessment | None, weather) -> dict:
    level = assessment.level if assessment else None
    return {
        "index": checkpoint.index,
        "lat": round(checkpoint.lat, 5),
        "lng": round(checkpoint.lng, 5),
        "mile": round(checkpoint.mile, 1),
        "eta": iso_utc(checkpoint.eta),
        "level": None if level is None else int(level),
        "level_label": "Unknown" if level is None else level.label,
        "wind_mph": None if weather is None else round(weather.wind_mph, 1),
        "gust_mph": None
        if weather is None or weather.gust_mph is None
        else round(weather.gust_mph, 1),
        "rain_in_hr": None if weather is None else round(weather.rain_in_hr, 3),
        "snow_in_hr": None if weather is None else round(weather.snow_in_hr, 3),
        "reasons": list(assessment.reasons) if assessment else [],
    }


def _summary_json(summary: RouteSummary) -> dict:
    return {
        "miles_by_level": {
            level.name.lower(): round(miles, 1) for level, miles in summary.miles_by_level.items()
        },
        "unknown_miles": round(summary.unknown_miles, 1),
        "avg_risk": round(summary.avg_risk, 2),
    }


def _weather_failure_warning(statuses: list[int], unknown: int, total: int) -> str:
    """One plain message saying why the forecast is missing, instead of one line per route."""
    if 429 in statuses:
        cause = "The weather service is limiting requests right now"
    else:
        cause = "The weather service could not be reached"
    return (
        f"{cause}, so {unknown} of {total} checkpoints have no forecast and are shown as "
        "unknown, not as safe. Try again in a minute."
    )


def analyze(req: AnalyzeRequest) -> dict:
    origin = (req.origin.lat, req.origin.lng)
    destination = (req.destination.lat, req.destination.lng)
    raw_routes, warnings = get_routes(origin, destination, req.departure, req.load_lbs)
    warnings = list(warnings)

    built = []
    for raw in raw_routes:
        checkpoints = build_checkpoints(raw.points, raw.profile, req.departure, req.interval_miles)
        built.append(_BuiltRoute(raw, RoutePath(raw.points), checkpoints))

    corridor_step = min(float(req.interval_miles), MAX_CORRIDOR_STEP_MILES)
    corridor = [
        point
        for route in built
        for point in route.path.slice(0, route.path.length, corridor_step)
    ]
    checkpoint_points = [(c.lat, c.lng) for route in built for c in route.checkpoints]
    last_eta = max(c.eta for route in built for c in route.checkpoints)
    window_end = max(last_eta, req.departure + timedelta(hours=HEATMAP_HOURS - 1)) + timedelta(
        hours=1
    )
    weather_failures: list[int] = []
    backup_used: list[int] = []
    series: dict[LatLng, HourlySeries | None] = fetch_hourly(
        checkpoint_points + corridor, req.departure, window_end, failures=weather_failures,
        backup_used=backup_used,
    )

    summaries, routes_json = [], []
    unknown_by_route: list[str] = []
    unknown_total = checkpoint_total = 0
    for route in built:
        weathers = [weather_at(series.get(snap(c.lat, c.lng)), c.eta) for c in route.checkpoints]
        assessments = [assess(w, req.load_lbs) if w else None for w in weathers]
        levels = [a.level if a else None for a in assessments]
        summary = summarize_route(route.raw.id, route.checkpoints, levels, route.raw.duration_s)
        summaries.append(summary)

        unknown_count = sum(level is None for level in levels)
        unknown_total += unknown_count
        checkpoint_total += len(levels)
        if unknown_count:
            unknown_by_route.append(
                f"Weather is unavailable for {unknown_count} of {len(levels)} checkpoints on "
                f"{route.raw.id}; those stretches are shown as unknown, not as safe."
            )

        step = max(route.path.length / GEOMETRY_MAX_POINTS, MIN_GEOMETRY_STEP_MILES)
        routes_json.append(
            {
                "id": route.raw.id,
                "distance_mi": round(route.raw.distance_mi, 1),
                "duration_s": route.raw.duration_s,
                "geometry": _coords(route.path.slice(0, route.path.length, step)),
                "checkpoints": [
                    _checkpoint_json(c, a, w)
                    for c, a, w in zip(route.checkpoints, assessments, weathers, strict=True)
                ],
                "segments": _segments(route, levels, step),
                "summary": _summary_json(summary),
            }
        )

    if backup_used:
        warnings.append(
            "The main weather service is busy, so some forecasts come from MET Norway instead. "
            "Snowfall there is estimated from temperature."
        )
    if unknown_total and weather_failures:
        warnings.append(_weather_failure_warning(weather_failures, unknown_total, checkpoint_total))
    else:
        warnings.extend(unknown_by_route)

    winner, reason = rank_routes(summaries)
    if all(summary.miles_by_level[Level.NO_TRAVEL] > 0 for summary in summaries):
        warnings.append(
            "Every route has No Travel stretches. The recommended route is the least bad option; "
            "consider delaying departure."
        )
    return {
        "routes": routes_json,
        "recommended_route_id": winner,
        "recommendation_reason": reason,
        "heatmap": build_heatmap(corridor, series, req.departure, req.load_lbs),
        "warnings": warnings,
        "departure": iso_utc(req.departure),
        "load_lbs": req.load_lbs,
        "interval_miles": req.interval_miles,
    }
