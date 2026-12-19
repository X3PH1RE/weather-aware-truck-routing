"""Weather risk classification. Pure functions, no I/O.

Thresholds are lower-bound inclusive. The No Travel edge is inclusive for wind
(>= 55 mph) and strict for rain and snow (> 1.00 in/hr, > 3.0 in/hr), matching
the wording of the rules.
"""

from dataclasses import dataclass
from enum import IntEnum


class Level(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return self.name.replace("_", " ").title()


@dataclass(frozen=True)
class Thresholds:
    """Lower bounds of Moderate, High, Severe and the No Travel edge."""

    moderate: float
    high: float
    severe: float
    no_travel: float
    no_travel_is_strict: bool = False


WIND_MPH = Thresholds(25, 35, 45, 55)
RAIN_IN_HR = Thresholds(0.10, 0.25, 0.50, 1.00, no_travel_is_strict=True)
SNOW_IN_HR = Thresholds(0.5, 1.0, 2.0, 3.0, no_travel_is_strict=True)

# Load rules apply to wind only; weights are strictly greater-than.
SEVERE_WIND_NO_TRAVEL_LOAD_LBS = 30_000  # wind 45 to 54 mph
HIGH_WIND_SEVERE_LOAD_LBS = 40_000  # wind 35 to 44 mph


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float
    gust_mph: float | None = None


@dataclass(frozen=True)
class Assessment:
    level: Level
    wind: Level
    rain: Level
    snow: Level
    reasons: tuple[str, ...]


def _classify(value: float, t: Thresholds) -> Level:
    over_edge = value > t.no_travel if t.no_travel_is_strict else value >= t.no_travel
    if over_edge:
        return Level.NO_TRAVEL
    if value >= t.severe:
        return Level.SEVERE
    if value >= t.high:
        return Level.HIGH
    if value >= t.moderate:
        return Level.MODERATE
    return Level.LOW


def classify_wind(mph: float) -> Level:
    return _classify(mph, WIND_MPH)


def classify_rain(in_hr: float) -> Level:
    return _classify(in_hr, RAIN_IN_HR)


def classify_snow(in_hr: float) -> Level:
    return _classify(in_hr, SNOW_IN_HR)


def _apply_load_rules(wind_level: Level, load_lbs: int) -> Level:
    if wind_level == Level.SEVERE and load_lbs > SEVERE_WIND_NO_TRAVEL_LOAD_LBS:
        return Level.NO_TRAVEL
    if wind_level == Level.HIGH and load_lbs > HIGH_WIND_SEVERE_LOAD_LBS:
        return Level.SEVERE
    return wind_level


def assess(weather: Weather, load_lbs: int) -> Assessment:
    base_wind = classify_wind(weather.wind_mph)
    wind = _apply_load_rules(base_wind, load_lbs)
    rain = classify_rain(weather.rain_in_hr)
    snow = classify_snow(weather.snow_in_hr)

    reasons: list[str] = []
    if wind != base_wind:
        reasons.append(f"Wind {weather.wind_mph:g} mph with {load_lbs:,} lb load: {wind.label}")
    elif wind > Level.LOW:
        reasons.append(f"Wind {weather.wind_mph:g} mph: {wind.label}")
    if rain > Level.LOW:
        reasons.append(f"Rain {weather.rain_in_hr:g} in/hr: {rain.label}")
    if snow > Level.LOW:
        reasons.append(f"Snow {weather.snow_in_hr:g} in/hr: {snow.label}")

    return Assessment(
        level=max(wind, rain, snow),
        wind=wind,
        rain=rain,
        snow=snow,
        reasons=tuple(reasons),
    )
