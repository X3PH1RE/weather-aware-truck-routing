from rest_framework.throttling import AnonRateThrottle


class AnalyzeThrottle(AnonRateThrottle):
    """Each analysis spends routing and weather quota, so it has the tightest limit."""

    scope = "analyze"


class SuggestThrottle(AnonRateThrottle):
    scope = "suggest"
