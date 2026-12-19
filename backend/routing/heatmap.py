"""Corridor heatmap: hourly risk per point for 0 to 48 hours after departure."""

from datetime import UTC, datetime, timedelta

from .risk import assess
from .sampling import LatLng
from .weather_client import HourlySeries, snap, weather_at

HEATMAP_HOURS = 49  # hour 0 (departure hour) through hour 48
UNKNOWN = -1


def iso_utc(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def build_heatmap(
    corridor_points: list[LatLng],
    series: dict[LatLng, HourlySeries | None],
    departure: datetime,
    load_lbs: int,
) -> dict:
    """Risk level (0 to 4, or -1 unknown) per hour for each distinct corridor point.

    Points are merged on the weather grid. Points with no forecast at all are omitted.
    """
    hour_zero = departure.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    hours = [hour_zero + timedelta(hours=h) for h in range(HEATMAP_HOURS)]

    points = []
    for lat, lng in dict.fromkeys(snap(*p) for p in corridor_points):
        point_series = series.get((lat, lng))
        if point_series is None:
            continue
        risk = []
        for hour in hours:
            weather = weather_at(point_series, hour)
            risk.append(int(assess(weather, load_lbs).level) if weather else UNKNOWN)
        points.append({"lat": lat, "lng": lng, "risk": risk})

    return {"start": iso_utc(hour_zero), "hours": HEATMAP_HOURS, "points": points}
