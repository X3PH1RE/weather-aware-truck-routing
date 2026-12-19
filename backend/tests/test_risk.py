import pytest

from routing.risk import (
    Level,
    Weather,
    assess,
    classify_rain,
    classify_snow,
    classify_wind,
)

L, M, H, S, N = Level.LOW, Level.MODERATE, Level.HIGH, Level.SEVERE, Level.NO_TRAVEL


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0, L),
        (24.9, L),
        (25, M),
        (34.9, M),
        (35, H),
        (44.9, H),
        (45, S),
        (54.9, S),
        (55, N),
        (80, N),
    ],
)
def test_classify_wind(mph, expected):
    assert classify_wind(mph) == expected


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0, L),
        (0.099, L),
        (0.10, M),
        (0.249, M),
        (0.25, H),
        (0.499, H),
        (0.50, S),
        (1.00, S),
        (1.01, N),
    ],
)
def test_classify_rain(in_hr, expected):
    assert classify_rain(in_hr) == expected


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0, L),
        (0.4, L),
        (0.5, M),
        (0.99, M),
        (1.0, H),
        (1.99, H),
        (2.0, S),
        (3.0, S),
        (3.01, N),
    ],
)
def test_classify_snow(in_hr, expected):
    assert classify_snow(in_hr) == expected


def calm(**overrides) -> Weather:
    values = {"wind_mph": 0.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0}
    values.update(overrides)
    return Weather(**values)


@pytest.mark.parametrize(
    ("wind", "load", "expected"),
    [
        (50, 30_000, S),  # at the limit: rule needs strictly more than 30,000
        (50, 30_001, N),
        (40, 40_000, H),  # at the limit: rule needs strictly more than 40,000
        (40, 40_001, S),
        (55, 1, N),  # 55 mph is No Travel for any load
        (44.9, 80_000, S),
        (54.9, 80_000, N),
        (34.9, 80_000, M),  # below 35 mph no load rule applies
    ],
)
def test_wind_load_rules(wind, load, expected):
    assert assess(calm(wind_mph=wind), load).level == expected


def test_load_rule_is_named_in_reasons():
    result = assess(calm(wind_mph=40, rain_in_hr=0.3), 45_000)

    assert result.level == S
    assert result.wind == S
    assert any("45,000 lb" in reason for reason in result.reasons)


def test_load_does_not_affect_rain_or_snow():
    assert assess(calm(rain_in_hr=0.6), 80_000).level == S
    assert assess(calm(snow_in_hr=1.5), 80_000).level == H


def test_level_is_max_of_components():
    result = assess(calm(wind_mph=30, rain_in_hr=0.3, snow_in_hr=2.5), 10_000)

    assert (result.wind, result.rain, result.snow) == (M, H, S)
    assert result.level == S


def test_calm_weather_has_no_reasons():
    result = assess(calm(), 10_000)

    assert result.level == L
    assert result.reasons == ()


def test_level_labels():
    assert Level.NO_TRAVEL.label == "No Travel"
    assert Level.LOW.label == "Low"
