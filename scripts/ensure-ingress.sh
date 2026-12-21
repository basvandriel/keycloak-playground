#!/usr/bin/env bash
# Ensure a single ingress-nginx controller is installed and ready.
#
# If no controller is present, install the official ingress-nginx Helm chart
# (chart 4.15.1 ships controller v1.15.1, pinned by digest). An existing
# installation - for example the upstream static manifest - is reused as-is.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHART_VERSION="${INGRESS_NGINX_CHART_VERSION:-4.15.1}"
RELEASE="${INGRESS_NGINX_RELEASE:-ingress-nginx}"
INGRESS_NAMESPACE="${INGRESS_NGINX_NAMESPACE:-ingress-nginx}"
KUBECTL="${KUBECTL:-kubectl}"
HELM="${HELM:-helm}"
CHART_DIR="${ROOT}/.cache/charts"
CHART_FILE="${CHART_DIR}/ingress-nginx-${CHART_VERSION}.tgz"

if "${KUBECTL}" -n "${INGRESS_NAMESPACE}" get deployment "${RELEASE}-controller" >/dev/null 2>&1; then
  echo "==> ingress-nginx controller already exists"
else
  if ! command -v "${HELM}" >/dev/null 2>&1; then
    echo "error: '${HELM}' is required to install the ingress-nginx Helm chart." >&2
    exit 1
  fi
  echo "==> Installing ingress-nginx chart ${CHART_VERSION} with Helm"
  mkdir -p "${CHART_DIR}"
  if [[ ! -s "${CHART_FILE}" ]]; then
    "${HELM}" pull ingress-nginx \
      --repo https://kubernetes.github.io/ingress-nginx \
      --version "${CHART_VERSION}" \
      --destination "${CHART_DIR}" >/dev/null
  fi
  # The chart creates the IngressClass "nginx" (not default) and a LoadBalancer
  # Service, which Docker Desktop publishes on localhost ports 80/443.
  "${HELM}" upgrade --install "${RELEASE}" "${CHART_FILE}" \
    --namespace "${INGRESS_NAMESPACE}" \
    --create-namespace \
    --timeout 5m
fi

echo "==> Waiting for ingress-nginx controller to be ready"
"${KUBECTL}" -n "${INGRESS_NAMESPACE}" rollout status deployment/"${RELEASE}-controller" --timeout=180s
