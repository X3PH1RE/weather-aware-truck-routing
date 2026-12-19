"""Checkpoint sampling along a route. Pure functions, no I/O."""

import math
from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta

EARTH_RADIUS_MILES = 3958.8
MIN_GAP_MILES = 0.5  # closer than this to the destination, a regular mark is dropped

LatLng = tuple[float, float]
# (cumulative_mile, cumulative_seconds), monotonic non-decreasing.
Profile = list[tuple[float, float]]


@dataclass(frozen=True)
class Checkpoint:
    index: int
    lat: float
    lng: float
    mile: float
    eta: datetime
    owned_miles: float
    start_mile: float = 0.0  # where the stretch this checkpoint owns begins

    @property
    def end_mile(self) -> float:
        return self.start_mile + self.owned_miles


def haversine_miles(a: LatLng, b: LatLng) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(h))


def _cumulative_miles(points: list[LatLng]) -> list[float]:
    cumulative = [0.0]
    for previous, current in zip(points, points[1:], strict=False):
        cumulative.append(cumulative[-1] + haversine_miles(previous, current))
    return cumulative


def route_length_miles(points: list[LatLng]) -> float:
    return _cumulative_miles(points)[-1] if points else 0.0


def eta_at(profile: Profile, mile: float, departure: datetime) -> datetime:
    """Departure plus travel time to `mile`, interpolated and clamped to the profile."""
    if not profile:
        return departure
    miles = [entry[0] for entry in profile]
    if mile <= miles[0]:
        return departure + timedelta(seconds=profile[0][1])
    if mile >= miles[-1]:
        return departure + timedelta(seconds=profile[-1][1])

    upper = bisect_right(miles, mile)
    (m0, s0), (m1, s1) = profile[upper - 1], profile[upper]
    fraction = (mile - m0) / (m1 - m0) if m1 > m0 else 0.0
    return departure + timedelta(seconds=s0 + fraction * (s1 - s0))


def _position_at(points: list[LatLng], cumulative: list[float], mile: float) -> LatLng:
    upper = min(bisect_right(cumulative, mile), len(points) - 1)
    lower = upper - 1
    span = cumulative[upper] - cumulative[lower]
    fraction = (mile - cumulative[lower]) / span if span > 0 else 0.0
    lat = points[lower][0] + fraction * (points[upper][0] - points[lower][0])
    lng = points[lower][1] + fraction * (points[upper][1] - points[lower][1])
    return lat, lng


class RoutePath:
    """A route with its cumulative distances computed once, for repeated slicing."""

    def __init__(self, points: list[LatLng]):
        self.points = points
        self._cumulative = _cumulative_miles(points)
        self.length = self._cumulative[-1] if points else 0.0

    def position_at(self, mile: float) -> LatLng:
        return _position_at(self.points, self._cumulative, mile)

    def slice(self, start_mile: float, end_mile: float, step_miles: float) -> list[LatLng]:
        """Points from `start_mile` to `end_mile`, `step_miles` apart, ends included."""
        marks = [start_mile]
        mark = start_mile + step_miles
        while mark < end_mile - 1e-9:
            marks.append(mark)
            mark += step_miles
        marks.append(end_mile)
        return [self.position_at(m) for m in marks]


def resample(points: list[LatLng], step_miles: float) -> list[LatLng]:
    """Evenly spaced points along the route, always including the first and last."""
    cumulative = _cumulative_miles(points)
    length = cumulative[-1] if cumulative else 0.0
    if length <= 0:
        return points[:1]
    marks = [i * step_miles for i in range(int(length // step_miles) + 1)]
    marks.append(length)
    return [_position_at(points, cumulative, mile) for mile in marks]


def build_checkpoints(
    points: list[LatLng],
    profile: Profile,
    departure: datetime,
    interval_miles: int,
) -> list[Checkpoint]:
    """Checkpoints every `interval_miles`, plus origin and destination.

    Each checkpoint owns the road from the midpoint to its predecessor to the
    midpoint to its successor, so owned miles sum to the route length. The
    profile is rescaled when the provider's total distance differs from the
    polyline length.
    """
    cumulative = _cumulative_miles(points)
    length = cumulative[-1]

    if length <= 0:
        lat, lng = points[0]
        return [Checkpoint(0, lat, lng, 0.0, departure, 0.0)]

    marks = [i * interval_miles for i in range(int(length // interval_miles) + 1)]
    if length - marks[-1] < MIN_GAP_MILES and len(marks) > 1:
        marks.pop()  # the destination replaces a mark it nearly coincides with
    marks.append(length)

    profile_total = profile[-1][0] if profile else 0.0
    scale = profile_total / length if profile_total > 0 else 1.0

    checkpoints = []
    for i, mile in enumerate(marks):
        start = 0.0 if i == 0 else (marks[i - 1] + mile) / 2
        end = length if i == len(marks) - 1 else (mile + marks[i + 1]) / 2
        lat, lng = _position_at(points, cumulative, mile)
        checkpoints.append(
            Checkpoint(
                index=i,
                lat=lat,
                lng=lng,
                mile=mile,
                eta=eta_at(profile, mile * scale, departure),
                owned_miles=end - start,
                start_mile=start,
            )
        )
    return checkpoints
