import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from django.core.cache import cache

from routing import weather_client
from routing.errors import UpstreamError
from routing.weather_client import HourlySeries, fetch_hourly, snap, weather_at

FIXTURE = Path(__file__).parent / "fixtures" / "open_meteo.json"
NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
START = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)
END = datetime(2026, 12, 22, 20, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


def location(**hourly) -> dict:
    """A minimal Open-Meteo location with three hours starting 2026-12-21T00:00 UTC."""
    base = {
        "time": ["2026-12-21T00:00", "2026-12-21T01:00", "2026-12-21T02:00"],
        "wind_speed_10m": [10.0, 20.0, 30.0],
        "wind_gusts_10m": [15.0, 25.0, 40.0],
        "rain": [0.0, 2.54, 0.0],
        "showers": [0.0, 2.54, 0.0],
        "snowfall": [0.0, 0.0, 2.54],
    }
    base.update(hourly)
    return {"hourly": base}


class FakeApi:
    def __init__(self, template=None, fail_when=None):
        self.template = template or location()
        self.fail_when = fail_when
        self.calls = []

    def __call__(self, params):
        self.calls.append(params)
        count = len(params["latitude"].split(","))
        if self.fail_when and self.fail_when(count):
            raise UpstreamError(503, "down")
        return [self.template for _ in range(count)]


def patch_api(monkeypatch, **kwargs) -> FakeApi:
    api = FakeApi(**kwargs)
    monkeypatch.setattr(weather_client, "_get", api)
    return api


# ---- snap ------------------------------------------------------------------


def test_snap_rounds_to_the_grid():
    assert snap(40.123, -75.987) == (40.1, -76.0)
    assert snap(40.13, -75.96) == (40.15, -75.95)


# ---- fetch_hourly: conversion and parsing ----------------------------------


def test_units_are_converted_to_mph_and_inches(monkeypatch):
    patch_api(monkeypatch)

    series = fetch_hourly([(40.0, -75.0)], START, END, now=NOW)[snap(40.0, -75.0)]

    assert series.times[1] == datetime(2026, 12, 21, 1, 0, tzinfo=UTC)
    assert series.wind_mph == [10.0, 20.0, 30.0]
    assert series.gust_mph == [15.0, 25.0, 40.0]
    assert series.rain_in == pytest.approx([0.0, 0.2, 0.0])  # (2.54 + 2.54 mm) / 25.4
    assert series.snow_in == pytest.approx([0.0, 0.0, 1.0])  # 2.54 cm / 2.54


def test_requests_ask_for_mph_utc_and_the_date_range(monkeypatch):
    api = patch_api(monkeypatch)

    fetch_hourly([(40.0, -75.0)], START, END, now=NOW)

    params = api.calls[0]
    assert params["wind_speed_unit"] == "mph"
    assert params["timezone"] == "UTC"
    assert params["start_date"] == "2026-12-21"
    assert params["end_date"] == "2026-12-22"
    assert params["hourly"] == "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"


def test_the_real_open_meteo_payload_parses(monkeypatch):
    payload = json.loads(FIXTURE.read_text())
    monkeypatch.setattr(weather_client, "_get", lambda params: payload)

    result = fetch_hourly([(39.95, -75.17), (40.2, -77.0)], START, END, now=NOW)

    assert len(result) == 2
    series = next(iter(result.values()))
    assert len(series.times) == 48
    assert all(isinstance(v, float) for v in series.wind_mph)


def test_a_single_location_response_is_a_dict_not_a_list(monkeypatch):
    monkeypatch.setattr(weather_client, "_get", lambda params: location())

    result = fetch_hourly([(40.0, -75.0)], START, END, now=NOW)

    assert result[snap(40.0, -75.0)] is not None


# ---- fetch_hourly: batching, caching, failure ------------------------------


def test_points_are_deduplicated_after_snapping_and_chunked_by_100(monkeypatch):
    api = patch_api(monkeypatch)
    distinct = [(30 + i * 0.05, -90.0) for i in range(250)]
    with_dupes = distinct + [(p[0] + 0.01, p[1]) for p in distinct]

    result = fetch_hourly(with_dupes, START, END, now=NOW)

    assert len(result) == 250
    assert sorted(len(c["latitude"].split(",")) for c in api.calls) == [50, 100, 100]


def test_a_failed_chunk_only_blanks_its_own_points(monkeypatch):
    patch_api(monkeypatch, fail_when=lambda count: count == 50)
    points = [(30 + i * 0.05, -90.0) for i in range(250)]

    result = fetch_hourly(points, START, END, now=NOW)

    assert sum(v is None for v in result.values()) == 50
    assert sum(v is not None for v in result.values()) == 200


def test_results_are_cached_by_snapped_point_and_date_range(monkeypatch):
    api = patch_api(monkeypatch)

    fetch_hourly([(40.0, -75.0)], START, END, now=NOW)
    fetch_hourly([(40.01, -75.01)], START, END, now=NOW)

    assert len(api.calls) == 1


def test_a_failed_fetch_is_not_cached(monkeypatch):
    monkeypatch.setattr(weather_client, "_get", FakeApi(fail_when=lambda count: True))
    assert fetch_hourly([(40.0, -75.0)], START, END, now=NOW) == {snap(40.0, -75.0): None}

    api = patch_api(monkeypatch)
    assert fetch_hourly([(40.0, -75.0)], START, END, now=NOW)[snap(40.0, -75.0)] is not None
    assert len(api.calls) == 1


def test_end_date_is_clamped_to_the_forecast_horizon(monkeypatch):
    api = patch_api(monkeypatch)

    fetch_hourly([(40.0, -75.0)], START, NOW + timedelta(days=30), now=NOW)

    assert api.calls[0]["end_date"] == "2027-01-04"  # today + 15 days


def test_a_window_entirely_beyond_the_horizon_is_unknown_without_a_request(monkeypatch):
    api = patch_api(monkeypatch)
    start = NOW + timedelta(days=20)

    result = fetch_hourly([(40.0, -75.0)], start, start + timedelta(days=1), now=NOW)

    assert result == {snap(40.0, -75.0): None}
    assert api.calls == []


def test_a_short_response_leaves_the_missing_points_unknown(monkeypatch):
    monkeypatch.setattr(weather_client, "_get", lambda params: [location()])

    result = fetch_hourly([(40.0, -75.0), (41.0, -75.0)], START, END, now=NOW)

    assert [v is None for v in result.values()].count(True) == 1


def test_null_values_in_the_response_become_none(monkeypatch):
    monkeypatch.setattr(weather_client, "_get", lambda params: [location(rain=[0.0, None, 0.0])])

    series = fetch_hourly([(40.0, -75.0)], START, END, now=NOW)[snap(40.0, -75.0)]

    assert series.rain_in[1] is None
    assert series.rain_in[0] == 0.0


# ---- weather_at ------------------------------------------------------------


def series_with(**overrides) -> HourlySeries:
    hours = [datetime(2026, 12, 21, h, tzinfo=UTC) for h in range(3)]
    values = {
        "times": hours,
        "wind_mph": [10.0, 20.0, 30.0],
        "gust_mph": [15.0, 25.0, 40.0],
        "rain_in": [0.0, 0.2, 0.0],
        "snow_in": [0.0, 0.0, 1.0],
    }
    values.update(overrides)
    return HourlySeries(**values)


def test_weather_at_picks_the_nearest_hour():
    series = series_with()

    assert weather_at(series, datetime(2026, 12, 21, 1, 20, tzinfo=UTC)).wind_mph == 20.0
    assert weather_at(series, datetime(2026, 12, 21, 1, 40, tzinfo=UTC)).wind_mph == 30.0


def test_weather_at_returns_all_fields():
    weather = weather_at(series_with(), datetime(2026, 12, 21, 1, 0, tzinfo=UTC))

    assert (weather.wind_mph, weather.rain_in_hr, weather.snow_in_hr) == (20.0, 0.2, 0.0)
    assert weather.gust_mph == 25.0


def test_weather_at_handles_other_timezones():
    local = datetime.fromisoformat("2026-12-20T20:00:00-05:00")  # 01:00 UTC

    assert weather_at(series_with(), local).wind_mph == 20.0


def test_weather_at_is_none_outside_the_forecast_window():
    series = series_with()

    assert weather_at(series, datetime(2026, 12, 21, 2, 29, tzinfo=UTC)).wind_mph == 30.0
    assert weather_at(series, datetime(2026, 12, 21, 2, 31, tzinfo=UTC)) is None
    assert weather_at(series, datetime(2026, 12, 20, 23, 29, tzinfo=UTC)) is None


def test_weather_at_is_none_without_a_series_or_with_a_null_value():
    assert weather_at(None, START) is None
    assert (
        weather_at(series_with(snow_in=[0.0, None, 0.0]), datetime(2026, 12, 21, 1, tzinfo=UTC))
        is None
    )
    assert (
        weather_at(series_with(wind_mph=[1.0, None, 1.0]), datetime(2026, 12, 21, 1, tzinfo=UTC))
        is None
    )


def test_a_null_gust_does_not_make_the_hour_unknown():
    weather = weather_at(
        series_with(gust_mph=[None, None, None]), datetime(2026, 12, 21, 1, tzinfo=UTC)
    )

    assert weather.wind_mph == 20.0
    assert weather.gust_mph is None


def test_an_unreadable_body_is_an_upstream_error_not_a_crash(monkeypatch):
    import requests

    class Garbled:
        status_code = 200

        def json(self):
            raise ValueError("not json")

    monkeypatch.setattr(requests, "get", lambda *a, **k: Garbled())

    with pytest.raises(UpstreamError) as error:
        weather_client._get({})

    assert error.value.status == 502


# ---- retry and failure reporting --------------------------------------------


class FlakyApi:
    """Fails with `status` for the first `failures` calls, then answers normally."""

    def __init__(self, status, failures):
        self.status, self.remaining, self.calls = status, failures, 0

    def __call__(self, params):
        self.calls += 1
        if self.remaining > 0:
            self.remaining -= 1
            raise UpstreamError(self.status, "busy")
        return [location() for _ in params["latitude"].split(",")]


@pytest.fixture
def no_sleep(monkeypatch):
    pauses = []
    monkeypatch.setattr(weather_client, "RETRY_DELAY_S", 1.5)
    monkeypatch.setattr(weather_client.time, "sleep", pauses.append)
    return pauses


def test_a_busy_service_is_retried_once_after_a_pause(monkeypatch, no_sleep):
    api = FlakyApi(429, failures=1)
    monkeypatch.setattr(weather_client, "_get", api)
    failures = []

    result = fetch_hourly([(40.0, -75.0)], START, END, now=NOW, failures=failures)

    assert api.calls == 2
    assert no_sleep == [1.5]
    assert result[snap(40.0, -75.0)] is not None
    assert failures == []


def test_a_request_that_keeps_failing_is_reported_with_its_status(monkeypatch, no_sleep):
    api = FlakyApi(429, failures=5)
    monkeypatch.setattr(weather_client, "_get", api)
    failures = []

    result = fetch_hourly([(40.0, -75.0)], START, END, now=NOW, failures=failures)

    assert api.calls == 2  # one try and one retry, not a loop
    assert result[snap(40.0, -75.0)] is None
    assert failures == [429]


def test_a_bad_request_is_not_retried(monkeypatch, no_sleep):
    api = FlakyApi(400, failures=5)
    monkeypatch.setattr(weather_client, "_get", api)
    failures = []

    fetch_hourly([(40.0, -75.0)], START, END, now=NOW, failures=failures)

    assert api.calls == 1
    assert no_sleep == []
    assert failures == [400]


def test_the_limit_reason_is_kept_for_the_logs(monkeypatch):
    class Limited:
        status_code = 429

        def json(self):
            return {"error": True, "reason": "Hourly API request limit exceeded."}

    monkeypatch.setattr(weather_client.requests, "get", lambda *a, **k: Limited())

    with pytest.raises(UpstreamError) as error:
        weather_client._get({})

    assert error.value.status == 429
    assert "Hourly API request limit exceeded." in error.value.message
