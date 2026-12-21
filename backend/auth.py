"""Keycloak access-token validation shared by the API and the microservices."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import (
    PyJWKClient,
    PyJWKClientConnectionError,
    PyJWKClientError,
    PyJWTError,
)
from starlette.concurrency import run_in_threadpool

from .config import KeycloakSettings

logger = logging.getLogger(__name__)

# Claims every access token must carry before we look at them any further.
REQUIRED_CLAIMS = ("exp", "iat", "iss", "aud", "sub", "azp", "typ", "preferred_username")

# Keycloak signs access tokens with the realm's RS256 key by default.
ALLOWED_ALGORITHMS = ("RS256",)

# auto_error=False lets us return RFC 6750 style 401 responses with a challenge
# header instead of FastAPI's default 403 for missing credentials.
bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="KeycloakAccessToken",
    description="Keycloak OIDC access token sent as `Authorization: Bearer <token>`.",
)

_UNAUTHENTICATED_CHALLENGE = 'Bearer realm="keycloak-playground"'
_INVALID_TOKEN_CHALLENGE = 'Bearer realm="keycloak-playground", error="invalid_token"'  # noqa: S105


@dataclass(frozen=True, slots=True)
class AuthenticatedUser:
    """Identity extracted from a validated Keycloak access token."""

    subject: str
    username: str
    email: str | None
    name: str | None
    roles: frozenset[str]
    scopes: frozenset[str]
    audience: tuple[str, ...]
    authorized_party: str
    issuer: str
    issued_at: datetime
    expires_at: datetime
    access_token: str = field(repr=False)

    def has_role(self, role: str) -> bool:
        return role in self.roles

    def has_any_role(self, *roles: str) -> bool:
        return not self.roles.isdisjoint(roles)


class TokenVerificationError(Exception):
    """Raised when an access token cannot be accepted."""

    def __init__(self, message: str, *, provider_unavailable: bool = False) -> None:
        super().__init__(message)
        self.provider_unavailable = provider_unavailable


class AccessTokenVerifier:
    """Validates Keycloak RS256 access tokens against a cached JWKS.

    Verification covers the signature, ``iss``, ``aud``, ``exp``/``iat``/``nbf``
    (with a small leeway), the Keycloak token type (``typ=Bearer`` so ID tokens
    are rejected) and the authorized party (``azp``).
    """

    def __init__(
        self,
        *,
        issuer: str,
        audience: str,
        jwks_uri: str | None = None,
        allowed_azp: str | None = "frontend",
        leeway_seconds: int = 30,
        jwks_client: PyJWKClient | None = None,
    ) -> None:
        self.issuer = issuer.rstrip("/")
        self.audience = audience
        self.allowed_azp = allowed_azp
        self.leeway_seconds = leeway_seconds
        self._jwks_uri = jwks_uri or f"{self.issuer}/protocol/openid-connect/certs"
        # PyJWKClient caches the JWKS in memory and refreshes it on unknown `kid`
        # or after `lifespan` seconds, so key rotation keeps working.
        self._jwks_client = jwks_client or PyJWKClient(
            self._jwks_uri,
            cache_keys=True,
            lifespan=300,
            timeout=5,
            headers={"User-Agent": "keycloak-playground/0.1"},
        )

    @classmethod
    def from_settings(cls, settings: KeycloakSettings) -> AccessTokenVerifier:
        return cls(
            issuer=settings.issuer,
            audience=settings.audience,
            jwks_uri=settings.jwks_uri,
            allowed_azp=settings.allowed_azp,
            leeway_seconds=settings.leeway_seconds,
        )

    @property
    def jwks_uri(self) -> str:
        return self._jwks_uri

    def warm_up(self) -> None:
        """Best-effort JWKS prefetch so the first request does not pay for discovery.

        Failure is logged, never fatal: Keycloak may still be starting up and the
        next verification attempt will retry the fetch lazily.
        """
        try:
            self._jwks_client.get_signing_keys()
        except PyJWKClientError as exc:
            logger.warning("Could not prefetch JWKS from %s: %s", self._jwks_uri, exc)

    def verify(self, token: str) -> AuthenticatedUser:
        if not token:
            raise TokenVerificationError("Empty bearer token")

        try:
            signing_key = self._jwks_client.get_signing_key_from_jwt(token)
        except PyJWKClientConnectionError as exc:
            raise TokenVerificationError(
                "Could not reach the JWKS endpoint", provider_unavailable=True
            ) from exc
        except PyJWKClientError as exc:
            raise TokenVerificationError("Unknown signing key") from exc
        except PyJWTError as exc:
            # Malformed token (not a JWS, bad base64, missing kid, ...).
            raise TokenVerificationError(f"Invalid access token: {exc}") from exc

        try:
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=list(ALLOWED_ALGORITHMS),
                audience=self.audience,
                issuer=self.issuer,
                leeway=self.leeway_seconds,
                options={"require": list(REQUIRED_CLAIMS)},
            )
        except PyJWTError as exc:
            raise TokenVerificationError(f"Invalid access token: {exc}") from exc

        # Keycloak marks access tokens with typ=Bearer. ID tokens carry typ=ID and
        # must never be accepted as API credentials even though they share a key.
        if claims.get("typ") != "Bearer":
            raise TokenVerificationError("Token is not a Keycloak access token")
        if self.allowed_azp is not None and claims.get("azp") != self.allowed_azp:
            raise TokenVerificationError("Token was not issued to the expected client")

        subject = claims.get("sub")
        username = claims.get("preferred_username")
        if not isinstance(subject, str) or not isinstance(username, str):
            raise TokenVerificationError("Access token is missing identity claims")

        realm_access = claims.get("realm_access")
        raw_roles = realm_access.get("roles", []) if isinstance(realm_access, dict) else []
        roles = frozenset(role for role in raw_roles if isinstance(role, str))

        raw_scope = claims.get("scope")
        scopes = frozenset(raw_scope.split()) if isinstance(raw_scope, str) else frozenset()

        raw_audience = claims.get("aud")
        if isinstance(raw_audience, str):
            audience: tuple[str, ...] = (raw_audience,)
        elif isinstance(raw_audience, list):
            audience = tuple(item for item in raw_audience if isinstance(item, str))
        else:
            audience = ()

        email = claims.get("email")
        name = claims.get("name")
        return AuthenticatedUser(
            subject=subject,
            username=username,
            email=email if isinstance(email, str) else None,
            name=name if isinstance(name, str) else None,
            roles=roles,
            scopes=scopes,
            audience=audience,
            authorized_party=str(claims["azp"]),
            issuer=str(claims["iss"]),
            issued_at=datetime.fromtimestamp(int(claims["iat"]), tz=UTC),
            expires_at=datetime.fromtimestamp(int(claims["exp"]), tz=UTC),
            access_token=token,
        )


def require_access(
    *,
    verifier: AccessTokenVerifier,
    roles: Sequence[str] = (),
    any_role: Sequence[str] = (),
) -> Callable[..., Awaitable[AuthenticatedUser]]:
    """Build a FastAPI dependency that authenticates the bearer token.

    ``roles`` lists realm roles the caller must all hold; ``any_role`` lists realm
    roles of which the caller must hold at least one.
    """
    required_all = frozenset(roles)
    required_any = frozenset(any_role)

    async def dependency(
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),  # noqa: B008
    ) -> AuthenticatedUser:
        if (
            credentials is None
            or credentials.scheme.lower() != "bearer"
            or not credentials.credentials
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Not authenticated",
                headers={"WWW-Authenticate": _UNAUTHENTICATED_CHALLENGE},
            )

        try:
            # PyJWKClient performs blocking HTTP on cache misses, so keep it off the event loop.
            user = await run_in_threadpool(verifier.verify, credentials.credentials)
        except TokenVerificationError as exc:
            if exc.provider_unavailable:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Authentication provider is temporarily unavailable",
                ) from exc
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired access token",
                headers={"WWW-Authenticate": _INVALID_TOKEN_CHALLENGE},
            ) from exc

        if required_all and not required_all.issubset(user.roles):
            missing = ", ".join(sorted(required_all - user.roles))
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required role(s): {missing}",
            )
        if required_any and user.roles.isdisjoint(required_any):
            allowed = ", ".join(sorted(required_any))
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires at least one of role(s): {allowed}",
            )
        return user

    return dependency


__all__ = [
    "AccessTokenVerifier",
    "AuthenticatedUser",
    "TokenVerificationError",
    "bearer_scheme",
    "require_access",
]
