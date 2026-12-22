#!/usr/bin/env bash
# Load the locally built playground images into Docker Desktop's Kubernetes node.
#
# Docker Desktop's Kubernetes node runs its own containerd image store, so an
# image produced by `docker build` is not visible to kubelet until it is
# imported. The node itself is the `desktop-control-plane` container in the
# Docker Desktop VM; `ctr -n k8s.io images import` adds the images to the
# kubelet namespace.
set -euo pipefail

DOCKER="${DOCKER:-docker}"
KUBECTL="${KUBECTL:-kubectl}"
BACKEND_IMAGE="${BACKEND_IMAGE:-keycloak-playground-api:local}"
FRONTEND_IMAGE="${FRONTEND_IMAGE:-keycloak-playground-frontend:local}"
KEYCLOAK_IMAGE="${KEYCLOAK_IMAGE:-keycloak-playground-keycloak:local}"

NODE_NAME="${K8S_NODE:-$("${KUBECTL}" get nodes -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || true)}"
NODE_NAME="${NODE_NAME:-desktop-control-plane}"

if ! "${DOCKER}" exec "${NODE_NAME}" ctr version >/dev/null 2>&1; then
  echo "error: cannot reach containerd inside '${NODE_NAME}'." >&2
  echo "This target expects Docker Desktop's Kubernetes cluster (node 'desktop-control-plane')." >&2
  exit 1
fi

for image in "${BACKEND_IMAGE}" "${FRONTEND_IMAGE}" "${KEYCLOAK_IMAGE}"; do
  if ! "${DOCKER}" image inspect "${image}" >/dev/null 2>&1; then
    echo "error: image '${image}' not found locally; run 'make build' first." >&2
    exit 1
  fi
  echo "==> Loading ${image} into Kubernetes node ${NODE_NAME}"
  "${DOCKER}" save "${image}" | "${DOCKER}" exec -i "${NODE_NAME}" ctr -n k8s.io images import -
done

echo "==> Images available to kubelet"
"${DOCKER}" exec "${NODE_NAME}" ctr -n k8s.io images ls -q | grep -E 'keycloak-playground-(api|frontend|keycloak):local' | sort -u
