"""Backup forecasts from MET Norway, used when Open-Meteo refuses or fails.

MET Norway has no account or key, but it serves one location per request and reports liquid
water, not snow. So it is slower than Open-Meteo and snowfall is an estimate from temperature.
That is why it is only a fallback, and why the app tells the driver when it was used.
Data: MET Norway, CC BY 4.0 (https://api.met.no/).
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import requests
from django.conf import settings
from django.core.cache import cache

from .sampling import LatLng
from .weather_client import MM_PER_INCH, HourlySeries

logger = logging.getLogger(__name__)

API_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
TIMEOUT_S = 15
WORKERS = 20  # MET Norway allows up to 20 requests a second; each takes one to three seconds
CACHE_TTL_S = 30 * 60
MPH_PER_MPS = 2.23694
SNOW_BELOW_C = 1.0  # precipitation at or below this air temperature falls as snow
SNOW_CM_PER_MM_WATER = 1.0  # a 10:1 snow-to-water ratio: 1 mm of water is about 1 cm of snow
CM_PER_INCH = 2.54


def _user_agent() -> str:
    # MET Norway asks every client to identify itself.
    return getattr(settings, "WEATHER_USER_AGENT", "weather-aware-truck-routing")


def _precip_mm_per_hour(entry: dict) -> float | None:
    data = entry.get("data", {})
    hourly = data.get("next_1_hours", {}).get("details", {}).get("precipitation_amount")
    if hourly is not None:
        return float(hourly)
    six = data.get("next_6_hours", {}).get("details", {}).get("precipitation_amount")
    return None if six is None else float(six) / 6  # later in the forecast it is 6-hourly


def parse(payload: dict) -> HourlySeries | None:
    """Convert a MET Norway `compact` response to the units the risk rules use."""
    try:
        entries = payload["properties"]["timeseries"]
    except (KeyError, TypeError):
        return None
    times, wind, rain, snow = [], [], [], []
    for entry in entries:
        try:
            details = entry["data"]["instant"]["details"]
            moment = datetime.fromisoformat(entry["time"].replace("Z", "+00:00")).astimezone(UTC)
            speed = float(details["wind_speed"]) * MPH_PER_MPS
            temperature = float(details["air_temperature"])
        except (KeyError, TypeError, ValueError):
            continue
        precip = _precip_mm_per_hour(entry)
        times.append(moment)
        wind.append(speed)
        if precip is None:
            rain.append(None)
            snow.append(None)
        elif temperature <= SNOW_BELOW_C:
            rain.append(0.0)
            snow.append(precip * SNOW_CM_PER_MM_WATER / CM_PER_INCH)
        else:
            rain.append(precip / MM_PER_INCH)
            snow.append(0.0)
    if not times:
        return None
    return HourlySeries(
        times=times, wind_mph=wind, gust_mph=[None] * len(times), rain_in=rain, snow_in=snow
    )


def _fetch_point(point: LatLng) -> HourlySeries | None:
    key = f"mn:{point[0]}:{point[1]}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        response = requests.get(
            API_URL,
            params={"lat": point[0], "lon": point[1]},
            headers={"User-Agent": _user_agent()},
            timeout=TIMEOUT_S,
        )
        if response.status_code != 200:
            logger.warning("MET Norway returned status %s", response.status_code)
            return None
        series = parse(response.json())
    except (requests.RequestException, ValueError):
        logger.warning("MET Norway could not be reached")
        return None
    if series is not None:
        cache.set(key, series, CACHE_TTL_S)
    return series


def fetch_many(points: list[LatLng]) -> dict[LatLng, HourlySeries | None]:
    """Forecast for each point, a few requests at a time. `None` means unknown."""
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        return dict(zip(points, pool.map(_fetch_point, points), strict=True))
