"""Route summaries and recommendation. Pure functions, no I/O."""

from dataclasses import dataclass

from .risk import Level
from .sampling import Checkpoint


@dataclass(frozen=True)
class RouteSummary:
    route_id: str
    miles_by_level: dict[Level, float]
    unknown_miles: float
    avg_risk: float
    duration_s: int


def summarize_route(
    route_id: str,
    checkpoints: list[Checkpoint],
    levels: list[Level | None],
    duration_s: int,
) -> RouteSummary:
    """Miles per risk level plus a mile-weighted average over checkpoints with known weather."""
    miles_by_level = {level: 0.0 for level in Level}
    unknown_miles = 0.0
    for checkpoint, level in zip(checkpoints, levels, strict=True):
        if level is None:
            unknown_miles += checkpoint.owned_miles
        else:
            miles_by_level[level] += checkpoint.owned_miles

    known_miles = sum(miles_by_level.values())
    weighted = sum(int(level) * miles for level, miles in miles_by_level.items())
    return RouteSummary(
        route_id=route_id,
        miles_by_level=miles_by_level,
        unknown_miles=unknown_miles,
        avg_risk=weighted / known_miles if known_miles > 0 else 0.0,
        duration_s=duration_s,
    )


MIN_WEATHER_COVERAGE = 0.8  # below this share of known weather, a route ranks after the rest


def _coverage(summary: RouteSummary) -> float:
    known = sum(summary.miles_by_level.values())
    total = known + summary.unknown_miles
    return known / total if total > 0 else 1.0


def _key(summary: RouteSummary) -> tuple[int, float, float, float, float, int]:
    """Smaller is better. Miles are rounded to 0.1 so sampling noise cannot decide a rank.

    Routes with too little weather data rank last: unknown stretches must never look safe.
    """
    miles = summary.miles_by_level
    return (
        0 if round(_coverage(summary), 6) >= MIN_WEATHER_COVERAGE else 1,
        round(miles[Level.NO_TRAVEL], 1),
        round(miles[Level.SEVERE], 1),
        round(miles[Level.HIGH], 1),
        round(summary.avg_risk, 2),
        summary.duration_s,
    )


def _hours(seconds: int) -> str:
    return f"{seconds / 3600:.1f} h"


def _reason(winner: RouteSummary, runner_up: RouteSummary) -> str:
    w, r = _key(winner), _key(runner_up)
    if w[0] != r[0]:
        return (
            "More complete weather data "
            f"({_coverage(winner):.0%} vs {_coverage(runner_up):.0%} of the route known)"
        )
    if w[1] != r[1]:
        return f"Fewer No Travel miles ({w[1]:.1f} vs {r[1]:.1f})"
    if w[2] != r[2]:
        return f"Fewer Severe miles ({w[2]:.1f} vs {r[2]:.1f})"
    if w[3] != r[3]:
        return f"Fewer High miles ({w[3]:.1f} vs {r[3]:.1f})"
    if w[4] != r[4]:
        return f"Lower average risk ({w[4]:.2f} vs {r[4]:.2f})"
    if w[5] != r[5]:
        return f"Shorter travel time ({_hours(w[5])} vs {_hours(r[5])})"
    return "Routes are equivalent on every measure"


def rank_routes(summaries: list[RouteSummary]) -> tuple[str, str]:
    """Return (winning route id, why it won against the runner-up)."""
    ranked = sorted(summaries, key=_key)
    if len(ranked) == 1:
        return ranked[0].route_id, "Only one route available"
    return ranked[0].route_id, _reason(ranked[0], ranked[1])
