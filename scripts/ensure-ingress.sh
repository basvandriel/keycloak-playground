#!/usr/bin/env bash
# Ensure the ingress-nginx controller is installed and ready. Everything in the
# playground is exposed through a single ingress-nginx controller on port 80.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${INGRESS_NGINX_VERSION:-controller-v1.15.1}"
KUBECTL="${KUBECTL:-kubectl}"
MANIFEST_URL="https://raw.githubusercontent.com/kubernetes/ingress-nginx/${VERSION}/deploy/static/provider/cloud/deploy.yaml"
CACHE_DIR="${ROOT}/.cache"
CACHE_FILE="${CACHE_DIR}/ingress-nginx-${VERSION}.yaml"

if "${KUBECTL}" -n ingress-nginx get deployment ingress-nginx-controller >/dev/null 2>&1; then
  echo "==> ingress-nginx controller already exists"
else
  echo "==> Installing ingress-nginx ${VERSION}"
  mkdir -p "${CACHE_DIR}"
  if [[ ! -s "${CACHE_FILE}" ]]; then
    curl -fsSL "${MANIFEST_URL}" -o "${CACHE_FILE}.tmp"
    mv "${CACHE_FILE}.tmp" "${CACHE_FILE}"
  fi
  "${KUBECTL}" apply -f "${CACHE_FILE}"
fi

echo "==> Waiting for ingress-nginx controller to be ready"
"${KUBECTL}" -n ingress-nginx rollout status deployment/ingress-nginx-controller --timeout=180s
