import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
import requests
from django.core.cache import cache

from routing import tomtom_client
from routing.errors import UpstreamError

FIXTURES = Path(__file__).parent / "fixtures"
DEPARTURE = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)
PHILLY = (39.9526, -75.1652)
PITTSBURGH = (40.4406, -79.9959)


@pytest.fixture(autouse=True)
def _settings(settings):
    settings.TOMTOM_API_KEY = "test-key"
    cache.clear()


@pytest.fixture
def routes_payload():
    return json.loads((FIXTURES / "tomtom_routes.json").read_text())


@pytest.fixture
def search_payload():
    return json.loads((FIXTURES / "tomtom_search.json").read_text())


class FakeResponse:
    def __init__(self, status_code=200, payload=None):
        self.status_code = status_code
        self._payload = payload or {}

    def json(self):
        return self._payload


def capture_get(monkeypatch, payload):
    calls = []

    def fake_get(url, params):
        calls.append((url, params))
        return payload

    monkeypatch.setattr(tomtom_client, "_get", fake_get)
    return calls


# ---- fetch_routes ----------------------------------------------------------


def test_fetch_routes_parses_every_alternative(monkeypatch, routes_payload):
    capture_get(monkeypatch, routes_payload)

    routes = tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000)

    assert len(routes) == 3
    first = routes[0]
    assert first.points[0] == pytest.approx(PHILLY, abs=0.01)
    assert first.points[-1] == pytest.approx(PITTSBURGH, abs=0.01)
    assert first.distance_mi == pytest.approx(491_521 / 1609.344, abs=0.01)
    assert first.duration_s == 16_531
    assert len({r.id for r in routes}) == 3


def test_profile_is_monotonic_and_matches_the_summary(monkeypatch, routes_payload):
    capture_get(monkeypatch, routes_payload)

    for route in tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000):
        miles = [m for m, _ in route.profile]
        seconds = [s for _, s in route.profile]
        assert miles == sorted(miles)
        assert seconds == sorted(seconds)
        assert route.profile[0] == (0.0, 0.0)
        assert route.profile[-1] == (pytest.approx(route.distance_mi), route.duration_s)


def test_request_uses_truck_mode_weight_in_kg_and_utc_departure(monkeypatch, routes_payload):
    calls = capture_get(monkeypatch, routes_payload)

    tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000)

    url, params = calls[0]
    assert url.endswith("/calculateRoute/39.9526,-75.1652:40.4406,-79.9959/json")
    assert params["travelMode"] == "truck"
    assert params["vehicleCommercial"] == "true"
    assert params["vehicleWeight"] == 9072  # 20,000 lb in kg
    assert params["maxAlternatives"] == 2
    assert params["departAt"] == "2026-12-22T10:00:00Z"
    assert params["instructionsType"] == "coded"


def test_via_points_go_in_the_path_and_disable_alternatives(monkeypatch, routes_payload):
    calls = capture_get(monkeypatch, routes_payload)

    tomtom_client.fetch_routes(
        PHILLY, PITTSBURGH, DEPARTURE, 20_000, alternatives=0, via=[(40.2, -77.5)]
    )

    url, params = calls[0]
    assert "39.9526,-75.1652:40.2,-77.5:40.4406,-79.9959" in url
    assert params["maxAlternatives"] == 0


def test_departure_in_another_timezone_is_sent_as_utc(monkeypatch, routes_payload):
    calls = capture_get(monkeypatch, routes_payload)
    local = datetime.fromisoformat("2026-12-22T05:00:00-05:00")

    tomtom_client.fetch_routes(PHILLY, PITTSBURGH, local, 20_000)

    assert calls[0][1]["departAt"] == "2026-12-22T10:00:00Z"


def test_no_routes_in_response_returns_empty_list(monkeypatch):
    capture_get(monkeypatch, {"routes": []})

    assert tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000) == []


# ---- suggest ---------------------------------------------------------------


def test_suggest_maps_results_to_places(monkeypatch, search_payload):
    capture_get(monkeypatch, search_payload)

    places = tomtom_client.suggest("Denver")

    assert places
    assert places[0].label == "Denver, CO"
    assert places[0].lat == pytest.approx(39.738, abs=0.01)
    assert places[0].lng == pytest.approx(-104.985, abs=0.01)


def test_suggest_with_no_results_returns_empty_list(monkeypatch):
    capture_get(monkeypatch, {"summary": {}, "results": []})

    assert tomtom_client.suggest("zzzzqqq") == []


def test_suggest_short_query_makes_no_request(monkeypatch):
    calls = capture_get(monkeypatch, {"results": []})

    assert tomtom_client.suggest(" a ") == []
    assert calls == []


def test_suggest_is_cached(monkeypatch, search_payload):
    calls = capture_get(monkeypatch, search_payload)

    tomtom_client.suggest("Denver")
    tomtom_client.suggest("  denver ")

    assert len(calls) == 1


def test_suggest_skips_results_without_a_position(monkeypatch):
    capture_get(monkeypatch, {"results": [{"address": {"freeformAddress": "Nowhere"}}]})

    assert tomtom_client.suggest("Nowhere") == []


# ---- _get error handling ---------------------------------------------------


@pytest.mark.parametrize("status", [400, 403, 429, 500])
def test_non_200_becomes_upstream_error_with_status(monkeypatch, status):
    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse(status))

    with pytest.raises(UpstreamError) as error:
        tomtom_client._get("https://example.test/x", {})

    assert error.value.status == status
    assert "test-key" not in error.value.message


def test_unreadable_body_becomes_a_502_upstream_error(monkeypatch):
    class Garbled(FakeResponse):
        def json(self):
            raise ValueError("not json")

    monkeypatch.setattr(requests, "get", lambda *a, **k: Garbled(200))

    with pytest.raises(UpstreamError) as error:
        tomtom_client._get("https://example.test/x", {})

    assert error.value.status == 502


def test_network_failure_becomes_503_without_leaking_the_key(monkeypatch):
    def boom(*args, **kwargs):
        raise requests.ConnectionError("failed for https://x/?key=test-key")

    monkeypatch.setattr(requests, "get", boom)

    with pytest.raises(UpstreamError) as error:
        tomtom_client._get("https://example.test/x", {})

    assert error.value.status == 503
    assert "test-key" not in str(error.value)
    assert error.value.__cause__ is None


def test_missing_api_key_is_a_clear_server_error(settings):
    settings.TOMTOM_API_KEY = ""

    with pytest.raises(UpstreamError) as error:
        tomtom_client._get("https://example.test/x", {})

    assert error.value.status == 500
    assert "not configured" in error.value.message


def test_profile_is_anchored_to_the_summary_when_guidance_ends_early(monkeypatch, routes_payload):
    for route in routes_payload["routes"]:
        route["guidance"]["instructions"].pop()
    capture_get(monkeypatch, routes_payload)

    route = tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000)[0]

    assert route.profile[-1] == (pytest.approx(route.distance_mi), route.duration_s)


def test_profile_is_anchored_at_zero_when_guidance_is_missing(monkeypatch, routes_payload):
    for route in routes_payload["routes"]:
        route.pop("guidance")
    capture_get(monkeypatch, routes_payload)

    route = tomtom_client.fetch_routes(PHILLY, PITTSBURGH, DEPARTURE, 20_000)[0]

    assert route.profile == [(0.0, 0.0), (pytest.approx(route.distance_mi), route.duration_s)]
