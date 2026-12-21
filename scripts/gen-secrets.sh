#!/usr/bin/env bash
# Generate local-only demo secrets consumed by Kustomize (k8s/kustomization.yaml).
# The env file is gitignored. Delete it (or run `make clean`) to rotate secrets;
# existing playground data in Kubernetes must be removed at the same time.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT}/k8s/secrets/playground.env"

if [[ -f "${ENV_FILE}" ]]; then
  echo "Secrets already exist at k8s/secrets/playground.env (keeping them)"
  exit 0
fi

for tool in openssl; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "error: '${tool}' is required to generate secrets" >&2
    exit 1
  fi
done

mkdir -p "$(dirname "${ENV_FILE}")"
umask 077

postgres_password="$(openssl rand -hex 24)"
keycloak_admin_password="$(openssl rand -hex 16)"
oauth2_proxy_client_secret="$(openssl rand -hex 24)"
# oauth2-proxy requires a cookie secret of 16, 24 or 32 bytes. 16 random bytes
# rendered as hex give 32 characters = 32 bytes.
oauth2_proxy_cookie_secret="$(openssl rand -hex 16)"
# Shared password for the five demo users in the playground realm.
demo_user_password="$(openssl rand -base64 24 | tr '+/' '-_' | tr -d '=\n')"

cat >"${ENV_FILE}" <<EOF
POSTGRES_PASSWORD=${postgres_password}
KEYCLOAK_ADMIN_PASSWORD=${keycloak_admin_password}
OAUTH2_PROXY_CLIENT_SECRET=${oauth2_proxy_client_secret}
OAUTH2_PROXY_COOKIE_SECRET=${oauth2_proxy_cookie_secret}
DEMO_USER_PASSWORD=${demo_user_password}
EOF

chmod 600 "${ENV_FILE}"
echo "Generated k8s/secrets/playground.env"
