import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient

from backend.auth import TokenVerificationError
from backend.central_api import create_app
from tests.helpers import FakeVerifier, make_user

TOKEN_HEADER = {"Authorization": "Bearer valid-token"}


def build_client(handler, *, user=None) -> TestClient:
    app = create_app(
        verifier=FakeVerifier(user=user or make_user("service-a-access")),
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    return TestClient(app)


def test_health_endpoint_is_public() -> None:
    client = build_client(lambda request: httpx.Response(500))
    with client:
        response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_me_requires_authentication() -> None:
    client = build_client(lambda request: httpx.Response(500))
    with client:
        response = client.get("/api/me")
    assert response.status_code == 401


def test_me_returns_validated_identity_without_the_raw_token() -> None:
    client = build_client(
        lambda request: httpx.Response(500),
        user=make_user("service-a-access", username="carol"),
    )
    with client:
        response = client.get("/api/me", headers=TOKEN_HEADER)
    assert response.status_code == 200
    body = response.json()
    assert body["username"] == "carol"
    assert body["email"] == "carol@example.test"
    assert body["roles"] == ["service-a-access"]
    assert body["authorized_party"] == "frontend"
    assert "access_token" not in body
    assert "valid-token" not in response.text


def test_service_call_forwards_the_user_token_and_returns_data() -> None:
    captured: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url == "http://service-a:8000/orders"
        captured["authorization"] = request.headers["authorization"]
        return httpx.Response(
            200,
            json={
                "service": "service-a",
                "resource": "orders",
                "requested_by": "alice",
                "items": [{"id": "ORD-1"}],
            },
        )

    client = build_client(handler)
    with client:
        response = client.get("/api/services/a", headers=TOKEN_HEADER)

    assert response.status_code == 200
    assert captured["authorization"] == "Bearer valid-token"
    body = response.json()
    assert body["service"] == "service-a"
    assert body["title"] == "Orders"
    assert body["status"] == 200
    assert body["data"]["requested_by"] == "alice"


def test_each_service_key_maps_to_its_own_downstream() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(200, json={"service": "x", "items": []})

    client = build_client(handler)
    with client:
        for key in ("a", "b", "c"):
            assert client.get(f"/api/services/{key}", headers=TOKEN_HEADER).status_code == 200

    assert seen == [
        "http://service-a:8000/orders",
        "http://service-b:8000/inventory",
        "http://service-c:8000/invoices",
    ]


def test_unknown_service_key_returns_422() -> None:
    client = build_client(lambda request: httpx.Response(200, json={}))
    with client:
        response = client.get("/api/services/z", headers=TOKEN_HEADER)
    assert response.status_code == 422


def test_downstream_forbidden_is_passed_through_with_context() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"detail": "Missing required role(s): service-a-access"})

    client = build_client(handler)
    with client:
        response = client.get("/api/services/a", headers=TOKEN_HEADER)

    assert response.status_code == 403
    assert response.json() == {
        "detail": {
            "service": "service-a",
            "message": "Missing required role(s): service-a-access",
        }
    }


@pytest.mark.parametrize(
    ("exception", "expected_status"),
    [
        (httpx.ReadTimeout("timed out"), 504),
        (httpx.ConnectError("connection refused"), 502),
    ],
)
def test_downstream_transport_errors_are_mapped(exception: Exception, expected_status: int) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise exception

    client = build_client(handler)
    with client:
        response = client.get("/api/services/a", headers=TOKEN_HEADER)
    assert response.status_code == expected_status


def test_downstream_unexpected_status_returns_502() -> None:
    client = build_client(lambda request: httpx.Response(500, json={"detail": "boom"}))
    with client:
        response = client.get("/api/services/a", headers=TOKEN_HEADER)
    assert response.status_code == 502


def test_downstream_invalid_json_returns_502() -> None:
    client = build_client(
        lambda request: httpx.Response(
            200, content=b"<html>nope</html>", headers={"content-type": "text/html"}
        )
    )
    with client:
        response = client.get("/api/services/a", headers=TOKEN_HEADER)
    assert response.status_code == 502


def test_provider_outage_returns_503() -> None:
    verifier = FakeVerifier(user=make_user("service-a-access"))
    verifier.failure = TokenVerificationError("JWKS unreachable", provider_unavailable=True)
    app = create_app(
        verifier=verifier,
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))),
    )
    with TestClient(app) as client:
        response = client.get("/api/me", headers=TOKEN_HEADER)
    assert response.status_code == 503
