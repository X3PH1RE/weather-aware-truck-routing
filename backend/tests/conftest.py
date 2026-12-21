import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def _clear_cache():
    """Throttle counters and provider caches must not leak between tests."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _no_retry_pause(monkeypatch):
    """Tests must not wait out the pause before a retry."""
    from routing import weather_client

    monkeypatch.setattr(weather_client, "RETRY_DELAY_S", 0)


@pytest.fixture(autouse=True)
def _no_backup_network(monkeypatch):
    """Tests never reach MET Norway unless they swap this out on purpose."""
    from routing import backup_weather

    monkeypatch.setattr(backup_weather, "_fetch_point", lambda point: None)
