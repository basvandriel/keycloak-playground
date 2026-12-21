import { BrandMark } from './icons';

export function LoginScreen({ onSignIn }: { onSignIn: () => void }) {
  return (
    <main className="login-page">
      <div className="login-shell">
        <section className="login-hero">
          <div className="login-brand">
            <BrandMark />
            <span>Keycloak Playground</span>
          </div>
          <h1>One identity, role-based access across services.</h1>
          <p>
            Sign in once against Keycloak, then watch a central API call three microservices with
            your access token. Each service validates the token and checks its own role.
          </p>
          <ul className="feature-list">
            <li>OIDC authorization code flow with PKCE</li>
            <li>RS256 access tokens validated against JWKS</li>
            <li>oauth2-proxy single sign-on for legacy routes</li>
          </ul>
        </section>
        <section className="login-panel">
          <p className="eyebrow">Welcome</p>
          <h2>Sign in to explore</h2>
          <p className="muted">
            You will be redirected to the local Keycloak server. Demo accounts are listed in the
            README.
          </p>
          <button type="button" className="button button--primary button--large" onClick={onSignIn}>
            Sign in with Keycloak
          </button>
          <p className="login-note">Single sign-on session · Tokens stay in this browser tab</p>
        </section>
      </div>
      <footer className="page-footer">Keycloak Playground · React · FastAPI · Kubernetes</footer>
    </main>
  );
}
