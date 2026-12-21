from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class KeycloakSettings(BaseSettings):
    """Settings shared by every service that validates Keycloak access tokens.

    Environment variables use the ``KEYCLOAK_`` prefix, e.g. ``KEYCLOAK_ISSUER``.
    """

    model_config = SettingsConfigDict(env_prefix="KEYCLOAK_", extra="ignore", frozen=True)

    issuer: str = Field(
        description="Public issuer URL embedded in tokens, "
        "e.g. http://keycloak.localhost/realms/playground",
    )
    audience: str = Field(
        description="Audience (Keycloak client ID) this service accepts tokens for, "
        "e.g. central-api or service-a",
    )
    jwks_uri: str | None = Field(
        default=None,
        description="Optional backchannel JWKS URL. Defaults to "
        "<issuer>/protocol/openid-connect/certs. In Kubernetes this points at the "
        "internal Keycloak Service so pods never depend on external DNS.",
    )
    allowed_azp: str = Field(
        default="frontend",
        description="azp (authorized party) claim the token must carry: the only "
        "client allowed to obtain tokens for the playground APIs.",
    )
    leeway_seconds: int = Field(default=30, ge=0, le=300)


class CentralApiSettings(BaseSettings):
    """Runtime settings for the central API (environment variables prefixed ``CENTRAL_API_``)."""

    model_config = SettingsConfigDict(env_prefix="CENTRAL_API_", extra="ignore", frozen=True)

    service_a_url: str = Field(default="http://service-a:8000")
    service_b_url: str = Field(default="http://service-b:8000")
    service_c_url: str = Field(default="http://service-c:8000")
    downstream_timeout_seconds: float = Field(default=5.0, gt=0, le=30)

    def service_url(self, service: str) -> str:
        """Return the base URL for a microservice, without a trailing slash."""
        urls = {
            "service-a": self.service_a_url,
            "service-b": self.service_b_url,
            "service-c": self.service_c_url,
        }
        return urls[service].rstrip("/")
