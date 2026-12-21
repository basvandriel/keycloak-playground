#!/usr/bin/env bash
# Follow logs for one playground component.
# Usage: scripts/logs.sh <keycloak|postgres|central-api|service-a|service-b|service-c|frontend|oauth2-proxy|whoami>
set -euo pipefail

SVC="${1:-keycloak}"
NS="${NAMESPACE:-keycloak-playground}"
KUBECTL="${KUBECTL:-kubectl}"

if "${KUBECTL}" -n "${NS}" get statefulset "${SVC}" >/dev/null 2>&1; then
  exec "${KUBECTL}" -n "${NS}" logs -f --tail=100 "statefulset/${SVC}"
elif "${KUBECTL}" -n "${NS}" get deployment "${SVC}" >/dev/null 2>&1; then
  exec "${KUBECTL}" -n "${NS}" logs -f --tail=100 "deployment/${SVC}"
else
  echo "error: no StatefulSet or Deployment named '${SVC}' in namespace '${NS}'." >&2
  echo "Try one of: keycloak, postgres, central-api, service-a, service-b, service-c, frontend, oauth2-proxy, whoami" >&2
  exit 1
fi
