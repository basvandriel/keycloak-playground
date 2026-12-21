import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMe, fetchService, toApiError, type MeResponse, type ServiceKey } from '../api';
import type { AppConfig } from '../config';
import { SERVICES } from '../services';
import { BrandMark } from './icons';
import { ProfileCard, type MeState } from './ProfileCard';
import { ServiceCard, type ServiceCardState } from './ServiceCard';

interface DashboardProps {
  config: AppConfig;
  accessToken: string;
  displayName: string;
  onSignOut: () => void;
  onSignInAgain: () => void;
}

const INITIAL_SERVICE_STATES: Record<ServiceKey, ServiceCardState> = {
  a: { status: 'idle' },
  b: { status: 'idle' },
  c: { status: 'idle' },
};

export function Dashboard({
  config,
  accessToken,
  displayName,
  onSignOut,
  onSignInAgain,
}: DashboardProps) {
  const [meState, setMeState] = useState<MeState>({ status: 'loading' });
  const [services, setServices] =
    useState<Record<ServiceKey, ServiceCardState>>(INITIAL_SERVICE_STATES);
  const meRequestId = useRef(0);

  const loadMe = useCallback(async () => {
    const requestId = ++meRequestId.current;
    setMeState({ status: 'loading' });
    try {
      const me: MeResponse = await fetchMe(accessToken, config);
      if (meRequestId.current === requestId) {
        setMeState({ status: 'success', me });
      }
    } catch (error) {
      if (meRequestId.current === requestId) {
        setMeState({ status: 'error', error: toApiError(error) });
      }
    }
  }, [accessToken, config]);

  useEffect(() => {
    void loadMe();
    return () => {
      // Invalidate any in-flight /api/me response when the token changes or we unmount.
      meRequestId.current += 1;
    };
  }, [loadMe]);

  const loadService = useCallback(
    async (key: ServiceKey) => {
      setServices((previous) => ({ ...previous, [key]: { status: 'loading' } }));
      try {
        const payload = await fetchService(accessToken, key, config);
        setServices((previous) => ({ ...previous, [key]: { status: 'success', payload } }));
      } catch (error) {
        setServices((previous) => ({
          ...previous,
          [key]: { status: 'error', error: toApiError(error) },
        }));
      }
    },
    [accessToken, config],
  );

  const me = meState.status === 'success' ? meState.me : null;
  const roleGranted = (role: string): boolean | null =>
    me === null ? null : me.roles.includes(role);
  const initial = displayName.trim().charAt(0).toUpperCase() || '?';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar__inner">
          <a className="brand" href="/" aria-label="Keycloak Playground home">
            <BrandMark />
            <span>Keycloak Playground</span>
          </a>
          <div className="topbar__actions">
            <div className="user-chip" title={displayName}>
              <span className="avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="user-chip__name">{displayName}</span>
            </div>
            <button type="button" className="button button--secondary button--small" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="page">
        <section className="intro">
          <div>
            <p className="eyebrow">Dashboard</p>
            <h1>Welcome, {displayName}</h1>
            <p className="muted intro__copy">
              Your browser holds a Keycloak access token. The central API validates it, then
              forwards it to each microservice, which enforces its own role.
            </p>
          </div>
          <a
            className="protected-callout"
            href={config.protectedUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="protected-callout__badge">SSO demo</span>
            <strong>protected.localhost ↗</strong>
            <span>Protected by oauth2-proxy, reusing this Keycloak session.</span>
          </a>
        </section>

        <section aria-labelledby="profile-heading">
          <h2 id="profile-heading" className="section-title">
            Identity
          </h2>
          <ProfileCard
            state={meState}
            onRetry={() => {
              void loadMe();
            }}
            onSignInAgain={onSignInAgain}
          />
        </section>

        <section aria-labelledby="services-heading">
          <div className="section-heading">
            <h2 id="services-heading" className="section-title">
              Microservices
            </h2>
            <p className="muted">
              Each request travels browser → central API → microservice with your bearer token
              attached.
            </p>
          </div>
          <div className="services-grid">
            {SERVICES.map((service) => (
              <ServiceCard
                key={service.key}
                service={service}
                state={services[service.key]}
                roleGranted={roleGranted(service.role)}
                onLoad={() => {
                  void loadService(service.key);
                }}
                onSignInAgain={onSignInAgain}
              />
            ))}
          </div>
        </section>
      </main>

      <footer className="page-footer">
        Keycloak Playground · React SPA · FastAPI · Keycloak 26 · Kubernetes
      </footer>
    </div>
  );
}
