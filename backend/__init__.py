"""Keycloak Playground backend.

One importable package holds the shared token validation (``auth``), the public
``central_api`` and the three role-protected microservices (``service_a``,
``service_b``, ``service_c``). Each deployment runs one ASGI app from the same
image with a different Uvicorn entrypoint.
"""
