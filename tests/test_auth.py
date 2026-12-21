import time
from typing import Annotated

import jwt
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from backend.auth import (
    AccessTokenVerifier,
    AuthenticatedUser,
    KeycloakSettings,
    TokenVerificationError,
    require_access,
)
from tests.helpers import AUDIENCE, ISSUER

# Note: no `from __future__ import annotations` here. FastAPI resolves route
# annotations at import time, and the dependencies below are local to fixtures.
# String annotations would hide them and turn the parameters into query fields.


def make_verifier(jwks_client, **overrides) -> AccessTokenVerifier:
    options = {
        "issuer": ISSUER,
        "audience": AUDIENCE,
        "allowed_azp": "frontend",
        "leeway_seconds": 0,
        "jwks_client": jwks_client,
    }
    options.update(overrides)
    return AccessTokenVerifier(**options)


def test_valid_token_is_mapped_to_authenticated_user(jwks_client, make_token) -> None:
    user = make_verifier(jwks_client).verify(make_token())

    assert user.subject == "8f1c2d3e-user-id"
    assert user.username == "alice"
    assert user.email == "alice@example.test"
    assert user.name == "Alice Anderson"
    assert user.roles == frozenset({"service-a-access", "service-b-access", "offline_access"})
    assert user.scopes == frozenset({"openid", "profile", "email"})
    assert user.audience == ("central-api", "service-a", "service-b", "service-c")
    assert user.authorized_party == "frontend"
    assert user.issuer == ISSUER
    assert user.access_token == make_token()
    assert "eyJ" not in repr(user)  # the raw token is never rendered in logs

    assert user.has_role("service-a-access")
    assert not user.has_role("service-c-access")
    assert user.has_any_role("service-c-access", "service-b-access")


def test_from_settings_uses_issuer_derived_jwks_uri() -> None:
    settings = KeycloakSettings(
        issuer="http://keycloak.localhost/realms/playground/",
        audience="central-api",
        allowed_azp="frontend",
    )
    verifier = AccessTokenVerifier.from_settings(settings)
    assert verifier.issuer == "http://keycloak.localhost/realms/playground"
    assert (
        verifier.jwks_uri
        == "http://keycloak.localhost/realms/playground/protocol/openid-connect/certs"
    )


def test_explicit_jwks_uri_overrides_issuer_derived_default() -> None:
    settings = KeycloakSettings(
        issuer="http://keycloak.localhost/realms/playground",
        audience="central-api",
        jwks_uri="http://keycloak:8080/realms/playground/protocol/openid-connect/certs",
    )
    verifier = AccessTokenVerifier.from_settings(settings)
    assert (
        verifier.jwks_uri == "http://keycloak:8080/realms/playground/protocol/openid-connect/certs"
    )


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"aud": ["service-a", "service-b"]}, "Invalid access token"),
        ({"aud": "something-else"}, "Invalid access token"),
        ({"iss": "http://evil.example/realms/playground"}, "Invalid access token"),
        ({"exp": int(time.time()) - 10}, "Invalid access token"),
        ({"iat": int(time.time()) + 600}, "Invalid access token"),
        ({"typ": "ID"}, "not a Keycloak access token"),
        ({"azp": "oauth2-proxy"}, "not issued to the expected client"),
        ({"nbf": int(time.time()) + 600}, "Invalid access token"),
    ],
)
def test_rejects_invalid_claims(jwks_client, make_token, overrides, message) -> None:
    verifier = make_verifier(jwks_client)
    with pytest.raises(TokenVerificationError, match=message):
        verifier.verify(make_token(**overrides))


@pytest.mark.parametrize(
    "claim",
    ["exp", "iat", "iss", "aud", "sub", "azp", "typ", "preferred_username"],
)
def test_rejects_missing_required_claim(jwks_client, make_token, claim) -> None:
    verifier = make_verifier(jwks_client)
    with pytest.raises(TokenVerificationError, match="Invalid access token"):
        verifier.verify(make_token(remove=(claim,)))


def test_rejects_token_signed_with_an_unknown_key(jwks_client, make_token, other_key) -> None:
    verifier = make_verifier(jwks_client)
    with pytest.raises(TokenVerificationError, match="Invalid access token"):
        verifier.verify(make_token(key=other_key))


def test_rejects_tampered_payload(jwks_client, make_token) -> None:
    header, payload, signature = make_token().split(".")
    tampered = f"{header}.{payload[:-2]}AA.{signature}"
    with pytest.raises(TokenVerificationError, match="Invalid access token"):
        make_verifier(jwks_client).verify(tampered)


def test_rejects_malformed_token(jwks_client) -> None:
    with pytest.raises(TokenVerificationError, match="Invalid access token"):
        make_verifier(jwks_client).verify("not-a-jwt")


def test_rejects_unknown_kid(jwks_client, make_token) -> None:
    with pytest.raises(TokenVerificationError, match="Unknown signing key"):
        make_verifier(jwks_client).verify(make_token(kid="unknown-kid"))


