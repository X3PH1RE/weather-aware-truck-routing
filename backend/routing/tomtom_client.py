"""Thin client for TomTom truck routing and place search.

All HTTP goes through `_get` so tests patch one seam. Errors never carry URLs or keys.
"""

from dataclasses import dataclass
from datetime import UTC, datetime

import requests
from django.conf import settings
from django.core.cache import cache

from .errors import NotConfigured, UpstreamError
from .sampling import LatLng, Profile

BASE_URL = "https://api.tomtom.com"
METERS_PER_MILE = 1609.344
KG_PER_LB = 0.45359237
TIMEOUT_S = 30
SUGGEST_TTL_S = 600
MIN_QUERY_LENGTH = 2
MAX_QUERY_LENGTH = 200


@dataclass(frozen=True)
class Place:
    label: str
    lat: float
    lng: float


@dataclass(frozen=True)
class RawRoute:
    id: str
    points: list[LatLng]
    profile: Profile
    distance_mi: float
    duration_s: int


def _get(url: str, params: dict) -> dict:
    key = settings.TOMTOM_API_KEY
    if not key:
        raise NotConfigured("The routing service is not configured.")
    try:
        response = requests.get(url, params={**params, "key": key}, timeout=TIMEOUT_S)
    except requests.RequestException:
        # Deliberately no exception chaining: requests embeds the URL, key included.
        raise UpstreamError(503, "Could not reach the routing service.") from None
    if response.status_code != 200:
        raise UpstreamError(
            response.status_code, f"The routing service returned status {response.status_code}."
        )
    try:
        return response.json()
    except ValueError:
        raise UpstreamError(502, "The routing service returned an unreadable response.") from None


def suggest(query: str) -> list[Place]:
    query = query.strip()[:MAX_QUERY_LENGTH]
    if len(query) < MIN_QUERY_LENGTH:
        return []

    cache_key = f"suggest:{query.lower()}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    data = _get(
        f"{BASE_URL}/search/2/search/{requests.utils.quote(query, safe='')}.json",
        {"limit": 5, "typeahead": "true", "countrySet": "US", "idxSet": "Geo,Addr,POI"},
    )
    places = []
    for result in data.get("results", []):
        position = result.get("position")
        label = result.get("address", {}).get("freeformAddress")
        if not position or not label:
            continue
        poi_name = result.get("poi", {}).get("name")
        places.append(
            Place(
                label=f"{poi_name}, {label}" if poi_name else label,
                lat=position["lat"],
                lng=position["lon"],
            )
        )
    cache.set(cache_key, places, SUGGEST_TTL_S)
    return places


def _profile(route: dict, distance_mi: float, duration_s: int) -> Profile:
    """Cumulative (mile, seconds) from guidance instructions, anchored to the summary."""
    profile = [
        (item["routeOffsetInMeters"] / METERS_PER_MILE, float(item["travelTimeInSeconds"]))
        for item in route.get("guidance", {}).get("instructions", [])
    ]
    if not profile or profile[0] != (0.0, 0.0):
        profile.insert(0, (0.0, 0.0))
    if profile[-1][0] < distance_mi:
        profile.append((distance_mi, float(duration_s)))
    return profile


def fetch_routes(
    origin: LatLng,
    dest: LatLng,
    departure: datetime,
    gross_weight_lb: int,
    alternatives: int = 2,
    via: list[LatLng] | None = None,
) -> list[RawRoute]:
    stops = [origin, *(via or []), dest]
    locations = ":".join(f"{lat},{lng}" for lat, lng in stops)
    data = _get(
        f"{BASE_URL}/routing/1/calculateRoute/{locations}/json",
        {
            "travelMode": "truck",
            "vehicleCommercial": "true",
            "vehicleWeight": round(gross_weight_lb * KG_PER_LB),
            "maxAlternatives": alternatives,
            "routeRepresentation": "polyline",
            "computeTravelTimeFor": "all",
            "instructionsType": "coded",
            "departAt": departure.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
    )

    routes = []
    for index, route in enumerate(data.get("routes", [])):
        summary = route["summary"]
        distance_mi = summary["lengthInMeters"] / METERS_PER_MILE
        duration_s = int(summary["travelTimeInSeconds"])
        points = [
            (point["latitude"], point["longitude"])
            for leg in route["legs"]
            for point in leg["points"]
        ]
        routes.append(
            RawRoute(
                id=f"tomtom-{index}",
                points=points,
                profile=_profile(route, distance_mi, duration_s),
                distance_mi=distance_mi,
                duration_s=duration_s,
            )
        )
    return routes
