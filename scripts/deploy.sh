#!/usr/bin/env bash
# Deploy the playground:
#   1. Kustomize base: namespace, Secret, realm/frontend ConfigMaps, PostgreSQL,
#      central API + 3 microservices, frontend, keycloak-config Job, Ingress.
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

# Source the env file so GITHUB_* variables are available for the warning below.
# shellcheck disable=SC1090
set -a
# shellcheck disable=SC1091
. "${ROOT}/k8s/secrets/playground.env"
set +a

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

echo "==> Applying Kustomize base (namespace, secrets, ConfigMaps, PostgreSQL, backend, frontend, keycloak-config, ingress)"
"${KUBECTL}" apply -k "${ROOT}/k8s"

echo "==> Waiting for PostgreSQL"
"${KUBECTL}" -n "${NAMESPACE}" rollout status statefulset/postgres --timeout=180s

# Warn if GitHub credentials are missing - the realm imports fine (Keycloak
# accepts empty clientId/clientSecret) but GitHub login will not work until
# real values are provided.
if [[ -z "${GITHUB_CLIENT_ID:-}" || -z "${GITHUB_CLIENT_SECRET:-}" ]]; then
  echo
  echo "WARNING: GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET is not set."
  echo "         GitHub login will be unavailable until you provide them."
  echo "         See README.md #github-login for setup instructions."
  echo
fi

# ConfigMap keycloak-realm and Secret playground-secrets come from the Kustomize
# apply above, so Helm does not need to manage them.
echo "==> Deploying Keycloak (Helm chart keycloakx ${KEYCLOAK_CHART_VERSION}, image keycloak-playground-keycloak:local)"
"${HELM}" upgrade --install keycloak "${keycloak_chart}" \
  --namespace "${NAMESPACE}" \
  --values "${ROOT}/k8s/helm/keycloak-values.yaml"

echo "==> Deploying oauth2-proxy (Helm chart oauth2-proxy ${OAUTH2_PROXY_CHART_VERSION}, app v7.15.6)"
"${HELM}" upgrade --install oauth2-proxy "${oauth2_proxy_chart}" \
  --namespace "${NAMESPACE}" \
  --values "${ROOT}/k8s/helm/oauth2-proxy-values.yaml"

echo "==> Waiting for Keycloak to be ready before reconciling the realm"
"${KUBECTL}" -n "${NAMESPACE}" rollout status statefulset/keycloak --timeout=600s

echo "==> Reconciling the Keycloak realm with keycloak-config-cli"
"${KUBECTL}" -n "${NAMESPACE}" delete job keycloak-config --ignore-not-found --wait=false
"${KUBECTL}" -n "${NAMESPACE}" apply -f "${ROOT}/k8s/keycloak-config.yaml"
"${KUBECTL}" -n "${NAMESPACE}" wait --for=condition=complete job/keycloak-config --timeout=300s

echo "==> Waiting for remaining rollouts"
for target in \
  deployment/central-api \
  deployment/service-a \
  deployment/service-b \
  deployment/service-c \
  deployment/frontend \
  deployment/oauth2-proxy \
  deployment/whoami; do
  "${KUBECTL}" -n "${NAMESPACE}" rollout status "${target}" --timeout=240s
done

echo "==> Deployment complete"
