SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help
.NOTPARALLEL:

NAMESPACE ?= keycloak-playground
BACKEND_IMAGE ?= keycloak-playground-api:local
FRONTEND_IMAGE ?= keycloak-playground-frontend:local
KEYCLOAK_IMAGE ?= keycloak-playground-keycloak:local
KUBECTL ?= kubectl
DOCKER ?= docker
HELM ?= helm

# Pinned Helm charts.
# - ingress-nginx chart 4.15.1 ships controller v1.15.1.
INGRESS_NGINX_CHART_VERSION ?= 4.15.1
# - codecentric/keycloakx; image tag pinned in k8s/helm/keycloak-values.yaml (26.8.4).
KEYCLOAK_CHART_VERSION ?= 7.4.1
# - oauth2-proxy chart 10.7.4 ships oauth2-proxy v7.15.6.
OAUTH2_PROXY_CHART_VERSION ?= 10.7.4

# Component whose logs `make logs` follows (keycloak, central-api, service-a, ...).
SVC ?= keycloak

.PHONY: help up secrets ingress build build-backend build-frontend build-keycloak load deploy creds \
	status logs test test-backend test-frontend lint validate e2e down clean uninstall-ingress

help:
	@echo "Keycloak Playground (Kubernetes + Keycloak + FastAPI + React)"
	@echo ""
	@echo "Usage: make <target>"
	@echo ""
	@echo "  up                 One-command bring-up: ingress, build images, load, deploy, print credentials"
	@echo "  secrets            Generate local demo secrets (k8s/secrets/playground.env)"
	@echo "  ingress            Install/wait for ingress-nginx (Helm chart $(INGRESS_NGINX_CHART_VERSION), controller v1.15.1)"
	@echo "  build              Build the backend and frontend Docker images"
	@echo "  build-backend      Build $(BACKEND_IMAGE) (central API + 3 microservices)"
	@echo "  build-frontend     Build $(FRONTEND_IMAGE) (React SPA behind nginx)"
	@echo "  build-keycloak     Build $(KEYCLOAK_IMAGE) (optimized Keycloak 26.8.4 with PostgreSQL)"
	@echo "  load               Import the locally built images into Docker Desktop's Kubernetes node"
	@echo "  deploy             Kustomize base + Helm charts (Keycloak, oauth2-proxy); wait for rollouts"
	@echo "  creds              Print URLs and generated demo credentials"
	@echo "  status             Show pods, services, workloads, ingresses and Helm releases"
	@echo "  logs               Follow logs: make logs SVC=central-api (default: keycloak)"
	@echo "  test               Run backend pytest + ruff and frontend ESLint/typecheck/Vitest/build"
	@echo "  test-backend       Run backend tests and linters with uv"
	@echo "  test-frontend      Run frontend ESLint, typecheck, Vitest and build"
	@echo "  lint               Run all linters (backend ruff, frontend ESLint, shellcheck, actionlint)"
	@echo "  validate           Validate Kubernetes manifests (kustomize build, helm template)"
	@echo "  e2e                Run Playwright end-to-end tests against the deployed cluster"
	@echo "  down               Delete the $(NAMESPACE) namespace (including database data)"
	@echo "  clean              down + remove generated secrets, cached charts and local build/test output"
	@echo "  uninstall-ingress  Delete the ingress-nginx controller from the cluster"
	@echo ""
	@echo "Typical flow: make up   ->   open http://app.localhost/   ->   make down"
	@echo "Prerequisites: Docker Desktop with Kubernetes enabled, plus kubectl, helm, uv, node and npm."

secrets:
	@./scripts/gen-secrets.sh

ingress:
	@INGRESS_NGINX_CHART_VERSION="$(INGRESS_NGINX_CHART_VERSION)" KUBECTL="$(KUBECTL)" HELM="$(HELM)" ./scripts/ensure-ingress.sh

build: build-backend build-frontend

build-backend:
	$(DOCKER) build --tag $(BACKEND_IMAGE) --file Dockerfile .

build-frontend:
	$(DOCKER) build --tag $(FRONTEND_IMAGE) frontend

build-keycloak:
	$(DOCKER) build --tag $(KEYCLOAK_IMAGE) --file Dockerfile.keycloak .

load:
	@BACKEND_IMAGE="$(BACKEND_IMAGE)" FRONTEND_IMAGE="$(FRONTEND_IMAGE)" KEYCLOAK_IMAGE="$(KEYCLOAK_IMAGE)" KUBECTL="$(KUBECTL)" DOCKER="$(DOCKER)" ./scripts/load-images.sh

# `load` requires the images to exist, so `make deploy` on its own fails with a
# clear message instead of leaving pods in ImagePullBackOff.
deploy: secrets load
	@NAMESPACE="$(NAMESPACE)" KUBECTL="$(KUBECTL)" HELM="$(HELM)" \
	  KEYCLOAK_CHART_VERSION="$(KEYCLOAK_CHART_VERSION)" \
	  OAUTH2_PROXY_CHART_VERSION="$(OAUTH2_PROXY_CHART_VERSION)" \
	  ./scripts/deploy.sh

up: ingress build deploy creds

creds:
	@./scripts/print-info.sh

status:
	$(KUBECTL) -n $(NAMESPACE) get pods,deployments,statefulsets,services,ingresses
	@$(HELM) list -n $(NAMESPACE) 2>/dev/null || true

logs:
	@NAMESPACE="$(NAMESPACE)" KUBECTL="$(KUBECTL)" ./scripts/logs.sh "$(SVC)"

test: test-backend test-frontend

test-backend:
	uv run pytest
	uv run ruff check .
	uv run ruff format --check .

test-frontend:
	cd frontend && npm run lint && npm run typecheck && npm test

lint:
	cd frontend && npm run lint
	uv run ruff check .
	uv run ruff format --check .

validate:
	kustomize build k8s >/dev/null && echo "kustomize: OK"
	helm template keycloak .cache/charts/keycloakx-$(KEYCLOAK_CHART_VERSION).tgz \
	  --namespace $(NAMESPACE) --values k8s/helm/keycloak-values.yaml >/dev/null && echo "helm keycloak: OK"
	helm template oauth2-proxy .cache/charts/oauth2-proxy-$(OAUTH2_PROXY_CHART_VERSION).tgz \
	  --namespace $(NAMESPACE) --values k8s/helm/oauth2-proxy-values.yaml >/dev/null && echo "helm oauth2-proxy: OK"

e2e:
	cd frontend && npm run test:e2e

down:
	-$(KUBECTL) delete namespace $(NAMESPACE) --ignore-not-found --timeout=180s

clean: down
	rm -rf k8s/secrets .cache frontend/dist frontend/test-results frontend/playwright-report

uninstall-ingress:
	-@if command -v $(HELM) >/dev/null 2>&1 && $(HELM) status ingress-nginx -n ingress-nginx >/dev/null 2>&1; then \
		$(HELM) uninstall ingress-nginx -n ingress-nginx; \
	fi
	-$(KUBECTL) delete -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.15.1/deploy/static/provider/cloud/deploy.yaml --ignore-not-found
	-$(KUBECTL) delete namespace ingress-nginx --ignore-not-found
