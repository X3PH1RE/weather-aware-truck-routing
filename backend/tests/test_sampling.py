from datetime import UTC, datetime, timedelta

import pytest

from routing.sampling import (
    RoutePath,
    build_checkpoints,
    eta_at,
    haversine_miles,
    resample,
    route_length_miles,
)

DEPARTURE = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)
MILES_PER_DEGREE = 69.09  # approx, along a meridian


def meridian_line(miles: float, step: float = 1.0) -> list[tuple[float, float]]:
    """Points heading north along longitude 0, about `step` miles apart."""
    count = max(int(miles / step), 1)
    return [(40 + i * step / MILES_PER_DEGREE, 0.0) for i in range(count + 1)]


def sixty_mph(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    length = route_length_miles(points)
    return [(0.0, 0.0), (length, length * 60)]  # 1 mile per minute


def test_haversine_one_degree_of_latitude():
    assert haversine_miles((40.0, 0.0), (41.0, 0.0)) == pytest.approx(69.09, abs=0.1)


def test_checkpoints_every_interval_including_both_ends():
    points = meridian_line(100)
    length = route_length_miles(points)

    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    assert [round(c.mile) for c in checkpoints] == [0, 25, 50, 75, round(length)]
    assert checkpoints[0].lat == pytest.approx(points[0][0])
    assert checkpoints[-1].lat == pytest.approx(points[-1][0])


def test_owned_miles_sum_to_route_length_and_ends_own_half_interval():
    points = meridian_line(100)
    length = route_length_miles(points)

    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    assert sum(c.owned_miles for c in checkpoints) == pytest.approx(length, abs=0.01)
    assert checkpoints[0].owned_miles == pytest.approx(12.5, abs=0.1)
    assert checkpoints[2].owned_miles == pytest.approx(25, abs=0.1)


def test_partial_last_interval_keeps_destination():
    points = meridian_line(60)
    length = route_length_miles(points)

    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    assert [round(c.mile) for c in checkpoints] == [0, 25, 50, round(length)]
    assert sum(c.owned_miles for c in checkpoints) == pytest.approx(length, abs=0.01)


def test_route_shorter_than_interval_has_origin_and_destination():
    points = meridian_line(8)
    length = route_length_miles(points)

    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    assert len(checkpoints) == 2
    assert sum(c.owned_miles for c in checkpoints) == pytest.approx(length, abs=0.01)


def test_zero_length_route_has_a_single_checkpoint():
    points = [(40.0, -75.0), (40.0, -75.0)]

    checkpoints = build_checkpoints(points, [(0.0, 0.0)], DEPARTURE, 25)

    assert len(checkpoints) == 1
    assert checkpoints[0].owned_miles == 0
    assert checkpoints[0].eta == DEPARTURE


def test_single_point_route_has_a_single_checkpoint():
    checkpoints = build_checkpoints([(40.0, -75.0)], [], DEPARTURE, 25)

    assert len(checkpoints) == 1


def test_etas_are_monotonic_and_follow_the_profile():
    points = meridian_line(100)
    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    etas = [c.eta for c in checkpoints]
    assert etas == sorted(etas)
    assert etas[0] == DEPARTURE
    assert checkpoints[1].eta == DEPARTURE + timedelta(minutes=25)


def test_profile_with_a_different_total_length_is_scaled_to_the_polyline():
    points = meridian_line(100)
    length = route_length_miles(points)
    one_hour_profile = [(0.0, 0.0), (length * 2, 3600.0)]

    checkpoints = build_checkpoints(points, one_hour_profile, DEPARTURE, 25)

    assert checkpoints[-1].eta == DEPARTURE + timedelta(hours=1)


def test_eta_at_interpolates_between_profile_entries():
    profile = [(0.0, 0.0), (10.0, 600.0), (30.0, 3600.0)]

    assert eta_at(profile, 5.0, DEPARTURE) == DEPARTURE + timedelta(seconds=300)
    assert eta_at(profile, 20.0, DEPARTURE) == DEPARTURE + timedelta(seconds=2100)


def test_eta_at_clamps_outside_the_profile():
    profile = [(0.0, 0.0), (10.0, 600.0)]

    assert eta_at(profile, -3.0, DEPARTURE) == DEPARTURE
    assert eta_at(profile, 50.0, DEPARTURE) == DEPARTURE + timedelta(seconds=600)


def test_resample_is_evenly_spaced_and_keeps_both_ends():
    points = meridian_line(100)
    length = route_length_miles(points)

    sampled = resample(points, 10)

    assert sampled[0] == pytest.approx(points[0])
    assert sampled[-1] == pytest.approx(points[-1])
    assert len(sampled) == int(length // 10) + 2
    assert haversine_miles(sampled[0], sampled[1]) == pytest.approx(10, abs=0.05)


def test_route_path_slice_covers_the_range_at_the_requested_step():
    path = RoutePath(meridian_line(100))

    sliced = path.slice(20, 50, 10)

    assert haversine_miles(sliced[0], path.position_at(20)) == pytest.approx(0, abs=0.01)
    assert haversine_miles(sliced[-1], path.position_at(50)) == pytest.approx(0, abs=0.01)
    assert len(sliced) == 4
    assert path.length == pytest.approx(route_length_miles(meridian_line(100)))


def test_route_path_slice_of_a_tiny_range_still_has_two_points():
    path = RoutePath(meridian_line(100))

    assert len(path.slice(30, 30.2, 10)) == 2


def test_checkpoints_know_where_their_owned_stretch_starts():
    points = meridian_line(100)
    checkpoints = build_checkpoints(points, sixty_mph(points), DEPARTURE, 25)

    assert checkpoints[0].start_mile == 0
    assert checkpoints[1].start_mile == pytest.approx(12.5)
    assert checkpoints[1].end_mile == pytest.approx(37.5)
    assert checkpoints[-1].end_mile == pytest.approx(route_length_miles(points))
