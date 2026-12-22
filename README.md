# Keycloak Playground

A complete, local Keycloak playground on Docker Desktop Kubernetes:

- **Keycloak 26.8.4** in production mode (`start --optimized`) backed by **PostgreSQL 18**, with the realm reconciled declaratively by **keycloak-config-cli** (no `--import-realm` or database wipes on realm changes).
- A **React 19 + Vite + TypeScript** single-page app using OIDC Authorization Code flow with PKCE, plus an optional **"Sign in with GitHub"** button (Keycloak social IdP) when GitHub OAuth credentials are provided.
- A **plain FastAPI central API** that validates the browser's access token and forwards that same bearer token to the microservices, propagating a request ID for traceability.
- **Three separate FastAPI microservices** (`service-a`, `service-b`, `service-c`), each requiring its own Keycloak realm role and audience, each exposing Prometheus metrics at `/metrics`.
- **oauth2-proxy** protecting `http://protected.localhost/` (Keycloak OIDC provider, PKCE S256) in front of a tiny `whoami` page that prints the injected identity headers.
- Everything exposed through **ingress-nginx** on `*.localhost` hostnames - no `/etc/hosts` edits needed.
- One-command lifecycle with `make up` / `make down`; third-party components come from pinned **Helm charts**, the custom apps and configuration from **Kustomize**.
- **CI** via GitHub Actions: backend ruff/pytest/pip-audit, frontend ESLint/typecheck/Vitest/build/npm audit, shellcheck, actionlint, kustomize/helm/kubeconform validation, Trivy filesystem scan.

## Quick start

Prerequisites:

