from __future__ import annotations

import os
import time
from collections.abc import Callable
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from tests.helpers import ALL_AUDIENCES, ISSUER, FakeJWKClient

# The service modules build their default verifier at import time. Unit tests
# inject fakes, but the settings still need a valid issuer. Only KEYCLOAK_ISSUER
# is set so the library tests that rely on the derived JWKS URL stay unaffected.
os.environ.setdefault("KEYCLOAK_ISSUER", ISSUER)


@pytest.fixture(scope="session")
def signing_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(scope="session")
def other_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def jwks_client(signing_key: rsa.RSAPrivateKey) -> FakeJWKClient:
    return FakeJWKClient({"test-kid": signing_key})


@pytest.fixture
def make_token(signing_key: rsa.RSAPrivateKey) -> Callable[..., str]:
    def _make_token(
        *,
        key: rsa.RSAPrivateKey | None = None,
        kid: str = "test-kid",
        remove: tuple[str, ...] = (),
        **overrides: Any,
    ) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "exp": now + 300,
            "iat": now,
            "iss": ISSUER,
            "aud": list(ALL_AUDIENCES),
            "sub": "8f1c2d3e-user-id",
            "typ": "Bearer",
            "azp": "frontend",
            "sid": "session-id",
            "preferred_username": "alice",
            "email": "alice@example.test",
            "name": "Alice Anderson",
            "realm_access": {"roles": ["service-a-access", "service-b-access", "offline_access"]},
            "scope": "openid profile email",
        }
        claims.update(overrides)
        for claim in remove:
            claims.pop(claim, None)
        return jwt.encode(
            claims,
            key or signing_key,
            algorithm="RS256",
            headers={"kid": kid, "typ": "JWT"},
        )

    return _make_token
