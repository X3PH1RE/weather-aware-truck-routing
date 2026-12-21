"""Open-Meteo hourly forecasts, batched, cached and converted to the units the rules use."""

import logging
import time
from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import requests
from django.core.cache import cache

from .errors import UpstreamError
from .risk import Weather
from .sampling import LatLng

logger = logging.getLogger(__name__)

API_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_VARIABLES = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"
GRID_DEGREES = 0.05
CHUNK_SIZE = 100
WORKERS = 4
CACHE_TTL_S = 30 * 60
TIMEOUT_S = 20
RETRY_DELAY_S = 3.0
RETRYABLE_STATUSES = frozenset({429, 500, 502, 503, 504})
FORECAST_HORIZON_DAYS = 15  # Open-Meteo serves today plus 15 days
HOUR_TOLERANCE = timedelta(minutes=30)  # an hourly value covers the half hour either side
MM_PER_INCH = 25.4
CM_PER_INCH = 2.54


@dataclass(frozen=True)
class HourlySeries:
    times: list[datetime]  # UTC, hourly, ascending
    wind_mph: list[float | None]
    gust_mph: list[float | None]
    rain_in: list[float | None]  # inches per hour, rain plus showers
    snow_in: list[float | None]  # inches of snow per hour


def snap(lat: float, lng: float) -> LatLng:
    """Round to the 0.05 degree grid so nearby points share one forecast and one cache entry."""
    return (
        round(round(lat / GRID_DEGREES) * GRID_DEGREES, 2),
        round(round(lng / GRID_DEGREES) * GRID_DEGREES, 2),
    )


def _reason(response: requests.Response) -> str:
    """Open-Meteo says which limit was hit. It goes to our logs only, never to the browser."""
    try:
        reason = response.json().get("reason")
    except (ValueError, AttributeError):
        return ""
    return f" ({str(reason)[:200]})" if reason else ""


def _get(params: dict) -> list | dict:
    try:
        response = requests.get(API_URL, params=params, timeout=TIMEOUT_S)
    except requests.RequestException:
        raise UpstreamError(503, "Could not reach the weather service.") from None
    if response.status_code != 200:
        raise UpstreamError(
            response.status_code,
            f"The weather service returned status {response.status_code}{_reason(response)}.",
        )
    try:
        return response.json()
    except ValueError:
        raise UpstreamError(502, "The weather service returned an unreadable response.") from None


def _scaled(values: list[float | None], divisor: float) -> list[float | None]:
    return [None if v is None else v / divisor for v in values]


def _summed_in_inches(a: list[float | None], b: list[float | None]) -> list[float | None]:
    return [
        None if x is None or y is None else (x + y) / MM_PER_INCH for x, y in zip(a, b, strict=True)
    ]


def _parse(item: dict | None) -> HourlySeries | None:
    try:
        hourly = item["hourly"]
        return HourlySeries(
            times=[datetime.fromisoformat(t).replace(tzinfo=UTC) for t in hourly["time"]],
            wind_mph=hourly["wind_speed_10m"],
            gust_mph=hourly["wind_gusts_10m"],
            rain_in=_summed_in_inches(hourly["rain"], hourly["showers"]),
            snow_in=_scaled(hourly["snowfall"], CM_PER_INCH),
        )
    except (KeyError, TypeError, ValueError):
        return None


def _get_with_retry(params: dict) -> list | dict:
    """One more try after a short pause for a busy or briefly unreachable service."""
    try:
        return _get(params)
    except UpstreamError as error:
        if error.status not in RETRYABLE_STATUSES:
            raise
        time.sleep(RETRY_DELAY_S)
        return _get(params)


def _fetch_chunk(
    chunk: list[LatLng], start: date, end: date, failures: list[int]
) -> tuple[list[HourlySeries | None], bool]:
    """The forecasts for a chunk, and whether the request itself failed (not just missing data)."""
    params = {
        "latitude": ",".join(str(lat) for lat, _ in chunk),
        "longitude": ",".join(str(lng) for _, lng in chunk),
        "hourly": HOURLY_VARIABLES,
        "wind_speed_unit": "mph",
        "timezone": "UTC",
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
    }
    try:
        data = _get_with_retry(params)
    except UpstreamError as error:
        logger.warning("Open-Meteo chunk failed with status %s: %s", error.status, error.message)
        failures.append(error.status)
        return [None] * len(chunk), True
    items = data if isinstance(data, list) else [data]
    return [_parse(items[i]) if i < len(items) else None for i in range(len(chunk))], False


def fetch_hourly(
    points: list[LatLng],
    start: datetime,
    end: datetime,
    now: datetime | None = None,
    failures: list[int] | None = None,
    backup_used: list[int] | None = None,
) -> dict[LatLng, HourlySeries | None]:
    """Forecast for each distinct snapped point covering [start, end]. `None` means unknown.

    If `failures` is given, the upstream status of every request that failed and could not be
    covered by the backup source is appended to it. If `backup_used` is given, the number of
    locations that came from the backup source is appended to it.
    """
    now = now or datetime.now(UTC)
    snapped = list(dict.fromkeys(snap(lat, lng) for lat, lng in points))
    result: dict[LatLng, HourlySeries | None] = dict.fromkeys(snapped)

    start_date = start.astimezone(UTC).date()
    end_date = min(end.astimezone(UTC).date(), now.date() + timedelta(days=FORECAST_HORIZON_DAYS))
    if start_date > end_date:
        return result

    def cache_key(point: LatLng) -> str:
        return f"wx:{point[0]}:{point[1]}:{start_date}:{end_date}"

    missing = []
    for point in snapped:
        cached = cache.get(cache_key(point))
        if cached is None:
            missing.append(point)
        else:
            result[point] = cached

    failed_statuses: list[int] = []
    chunks = [missing[i : i + CHUNK_SIZE] for i in range(0, len(missing), CHUNK_SIZE)]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        fetched = pool.map(
            lambda chunk: _fetch_chunk(chunk, start_date, end_date, failed_statuses), chunks
        )
        outcomes = list(fetched)
    to_backup: list[LatLng] = []
    for chunk, (series_list, request_failed) in zip(chunks, outcomes, strict=True):
        for point, series in zip(chunk, series_list, strict=True):
            result[point] = series
            if series is not None:
                cache.set(cache_key(point), series, CACHE_TTL_S)
            elif request_failed:
                to_backup.append(point)

    served = 0
    if to_backup:
        from . import backup_weather  # imported here: it needs this module's types

        for point, series in backup_weather.fetch_many(to_backup).items():
            result[point] = series
            served += series is not None
    if backup_used is not None and served:
        backup_used.append(served)
    if failures is not None and failed_statuses and served < len(to_backup):
        failures.extend(failed_statuses)  # some locations have no forecast from either source
    return result


def weather_at(series: HourlySeries | None, when: datetime) -> Weather | None:
    """Conditions at the hour nearest `when`; None if outside the forecast or a value is missing."""
    if series is None or not series.times:
        return None
    when = when.astimezone(UTC)
    times = series.times
    if when < times[0] - HOUR_TOLERANCE or when > times[-1] + HOUR_TOLERANCE:
        return None

    upper = bisect_left(times, when)
    candidates = [i for i in (upper - 1, upper) if 0 <= i < len(times)]
    index = min(candidates, key=lambda i: abs(times[i] - when))

    wind, rain, snow = series.wind_mph[index], series.rain_in[index], series.snow_in[index]
    if wind is None or rain is None or snow is None:
        return None
    return Weather(wind_mph=wind, rain_in_hr=rain, snow_in_hr=snow, gust_mph=series.gust_mph[index])
