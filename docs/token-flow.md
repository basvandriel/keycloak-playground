# How the access token flows from the SPA to the microservices

The central API does not create, store, or exchange tokens. It extracts the caller's
Keycloak access token from the incoming request, verifies it, and forwards the same
token string to the target microservice.

```text
Browser SPA ──Authorization: Bearer <access token>──► central-api ──Authorization: Bearer <same token>──► service-a/b/c
```

## 1. The SPA attaches the token

The React SPA signs in directly against Keycloak (Authorization Code + PKCE, public
client `frontend`) and sends the access token on every API call
(`frontend/src/api.ts`, lines 94–100):

```ts
fetch(url, {
  headers: { Authorization: `Bearer ${token}` },
  ...
});
```

## 2. The central API reads the request header

In `backend/central_api.py`, the route uses the `require_authenticated` dependency
(created at line 113, injected at line 140):

```python
require_authenticated = require_access(verifier=token_verifier)
...
async def call_service(
    service_key: ServiceKey,
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_authenticated)],
)
```

Inside `require_access()` (`backend/auth.py`, lines 221–262), the `dependency`
function declares `Depends(bearer_scheme)`. `bearer_scheme` is
`HTTPBearer(auto_error=False)` (lines 33–37), so FastAPI parses the
`Authorization: Bearer <jwt>` header into `credentials.credentials` (the raw JWT
string) or `None` when the header is missing/malformed.

- Missing, empty, or non-Bearer credentials → `401` with
  `WWW-Authenticate: Bearer realm="keycloak-playground"` (lines 224–233).
- Otherwise `credentials.credentials` is handed to the verifier off the event loop
  (line 237):

```python
user = await run_in_threadpool(verifier.verify, credentials.credentials)
```

## 3. The verifier validates the token and keeps the original string

`AccessTokenVerifier.verify(token)` (`backend/auth.py`, lines 133–204):

1. Finds the signing key in Keycloak's JWKS by the token's `kid` (line 138). The
   JWKS client is cached and points at the in-cluster `keycloak-http` Service via
   `KEYCLOAK_JWKS_URI`.
2. Decodes and verifies the JWT (lines 150–158): RS256 signature, `iss`, `aud`
   (`central-api`), `exp`/`iat`/`nbf` with 30s leeway, and required claims.
3. Checks `typ == "Bearer"` (rejecting ID tokens) and `azp == "frontend"`
   (lines 164–167).
4. Returns an `AuthenticatedUser` with `access_token=token` (line 203) — the exact
   same string that was passed in. The field uses `field(repr=False)` so it is not
   printed in logs/reprs (line 58).

No introspection call or token exchange happens here; validation is local against
cached JWKS keys.

## 4. The central API forwards the same token downstream

`call_service` (`backend/central_api.py`, lines 136–153) maps `a`, `b`, `c` to
`service-a /orders`, `service-b /inventory`, `service-c /invoices` (`TARGETS`,
lines 41–45; base URLs from `backend/config.py`, lines 40–52) and calls:

```python
response = await client.get(
    url,
    headers={
        "Authorization": f"Bearer {user.access_token}",
        "Accept": "application/json",
    },
)
```

`user.access_token` is a plain dataclass attribute holding the caller's original
bearer token. Each microservice then independently re-validates that token against
its own audience and required realm role.

## Is oauth2-proxy involved?

No. oauth2-proxy only protects `http://protected.localhost/` (ingress-nginx
`auth-url` on the `protected-whoami` ingress in `k8s/ingress.yaml`) and adds
`X-Auth-Request-*` headers when proxying to `whoami`. The `app.localhost` chain
(SPA → central API → microservices) never uses oauth2-proxy or those headers.
