from datetime import UTC, datetime

import pytest

from routing import route_service
from routing.errors import UpstreamError
from routing.route_service import get_routes, overlap_ratio
from routing.sampling import route_length_miles
from routing.tomtom_client import RawRoute

DEPARTURE = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)
ORIGIN = (40.0, 0.0)
DEST = (42.0, 0.0)


def line(lng: float) -> list[tuple[float, float]]:
    """A north-south route about 138 miles long at the given longitude."""
    return [(40 + i * 0.05, lng) for i in range(41)]


def make_route(route_id: str, lng: float, duration: int = 10_000) -> RawRoute:
    points = line(lng)
    length = route_length_miles(points)
    return RawRoute(
        id=route_id,
        points=points,
        profile=[(0.0, 0.0), (length, float(duration))],
        distance_mi=length,
        duration_s=duration,
    )


class FakeTomTom:
    """Fake fetch_routes: the first call returns `primary`; via calls pop `via_results`."""

    def __init__(self, primary, via_results=None):
        self.primary = primary
        self.via_results = list(via_results or [])
        self.via_calls = []

    def __call__(self, origin, dest, departure, gross_weight_lb, alternatives=2, via=None):
        if via is None:
            return self.primary
        self.via_calls.append(via)
        result = self.via_results.pop(0) if self.via_results else []
        if isinstance(result, Exception):
            raise result
        return result


def run(monkeypatch, fake):
    monkeypatch.setattr(route_service, "fetch_routes", fake)
    return get_routes(ORIGIN, DEST, DEPARTURE, 30_000)


# ---- overlap_ratio ---------------------------------------------------------


def test_identical_routes_overlap_fully():
    assert overlap_ratio(line(0.0), line(0.0)) > 0.9


def test_routes_35_miles_apart_do_not_overlap():
    assert overlap_ratio(line(0.0), line(0.5)) < 0.5


def test_a_route_inside_a_longer_one_is_asymmetric():
    short = line(0.0)[:20]

    assert overlap_ratio(short, line(0.0)) > 0.9
    assert overlap_ratio(line(0.0), short) < 0.7


# ---- get_routes ------------------------------------------------------------


def test_three_distinct_routes_are_returned_without_warnings(monkeypatch):
    fake = FakeTomTom([make_route("a", 0.0), make_route("b", 0.5), make_route("c", 1.0)])

    routes, warnings = run(monkeypatch, fake)

    assert [r.id for r in routes] == ["route-1", "route-2", "route-3"]
    assert warnings == []
    assert fake.via_calls == []


def test_duplicate_alternatives_are_dropped_and_the_fallback_fills_in(monkeypatch):
    fake = FakeTomTom(
        [make_route("a", 0.0), make_route("dup", 0.0), make_route("b", 0.5)],
        via_results=[[make_route("v", 1.0, 11_000)]],
    )

    routes, warnings = run(monkeypatch, fake)

    assert len(routes) == 3
    assert len(fake.via_calls) == 1
    assert warnings == []


def test_fallback_tries_both_sides_and_warns_when_only_duplicates_come_back(monkeypatch):
    fake = FakeTomTom(
        [make_route("a", 0.0), make_route("b", 0.5)],
        via_results=[[make_route("v1", 0.0)], [make_route("v2", 0.5)]],
    )

    routes, warnings = run(monkeypatch, fake)

    assert len(routes) == 2
    assert len(fake.via_calls) == 2
    assert len({tuple(r.points[:3]) for r in routes}) == 2  # never duplicated routes
    assert warnings == ["Only 2 distinct routes were found for this trip."]


def test_a_single_route_gets_a_singular_warning(monkeypatch):
    fake = FakeTomTom([make_route("a", 0.0)])

    routes, warnings = run(monkeypatch, fake)

    assert len(routes) == 1
    assert warnings == ["Only 1 distinct route was found for this trip."]


def test_absurdly_long_fallback_detours_are_rejected(monkeypatch):
    fake = FakeTomTom(
        [make_route("a", 0.0, 10_000), make_route("b", 0.5, 10_500)],
        via_results=[[make_route("v1", 1.0, 40_000)], [make_route("v2", 1.5, 40_000)]],
    )

    routes, warnings = run(monkeypatch, fake)

    assert len(routes) == 2
    assert warnings


def test_a_via_point_tomtom_cannot_route_is_skipped(monkeypatch):
    fake = FakeTomTom(
        [make_route("a", 0.0), make_route("b", 0.5)],
        via_results=[UpstreamError(400, "bad"), [make_route("v", 1.0, 11_000)]],
    )

    routes, _ = run(monkeypatch, fake)

    assert len(routes) == 3


def test_rate_limit_during_fallback_propagates(monkeypatch):
    fake = FakeTomTom([make_route("a", 0.0)], via_results=[UpstreamError(429, "slow down")])

    with pytest.raises(UpstreamError) as error:
        run(monkeypatch, fake)

    assert error.value.status == 429


def test_other_failure_during_fallback_keeps_the_routes_already_found(monkeypatch):
    fake = FakeTomTom(
        [make_route("a", 0.0), make_route("b", 0.5)], via_results=[UpstreamError(503, "down")]
    )

    routes, warnings = run(monkeypatch, fake)

    assert len(routes) == 2
    assert any("Could not look for more route options" in w for w in warnings)


def test_no_routes_at_all_raises_a_clear_error(monkeypatch):
    with pytest.raises(UpstreamError) as error:
        run(monkeypatch, FakeTomTom([]))

    assert error.value.status == 404


def test_a_route_that_contains_another_plus_a_detour_is_still_distinct(monkeypatch):
    base = make_route("a", 0.0)
    spur = [(42.0, 0.02 * i) for i in range(1, 21)]
    points = base.points + spur
    length = route_length_miles(points)
    with_detour = RawRoute(
        id="b",
        points=points,
        profile=[(0.0, 0.0), (length, 12_000.0)],
        distance_mi=length,
        duration_s=12_000,
    )
    fake = FakeTomTom([base, with_detour, make_route("c", 1.0)])

    routes, _ = run(monkeypatch, fake)

    assert len(routes) == 3
