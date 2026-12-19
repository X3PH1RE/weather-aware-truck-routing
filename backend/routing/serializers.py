from datetime import UTC, datetime, timedelta

from rest_framework import serializers

from .analysis import AnalyzeRequest
from .sampling import haversine_miles
from .tomtom_client import Place

INTERVAL_CHOICES = (10, 25, 50)
MAX_LOAD_LBS = 80_000
MAX_DEPARTURE_DAYS = 14  # keeps ETAs inside the weather forecast
PAST_GRACE = timedelta(minutes=5)  # tolerate clock skew between browser and server
MIN_TRIP_MILES = 0.1


class PlaceSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lng = serializers.FloatField(min_value=-180, max_value=180)
    label = serializers.CharField(required=False, allow_blank=True, default="", max_length=200)

    def to_place(self) -> Place:
        data = self.validated_data
        return Place(label=data["label"], lat=data["lat"], lng=data["lng"])


class AnalyzeRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.CharField()
    load_lbs = serializers.IntegerField(min_value=1, max_value=MAX_LOAD_LBS)
    interval_miles = serializers.ChoiceField(choices=INTERVAL_CHOICES, default=25)

    def validate_departure(self, value: str) -> datetime:
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            raise serializers.ValidationError(
                "Use an ISO 8601 date and time, for example 2026-12-21T08:00:00-05:00."
            ) from None
        if moment.tzinfo is None:
            raise serializers.ValidationError("Departure must include a timezone offset.")
        now = datetime.now(UTC)
        if moment < now - PAST_GRACE:
            raise serializers.ValidationError("Departure cannot be in the past.")
        if moment > now + timedelta(days=MAX_DEPARTURE_DAYS):
            raise serializers.ValidationError(
                f"Departure must be within the next {MAX_DEPARTURE_DAYS} days (the forecast range)."
            )
        return moment

    def validate(self, attrs: dict) -> dict:
        o, d = attrs["origin"], attrs["destination"]
        if haversine_miles((o["lat"], o["lng"]), (d["lat"], d["lng"])) < MIN_TRIP_MILES:
            raise serializers.ValidationError(
                {"destination": "Origin and destination are the same place."}
            )
        return attrs

    def to_request(self) -> AnalyzeRequest:
        data = self.validated_data
        return AnalyzeRequest(
            origin=Place(data["origin"]["label"], data["origin"]["lat"], data["origin"]["lng"]),
            destination=Place(
                data["destination"]["label"], data["destination"]["lat"], data["destination"]["lng"]
            ),
            departure=data["departure"],
            load_lbs=data["load_lbs"],
            interval_miles=data["interval_miles"],
        )
