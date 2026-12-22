#!/usr/bin/env bash
# Print the playground URLs and the generated demo credentials.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT}/k8s/secrets/playground.env"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "No secrets found at k8s/secrets/playground.env. Run 'make secrets' first." >&2
  exit 1
fi

# shellcheck disable=SC1090
source "${ENV_FILE}"

cat <<EOF
Keycloak Playground
===================

  Web app           http://app.localhost/
  Protected route   http://protected.localhost/   (oauth2-proxy + whoami)
  Keycloak console  http://keycloak.localhost/admin/   (master realm: admin)
  Keycloak account  http://keycloak.localhost/realms/playground/account/

Demo users in the "playground" realm
------------------------------------
Password for all of them: ${DEMO_USER_PASSWORD}

  alice   service-a-access, service-b-access   -> Orders + Inventory
  bob     service-b-access, service-c-access   -> Inventory + Invoices
  carol   service-a-access                     -> Orders only
  dave    (no service roles)                   -> all three calls return 403
  admin   service-a-access, service-b-access, service-c-access

Keycloak master admin console
-----------------------------
  username: admin
  password: ${KEYCLOAK_ADMIN_PASSWORD}

GitHub login
------------
$(if [[ "${GITHUB_LOGIN_ENABLED:-false}" == "true" && -n "${GITHUB_CLIENT_ID:-}" ]]; then
  echo "  Enabled (GitHub OAuth app configured)"
  echo "  Callback URL: http://keycloak.localhost/realms/playground/broker/github/endpoint"
else
  echo "  Disabled (set GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET to enable)"
  echo "  See README.md #github-login for setup instructions"
fi)

Tip: make logs SVC=central-api (or keycloak, postgres, frontend, oauth2-proxy,
whoami, service-a, service-b, service-c) follows a component's logs.
EOF
