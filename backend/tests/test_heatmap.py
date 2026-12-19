from datetime import UTC, datetime, timedelta

from routing.heatmap import HEATMAP_HOURS, build_heatmap
from routing.weather_client import HourlySeries, snap

DEPARTURE = datetime(2026, 12, 21, 8, 40, tzinfo=UTC)


def series(wind: float, hours: int = 100, rain: float = 0.0, snow: float = 0.0) -> HourlySeries:
    start = datetime(2026, 12, 21, 0, tzinfo=UTC)
    return HourlySeries(
        times=[start + timedelta(hours=h) for h in range(hours)],
        wind_mph=[wind] * hours,
        gust_mph=[wind] * hours,
        rain_in=[rain] * hours,
        snow_in=[snow] * hours,
    )


def run(point_series: dict, load: int = 10_000, points=None):
    points = points or list(point_series)
    return build_heatmap(points, point_series, DEPARTURE, load)


def test_every_point_has_49_hourly_values():
    result = run({snap(40.0, -75.0): series(10)})

    assert HEATMAP_HOURS == 49
    assert len(result["points"][0]["risk"]) == 49


def test_hour_zero_is_the_departure_hour_floored():
    result = run({snap(40.0, -75.0): series(10)})

    assert result["start"] == "2026-12-21T08:00:00Z"


def test_wind_at_60_mph_is_no_travel_in_every_hour():
    result = run({snap(40.0, -75.0): series(60)})

    assert set(result["points"][0]["risk"]) == {4}


def test_the_load_rule_applies_in_the_heatmap():
    point = {snap(40.0, -75.0): series(40)}

    assert set(run(point, load=45_000)["points"][0]["risk"]) == {3}
    assert set(run(point, load=10_000)["points"][0]["risk"]) == {2}


def test_hours_outside_the_forecast_are_minus_one():
    # Forecast covers 2026-12-21 00:00 for 12 hours, so only the first 4 heatmap hours
    # (08:00 to 11:00) exist.
    result = run({snap(40.0, -75.0): series(10, hours=12)})

    risk = result["points"][0]["risk"]
    assert risk[:4] == [0, 0, 0, 0]
    assert risk[4:] == [-1] * 45


def test_points_without_any_forecast_are_left_out():
    result = run({snap(40.0, -75.0): series(10), snap(41.0, -75.0): None})

    assert len(result["points"]) == 1


def test_nearby_points_are_merged_on_the_snap_grid():
    close = [(40.0, -75.0), (40.01, -75.01)]

    result = run({snap(40.0, -75.0): series(10)}, points=close)

    assert len(result["points"]) == 1
    assert (result["points"][0]["lat"], result["points"][0]["lng"]) == snap(40.0, -75.0)


def test_rain_and_snow_drive_risk_too():
    assert set(run({snap(40.0, -75.0): series(0, rain=0.6)})["points"][0]["risk"]) == {3}
    assert set(run({snap(40.0, -75.0): series(0, snow=0.7)})["points"][0]["risk"]) == {1}
