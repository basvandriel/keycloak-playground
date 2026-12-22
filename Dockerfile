# syntax=docker/dockerfile:1
# One image for the central API and all three microservices. Kubernetes
# overrides the command per Deployment (backend.central_api:app,
# backend.service_a:app, ...).
#
# Dependencies are installed with pip from backend-requirements.txt, which is
# generated from uv.lock via `uv export --frozen --no-dev --no-hashes`.
FROM python:3.14.11-slim-trixie

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app

COPY backend-requirements.txt .
RUN pip install --no-cache-dir -r backend-requirements.txt

COPY backend ./backend

USER 10001:10001
EXPOSE 8000

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

CMD ["uvicorn", "backend.central_api:app", "--host", "0.0.0.0", "--port", "8000"]
