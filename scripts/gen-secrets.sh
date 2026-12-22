#!/usr/bin/env bash
# Generate local-only demo secrets consumed by Kustomize (k8s/kustomization.yaml).
# The env file is gitignored. Delete it (or run `make clean`) to rotate secrets;
# existing playground data in Kubernetes must be removed at the same time.
#
# GitHub login is optional. Provide the OAuth app credentials either in the
# environment when running this script or by editing the env file later:
#   GITHUB_CLIENT_ID=... GITHUB_CLIENT_SECRET=... make secrets
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT}/k8s/secrets/playground.env"
w
# read_env_value <key>: print the last KEY=value entry from the env file.
read_env_value() {
  local key="$1"
  KEY="${key}" awk 'BEGIN { key = ENVIRON["KEY"] } index($0, key "=") == 1 { value = substr($0, length(key) + 2) } END { printf "%s", value }' "${ENV_FILE}"
}

# ensure_env_line <key> <value>: replace KEY=... with the given value, or append it.
ensure_env_line() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "${ENV_FILE}.XXXXXX")"
  KEY="${key}" awk 'BEGIN { key = ENVIRON["KEY"] } index($0, key "=") != 1 { print }' "${ENV_FILE}" >"${tmp}"
  printf '%s=%s\n' "${key}" "${value}" >>"${tmp}"
  mv "${tmp}" "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
}

write_github_settings() {
  local client_id="$1" client_secret="$2" enabled="false"
  if [[ -n "${client_id}" && -n "${client_secret}" ]]; then
    enabled="true"
  fi
  ensure_env_line GITHUB_CLIENT_ID "${client_id}"
  ensure_env_line GITHUB_CLIENT_SECRET "${client_secret}"
  ensure_env_line GITHUB_LOGIN_ENABLED "${enabled}"
  echo "GitHub login: ${enabled} (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET)"
}

if [[ -f "${ENV_FILE}" ]]; then
  # Keep existing values; allow updating the GitHub credentials via the environment.
  client_id="${GITHUB_CLIENT_ID:-$(read_env_value GITHUB_CLIENT_ID)}"
  client_secret="${GITHUB_CLIENT_SECRET:-$(read_env_value GITHUB_CLIENT_SECRET)}"
  write_github_settings "${client_id}" "${client_secret}"
  echo "Secrets already exist at k8s/secrets/playground.env (keeping them)"
  exit 0
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "error: 'openssl' is required to generate secrets" >&2
  exit 1
fi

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
github_client_id="${GITHUB_CLIENT_ID:-}"
github_client_secret="${GITHUB_CLIENT_SECRET:-}"
github_login_enabled="false"
if [[ -n "${github_client_id}" && -n "${github_client_secret}" ]]; then
  github_login_enabled="true"
fi

cat >"${ENV_FILE}" <<EOF
POSTGRES_PASSWORD=${postgres_password}
KEYCLOAK_ADMIN_PASSWORD=${keycloak_admin_password}
OAUTH2_PROXY_CLIENT_SECRET=${oauth2_proxy_client_secret}
OAUTH2_PROXY_COOKIE_SECRET=${oauth2_proxy_cookie_secret}
DEMO_USER_PASSWORD=${demo_user_password}
GITHUB_CLIENT_ID=${github_client_id}
GITHUB_CLIENT_SECRET=${github_client_secret}
GITHUB_LOGIN_ENABLED=${github_login_enabled}
EOF

chmod 600 "${ENV_FILE}"
echo "Generated k8s/secrets/playground.env"
echo "GitHub login: ${github_login_enabled} (set GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET to enable)"
