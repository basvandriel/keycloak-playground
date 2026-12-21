# syntax=docker/dockerfile:1
# One image for the central API and all three microservices. Kubernetes
# overrides the command per Deployment (backend.central_api:app,
# backend.service_a:app, ...).
FROM ghcr.io/astral-sh/uv:0.14.0 AS uv

FROM python:3.14.11-slim-trixie AS builder
COPY --from=uv /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv

WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend ./backend
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.14.11-slim-trixie AS runtime

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app
COPY --from=builder --chown=app:app /app/.venv /app/.venv

USER 10001:10001
EXPOSE 8000

CMD ["uvicorn", "backend.central_api:app", "--host", "0.0.0.0", "--port", "8000"]
