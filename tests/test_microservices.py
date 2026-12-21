import importlib

import pytest
from fastapi.testclient import TestClient

from tests.helpers import FakeVerifier, make_user

SERVICE_CASES = [
    ("backend.service_a", "service-a", "orders", "service-a-access", "/orders"),
    ("backend.service_b", "service-b", "inventory", "service-b-access", "/inventory"),
    ("backend.service_c", "service-c", "invoices", "service-c-access", "/invoices"),
]
SERVICE_IDS = ["service-a", "service-b", "service-c"]


def load_app(module_name: str, verifier: FakeVerifier):
    module = importlib.import_module(module_name)
    return module.create_app(verifier=verifier)


@pytest.mark.parametrize(
    ("module_name", "service", "resource", "role", "path"), SERVICE_CASES, ids=SERVICE_IDS
)
def test_health_endpoint_is_public(module_name, service, resource, role, path) -> None:
    app = load_app(module_name, FakeVerifier(user=make_user(role)))
    with TestClient(app) as client:
        response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize(
    ("module_name", "service", "resource", "role", "path"), SERVICE_CASES, ids=SERVICE_IDS
)
def test_resource_requires_bearer_token(module_name, service, resource, role, path) -> None:
    app = load_app(module_name, FakeVerifier(user=make_user(role)))
    with TestClient(app) as client:
        response = client.get(path)
    assert response.status_code == 401
    assert response.headers["www-authenticate"].startswith("Bearer")


@pytest.mark.parametrize(
    ("module_name", "service", "resource", "role", "path"), SERVICE_CASES, ids=SERVICE_IDS
)
def test_resource_requires_its_own_role(module_name, service, resource, role, path) -> None:
    app = load_app(module_name, FakeVerifier(user=make_user("some-other-role")))
    with TestClient(app) as client:
        response = client.get(path, headers={"Authorization": "Bearer valid-token"})
    assert response.status_code == 403
    assert response.json() == {"detail": f"Missing required role(s): {role}"}


@pytest.mark.parametrize(
    ("module_name", "service", "resource", "role", "path"), SERVICE_CASES, ids=SERVICE_IDS
)
def test_resource_returns_data_for_authorized_user(
    module_name, service, resource, role, path
) -> None:
    app = load_app(module_name, FakeVerifier(user=make_user(role)))
    with TestClient(app) as client:
        response = client.get(path, headers={"Authorization": "Bearer valid-token"})
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == service
    assert body["resource"] == resource
    assert body["required_role"] == role
    assert body["requested_by"] == "alice"
    assert len(body["items"]) == 3


@pytest.mark.parametrize(
    ("module_name", "service", "resource", "role", "path"), SERVICE_CASES, ids=SERVICE_IDS
)
def test_invalid_token_returns_401(module_name, service, resource, role, path) -> None:
    app = load_app(module_name, FakeVerifier(user=make_user(role)))
    with TestClient(app) as client:
        response = client.get(path, headers={"Authorization": "Bearer invalid"})
    assert response.status_code == 401
