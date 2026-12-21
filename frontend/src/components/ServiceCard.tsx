import type { ApiError, ServicePayload } from '../api';
import { formatCell, type ServiceDefinition } from '../services';
import { ServiceIcon } from './icons';
import { Spinner } from './Spinner';

export type ServiceCardState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'success'; readonly payload: ServicePayload }
  | { readonly status: 'error'; readonly error: ApiError };

interface ServiceCardProps {
  service: ServiceDefinition;
  state: ServiceCardState;
  roleGranted: boolean | null;
  onLoad: () => void;
  onSignInAgain: () => void;
}

const STATUS_TONES: Record<string, string> = {
  paid: 'status-badge--paid',
  open: 'status-badge--open',
  overdue: 'status-badge--overdue',
};

export function ServiceCard({
  service,
  state,
  roleGranted,
  onLoad,
  onSignInAgain,
}: ServiceCardProps) {
  const roleClass =
    roleGranted === null
      ? 'role-chip--unknown'
      : roleGranted
        ? 'role-chip--granted'
        : 'role-chip--missing';
  const loading = state.status === 'loading';

  return (
    <article
      className="service-card"
      data-testid={`service-card-${service.key}`}
      aria-labelledby={`service-title-${service.key}`}
    >
      <header className="service-card__header">
        <span className="service-card__icon">
          <ServiceIcon name={service.icon} />
        </span>
        <div>
          <h3 id={`service-title-${service.key}`}>{service.title}</h3>
          <p className="service-card__microservice mono">{service.microservice}</p>
        </div>
      </header>
      <p className="service-card__description">{service.description}</p>
      <div className="service-card__meta">
        <span
          className={`role-chip ${roleClass}`}
          data-testid={`service-role-${service.key}`}
        >
          {roleGranted === null ? (
            <span>Checking role…</span>
          ) : (
            <>
              <span aria-hidden="true">{roleGranted ? '✓' : '✕'}</span>
              <span className="mono">{service.role}</span>
              <span className="visually-hidden">{roleGranted ? ' granted' : ' not granted'}</span>
            </>
          )}
        </span>
      </div>
      <button
        type="button"
        className="button button--primary service-card__button"
        onClick={onLoad}
        disabled={loading}
        aria-busy={loading}
      >
        {loading ? (
          <>
            <Spinner /> Loading…
          </>
        ) : (
          service.actionLabel
        )}
      </button>
      {state.status === 'success' && <ServiceResult service={service} payload={state.payload} />}
      {state.status === 'error' && (
        <ServiceError error={state.error} onSignInAgain={onSignInAgain} />
      )}
    </article>
  );
}

function ServiceResult({
  service,
  payload,
}: {
  service: ServiceDefinition;
  payload: ServicePayload;
}) {
  const { data } = payload;
  const firstColumnKey = service.columns[0]?.key;
  return (
    <div className="service-result" data-testid={`service-result-${service.key}`}>
      <p className="service-result__meta">
        HTTP {payload.status} · requested by <strong>{data.requested_by}</strong>
      </p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              {service.columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, index) => {
              const rowKey =
                firstColumnKey === undefined ? String(index) : String(item[firstColumnKey] ?? index);
              return (
                <tr key={rowKey}>
                  {service.columns.map((column) => (
                    <td
                      key={column.key}
                      className={column.format === 'currency' ? 'numeric' : undefined}
                    >
                      {column.format === 'status' ? (
                        <StatusBadge value={String(item[column.key] ?? '')} />
                      ) : (
                        formatCell(item[column.key], column.format)
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatusBadge({ value }: { value: string }) {
  const tone = STATUS_TONES[value.toLowerCase()] ?? '';
  return <span className={`status-badge ${tone}`}>{value}</span>;
}

function ServiceError({ error, onSignInAgain }: { error: ApiError; onSignInAgain: () => void }) {
  const title =
    error.status === 403
      ? 'Access denied'
      : error.status === 401
        ? 'Session expired'
        : 'Request failed';
  return (
    <div className="service-error" role="alert">
      <p className="service-error__title">{title}</p>
      <p className="service-error__message">{error.message}</p>
      {error.status === 401 && (
        <button
          type="button"
          className="button button--secondary button--small"
          onClick={onSignInAgain}
        >
          Sign in again
        </button>
      )}
    </div>
  );
}
