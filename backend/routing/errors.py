class UpstreamError(Exception):
    """A third-party service failed. `status` is the upstream HTTP status (or 503 if unreachable).

    Messages must never contain URLs or API keys.
    """

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class NotConfigured(UpstreamError):
    """A required server-side setting (such as an API key) is missing."""

    def __init__(self, message: str):
        super().__init__(500, message)
