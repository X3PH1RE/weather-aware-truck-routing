from datetime import UTC, datetime

import pytest

from routing import analysis, backup_weather, weather_client
from routing.errors import UpstreamError
from routing.sampling import LatLng
from routing.weather_client import HourlySeries, fetch_hourly, snap, weather_at

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
START = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)
END = datetime(2026, 12, 22, 20, 0, tzinfo=UTC)


def entry(time, wind=10.0, temp=5.0, one_hour=None, six_hours=None):
    data = {"instant": {"details": {"wind_speed": wind, "air_temperature": temp}}}
    if one_hour is not None:
        data["next_1_hours"] = {"details": {"precipitation_amount": one_hour}}
    if six_hours is not None:
        data["next_6_hours"] = {"details": {"precipitation_amount": six_hours}}
    return {"time": time, "data": data}


def payload(*entries):
    return {"properties": {"timeseries": list(entries)}}


# ---- conversion -------------------------------------------------------------


def test_wind_is_converted_from_metres_per_second_to_mph():
    series = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z", wind=10.0, one_hour=0.0)))

    assert series.wind_mph[0] == pytest.approx(22.3694)
    assert series.times == [datetime(2026, 12, 21, 9, 0, tzinfo=UTC)]


def test_warm_precipitation_is_rain_in_inches():
    series = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z", temp=8.0, one_hour=2.54)))

    assert series.rain_in[0] == pytest.approx(0.1)
    assert series.snow_in[0] == 0.0


def test_cold_precipitation_is_estimated_snow_in_inches():
    series = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z", temp=-3.0, one_hour=2.54)))

    assert series.snow_in[0] == pytest.approx(1.0)  # 2.54 mm of water is about 2.54 cm of snow
    assert series.rain_in[0] == 0.0


def test_the_snow_rain_split_is_at_one_degree():
    at_edge = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z", temp=1.0, one_hour=1.0)))
    above = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z", temp=1.1, one_hour=1.0)))

    assert at_edge.snow_in[0] > 0 and at_edge.rain_in[0] == 0
    assert above.rain_in[0] > 0 and above.snow_in[0] == 0


def test_later_six_hourly_entries_are_averaged_per_hour():
    series = backup_weather.parse(payload(entry("2026-12-24T00:00:00Z", temp=10.0, six_hours=6.0)))

    assert series.rain_in[0] == pytest.approx(1.0 / 25.4)


def test_an_entry_without_any_precipitation_figure_is_unknown_not_dry():
    series = backup_weather.parse(payload(entry("2026-12-21T09:00:00Z")))

    assert series.rain_in == [None] and series.snow_in == [None]
    assert weather_at(series, datetime(2026, 12, 21, 9, 0, tzinfo=UTC)) is None


def test_unreadable_payloads_are_unknown():
    assert backup_weather.parse({}) is None
    assert backup_weather.parse(payload()) is None
    assert backup_weather.parse(payload({"time": "bad"})) is None


# ---- when the backup is used ------------------------------------------------


def good_series() -> HourlySeries:
    times = [datetime(2026, 12, 21, h, 0, tzinfo=UTC) for h in range(24)]
    return HourlySeries(times, [12.0] * 24, [None] * 24, [0.0] * 24, [0.0] * 24)


def busy(monkeypatch, status=429):
    def get(params):
        raise UpstreamError(status, "busy")

    monkeypatch.setattr(weather_client, "_get", get)


def test_locations_open_meteo_refuses_come_from_the_backup(monkeypatch):
    busy(monkeypatch)
    monkeypatch.setattr(backup_weather, "_fetch_point", lambda point: good_series())
    failures, used = [], []

    result = fetch_hourly(
        [(40.0, -75.0), (41.0, -75.0)], START, END, now=NOW, failures=failures, backup_used=used
    )

    assert all(series is not None for series in result.values())
    assert failures == []
    assert used == [2]


