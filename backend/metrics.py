"""Request ID handling and Prometheus metrics for FastAPI services.

Each service generates (or propagates) an ``X-Request-ID`` header so requests
can be traced from the browser through the central API into the microservices.
Prometheus counters track requests, status codes and downstream calls per
service. A /metrics endpoint is exposed on each app.

Each :func:`make_metrics` call creates its own :class:`prometheus_client.registry.CollectorRegistry`
so multiple services (or repeated test setups) don't collide on the default
registry. Pass the same registry to :func:`metrics_response` so the /metrics
endpoint scrapes the right counters.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    generate_latest,
)
from starlette.requests import Request
from starlette.responses import Response

logger = logging.getLogger(__name__)

REQUEST_ID_HEADER = "x-request-id"


def generate_request_id() -> str:
    return uuid.uuid4().hex


def get_request_id(request: Request) -> str:
    """Return the incoming request ID, or generate a new one if absent."""
    existing = request.headers.get(REQUEST_ID_HEADER)
    if existing:
        return existing
    return generate_request_id()


@dataclass(frozen=True, slots=True)
class Metrics:
    """Prometheus counters for a single FastAPI service."""

    requests_total: Counter
    requests_by_status_total: Counter
    downstream_requests_total: Counter
    registry: CollectorRegistry = field(repr=False)

    def http_request(self, method: str, path: str, status: int) -> None:
        self.requests_total.labels(method=method, path=path).inc()
        self.requests_by_status_total.labels(method=method, path=path, status=str(status)).inc()

    def downstream_call(self, service: str, status: int) -> None:
        self.downstream_requests_total.labels(service=service, status=str(status)).inc()


def make_metrics(service_name: str, registry: CollectorRegistry | None = None) -> Metrics:
    """Create counters for ``service_name`` using ``registry`` (or a new one)."""
    reg = registry or CollectorRegistry()
    return Metrics(
        requests_total=Counter(
            "http_requests_total",
            "Total HTTP requests handled by this service",
            ["method", "path"],
            namespace="keycloak_playground",
            registry=reg,
        ),
        requests_by_status_total=Counter(
            "http_requests_by_status_total",
            "Total HTTP requests by method, path and status",
            ["method", "path", "status"],
            namespace="keycloak_playground",
            registry=reg,
        ),
        downstream_requests_total=Counter(
            "downstream_requests_total",
            "Total downstream (microservice) requests made by this service",
            ["service", "status"],
            namespace="keycloak_playground",
            registry=reg,
        ),
        registry=reg,
    )


def metrics_response(registry: CollectorRegistry | None = None) -> Response:
    return Response(
        content=generate_latest(registry or REGISTRY),
        media_type=CONTENT_TYPE_LATEST,
    )


def add_request_id_middleware(
    app: Any,
    *,
    metrics: Metrics | None = None,
    service_name: str = "unknown",
) -> None:
    """Add a middleware that sets/propagates ``X-Request-ID`` and logs requests.

    The middleware:
    - Reads ``X-Request-ID`` from the incoming request or generates one.
    - Logs the request start/end without logging any authorization tokens.
    - Sets ``X-Request-ID`` on the response so callers can correlate.
    - Records Prometheus metrics when a :class:`Metrics` instance is given.
    """

    @app.middleware("http")
    async def _request_id_and_metrics(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        request_id = get_request_id(request)
        # Make the request ID available to downstream handlers via request state.
        request.state.request_id = request_id

        # Log request start (no tokens, headers are minimal).
        logger.info(
            "request_start",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "service": service_name,
            },
        )

        response: Response = await call_next(request)

        response.headers[REQUEST_ID_HEADER] = request_id

        if metrics is not None:
            metrics.http_request(
                method=request.method,
                path=request.url.path,
                status=response.status_code,
            )

        logger.info(
            "request_end",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "service": service_name,
            },
        )
        return response
