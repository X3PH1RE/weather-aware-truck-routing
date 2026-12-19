from datetime import UTC, datetime

import pytest

from routing.recommend import RouteSummary, rank_routes, summarize_route
from routing.risk import Level
from routing.sampling import Checkpoint

NOW = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)


def route(route_id, *, no_travel=0.0, severe=0.0, high=0.0, avg=0.0, duration=36_000):
    miles = {Level.NO_TRAVEL: no_travel, Level.SEVERE: severe, Level.HIGH: high}
    return RouteSummary(
        route_id=route_id,
        miles_by_level={level: miles.get(level, 0.0) for level in Level},
        unknown_miles=0.0,
        avg_risk=avg,
        duration_s=duration,
    )


def checkpoint(index: int, owned: float) -> Checkpoint:
    return Checkpoint(index=index, lat=0.0, lng=0.0, mile=index * 25.0, eta=NOW, owned_miles=owned)


# ---- summarize_route -------------------------------------------------------


def test_summarize_sums_owned_miles_per_level():
    checkpoints = [checkpoint(0, 12.5), checkpoint(1, 25), checkpoint(2, 25), checkpoint(3, 12.5)]
    levels = [Level.LOW, Level.HIGH, Level.HIGH, Level.SEVERE]

    summary = summarize_route("a", checkpoints, levels, 7200)

    assert summary.miles_by_level[Level.HIGH] == 50
    assert summary.miles_by_level[Level.SEVERE] == 12.5
    assert summary.miles_by_level[Level.LOW] == 12.5
    assert summary.unknown_miles == 0
    assert summary.duration_s == 7200


def test_average_risk_is_mile_weighted():
    checkpoints = [checkpoint(0, 75), checkpoint(1, 25)]

    summary = summarize_route("a", checkpoints, [Level.LOW, Level.SEVERE], 3600)

    assert summary.avg_risk == pytest.approx(0.75)  # (75*0 + 25*3) / 100


def test_unknown_checkpoints_are_excluded_from_average_and_counted_separately():
    checkpoints = [checkpoint(0, 50), checkpoint(1, 50), checkpoint(2, 50)]

    summary = summarize_route("a", checkpoints, [Level.HIGH, None, Level.HIGH], 3600)

    assert summary.unknown_miles == 50
    assert summary.avg_risk == pytest.approx(2.0)
    assert sum(summary.miles_by_level.values()) == 100


def test_summary_with_no_known_checkpoints_has_zero_average():
    summary = summarize_route("a", [checkpoint(0, 10)], [None], 600)

    assert summary.avg_risk == 0.0
    assert summary.unknown_miles == 10


# ---- rank_routes -----------------------------------------------------------


def test_no_travel_miles_decide_first():
    winner, reason = rank_routes([route("a", no_travel=10), route("b", severe=99, high=99)])

    assert winner == "b"
    assert "No Travel miles" in reason


def test_severe_miles_decide_before_high_miles():
    winner, reason = rank_routes([route("a", severe=0, high=90), route("b", severe=5, high=0)])

    assert winner == "a"
    assert reason == "Fewer Severe miles (0.0 vs 5.0)"


def test_high_miles_decide_when_severe_ties():
    winner, reason = rank_routes([route("a", high=40), route("b", high=12.5)])

    assert winner == "b"
    assert reason == "Fewer High miles (12.5 vs 40.0)"


def test_average_risk_decides_when_miles_tie():
    winner, reason = rank_routes([route("a", avg=0.85), route("b", avg=0.40)])

    assert winner == "b"
    assert reason == "Lower average risk (0.40 vs 0.85)"


def test_duration_decides_last():
    winner, reason = rank_routes([route("a", duration=40_000), route("b", duration=37_800)])

    assert winner == "b"
    assert reason == "Shorter travel time (10.5 h vs 11.1 h)"


def test_a_much_longer_route_still_loses_to_less_risk_only_on_priority_order():
    slow_safe = route("slow", severe=0, duration=90_000)
    fast_risky = route("fast", severe=1, duration=30_000)

    assert rank_routes([fast_risky, slow_safe])[0] == "slow"


def test_all_routes_with_no_travel_still_pick_the_least_bad():
    winner, _ = rank_routes([route("a", no_travel=60), route("b", no_travel=20)])

    assert winner == "b"


def test_miles_within_rounding_are_treated_as_equal():
    winner, reason = rank_routes(
        [route("a", severe=10.04, duration=40_000), route("b", severe=10.0, duration=30_000)]
    )

    assert winner == "b"
    assert "travel time" in reason


def test_high_miles_within_rounding_are_treated_as_equal():
    winner, reason = rank_routes([route("a", high=10.04, avg=0.2), route("b", high=10.0, avg=0.5)])

    assert winner == "a"
    assert "average risk" in reason


def test_input_order_does_not_change_the_winner():
    routes = [route("a", severe=3), route("b", severe=1), route("c", severe=2)]

    assert rank_routes(routes)[0] == rank_routes(list(reversed(routes)))[0] == "b"


def test_single_route_is_recommended_with_an_explanation():
    winner, reason = rank_routes([route("only")])

    assert winner == "only"
    assert reason == "Only one route available"