def test_locations_neither_source_can_serve_are_reported_as_failed(monkeypatch):
    busy(monkeypatch)
    failures, used = [], []

    result = fetch_hourly([(40.0, -75.0)], START, END, now=NOW, failures=failures, backup_used=used)

    assert result[snap(40.0, -75.0)] is None
    assert failures == [429]
    assert used == []


def test_a_partly_served_set_still_reports_the_gap(monkeypatch):
    busy(monkeypatch)
    ok = good_series()
    monkeypatch.setattr(
        backup_weather, "_fetch_point", lambda point: ok if point[0] < 40.5 else None
    )
    failures, used = [], []

    fetch_hourly(
        [(40.0, -75.0), (41.0, -75.0)], START, END, now=NOW, failures=failures, backup_used=used
    )

    assert used == [1]
    assert failures == [429]


def test_the_backup_is_not_called_when_open_meteo_works(monkeypatch):
    calls: list[LatLng] = []
    monkeypatch.setattr(backup_weather, "_fetch_point", lambda p: calls.append(p))
    monkeypatch.setattr(
        weather_client,
        "_get",
        lambda params: [
            {
                "hourly": {
                    "time": ["2026-12-21T09:00"],
                    "wind_speed_10m": [5.0],
                    "wind_gusts_10m": [8.0],
                    "rain": [0.0],
                    "showers": [0.0],
                    "snowfall": [0.0],
                }
            }
        ],
    )

    fetch_hourly([(40.0, -75.0)], START, END, now=NOW)

    assert calls == []


def test_backup_results_are_cached_per_location(monkeypatch):
    class Response:
        status_code = 200

        def json(self):
            return payload(entry("2026-12-21T09:00:00Z", one_hour=0.0))

    requests_made = []

    def get(url, **kwargs):
        requests_made.append(kwargs["headers"]["User-Agent"])
        return Response()

    monkeypatch.undo()  # drop the autouse stub so the real function runs
    monkeypatch.setattr(backup_weather.requests, "get", get)

    backup_weather._fetch_point((40.0, -75.0))
    backup_weather._fetch_point((40.0, -75.0))

    assert len(requests_made) == 1
    assert requests_made[0]  # the service requires every client to identify itself


def test_a_failing_backup_is_unknown_not_an_error(monkeypatch):
    class Down:
        status_code = 503

    monkeypatch.undo()
    monkeypatch.setattr(backup_weather.requests, "get", lambda *a, **k: Down())

    assert backup_weather._fetch_point((40.5, -75.5)) is None


def test_the_driver_is_told_when_the_backup_supplied_forecasts(monkeypatch):
    from tests.test_analysis import Env, request

    Env(monkeypatch)

    def fetch(points, start, end, now=None, failures=None, backup_used=None):
        backup_used.append(len(points))
        return {snap(*p): good_series() for p in points}

    monkeypatch.setattr(analysis, "fetch_hourly", fetch)

    warnings = analysis.analyze(request())["warnings"]

    assert any("MET Norway" in w and "estimated" in w for w in warnings)


def test_missing_data_in_a_successful_reply_does_not_trigger_the_backup(monkeypatch):
    calls: list[LatLng] = []
    monkeypatch.setattr(backup_weather, "_fetch_point", lambda p: calls.append(p))
    one_location = {
        "hourly": {
            "time": ["2026-12-21T09:00"],
            "wind_speed_10m": [5.0],
            "wind_gusts_10m": [8.0],
            "rain": [0.0],
            "showers": [0.0],
            "snowfall": [0.0],
        }
    }
    monkeypatch.setattr(
        weather_client, "_get", lambda params: [one_location]
    )  # two asked, one sent
    used = []

    result = fetch_hourly([(40.0, -75.0), (41.0, -75.0)], START, END, now=NOW, backup_used=used)

    assert result[snap(41.0, -75.0)] is None
    assert calls == [] and used == []