| Tool | Notes |
| --- | --- |
| Docker Desktop with Kubernetes enabled | `make load` imports images into Docker Desktop's Kubernetes node (`desktop-control-plane`). Port 80 on localhost must be free. |
| `kubectl`, `helm` | Helm 3.8+ (tested with Helm 4.2). Chart versions are pinned and cached in `.cache/charts`. |
| `uv`, Node.js >= 22.12 + `npm` | For unit tests, lint and optional local frontend development. |
| `openssl`, `curl`, `bash` | Secret generation and scripts. |
| Google Chrome | Used by the Playwright E2E tests by default (see [Testing](#testing)). |

```bash
make up          # ingress -> build images -> secrets -> load -> deploy -> print credentials
make creds       # print the URLs and the generated demo credentials again at any time
```

Then open **<http://app.localhost/>** and sign in with one of the demo users below.

What `make up` does:

1. `make ingress` - ensures an ingress-nginx controller is running (reuses an existing controller, otherwise installs the pinned `ingress-nginx` Helm chart 4.15.1 = controller v1.15.1).
2. `make build` - builds `keycloak-playground-api:local` (root `Dockerfile`) and `keycloak-playground-frontend:local` (`frontend/Dockerfile`).
3. `make secrets` - generates `k8s/secrets/playground.env` (gitignored, mode 600) if it does not exist. Set `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` in the environment before running to enable GitHub login.
4. `make load` - imports all three images (backend, frontend, keycloak) into Docker Desktop's Kubernetes node, because its kubelet does not see locally built Docker daemon images.
5. `make deploy` - applies the Kustomize base (`k8s/`) including the `keycloak-config` Job, installs/upgrades the pinned Helm charts for Keycloak and oauth2-proxy, waits for Keycloak to be ready, then runs keycloak-config-cli to reconcile the `playground` realm, and waits for the remaining rollouts.
6. `make creds` - prints URLs, demo users and the generated passwords.

Shut down with `make down` (deletes the `keycloak-playground` namespace, including database data) or `make clean` (also removes generated secrets, cached charts and local test/build output).

## URLs and credentials

| What | URL |
| --- | --- |
| Web app (React SPA) | <http://app.localhost/> |
| Protected route (oauth2-proxy + whoami) | <http://protected.localhost/> |
| Keycloak admin console (master realm, user `admin`) | <http://keycloak.localhost/admin/> |
| Keycloak account console (`playground` realm) | <http://keycloak.localhost/realms/playground/account/> |
| OIDC discovery (public issuer) | <http://keycloak.localhost/realms/playground/.well-known/openid-configuration> |
| Keycloak metrics (Prometheus) | <http://keycloak.localhost/metrics> (port-forward 9000) |
| Central API (through the app ingress) | <http://app.localhost/api/me>, <http://app.localhost/api/services/a> |
| Service metrics (Prometheus) | `http://central-api:8000/metrics`, `http://service-a:8000/metrics`, etc. (in-cluster) |

All secrets are generated locally by `make secrets` and never committed. Print them with **`make creds`**, or read `k8s/secrets/playground.env`.

### Demo users in the `playground` realm

All five demo users share the password `DEMO_USER_PASSWORD` (32 random URL-safe characters, generated on first run). Run `make creds` to display it, or read it from `k8s/secrets/playground.env`.

| Username | Realm roles | Service A - Orders | Service B - Inventory | Service C - Invoices |
| --- | --- | --- | --- | --- |
| `alice` | `service-a-access`, `service-b-access` | 200 | 200 | 403 |
| `bob` | `service-b-access`, `service-c-access` | 403 | 200 | 200 |
| `carol` | `service-a-access` | 200 | 403 | 403 |
| `dave` | *(none)* | 403 | 403 | 403 |
| `admin` | `service-a-access`, `service-b-access`, `service-c-access` | 200 | 200 | 200 |

### Keycloak master admin console

- URL: <http://keycloak.localhost/admin/>
- Username: `admin`
- Password: `KEYCLOAK_ADMIN_PASSWORD` (generated; run `make creds`)

The admin console logs you into the `master` realm. The playground realm is **playground**.

## GitHub login

The playground realm includes a GitHub social identity provider. When GitHub OAuth credentials are configured, users can sign in with their GitHub account instead of (or in addition to) a local demo user. GitHub users are granted all three realm roles (`service-a-access`, `service-b-access`, `service-c-access`) via hardcoded-role identity provider mappers.

### Setup

1. Create or open your GitHub OAuth app: <https://github.com/settings/applications/4134871>
2. Set the **Authorization callback URL** to:
   ```
   http://keycloak.localhost/realms/playground/broker/github/endpoint
   ```
3. Copy the **Client ID** and **Client Secret** from the app page.
4. Generate (or regenerate) secrets with the credentials in the environment:
   ```bash
   GITHUB_CLIENT_ID=<your-client-id> GITHUB_CLIENT_SECRET=<your-client-secret> make secrets
   ```
   This writes `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_LOGIN_ENABLED=true` to `k8s/secrets/playground.env`.
5. Redeploy: `make deploy` (or `make up` for a full cycle).

The GitHub button appears on the SPA login page next to "Sign in with Keycloak". Clicking it redirects to GitHub for authorization, then back through Keycloak's broker endpoint. Because the SPA already shares the Keycloak SSO session with the GitHub-linked account, subsequent logins reuse the existing session.

> **Security caveat.** GitHub users receive all three service roles automatically. For a production deployment, replace the hardcoded-role mappers with attribute-based or group-based role mapping, and review which GitHub scopes (`user:email` by default) are appropriate.

> **No secret retrieval.** GitHub OAuth app client secrets cannot be retrieved via the GitHub REST API or `gh` CLI (OAuth apps are not GitHub Apps). You must copy the secret from the app settings page yourself.

> If `GITHUB_CLIENT_ID` or `GITHUB_CLIENT_SECRET` is not set, the realm imports fine (Keycloak accepts empty values) but the GitHub login button will fail at runtime. `make creds` shows whether GitHub login is enabled.

> Using `make secrets` again keeps the existing file. To rotate secrets and re-import the realm from scratch, run `make clean && make up`.


## Architecture

```text
                         Browser (http://*.localhost, ingress-nginx on port 80)
   ┌───────────────────────────────┬──────────────────────────────┬───────────────────────────────┐
   │ app.localhost                 │ keycloak.localhost           │ protected.localhost           │
   │                               │                              │                               │
   │  /        → frontend:80       │  / → keycloak-http:80        │  /oauth2/* → oauth2-proxy:80  │
   │  /api/*   → central-api:8000  │      (Keycloak 26.8.4)       │  /  ── auth-url ──► oauth2-   │
   │              (nginx + React)  │            │                 │         proxy /oauth2/auth    │
   └───────────────────────────────┴────────────┼─────────────────┴───────────────┬───────────────┘
                                                ▼                                 │ approved: headers
                                        postgres:5432                             ▼
                                        PostgreSQL 18                        whoami:80
                                                                         (prints X-Auth-Request-*)

   central-api ──(forwards the caller's Bearer token)──┬──► service-a:8000  GET /orders     requires service-a-access
                                                       ├──► service-b:8000  GET /inventory  requires service-b-access
                                                       └──► service-c:8000  GET /invoices   requires service-c-access
```

### Request flow

1. **Sign-in (SPA).** The browser loads `/config.json` and starts OIDC Authorization Code + PKCE (S256) against `http://keycloak.localhost/realms/playground` using public client `frontend`. Keycloak redirects back to `http://app.localhost/` and the SPA stores the tokens in `sessionStorage`. Instead of the local username/password form, the user can click **"Sign in with GitHub"**, which adds `kc_idp_hint=github` to the authorization request and routes through Keycloak's GitHub social identity provider (callback at `http://keycloak.localhost/realms/playground/broker/github/endpoint`). After successful GitHub authorization, Keycloak creates or links a federated identity and issues the same OIDC tokens.
2. **Identity (`GET /api/me`).** The SPA calls `/api/me` with `Authorization: Bearer <access token>`. `central-api` verifies the JWT against Keycloak's JWKS (fetched from the in-cluster `keycloak-http` Service) and returns the user's claims and realm roles. A request ID is generated (or propagated from `X-Request-ID`) and logged for traceability.
3. **Microservices (`GET /api/services/{a|b|c}`).** `central-api` forwards the *same* access token to `service-a` (`/orders`), `service-b` (`/inventory`) or `service-c` (`/invoices`), propagating the `X-Request-ID` header. Each microservice independently verifies the token (issuer, audience and its own required realm role) and records Prometheus metrics. The caller's token is never exchanged or elevated.
4. **oauth2-proxy.** `protected.localhost` goes through ingress-nginx external auth (`auth-url` → `oauth2-proxy /oauth2/auth`). Without a session, ingress redirects to `/oauth2/start`, oauth2-proxy performs its own Authorization Code + PKCE (S256) flow with confidential client `oauth2-proxy`, and after the callback ingress injects `X-Auth-Request-*` headers before proxying to `whoami`. Because the SPA already signed into the same Keycloak realm, the Keycloak SSO session is reused: no second password prompt. Signing out of the SPA ends the Keycloak session.

For a code-level walkthrough of how the central API extracts, validates and forwards `user.access_token`, see [docs/token-flow.md](docs/token-flow.md).

### Token validation

Every FastAPI service uses the shared verifier in `backend/auth.py`:

- RS256 signature verified with the realm JWKS (cached; no Keycloak round-trip per request).
- `iss` must equal the configured public issuer (`http://keycloak.localhost/realms/playground`), with 30s leeway.
- `aud` must contain the service's own audience (`central-api`, `service-a`, `service-b`, `service-c`).
- `typ` must be `Bearer` (ID tokens are rejected) and `azp` must be `frontend` (only the SPA client may call these APIs).
- Required claims: `exp`, `iat`, `iss`, `aud`, `sub`, `azp`, `typ`, `preferred_username`.
- Role check reads `realm_access.roles` and requires the service's own role: `service-a-access`, `service-b-access` or `service-c-access`.

Failure mapping: missing/invalid token → `401` with `WWW-Authenticate: Bearer realm="keycloak-playground"`; missing role → `403` (the central API returns `403` with `{"detail": {"service": "service-c", "message": "Missing required role(s): service-c-access"}}`); unreachable/slow microservice → `502`/`504`.

### Observability

- **Request IDs:** `central-api` generates (or propagates) an `X-Request-ID` header on every request and forwards it to the microservices. All services log `request_start`/`request_end` events with the request ID, method, path and status - no tokens or secrets are ever logged.
- **Prometheus metrics:** Keycloak exposes `/metrics` on port 9000 (`metrics.enabled: true` in the Helm values). Each FastAPI service exposes `/metrics` with counters for HTTP requests (`keycloak_playground_http_requests_total`), requests by status (`keycloak_playground_http_requests_by_status_total`) and downstream calls (`keycloak_playground_downstream_requests_total`).
- **Keycloak audit events:** The realm has `eventsEnabled: true` and `adminEventsEnabled: true`, logging `LOGIN`, `LOGIN_ERROR`, `LOGOUT`, `CODE_TO_TOKEN`, `REFRESH_TOKEN`, `IDENTITY_PROVIDER_LOGIN`, `IDENTITY_PROVIDER_LOGIN_ERROR` and related event types to the JBoss logger (visible in `make logs SVC=keycloak`). Events expire after 86400 seconds (1 day).

To scrape metrics locally:
```bash
kubectl -n keycloak-playground port-forward svc/keycloak-http 9000:9000 &
# then curl http://localhost:9000/metrics
```


### Keycloak realm

Defined in `k8s/realm-playground.json` and reconciled by **keycloak-config-cli** (`k8s/keycloak-config.yaml`) via the Keycloak Admin API - no `--import-realm` and no database wipes when the realm changes. `${VAR}`-style placeholders have been replaced with `$(env:VAR)` which keycloak-config-cli resolves from its own environment (secrets from `playground-secrets`). Keycloak itself starts with `start --optimized` (pre-built Quarkus server, fast boot).

- **Realm** `playground` (`sslRequired: none` - local HTTP demo), access tokens valid for 5 minutes (`accessTokenLifespan: 300`), refresh tokens revoked on use (`revokeRefreshToken: true`, `refreshTokenMaxReuse: 0`).
- **Realm hardening:** brute force protection (`failureFactor: 5`, `waitIncrementSeconds: 30`, `maxFailureWaitSeconds: 300`), password policy `length(12) and notUsername and notEmail and passwordHistory(3)`, SSO session idle 30 min / max 10 hours, offline session idle 30 days.
- **Audit events:** `eventsEnabled: true` (LOGIN, LOGIN_ERROR, LOGOUT, CODE_TO_TOKEN, REFRESH_TOKEN, IDENTITY_PROVIDER_LOGIN, IDENTITY_PROVIDER_LOGIN_ERROR, IDENTITY_PROVIDER_LINK_ACCOUNT, ...), `adminEventsEnabled: true` (details disabled), events expire after 86400s.
- **Realm roles** `service-a-access`, `service-b-access`, `service-c-access`.
- **GitHub social identity provider** (`providerId: github`, alias `github`): enabled when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are non-empty. Callback URL is `http://keycloak.localhost/realms/playground/broker/github/endpoint`. Three `oidc-hardcoded-role-idp-mapper` mappers grant `service-a-access`, `service-b-access`, `service-c-access` to all GitHub-linked users. Empty `clientId`/`clientSecret` are accepted by Keycloak but GitHub login fails until real values are set.
- **Clients**
  - `frontend`: public SPA client, Authorization Code + PKCE S256; `fullScopeAllowed: false` with explicit `scopeMappings` for all three service roles; redirect URIs `http://app.localhost/*` and `http://localhost:5173/*`; four `oidc-audience-mapper` mappers add `central-api`, `service-a`, `service-b`, `service-c` to the access token's `aud`.
  - `central-api`, `service-a`, `service-b`, `service-c`: bearer-only audience targets for the resource servers.
  - `oauth2-proxy`: confidential client, Authorization Code + PKCE S256, redirect URI `http://protected.localhost/oauth2/callback`; `fullScopeAllowed: false`; secret from `$(env:OAUTH2_PROXY_CLIENT_SECRET)`.
- **Users** `alice`, `bob`, `carol`, `dave`, `admin` with password `$(env:DEMO_USER_PASSWORD)` and realm role assignments from the table above.

To pick up realm changes without losing data:
```bash
make deploy   # re-applies Kustomize, re-runs keycloak-config-cli Job
```


### oauth2-proxy split-horizon OIDC

Keycloak's public issuer is `http://keycloak.localhost/realms/playground`. Inside a pod, `keycloak.localhost` resolves to `127.0.0.1` (RFC 6761 `.localhost` convention), so oauth2-proxy cannot use discovery or the issuer for back-channel calls. `k8s/helm/oauth2-proxy-values.yaml` therefore configures:

- `--provider=keycloak-oidc`, `--oidc-issuer-url=http://keycloak.localhost/realms/playground` (kept for ID token `iss` verification).
- `--skip-oidc-discovery=true` with explicit endpoints:
  - browser-facing `--login-url=http://keycloak.localhost/realms/playground/protocol/openid-connect/auth`
  - in-cluster `--redeem-url` and `--oidc-jwks-url` on `keycloak-http.keycloak-playground.svc.cluster.local`
- `--code-challenge-method=S256`, `--set-xauthrequest=true`, `--pass-access-token=true`, `--cookie-secure=false` (local HTTP demo), `--reverse-proxy=true`.

`ingress.yaml` wires `protected.localhost` to `oauth2-proxy` via ingress-nginx `auth-url`/`auth-signin`/`auth-response-headers`. Whoami prints the injected headers:

| Header | Content |
| --- | --- |
| `X-Auth-Request-User` | Keycloak user ID (`sub` UUID) |
| `X-Auth-Request-Preferred-Username` | `preferred_username` (e.g. `alice`) |
| `X-Auth-Request-Email` | email address |
| `X-Auth-Request-Groups` | realm roles |
| `X-Auth-Request-Access-Token` | the oauth2-proxy access token (`eyJ...`) |

## Project layout

```text
.
├── Makefile                    # one-command build/deploy/test/lifecycle targets
├── Dockerfile                  # backend image: central API + all three microservices
├── pyproject.toml, uv.lock     # Python project and pinned dependencies
├── backend/
│   ├── auth.py                 # JWT verification (JWKS, iss, aud, typ, azp) + role dependency
│   ├── config.py               # KEYCLOAK_* and CENTRAL_API_* settings
│   ├── resource_app.py         # factory for the role-protected microservices
│   ├── service_a.py            # Orders      (role service-a-access, audience service-a)
│   ├── service_b.py            # Inventory   (role service-b-access, audience service-b)
│   ├── service_c.py            # Invoices    (role service-c-access, audience service-c)
│   └── central_api.py          # /api/me, /api/services/{a|b|c}, forwards the bearer token
├── tests/                      # pytest suite (auth, microservices, central API)
├── frontend/
│   ├── Dockerfile, nginx.conf  # multi-stage build → nginx-unprivileged on :8080
│   ├── public/config.json      # dev config (uses the public keycloak.localhost issuer)
│   ├── src/                    # React SPA (auth.ts, api.ts, components, styles)
│   ├── e2e/playground.spec.ts  # Playwright end-to-end tests
│   └── playwright.config.ts
├── k8s/
│   ├── kustomization.yaml      # Kustomize base: apps, Postgres, whoami, ingress, ConfigMaps, Secret
│   ├── namespace.yaml
│   ├── postgres.yaml           # StatefulSet using the official postgres:18.7-alpine image
│   ├── backend.yaml            # 4 Deployments + Services sharing one image
│   ├── frontend.yaml           # SPA Deployment/Service (config.json mounted from ConfigMap)
│   ├── whoami.yaml             # protected upstream
│   ├── ingress.yaml            # app, keycloak, protected-oauth2, protected-whoami ingresses
│   ├── realm-playground.json   # declarative Keycloak realm import
│   ├── config.json             # runtime frontend config for the cluster
│   ├── helm/
│   │   ├── keycloak-values.yaml
│   │   └── oauth2-proxy-values.yaml
│   └── secrets/playground.env  # generated, gitignored
└── scripts/
    ├── gen-secrets.sh          # openssl-based secret generation
    ├── ensure-ingress.sh       # install/wait for ingress-nginx via Helm if needed
    ├── deploy.sh               # Kustomize apply + Helm installs + rollout waits
    ├── load-images.sh          # docker save | ctr images import into the k8s node
    ├── print-info.sh           # URLs + credentials (make creds)
    └── logs.sh                 # component logs (make logs SVC=...)
```

## Kubernetes deployment: Helm + Kustomize

| Component | Managed by | Version (pinned) | Where |
| --- | --- | --- | --- |
| ingress-nginx controller | Helm chart `ingress-nginx/ingress-nginx` | chart 4.15.1 (controller v1.15.1, digest-pinned image) | `scripts/ensure-ingress.sh` |
| Keycloak | Helm chart `codecentric/keycloakx` | chart 7.4.1, image `keycloak-playground-keycloak:local` (built from `Dockerfile.keycloak`) | `k8s/helm/keycloak-values.yaml` |
| keycloak-config-cli | Kustomize `Job` | `adorsys/keycloak-config-cli:6.6.0-26.8.1` | `k8s/keycloak-config.yaml` |
| oauth2-proxy | Helm chart `oauth2-proxy/oauth2-proxy` | chart 10.7.4 (app v7.15.6) | `k8s/helm/oauth2-proxy-values.yaml` |
| PostgreSQL | Kustomize `StatefulSet` | `postgres:18.7-alpine3.25` | `k8s/postgres.yaml` |
| central API + 3 microservices | Kustomize `Deployment`s (shared image) | `keycloak-playground-api:local` | `k8s/backend.yaml`, `Dockerfile` |
| frontend | Kustomize `Deployment` | `keycloak-playground-frontend:local` | `k8s/frontend.yaml`, `frontend/Dockerfile` |
| whoami | Kustomize `Deployment` | `traefik/whoami:v1.12.0` | `k8s/whoami.yaml` |
| Ingresses, realm/frontend ConfigMaps, Secret | Kustomize | - | `k8s/` |

Notes:

- **No Helm repository is added globally.** `scripts/ensure-ingress.sh` and `scripts/deploy.sh` download the pinned chart `.tgz` files into `.cache/charts/` with `helm pull --repo ... --version ...` and install those files directly. Chart versions can be overridden with `INGRESS_NGINX_CHART_VERSION`, `KEYCLOAK_CHART_VERSION`, `OAUTH2_PROXY_CHART_VERSION`.
- **Keycloak chart values** set the image tag to `keycloak-playground-keycloak:local`, `args: [start, --optimized]`, `http.relativePath: /`, PostgreSQL connection settings (password via `existingSecret: playground-secrets`), management/health probes on port 9000, Prometheus metrics enabled, GitHub OAuth credentials from `playground-secrets`, read-only root filesystem with `/tmp` and `/opt/keycloak/data` as `emptyDir`, and resource requests/limits.
- **keycloak-config-cli** runs as a Kubernetes `Job` after Keycloak is ready. It reads `k8s/realm-playground.json` (mounted from the `keycloak-realm` ConfigMap), resolves `$(env:VAR)` placeholders from its environment, and applies the realm via the Admin API. The Job is idempotent and can be re-run with `kubectl -n keycloak-playground rollout restart job/keycloak-config` or by re-running `make deploy`.
- **oauth2-proxy chart values** run the chart in "no-config" mode (no generated `oauth2_proxy.cfg`) and configure every flag through `extraArgs` / `extraEnv`, matching the documented split-horizon setup above.
- **PostgreSQL stays a plain StatefulSet** using the official `postgres` image. Docker Desktop's local-path provisioner hands out root-owned hostPath directories without applying `fsGroup`, so an init container chowns the volume to uid/gid 70 once; the database then runs as non-root (`70:70`) with a read-only root filesystem.
- **Hardening.** All playground pods run non-root with `allowPrivilegeEscalation: false`, all capabilities dropped and `seccompProfile: RuntimeDefault`; the backend, frontend, whoami, Postgres and oauth2-proxy containers use read-only root filesystems with `/tmp` (or Postgres runtime dirs) as `emptyDir`. Keycloak's root filesystem stays writable because `start` auto-builds Quarkus into `/opt/keycloak/lib/quarkus` on first boot. Service account tokens are not mounted. Keycloak itself has brute force protection, a 12-character password policy, short-lived access tokens (5 min), refresh token revocation and audit logging.
- **ConfigMap changes do not roll pods.** `keycloak-realm` and `frontend-config` have stable names (no hash suffix). After editing `k8s/realm-playground.json` or `k8s/config.json`, run `make deploy` and restart the consumer:
  ```bash
  kubectl -n keycloak-playground rollout restart statefulset/keycloak deployment/frontend
  ```
- **Secrets.** `scripts/gen-secrets.sh` creates 8 values with `openssl rand`: `POSTGRES_PASSWORD`, `KEYCLOAK_ADMIN_PASSWORD`, `OAUTH2_PROXY_CLIENT_SECRET`, `OAUTH2_PROXY_COOKIE_SECRET`, `DEMO_USER_PASSWORD` plus optional `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_LOGIN_ENABLED` in `k8s/secrets/playground.env`. Kustomize turns the file into the `playground-secrets` Secret; the Helm values reference it rather than embedding values.

## Make targets

| Target | Description |
| --- | --- |
| `make up` | Full bring-up: `ingress`, `build`, `secrets`, `load`, `deploy`, `creds`. |
| `make secrets` | Generate `k8s/secrets/playground.env` if missing (keeps existing). |
| `make ingress` | Reuse an existing ingress-nginx controller or install chart 4.15.1 via Helm and wait for it. |
| `make build` / `build-backend` / `build-frontend` | Build the local Docker images. |
| `make load` | Import both images into the Docker Desktop Kubernetes node (`desktop-control-plane`). |
| `make deploy` | `secrets` + `load` + Kustomize apply + Helm installs/upgrades + rollout waits. |
| `make creds` | Print URLs, demo users, role mapping and generated passwords. |
| `make status` | Show pods, deployments, StatefulSets, Services, Ingresses and Helm releases. |
| `make logs [SVC=keycloak]` | Follow logs: `keycloak`, `postgres`, `central-api`, `service-a`, `service-b`, `service-c`, `frontend`, `oauth2-proxy`, `whoami`. |
| `make test` | Backend (`pytest`, `ruff check`, `ruff format --check`) + frontend (`tsc --noEmit`, `vitest run`). |
| `make e2e` | Playwright end-to-end tests against the running cluster. |
| `make down` | Delete the `keycloak-playground` namespace (including database PVC/data). |
| `make clean` | `down` + remove generated secrets, `.cache`, and local build/test output. |
| `make uninstall-ingress` | Uninstall the ingress-nginx Helm release / manifest and delete its namespace. |

## Local development

Frontend dev server (hot reload) against the deployed Keycloak and backend:

```bash
kubectl -n keycloak-playground port-forward svc/central-api 8000:8000 &
cd frontend && npm install && npm run dev
# open http://localhost:5173/
```

`frontend/public/config.json` points the dev server at the deployed public Keycloak issuer `http://keycloak.localhost/realms/playground` (the realm already allows the `http://localhost:5173/*` redirect URI, post-logout redirect and web origin), and Vite proxies `/api` to the port-forwarded central API at `localhost:8000`. No Keycloak port-forward is needed because the tokens must keep the public issuer for the API to accept them.

Backend tests and linting run with `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .` (`make test-backend`). The backend can also be run directly with `uv run uvicorn backend.central_api:app --port 8000` given suitable `KEYCLOAK_*` / `CENTRAL_API_*` environment variables (see `backend/config.py`).

## Testing

```bash
make test     # backend: 63 pytest tests + ruff; frontend: tsc --noEmit + 43 Vitest tests
make e2e      # 7 Playwright tests against http://app.localhost, http://keycloak.localhost, http://protected.localhost
```

- **Backend** (`uv run pytest`): token verification (signature, issuer, audience, `typ`, `azp`, required claims, expiry/leeway, JWKS refresh), each microservice's role enforcement, and central API forwarding/error mapping.
- **Frontend** (`npm test`): config loading, API error parsing, OIDC config builder, `ServiceCard`, `ProfileCard`, and `Dashboard` behavior.
- **End-to-end** (`make e2e`): API 401 without a token; alice (A+B, denied C, sign-out clears SSO), bob (B+C, denied A), carol (A, denied B), dave (none, all 403); `protected.localhost` SSO reuse where Keycloak redirects straight back to `/oauth2/callback` without a second login; signed-out `protected.localhost` visitor going through oauth2-proxy + PKCE S256.

Playwright uses the installed Google Chrome (`channel: 'chrome'`). To use Playwright's bundled Chromium instead:

```bash
cd frontend && npx playwright install chromium
PLAYWRIGHT_CHANNEL=chromium npm run test:e2e
```

The E2E tests read `DEMO_USER_PASSWORD` from `k8s/secrets/playground.env` (override the path with `PLAYGROUND_SECRETS_FILE`), so run `make up` first.

## Troubleshooting

- **`ImagePullBackOff` for `keycloak-playground-*` images.** Locally built images must be imported into Docker Desktop's Kubernetes node: run `make build load` (or simply `make deploy`, which runs `load` and fails early with a clear message if an image is missing). On clusters other than Docker Desktop, load the images with your cluster's tooling (`kind load docker-image ...`, `minikube image load ...`) and run the Kustomize/Helm steps manually.
- **Keycloak takes a while on first start.** `start` builds the optimized Quarkus server (~25s) and then imports the realm; the startup probe allows up to 5 minutes. Follow progress with `make logs SVC=keycloak`.
- **Stale realm or frontend config.** ConfigMaps are regenerated by `make deploy`, but running pods keep the old files until restarted (`kubectl -n keycloak-playground rollout restart statefulset/keycloak deployment/frontend`). Realm edits need a fresh database import (`make clean && make up`).
- **Reset everything.** `make clean` deletes the namespace, generated secrets, cached charts and local test output; the next `make up` starts from zero with new secrets.
- **Stuck `Terminating` namespace on Docker Desktop.** Namespace deletion occasionally waits on finalization even after its resources are gone. Verify the namespace is empty and, as a last resort, clear its finalizer:
  ```bash
  kubectl get ns <namespace> -o json | python3 -c 'import sys,json; d=json.load(sys.stdin); d["spec"]["finalizers"]=[]; print(json.dumps(d))' \
    | kubectl replace --raw /api/v1/namespaces/<namespace>/finalize -f -
  ```
- **Port 80 already in use / existing ingress controller.** `make ingress` reuses any existing `ingress-nginx` controller in namespace `ingress-nginx` and does not require `/etc/hosts` changes: browsers resolve `*.localhost` to loopback (RFC 6761).
- **`*.localhost` from inside pods.** In pods, `keycloak.localhost` resolves to `127.0.0.1`. That is why `KEYCLOAK_JWKS_URI` (backend) and `--redeem-url` / `--oidc-jwks-url` (oauth2-proxy) point at the in-cluster `keycloak-http` Service, while the issuer stays the public URL.
- **Helm errors about chart pull.** Charts are fetched from the upstream repositories on first use and cached in `.cache/charts`. Check network access, or pre-place the pinned `.tgz` files there.

## Security notes

This is a local learning playground, not a production deployment:

- HTTP only; Keycloak's realm has `sslRequired: none`; oauth2-proxy runs with `--cookie-secure=false` (cookies are not `Secure`) because everything is served over plain HTTP on localhost.
- Secrets are generated locally into `k8s/secrets/playground.env` (mode 600, gitignored) and stored in a plain Kubernetes Secret; the bootstrap admin password lives in the pod environment.
- The `frontend` public client uses the default "full scope allowed" setting so assigned realm roles appear in its access tokens (Keycloak logs a deprecation warning for that switch).
- For a real deployment: terminate TLS at the ingress, enable HTTPS/`sslRequired`, set secure cookies, disable/replace the bootstrap admin, use an external secret store, and consider disabling full scope on clients with explicit role scope mappings.
