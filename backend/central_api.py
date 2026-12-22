"""Public API for the playground frontend.

It validates the browser's Keycloak access token once and forwards that same
token to the microservices, which enforce their own audience and roles.
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any

import httpx2 as httpx
from fastapi import Depends, FastAPI, HTTPException, Request, status
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from .auth import AccessTokenVerifier, AuthenticatedUser, KeycloakSettings, require_access
from .config import CentralApiSettings
from .metrics import add_request_id_middleware, make_metrics, metrics_response

logger = logging.getLogger(__name__)

SERVICE_NAME = "central-api"

METRICS = make_metrics(SERVICE_NAME)


class ServiceKey(StrEnum):
    A = "a"
    B = "b"
    C = "c"


@dataclass(frozen=True, slots=True)
class DownstreamTarget:
    service: str
    title: str
    path: str


TARGETS: dict[ServiceKey, DownstreamTarget] = {
    ServiceKey.A: DownstreamTarget(service="service-a", title="Orders", path="/orders"),
    ServiceKey.B: DownstreamTarget(service="service-b", title="Inventory", path="/inventory"),
    ServiceKey.C: DownstreamTarget(service="service-c", title="Invoices", path="/invoices"),
}


class MeResponse(BaseModel):
    subject: str
    username: str
    name: str | None
    email: str | None
    roles: list[str]
    scopes: list[str]
    audience: list[str]
    authorized_party: str
    issuer: str
    expires_at: datetime


class ServiceResult(BaseModel):
    service: str
    title: str
    status: int
    data: dict[str, Any]


def _downstream_error_detail(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        return "The downstream service denied the request."
    detail = payload.get("detail") if isinstance(payload, dict) else None
    return detail if isinstance(detail, str) else "The downstream service denied the request."


def create_app(
    verifier: AccessTokenVerifier | None = None,
    settings: CentralApiSettings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> FastAPI:
    auth_settings = KeycloakSettings(audience=SERVICE_NAME)
    token_verifier = verifier or AccessTokenVerifier.from_settings(auth_settings)
    api_settings = settings or CentralApiSettings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        await run_in_threadpool(token_verifier.warm_up)
        if http_client is not None:
            app.state.http_client = http_client
        else:
            app.state.http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(api_settings.downstream_timeout_seconds, connect=3.0),
                limits=httpx.Limits(max_connections=50, max_keepalive_connections=20),
                headers={"User-Agent": "keycloak-playground-central-api/0.1"},
            )
        try:
            yield
        finally:
            if http_client is None:
                await app.state.http_client.aclose()

    app = FastAPI(
        title="Playground Central API",
        version="0.1.0",
        description=(
            "Authenticates browser requests with Keycloak access tokens and forwards "
            "the caller's token to the microservices, which enforce their own roles."
        ),
        lifespan=lifespan,
    )

    add_request_id_middleware(app, metrics=METRICS, service_name=SERVICE_NAME)

    @app.get("/metrics", include_in_schema=False)
    async def metrics() -> Any:
        return metrics_response(METRICS.registry)

    require_authenticated = require_access(verifier=token_verifier)

    @app.get("/healthz", include_in_schema=False)
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/me", response_model=MeResponse)
    async def me(
        user: Annotated[AuthenticatedUser, Depends(require_authenticated)],
    ) -> MeResponse:
        return MeResponse(
            subject=user.subject,
            username=user.username,
            name=user.name,
            email=user.email,
            roles=sorted(user.roles),
            scopes=sorted(user.scopes),
            audience=list(user.audience),
            authorized_party=user.authorized_party,
            issuer=user.issuer,
            expires_at=user.expires_at,
        )

    @app.get("/api/services/{service_key}", response_model=ServiceResult)
    async def call_service(
        service_key: ServiceKey,
        request: Request,
        user: Annotated[AuthenticatedUser, Depends(require_authenticated)],
    ) -> ServiceResult:
        target = TARGETS[service_key]
        url = f"{api_settings.service_url(target.service)}{target.path}"
        client: httpx.AsyncClient = request.app.state.http_client
        request_id = getattr(request.state, "request_id", None)

        try:
            response = await client.get(
                url,
                headers={
                    "Authorization": f"Bearer {user.access_token}",
                    "Accept": "application/json",
                    **({"X-Request-ID": request_id} if request_id else {}),
                },
            )
        except httpx.TimeoutException as exc:
            logger.warning("%s timed out for user %s", target.service, user.username)
            METRICS.downstream_call(target.service, 504)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"{target.service} did not respond in time",
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("%s unreachable: %s", target.service, exc)
            METRICS.downstream_call(target.service, 0)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"{target.service} is unreachable",
            ) from exc

        METRICS.downstream_call(target.service, response.status_code)

        if response.status_code == status.HTTP_200_OK:
            try:
                body = response.json()
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"{target.service} returned an invalid response",
                ) from exc
            return ServiceResult(
                service=target.service,
                title=target.title,
                status=response.status_code,
                data=body,
            )

        if response.status_code == status.HTTP_403_FORBIDDEN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "service": target.service,
                    "message": _downstream_error_detail(response),
                },
            )

        logger.warning(
            "%s returned unexpected status %s for user %s",
            target.service,
            response.status_code,
            user.username,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"{target.service} returned an unexpected status ({response.status_code})",
        )

    return app


app = create_app()
