from datetime import UTC, datetime, timedelta

import pytest

from routing import analysis
from routing.analysis import AnalyzeRequest, analyze
from routing.errors import UpstreamError
from routing.sampling import route_length_miles
from routing.tomtom_client import Place, RawRoute
from routing.weather_client import HourlySeries, snap

DEPARTURE = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)
ORIGIN = Place("Start", 40.0, 0.0)
DEST = Place("End", 42.0, 0.0)


def make_route(route_id: str, lng: float, duration: int) -> RawRoute:
    points = [(40 + i * 0.05, lng) for i in range(41)]  # about 138 miles
    length = route_length_miles(points)
    return RawRoute(route_id, points, [(0.0, 0.0), (length, float(duration))], length, duration)


def hourly(wind: float, hours: int = 240) -> HourlySeries:
    start = datetime(2026, 12, 21, 0, tzinfo=UTC)
    return HourlySeries(
        times=[start + timedelta(hours=h) for h in range(hours)],
        wind_mph=[wind] * hours,
        gust_mph=[wind + 5] * hours,
        rain_in=[0.0] * hours,
        snow_in=[0.0] * hours,
    )


class Env:
    """Patches routing and weather. Wind depends on longitude: stormy near lng 0."""

    def __init__(self, monkeypatch, routes=None, stormy_wind=50.0, calm_wind=10.0, hours=240):
        self.routes = routes or [
            make_route("route-1", 0.0, 10_000),
            make_route("route-2", 0.5, 11_000),
            make_route("route-3", 1.0, 12_000),
        ]
        self.stormy_wind, self.calm_wind, self.hours = stormy_wind, calm_wind, hours
        self.warnings: list[str] = []
        self.weather_calls: list[tuple] = []
        monkeypatch.setattr(analysis, "get_routes", lambda *a, **k: (self.routes, self.warnings))
        monkeypatch.setattr(analysis, "fetch_hourly", self.fetch)

    def fetch(self, points, start, end, now=None, failures=None, backup_used=None):
        self.weather_calls.append((points, start, end))
        return {
            snap(*p): hourly(self.stormy_wind if p[1] < 0.25 else self.calm_wind, self.hours)
            for p in points
        }


def request(load=10_000, interval=25) -> AnalyzeRequest:
    return AnalyzeRequest(ORIGIN, DEST, DEPARTURE, load, interval)


def test_returns_three_routes_and_recommends_the_safe_fast_one(monkeypatch):
    Env(monkeypatch)

    result = analyze(request())

    assert [r["id"] for r in result["routes"]] == ["route-1", "route-2", "route-3"]
    assert result["recommended_route_id"] == "route-2"
    assert "travel time" in result["recommendation_reason"]
    stormy = result["routes"][0]["summary"]
    assert stormy["miles_by_level"]["severe"] > 100
    assert result["routes"][1]["summary"]["miles_by_level"]["low"] > 130


def test_checkpoint_payload_has_what_the_map_popup_needs(monkeypatch):
    Env(monkeypatch)

    checkpoint = analyze(request())["routes"][0]["checkpoints"][1]

    assert set(checkpoint) == {
        "index", "lat", "lng", "mile", "eta", "level", "level_label",
        "wind_mph", "gust_mph", "rain_in_hr", "snow_in_hr", "reasons",
    }  # fmt: skip
    assert checkpoint["level"] == 3
    assert checkpoint["level_label"] == "Severe"
    assert checkpoint["eta"] == "2026-12-21T08:" + checkpoint["eta"][14:]  # ISO, UTC
    assert checkpoint["eta"].endswith("Z")
    assert checkpoint["reasons"] == ["Wind 50 mph: Severe"]


def test_the_load_rule_changes_the_outcome(monkeypatch):
    Env(monkeypatch, stormy_wind=50.0)

    light = analyze(request(load=30_000))["routes"][0]["summary"]["miles_by_level"]
    heavy = analyze(request(load=30_001))["routes"][0]["summary"]["miles_by_level"]

    assert light["severe"] > 100 and light["no_travel"] == 0
    assert heavy["no_travel"] > 100 and heavy["severe"] == 0


def test_checkpoints_use_the_interval_and_etas_increase(monkeypatch):
    Env(monkeypatch)

    checkpoints = analyze(request(interval=50))["routes"][0]["checkpoints"]

    assert [round(c["mile"]) for c in checkpoints] == [0, 50, 100, 138]
    etas = [c["eta"] for c in checkpoints]
    assert etas == sorted(etas)


def test_weather_is_fetched_once_for_checkpoints_and_corridor_and_covers_48_hours(monkeypatch):
    env = Env(monkeypatch)

    analyze(request())

    assert len(env.weather_calls) == 1
    points, start, end = env.weather_calls[0]
    assert start == DEPARTURE
    assert end >= DEPARTURE + timedelta(hours=48)
    assert len(points) > 3 * 6  # checkpoints plus corridor points


def test_heatmap_is_included_with_49_hours(monkeypatch):
    Env(monkeypatch)

    heatmap = analyze(request())["heatmap"]

    assert heatmap["start"] == "2026-12-21T08:00:00Z"
    assert heatmap["points"]
    assert all(len(p["risk"]) == 49 for p in heatmap["points"])


