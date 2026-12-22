"""Tests for request ID middleware and Prometheus metrics."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.metrics import add_request_id_middleware, make_metrics, metrics_response


def _make_app() -> tuple[FastAPI, object]:
    app = FastAPI()
    metrics = make_metrics("test-service")
    add_request_id_middleware(app, metrics=metrics, service_name="test-service")

    @app.get("/hello")
    async def hello() -> dict[str, str]:
        return {"message": "ok"}

    @app.get("/metrics")
    async def metrics_endpoint():
        return metrics_response(metrics.registry)

    return app, metrics


def test_request_id_is_propagated_on_response() -> None:
    app, _ = _make_app()
    client = TestClient(app)
    response = client.get("/hello", headers={"X-Request-ID": "fixed-request-id-123"})
    assert response.status_code == 200
    assert response.headers["x-request-id"] == "fixed-request-id-123"


def test_request_id_is_generated_when_absent() -> None:
    app, _ = _make_app()
    client = TestClient(app)
    response = client.get("/hello")
    assert response.status_code == 200
    request_id = response.headers["x-request-id"]
    assert request_id is not None
    assert len(request_id) == 32  # uuid.uuid4().hex


def test_metrics_endpoint_returns_prometheus_format() -> None:
    app, _ = _make_app()
    client = TestClient(app)
    client.get("/hello")
    response = client.get("/metrics")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    body = response.text
    assert "keycloak_playground_http_requests_total" in body
    assert "keycloak_playground_http_requests_by_status_total" in body


def test_metrics_count_requests_by_status() -> None:
    app, _ = _make_app()
    client = TestClient(app)
    client.get("/hello")
    response = client.get("/metrics")
    body = response.text
    assert 'path="/hello",status="200"' in body


def test_metrics_response_standalone() -> None:
    from starlette.responses import Response

    response = metrics_response()
    assert isinstance(response, Response)
    assert response.headers["content-type"].startswith("text/plain")
    assert response.body.strip() != b""
