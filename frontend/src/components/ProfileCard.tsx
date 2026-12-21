import type { ApiError, MeResponse } from '../api';
import { SERVICES } from '../services';
import { Spinner } from './Spinner';

export type MeState =
  | { readonly status: 'loading' }
  | { readonly status: 'success'; readonly me: MeResponse }
  | { readonly status: 'error'; readonly error: ApiError };

interface ProfileCardProps {
  state: MeState;
  onRetry: () => void;
  onSignInAgain: () => void;
}

export function ProfileCard({ state, onRetry, onSignInAgain }: ProfileCardProps) {
  return (
    <article className="profile-card" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' && (
        <p className="inline-status" role="status">
          <Spinner /> Verifying your access token with the central API…
        </p>
      )}
      {state.status === 'error' && (
        <div className="inline-error" role="alert">
          <div>
            <p className="inline-error__title">
              {state.error.status === 401 ? 'Session expired' : 'Could not load your profile'}
            </p>
            <p className="inline-error__message">{state.error.message}</p>
          </div>
          {state.error.status === 401 ? (
            <button
              type="button"
              className="button button--secondary button--small"
              onClick={onSignInAgain}
            >
              Sign in again
            </button>
          ) : (
            <button
              type="button"
              className="button button--secondary button--small"
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {state.status === 'success' && <ProfileDetails me={state.me} />}
    </article>
  );
}

function ProfileDetails({ me }: { me: MeResponse }) {
  const fullName = me.name ?? me.username;
  const initial = fullName.trim().charAt(0).toUpperCase() || '?';
  return (
    <>
      <div className="profile-card__identity">
        <span className="avatar avatar--large" aria-hidden="true">
          {initial}
        </span>
        <div>
          <h3 className="profile-card__name">{fullName}</h3>
          <p className="profile-card__meta">
            <span>@{me.username}</span>
            {me.email !== null && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{me.email}</span>
              </>
            )}
          </p>
        </div>
        <span className="verified-badge" title="Identity validated by the central API">
          Verified
        </span>
      </div>
      <div className="profile-card__roles">
        <p className="profile-card__label">Realm roles checked by the microservices</p>
        <ul className="role-list">
          {SERVICES.map((service) => {
            const granted = me.roles.includes(service.role);
            return (
              <li key={service.role}>
                <span
                  className={`role-chip ${granted ? 'role-chip--granted' : 'role-chip--missing'}`}
                  data-testid={`profile-role-${service.key}`}
                >
                  <span aria-hidden="true">{granted ? '✓' : '✕'}</span>
                  <span className="mono">{service.role}</span>
                  <span className="visually-hidden">{granted ? ' granted' : ' not granted'}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <details className="token-details">
        <summary>Token and session details</summary>
        <dl className="detail-grid">
          <div>
            <dt>Subject</dt>
            <dd className="mono">{me.subject}</dd>
          </div>
          <div>
            <dt>Issuer</dt>
            <dd className="mono">{me.issuer}</dd>
          </div>
          <div>
            <dt>Authorized party</dt>
            <dd className="mono">{me.authorized_party}</dd>
          </div>
          <div>
            <dt>Audience</dt>
            <dd className="mono">{me.audience.join(', ')}</dd>
          </div>
          <div>
            <dt>Scopes</dt>
            <dd className="mono">{me.scopes.join(' ') || '—'}</dd>
          </div>
          <div>
            <dt>All realm roles</dt>
            <dd className="mono">{me.roles.join(', ') || '—'}</dd>
          </div>
        </dl>
      </details>
    </>
  );
}
