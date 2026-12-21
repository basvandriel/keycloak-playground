"""Shared fakes and factories for backend tests (no real Keycloak needed)."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt import PyJWKClientConnectionError, PyJWKClientError

from backend.auth import AuthenticatedUser, TokenVerificationError

ISSUER = "http://keycloak.test/realms/playground"
AUDIENCE = "central-api"
ALL_AUDIENCES = ["central-api", "service-a", "service-b", "service-c"]


class FakeJWKClient:
    """Drop-in stand-in for PyJWKClient that resolves keys from the token's kid."""

    def __init__(self, keys: dict[str, rsa.RSAPrivateKey]) -> None:
        self.keys = keys
        self.unavailable = False

    def get_signing_key_from_jwt(self, token: str) -> SimpleNamespace:
        if self.unavailable:
            raise PyJWKClientConnectionError("Connection refused")
        header = jwt.get_unverified_header(token)
        key = self.keys.get(header.get("kid", ""))
        if key is None:
            raise PyJWKClientError("Unable to find a signing key that matches the token kid")
        return SimpleNamespace(key=key.public_key())

    def get_signing_keys(self, refresh: bool = False) -> list[SimpleNamespace]:
        if self.unavailable:
            raise PyJWKClientConnectionError("Connection refused")
        return [SimpleNamespace(key=key.public_key()) for key in self.keys.values()]


class FakeVerifier:
    """Minimal stand-in for AccessTokenVerifier used by the API tests."""

    def __init__(self, user: AuthenticatedUser | None = None) -> None:
        self.user = user
        self.failure: TokenVerificationError | None = None

    def warm_up(self) -> None:
        return None

    def verify(self, token: str) -> AuthenticatedUser:
        if self.failure is not None:
            raise self.failure
        if self.user is None or token != "valid-token":
            raise TokenVerificationError("Invalid access token")
        return self.user


def make_user(*roles: str, username: str = "alice") -> AuthenticatedUser:
    now = datetime.now(UTC)
    return AuthenticatedUser(
        subject="8f1c2d3e-user-id",
        username=username,
        email=f"{username}@example.test",
        name=f"{username.title()} Anderson",
        roles=frozenset(roles),
        scopes=frozenset({"openid", "profile", "email"}),
        audience=("central-api", "service-a", "service-b", "service-c"),
        authorized_party="frontend",
        issuer=ISSUER,
        issued_at=now,
        expires_at=now + timedelta(minutes=5),
        access_token="valid-token",
    )


def make_claims(**overrides: Any) -> dict[str, Any]:
    now = int(datetime.now(UTC).timestamp())
    claims: dict[str, Any] = {
        "exp": now + 300,
        "iat": now,
        "iss": ISSUER,
        "aud": [AUDIENCE],
        "sub": "subject",
        "typ": "Bearer",
        "azp": "frontend",
        "preferred_username": "alice",
    }
    claims.update(overrides)
    return claims