def test_rejects_alg_none_and_hmac_tokens(jwks_client, make_token) -> None:
    verifier = make_verifier(jwks_client)

    none_token = jwt.encode(
        {"sub": "x", "preferred_username": "x", "exp": int(time.time()) + 60},
        key=None,
        algorithm="none",
        headers={"kid": "test-kid"},
    )
    with pytest.raises(TokenVerificationError):
        verifier.verify(none_token)

    # A token signed with an HMAC secret must be rejected as well.
    hmac_token = jwt.encode(
        make_token_claims(),
        key="shared-hmac-secret-0123456789abcdef",
        algorithm="HS256",
        headers={"kid": "test-kid"},
    )
    with pytest.raises(TokenVerificationError):
        verifier.verify(hmac_token)


def make_token_claims() -> dict[str, object]:
    now = int(time.time())
    return {
        "exp": now + 300,
        "iat": now,
        "iss": ISSUER,
        "aud": [AUDIENCE],
        "sub": "subject",
        "typ": "Bearer",
        "azp": "frontend",
        "preferred_username": "alice",
    }


def test_leeway_allows_small_clock_skew(jwks_client, make_token) -> None:
    token = make_token(exp=int(time.time()) - 5)
    with pytest.raises(TokenVerificationError):
        make_verifier(jwks_client, leeway_seconds=0).verify(token)
    assert make_verifier(jwks_client, leeway_seconds=30).verify(token).username == "alice"


def test_jwks_connection_failure_is_reported_as_provider_unavailable(
    jwks_client, make_token
) -> None:
    jwks_client.unavailable = True
    with pytest.raises(TokenVerificationError) as excinfo:
        make_verifier(jwks_client).verify(make_token())
    assert excinfo.value.provider_unavailable is True


def test_azp_check_can_be_disabled(jwks_client, make_token) -> None:
    verifier = make_verifier(jwks_client, allowed_azp=None)
    user = verifier.verify(make_token(azp="some-other-client"))
    assert user.authorized_party == "some-other-client"


def test_warm_up_never_raises(jwks_client) -> None:
    jwks_client.unavailable = True
    make_verifier(jwks_client).warm_up()  # must not raise


@pytest.fixture
def api(jwks_client) -> FastAPI:
    verifier = AccessTokenVerifier(
        issuer=ISSUER,
        audience=AUDIENCE,
        jwks_client=jwks_client,
        leeway_seconds=0,
    )
    application = FastAPI()
    authenticated = require_access(verifier=verifier)
    role_required = require_access(verifier=verifier, roles=["service-a-access"])
    any_role = require_access(verifier=verifier, any_role=["service-b-access", "service-c-access"])

    @application.get("/private")
    async def private(user: Annotated[AuthenticatedUser, Depends(authenticated)]) -> dict[str, str]:
        return {"username": user.username}

    @application.get("/orders")
    async def orders(user: Annotated[AuthenticatedUser, Depends(role_required)]) -> dict[str, str]:
        return {"username": user.username}

    @application.get("/reports")
    async def reports(user: Annotated[AuthenticatedUser, Depends(any_role)]) -> dict[str, str]:
        return {"username": user.username}

    return application


@pytest.fixture
def client(api: FastAPI) -> TestClient:
    return TestClient(api)


def test_missing_credentials_returns_401_with_challenge(client: TestClient) -> None:
    response = client.get("/private")
    assert response.status_code == 401
    assert response.json() == {"detail": "Not authenticated"}
    assert response.headers["www-authenticate"] == 'Bearer realm="keycloak-playground"'


def test_non_bearer_scheme_is_rejected(client: TestClient) -> None:
    response = client.get("/private", headers={"Authorization": "Basic dXNlcjpwYXNz"})
    assert response.status_code == 401


def test_valid_token_is_accepted(client: TestClient, make_token) -> None:
    response = client.get("/private", headers={"Authorization": f"Bearer {make_token()}"})
    assert response.status_code == 200
    assert response.json() == {"username": "alice"}


def test_invalid_token_returns_401_with_invalid_token_challenge(
    client: TestClient,
) -> None:
    response = client.get("/private", headers={"Authorization": "Bearer not-a-jwt"})
    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid or expired access token"}
    assert 'error="invalid_token"' in response.headers["www-authenticate"]


def test_missing_role_returns_403(client: TestClient, make_token) -> None:
    token = make_token(realm_access={"roles": ["service-b-access"]})
    response = client.get("/orders", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 403
    assert response.json() == {"detail": "Missing required role(s): service-a-access"}


def test_role_requirement_passes_with_role(client: TestClient, make_token) -> None:
    response = client.get("/orders", headers={"Authorization": f"Bearer {make_token()}"})
    assert response.status_code == 200


def test_any_role_requires_at_least_one_role(client: TestClient, make_token) -> None:
    no_roles = make_token(realm_access={"roles": ["service-a-access"]})
    assert (
        client.get("/reports", headers={"Authorization": f"Bearer {no_roles}"}).status_code == 403
    )

    with_any = make_token(realm_access={"roles": ["service-c-access"]})
    assert (
        client.get("/reports", headers={"Authorization": f"Bearer {with_any}"}).status_code == 200
    )


def test_provider_outage_returns_503(client: TestClient, jwks_client, make_token) -> None:
    jwks_client.unavailable = True
    response = client.get("/private", headers={"Authorization": f"Bearer {make_token()}"})
    assert response.status_code == 503
    assert response.json() == {"detail": "Authentication provider is temporarily unavailable"}
