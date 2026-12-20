import json
from datetime import UTC, datetime, timedelta, timezone

import pytest
from django.test import Client

from routing import views
from routing.errors import NotConfigured, UpstreamError
from routing.tomtom_client import Place


def iso(delta: timedelta) -> str:
    return (datetime.now(UTC) + delta).strftime("%Y-%m-%dT%H:%M:%SZ")


def payload(**overrides) -> dict:
    body = {
        "origin": {"lat": 41.88, "lng": -87.63, "label": "Chicago, IL"},
        "destination": {"lat": 39.74, "lng": -104.99, "label": "Denver, CO"},
        "departure": iso(timedelta(hours=3)),
        "load_lbs": 42_000,
        "interval_miles": 25,
    }
    body.update(overrides)
    return body


def post(body: dict):
    return Client().post("/api/routes/analyze", json.dumps(body), content_type="application/json")


@pytest.fixture
def captured(monkeypatch):
    seen = []
    monkeypatch.setattr(views, "analyze", lambda req: seen.append(req) or {"ok": True})
    return seen


def test_a_valid_request_reaches_the_analysis(captured):
    response = post(payload())

    assert response.status_code == 200
    assert response.json() == {"ok": True}
    req = captured[0]
    assert (req.load_lbs, req.interval_miles) == (42_000, 25)
    assert req.origin == Place("Chicago, IL", 41.88, -87.63)
    assert req.departure.tzinfo is not None


def test_interval_defaults_to_25(captured):
    body = payload()
    del body["interval_miles"]

    assert post(body).status_code == 200
    assert captured[0].interval_miles == 25


def test_departure_with_a_timezone_offset_is_accepted(captured):
    local = (datetime.now(UTC) + timedelta(hours=3)).astimezone(timezone(timedelta(hours=-5)))

    assert post(payload(departure=local.isoformat())).status_code == 200


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"departure": iso(timedelta(hours=-2))}, "departure"),
        ({"departure": iso(timedelta(days=15))}, "departure"),
        ({"departure": "2026-12-25T10:00:00"}, "departure"),  # no timezone offset
        ({"departure": "tomorrow"}, "departure"),
        ({"load_lbs": 0}, "load_lbs"),
        ({"load_lbs": 80_001}, "load_lbs"),
        ({"load_lbs": "heavy"}, "load_lbs"),
        ({"interval_miles": 30}, "interval_miles"),
        ({"origin": {"lat": 95, "lng": 0, "label": "x"}}, "origin"),
        ({"destination": {"lat": 10, "lng": 200, "label": "x"}}, "destination"),
        ({"origin": None}, "origin"),
    ],
)
def test_invalid_input_gets_a_field_level_400(captured, overrides, field):
    response = post(payload(**overrides))

    assert response.status_code == 400
    assert field in response.json()
    assert captured == []


def test_identical_origin_and_destination_is_rejected(captured):
    same = {"lat": 41.88, "lng": -87.63, "label": "Chicago"}

    response = post(payload(origin=same, destination=same))

    assert response.status_code == 400
    assert "destination" in response.json()


def test_load_limits_are_inclusive(captured):
    assert post(payload(load_lbs=1)).status_code == 200
    assert post(payload(load_lbs=80_000)).status_code == 200


def test_a_departure_a_few_minutes_in_the_past_is_forgiven(captured):
    assert post(payload(departure=iso(timedelta(minutes=-3)))).status_code == 200


def test_malformed_json_is_a_400():
    response = Client().post("/api/routes/analyze", "{nope", content_type="application/json")

    assert response.status_code == 400


def test_get_is_not_allowed_on_analyze():
    assert Client().get("/api/routes/analyze").status_code == 405


@pytest.mark.parametrize(
    ("upstream_status", "http_status"),
    [(429, 503), (400, 422), (404, 422), (403, 502), (503, 502), (500, 502)],
)
def test_upstream_failures_become_friendly_json_errors(monkeypatch, upstream_status, http_status):
    def boom(req):
        raise UpstreamError(upstream_status, "internal detail with https://x/?key=SECRET")

    monkeypatch.setattr(views, "analyze", boom)

    response = post(payload())

    assert response.status_code == http_status
    body = response.json()
    assert set(body) == {"error"}
    assert "SECRET" not in body["error"]
    assert "https://" not in body["error"]


# ---- suggest ---------------------------------------------------------------


def test_suggest_returns_places(monkeypatch):
    monkeypatch.setattr(views, "suggest", lambda q: [Place("Denver, CO", 39.74, -104.98)])

    response = Client().get("/api/geocode/suggest", {"q": "Denver"})

    assert response.status_code == 200
    assert response.json() == {"results": [{"label": "Denver, CO", "lat": 39.74, "lng": -104.98}]}


def test_suggest_with_no_results_is_an_empty_list_not_an_error(monkeypatch):
    monkeypatch.setattr(views, "suggest", lambda q: [])

    response = Client().get("/api/geocode/suggest", {"q": "zzzzz"})

    assert response.status_code == 200
    assert response.json() == {"results": []}


def test_suggest_without_a_query_is_empty(monkeypatch):
    monkeypatch.setattr(views, "suggest", lambda q: [])

    assert Client().get("/api/geocode/suggest").json() == {"results": []}


def test_suggest_rejected_query_is_an_empty_list_not_a_route_error(monkeypatch):
    def boom(q):
        raise UpstreamError(400, "bad query")

    monkeypatch.setattr(views, "suggest", boom)

    response = Client().get("/api/geocode/suggest", {"q": "%%%"})

    assert response.status_code == 200
    assert response.json() == {"results": []}


def test_suggest_upstream_failure_is_a_friendly_error(monkeypatch):
    def boom(q):
        raise UpstreamError(429, "x")

    monkeypatch.setattr(views, "suggest", boom)

    response = Client().get("/api/geocode/suggest", {"q": "Den"})

    assert response.status_code == 503
    assert set(response.json()) == {"error"}


def test_a_missing_api_key_is_reported_as_a_server_configuration_error(monkeypatch):
    def boom(req):
        raise NotConfigured("The routing service is not configured.")

    monkeypatch.setattr(views, "analyze", boom)

    response = post(payload())

    assert response.status_code == 500
    assert "not configured" in response.json()["error"]


def test_analyze_is_rate_limited_per_client(monkeypatch):
    from django.core.cache import cache

    cache.clear()
    monkeypatch.setattr(views, "analyze", lambda req: {"ok": True})

    statuses = [post(payload()).status_code for _ in range(13)]

    assert statuses[:12] == [200] * 12
    assert statuses[12] == 429
    cache.clear()