def test_unknown_weather_is_reported_and_never_counted_as_safe(monkeypatch):
    Env(monkeypatch, hours=10)  # forecast ends 09:00 UTC; later ETAs are unknown

    result = analyze(request())
    route = result["routes"][1]

    unknown = [c for c in route["checkpoints"] if c["level"] is None]
    assert unknown
    assert all(c["level_label"] == "Unknown" and c["wind_mph"] is None for c in unknown)
    assert route["summary"]["unknown_miles"] > 0
    assert any(
        "route-2" in w and "unavailable" in w and "not as safe" in w for w in result["warnings"]
    )


def test_a_route_with_no_weather_at_all_is_not_recommended_over_a_known_one(monkeypatch):
    env = Env(monkeypatch)
    real_fetch = env.fetch
    blind = {snap(40 + i * 0.05, 0.5) for i in range(41)}

    def fetch(points, start, end, now=None, failures=None, backup_used=None):
        result = real_fetch(points, start, end)
        return {p: (None if p in blind else s) for p, s in result.items()}

    monkeypatch.setattr(analysis, "fetch_hourly", fetch)

    result = analyze(request())

    assert result["recommended_route_id"] == "route-3"


def test_segments_cover_each_route_and_carry_their_level(monkeypatch):
    Env(monkeypatch)

    route = analyze(request())["routes"][0]
    segments = route["segments"]

    assert segments
    assert all(len(s["coordinates"]) >= 2 for s in segments)
    assert {s["level"] for s in segments} == {3}
    assert len(segments) == 1  # adjacent segments with the same level are merged


def test_geometry_is_lng_lat_and_bounded(monkeypatch):
    Env(monkeypatch)

    geometry = analyze(request())["routes"][0]["geometry"]

    assert geometry[0] == pytest.approx([0.0, 40.0], abs=0.01)
    assert geometry[-1] == pytest.approx([0.0, 42.0], abs=0.01)
    assert len(geometry) <= 1600


def test_route_level_fields(monkeypatch):
    Env(monkeypatch)

    route = analyze(request())["routes"][0]

    assert route["duration_s"] == 10_000
    assert route["distance_mi"] == pytest.approx(138, abs=2)
    assert set(route["summary"]["miles_by_level"]) == {
        "low", "moderate", "high", "severe", "no_travel",
    }  # fmt: skip


def test_route_warnings_are_passed_through(monkeypatch):
    env = Env(monkeypatch, routes=[make_route("route-1", 0.0, 10_000)])
    env.warnings.append("Only 1 distinct route was found for this trip.")

    result = analyze(request())

    assert "Only 1 distinct route was found for this trip." in result["warnings"]
    assert result["recommendation_reason"] == "Only one route available"


def test_upstream_errors_propagate(monkeypatch):
    def boom(*args, **kwargs):
        raise UpstreamError(429, "slow down")

    monkeypatch.setattr(analysis, "get_routes", boom)

    with pytest.raises(UpstreamError):
        analyze(request())


def test_geometry_of_a_long_route_is_capped(monkeypatch):
    points = [(30 + i * 0.15, 0.0) for i in range(101)]  # about 1,000 miles
    length = route_length_miles(points)
    long_route = RawRoute("route-1", points, [(0.0, 0.0), (length, 50_000.0)], length, 50_000)
    Env(monkeypatch, routes=[long_route])

    geometry = analyze(request())["routes"][0]["geometry"]

    assert 1000 < len(geometry) <= 1502


def test_warns_to_delay_when_every_route_has_no_travel_miles(monkeypatch):
    Env(monkeypatch, stormy_wind=60.0, calm_wind=60.0)

    result = analyze(request())

    assert any("delaying departure" in w for w in result["warnings"])


def test_no_delay_warning_when_one_route_is_clear(monkeypatch):
    Env(monkeypatch, stormy_wind=60.0, calm_wind=10.0)

    result = analyze(request())

    assert not any("delaying departure" in w for w in result["warnings"])


def test_a_failed_forecast_is_explained_once_with_its_cause(monkeypatch):
    env = Env(monkeypatch)

    def fetch(points, start, end, now=None, failures=None, backup_used=None):
        if failures is not None:
            failures.append(429)
        return dict.fromkeys(snap(*p) for p in points)

    monkeypatch.setattr(analysis, "fetch_hourly", fetch)

    warnings = analyze(request())["warnings"]

    weather = [w for w in warnings if "weather service" in w]
    assert len(weather) == 1
    assert "limiting requests" in weather[0]
    assert "not as safe" in weather[0]
    assert not any(w.startswith("Weather is unavailable for") for w in warnings)
    assert env.routes


def test_an_unreachable_forecast_is_described_differently_from_a_busy_one(monkeypatch):
    Env(monkeypatch)

    def fetch(points, start, end, now=None, failures=None, backup_used=None):
        if failures is not None:
            failures.append(503)
        return dict.fromkeys(snap(*p) for p in points)

    monkeypatch.setattr(analysis, "fetch_hourly", fetch)

    warnings = analyze(request())["warnings"]

    assert any("could not be reached" in w for w in warnings)


def test_the_heatmap_corridor_reuses_checkpoint_locations_to_save_weather_requests(monkeypatch):
    env = Env(monkeypatch)

    result = analyze(request(interval=25))

    points, _, _ = env.weather_calls[0]
    wanted = {snap(*p) for p in points}
    checkpoints = {
        snap(c["lat"], c["lng"]) for route in result["routes"] for c in route["checkpoints"]
    }
    assert len(wanted) <= len(checkpoints) + 3 * len(result["routes"])
