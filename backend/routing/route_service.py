"""Produce up to three distinct truck routes: TomTom alternatives first, then a detour fallback."""

import math
from dataclasses import replace
from datetime import datetime

from .errors import UpstreamError
from .sampling import LatLng, haversine_miles, resample, route_length_miles
from .tomtom_client import RawRoute, fetch_routes

TARGET_ROUTES = 3
DUPLICATE_OVERLAP = 0.9
OVERLAP_STEP_MILES = 2.0
OVERLAP_NEAR_MILES = 1.0
FALLBACK_OFFSET_FRACTION = 0.08  # via point sits this fraction of the trip length off the line
MAX_FALLBACK_DETOUR = 1.6  # reject fallback routes slower than this multiple of the fastest
_CELL_DEGREES = 0.02
_MILES_PER_DEGREE = 69.09


def _cell(point: LatLng) -> tuple[int, int]:
    return round(point[0] / _CELL_DEGREES), round(point[1] / _CELL_DEGREES)


def overlap_ratio(a: list[LatLng], b: list[LatLng]) -> float:
    """Fraction of route `a` (sampled every 2 miles) lying within 1 mile of route `b`."""
    sample_a = resample(a, OVERLAP_STEP_MILES)
    sample_b = resample(b, OVERLAP_STEP_MILES)
    grid: dict[tuple[int, int], list[LatLng]] = {}
    for point in sample_b:
        grid.setdefault(_cell(point), []).append(point)

    def is_near(point: LatLng) -> bool:
        row, col = _cell(point)
        return any(
            haversine_miles(point, other) <= OVERLAP_NEAR_MILES
            for d_row in (-1, 0, 1)
            for d_col in (-1, 0, 1)
            for other in grid.get((row + d_row, col + d_col), [])
        )

    return sum(is_near(p) for p in sample_a) / len(sample_a)


def _is_duplicate(candidate: RawRoute, kept: list[RawRoute]) -> bool:
    return any(
        min(
            overlap_ratio(candidate.points, other.points),
            overlap_ratio(other.points, candidate.points),
        )
        > DUPLICATE_OVERLAP
        for other in kept
    )


def _distinct(routes: list[RawRoute], kept: list[RawRoute]) -> list[RawRoute]:
    for route in routes:
        if len(kept) < TARGET_ROUTES and not _is_duplicate(route, kept):
            kept.append(route)
    return kept


def _via_points(route: RawRoute) -> list[LatLng]:
    """Two candidate via points, one on each side of the middle of the trip."""
    start, end = route.points[0], route.points[-1]
    middle = resample(route.points, max(route_length_miles(route.points) / 2, 1.0))[1]
    d_lat, d_lng = end[0] - start[0], end[1] - start[1]
    norm = math.hypot(d_lat, d_lng * math.cos(math.radians(middle[0]))) or 1.0
    offset_deg = route.distance_mi * FALLBACK_OFFSET_FRACTION / _MILES_PER_DEGREE
    perp_lat = -d_lng * math.cos(math.radians(middle[0])) / norm * offset_deg
    perp_lng = d_lat / norm * offset_deg / max(math.cos(math.radians(middle[0])), 0.1)
    return [
        (middle[0] + perp_lat, middle[1] + perp_lng),
        (middle[0] - perp_lat, middle[1] - perp_lng),
    ]


def get_routes(
    origin: LatLng, dest: LatLng, departure: datetime, gross_weight_lb: int
) -> tuple[list[RawRoute], list[str]]:
    """Up to three distinct routes plus warnings. Never returns near-duplicate routes."""
    found = fetch_routes(origin, dest, departure, gross_weight_lb, alternatives=TARGET_ROUTES - 1)
    if not found:
        raise UpstreamError(404, "No truck route was found between those places.")

    routes = _distinct(found, [])
    warnings: list[str] = []
    if len(routes) < TARGET_ROUTES:
        fastest = min(route.duration_s for route in routes)
        for via in _via_points(routes[0]):
            if len(routes) >= TARGET_ROUTES:
                break
            try:
                detours = fetch_routes(
                    origin, dest, departure, gross_weight_lb, alternatives=0, via=[via]
                )
            except UpstreamError as error:
                if error.status in (400, 404):
                    continue  # this via point is not routable; try the other side
                if error.status == 429 or not routes:
                    raise
                # The routes already found are still useful; say the search was cut short.
                warnings.append("Could not look for more route options right now.")
                break
            plausible = [r for r in detours if r.duration_s <= fastest * MAX_FALLBACK_DETOUR]
            _distinct(plausible, routes)

    if len(routes) < TARGET_ROUTES:
        noun = "route was" if len(routes) == 1 else "routes were"
        warnings.append(f"Only {len(routes)} distinct {noun} found for this trip.")

    return [replace(route, id=f"route-{i}") for i, route in enumerate(routes, start=1)], warnings
