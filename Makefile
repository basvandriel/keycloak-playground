SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help
.NOTPARALLEL:

NAMESPACE ?= keycloak-playground
BACKEND_IMAGE ?= keycloak-playground-api:local
FRONTEND_IMAGE ?= keycloak-playground-frontend:local
KUBECTL ?= kubectl
DOCKER ?= docker
INGRESS_NGINX_VERSION ?= controller-v1.15.1
# Deployment to follow with `make logs` (keycloak, central-api, service-a, ...).
SVC ?= keycloak

.PHONY: help up secrets ingress build build-backend build-frontend deploy creds \
	status logs test test-backend test-frontend e2e down clean uninstall-ingress

help:
	@echo "Keycloak Playground (Kubernetes + Keycloak + FastAPI + React)"
	@echo ""
	@echo "Usage: make <target>"
	@echo ""
	@echo "  up                 One-command bring-up: ingress, build images, deploy, print credentials"
	@echo "  secrets            Generate local demo secrets (k8s/secrets/playground.env)"
	@echo "  ingress            Install/wait for the ingress-nginx controller if needed"
	@echo "  build              Build the backend and frontend Docker images"
	@echo "  build-backend      Build $(BACKEND_IMAGE) (central API + 3 microservices)"
	@echo "  build-frontend     Build $(FRONTEND_IMAGE) (React SPA behind nginx)"
	@echo "  deploy             Apply k8s/ with Kustomize and wait for all rollouts"
	@echo "  creds              Print URLs and generated demo credentials"
	@echo "  status             Show pods, services and ingresses in the namespace"
	@echo "  logs               Follow logs: make logs SVC=central-api (default: keycloak)"
	@echo "  test               Run backend pytest + ruff and frontend unit tests + typecheck"
	@echo "  test-backend       Run backend tests and linters with uv"
	@echo "  test-frontend      Run frontend Vitest tests and TypeScript typecheck"
	@echo "  e2e                Run Playwright end-to-end tests against the deployed cluster"
	@echo "  down               Delete the $(NAMESPACE) namespace (including database data)"
	@echo "  clean              down + remove generated secrets and local test/build output"
	@echo "  uninstall-ingress  Delete the ingress-nginx controller from the cluster"
	@echo ""
	@echo "Typical flow: make up   ->   open http://app.localhost/   ->   make down"

secrets:
	@./scripts/gen-secrets.sh

ingress:
	@INGRESS_NGINX_VERSION="$(INGRESS_NGINX_VERSION)" KUBECTL="$(KUBECTL)" ./scripts/ensure-ingress.sh

build: build-backend build-frontend

build-backend:
	$(DOCKER) build --tag $(BACKEND_IMAGE) --file Dockerfile .

build-frontend:
	$(DOCKER) build --tag $(FRONTEND_IMAGE) frontend

deploy: secrets
	$(KUBECTL) apply -k k8s
	$(KUBECTL) -n $(NAMESPACE) rollout status statefulset/postgres --timeout=180s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/keycloak --timeout=240s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/central-api --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/service-a --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/service-b --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/service-c --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/frontend --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/oauth2-proxy --timeout=120s
	$(KUBECTL) -n $(NAMESPACE) rollout status deployment/whoami --timeout=120s

up: ingress build deploy creds

creds:
	@./scripts/print-info.sh

status:
	$(KUBECTL) -n $(NAMESPACE) get pods,services,ingresses

logs:
	$(KUBECTL) -n $(NAMESPACE) logs -f --tail=100 deployment/$(SVC)

test: test-backend test-frontend

test-backend:
	uv run pytest
	uv run ruff check .
	uv run ruff format --check .

test-frontend:
	cd frontend && npm run typecheck && npm test

e2e:
	cd frontend && npm run test:e2e

down:
	-$(KUBECTL) delete namespace $(NAMESPACE) --ignore-not-found --wait=false

clean: down
	rm -rf k8s/secrets .cache frontend/dist frontend/test-results frontend/playwright-report

uninstall-ingress:
	-$(KUBECTL) delete -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/$(INGRESS_NGINX_VERSION)/deploy/static/provider/cloud/deploy.yaml --ignore-not-found
