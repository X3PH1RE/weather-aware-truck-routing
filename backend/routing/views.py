import logging

from rest_framework.decorators import api_view, throttle_classes
from rest_framework.request import Request
from rest_framework.response import Response

from .analysis import analyze
from .errors import NotConfigured, UpstreamError
from .serializers import AnalyzeRequestSerializer
from .throttles import AnalyzeThrottle, SuggestThrottle
from .tomtom_client import suggest

logger = logging.getLogger(__name__)


def _upstream_error(error: UpstreamError) -> Response:
    """Friendly JSON for a failed third-party call. Never forwards upstream text."""
    logger.warning("Upstream failure with status %s", error.status)
    if error.status == 429:
        return Response(
            {"error": "The service is busy right now. Please try again in a minute."}, status=503
        )
    if error.status in (400, 404):
        return Response({"error": "No truck route was found between those places."}, status=422)
    if isinstance(error, NotConfigured):
        return Response(
            {"error": "The server is not configured to reach the routing service."}, status=500
        )
    return Response(
        {"error": "A routing or weather service is unavailable. Please try again."}, status=502
    )


@api_view(["GET"])
def health(_request: Request) -> Response:
    return Response({"status": "ok"})


@api_view(["GET"])
@throttle_classes([SuggestThrottle])
def suggest_places(request: Request) -> Response:
    try:
        places = suggest(request.query_params.get("q", ""))
    except UpstreamError as error:
        if error.status in (400, 404):
            places = []  # an unsearchable query simply has no matches
        else:
            return _upstream_error(error)
    return Response({"results": [{"label": p.label, "lat": p.lat, "lng": p.lng} for p in places]})


@api_view(["POST"])
@throttle_classes([AnalyzeThrottle])
def analyze_routes(request: Request) -> Response:
    serializer = AnalyzeRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        result = analyze(serializer.to_request())
    except UpstreamError as error:
        return _upstream_error(error)
    return Response(result)
