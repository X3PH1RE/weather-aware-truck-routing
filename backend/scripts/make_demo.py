"""Build the storm demo used by `?demo=storm`.

Routes are real (TomTom). Weather is synthetic: a winter storm cell that crosses the Plains from
west to east. It sits over the northern and central routes and mostly misses the southern one, so
the recommendation visibly trades time for safety. Output: frontend/public/demo/storm.json

Run from backend/ with a TomTom key in .env:  python scripts/make_demo.py
"""

import json
import math
import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from routing import analysis  # noqa: E402
from routing.tomtom_client import Place  # noqa: E402
from routing.weather_client import HourlySeries  # noqa: E402

START = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)
CELL_LAT = 41.2
CELL_LON_AT_START = -106.0
CELL_SPEED_DEG_PER_H = 0.55
RADIUS_DEG = 2.9


def intensity(lat: float, lng: float, hours: float) -> float:
    centre_lon = CELL_LON_AT_START + CELL_SPEED_DEG_PER_H * hours
    d_lat = lat - CELL_LAT
    d_lon = (lng - centre_lon) * math.cos(math.radians(lat))
    return math.exp(-((d_lat**2 + d_lon**2) / RADIUS_DEG**2))


def storm_series(points, start, end, now=None):
    first = datetime(start.year, start.month, start.day, tzinfo=UTC)
    last = datetime(end.year, end.month, end.day, tzinfo=UTC) + timedelta(hours=23)
    times = []
    moment = first
    while moment <= last:
        times.append(moment)
        moment += timedelta(hours=1)
    result = {}
    for lat, lng in points:
        wind, gust, rain, snow = [], [], [], []
        for t in times:
            hours = (t - START).total_seconds() / 3600
            i = intensity(lat, lng, hours)
            wind.append(round(9 + 50 * i, 1))
            gust.append(round(14 + 60 * i, 1))
            rain.append(0.0)
            snow.append(round(2.8 * i**1.3, 2))
        result[(lat, lng)] = HourlySeries(times, wind, gust, rain, snow)
    return result


def main() -> None:
    analysis.fetch_hourly = lambda points, start, end, now=None: storm_series(
        list(dict.fromkeys(analysis.snap(a, b) for a, b in points)), start, end
    )
    request = analysis.AnalyzeRequest(
        origin=Place("Chicago, IL", 41.8781, -87.6298),
        destination=Place("Denver, CO", 39.7392, -104.9903),
        departure=START,
        load_lbs=42_000,
        interval_miles=25,
    )
    result = analysis.analyze(request)
    out = Path(__file__).resolve().parents[2] / "frontend" / "public" / "demo" / "storm.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, separators=(",", ":")))
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")
    print("recommended:", result["recommended_route_id"], "|", result["recommendation_reason"])
    for route in result["routes"]:
        print(route["id"], route["distance_mi"], "mi", route["summary"]["miles_by_level"])


if __name__ == "__main__":
    main()
