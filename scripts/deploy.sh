#!/usr/bin/env bash
# Deploy the playground:
#   1. Kustomize base: namespace, Secret, realm/frontend ConfigMaps, PostgreSQL,
#      central API + 3 microservices, frontend, and Ingress resources.
#   2. Helm: Keycloak (codecentric/keycloakx) and oauth2-proxy
#      (oauth2-proxy/oauth2-proxy), pinned by chart version into .cache/charts.
# Charts are downloaded as .tgz files and installed directly, so no global Helm
# repository needs to be added. Override chart versions with the environment
# variables below.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAMESPACE="${NAMESPACE:-keycloak-playground}"
KUBECTL="${KUBECTL:-kubectl}"
HELM="${HELM:-helm}"
CHART_DIR="${ROOT}/.cache/charts"
KEYCLOAK_CHART_VERSION="${KEYCLOAK_CHART_VERSION:-7.4.1}"
OAUTH2_PROXY_CHART_VERSION="${OAUTH2_PROXY_CHART_VERSION:-10.7.4}"

for tool in "${KUBECTL}" "${HELM}"; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "error: '${tool}' is required for deployment." >&2
    exit 1
  fi
done

if [[ ! -f "${ROOT}/k8s/secrets/playground.env" ]]; then
  echo "error: k8s/secrets/playground.env is missing; run 'make secrets' first." >&2
  exit 1
fi

mkdir -p "${CHART_DIR}"

# fetch_chart <chart> <version> <repo-url>
# Prints the path of the cached .tgz (downloads it on first use).
fetch_chart() {
  local chart="$1" version="$2" repo="$3"
  local file="${CHART_DIR}/${chart}-${version}.tgz"
  if [[ ! -s "${file}" ]]; then
    echo "==> Fetching Helm chart ${chart} ${version}" >&2
    "${HELM}" pull "${chart}" --repo "${repo}" --version "${version}" --destination "${CHART_DIR}" >/dev/null
  fi
  printf '%s' "${file}"
}

keycloak_chart="$(fetch_chart keycloakx "${KEYCLOAK_CHART_VERSION}" https://codecentric.github.io/helm-charts)"
oauth2_proxy_chart="$(fetch_chart oauth2-proxy "${OAUTH2_PROXY_CHART_VERSION}" https://oauth2-proxy.github.io/manifests)"

echo "==> Applying Kustomize base (namespace, secrets, ConfigMaps, PostgreSQL, backend, frontend, ingress)"
"${KUBECTL}" apply -k "${ROOT}/k8s"

echo "==> Waiting for PostgreSQL"
"${KUBECTL}" -n "${NAMESPACE}" rollout status statefulset/postgres --timeout=180s

# ConfigMap keycloak-realm and Secret playground-secrets come from the Kustomize
# apply above, so Helm does not need to manage them.
echo "==> Deploying Keycloak (Helm chart keycloakx ${KEYCLOAK_CHART_VERSION}, image quay.io/keycloak/keycloak:26.8.4)"
"${HELM}" upgrade --install keycloak "${keycloak_chart}" \
  --namespace "${NAMESPACE}" \
  --values "${ROOT}/k8s/helm/keycloak-values.yaml"

echo "==> Deploying oauth2-proxy (Helm chart oauth2-proxy ${OAUTH2_PROXY_CHART_VERSION}, app v7.15.6)"
"${HELM}" upgrade --install oauth2-proxy "${oauth2_proxy_chart}" \
  --namespace "${NAMESPACE}" \
  --values "${ROOT}/k8s/helm/oauth2-proxy-values.yaml"

echo "==> Waiting for rollouts"
for target in \
  statefulset/keycloak \
  deployment/central-api \
  deployment/service-a \
  deployment/service-b \
  deployment/service-c \
  deployment/frontend \
  deployment/oauth2-proxy \
  deployment/whoami; do
  "${KUBECTL}" -n "${NAMESPACE}" rollout status "${target}" --timeout=240s
done
