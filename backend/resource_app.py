"""Factory for the three small role-protected microservices."""

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Annotated, Any

from fastapi import Depends, FastAPI
from starlette.concurrency import run_in_threadpool

from .auth import (
    AccessTokenVerifier,
    AuthenticatedUser,
    KeycloakSettings,
    require_access,
)
from .metrics import add_request_id_middleware, make_metrics, metrics_response


def create_resource_app(
    *,
    service_name: str,
    title: str,
    required_role: str,
    resource: str,
    items: Sequence[dict[str, object]],
    verifier: AccessTokenVerifier | None = None,
) -> FastAPI:
    """Create a microservice that returns ``items`` behind one Keycloak realm role.

    Each service is its own FastAPI app with its own token audience (the Keycloak
    client named ``service_name``) and its own required role. In Kubernetes each
    one runs as a separate Deployment behind a ClusterIP-only Service.
    """
    settings = KeycloakSettings(audience=service_name)
    token_verifier = verifier or AccessTokenVerifier.from_settings(settings)

    metrics = make_metrics(service_name)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        await run_in_threadpool(token_verifier.warm_up)
        yield

    application = FastAPI(
        title=title,
        version="0.1.0",
        description=(
            f"Microservice exposing `{resource}`. Requires the `{required_role}` realm role."
        ),
        lifespan=lifespan,
    )

    add_request_id_middleware(application, metrics=metrics, service_name=service_name)

    @application.get("/metrics", include_in_schema=False)
    async def metrics() -> Any:
        return metrics_response(metrics.registry)

    require_service_role = require_access(verifier=token_verifier, roles=[required_role])

    @application.get("/healthz", include_in_schema=False)
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @application.get(f"/{resource}")
    async def list_items(
        user: Annotated[AuthenticatedUser, Depends(require_service_role)],
    ) -> dict[str, object]:
        return {
            "service": service_name,
            "resource": resource,
            "required_role": required_role,
            "requested_by": user.username,
            "items": list(items),
        }

    return application
