import type { AppConfig } from './config';

export type ServiceKey = 'a' | 'b' | 'c';

export interface MeResponse {
  subject: string;
  username: string;
  name: string | null;
  email: string | null;
  roles: string[];
  scopes: string[];
  audience: string[];
  authorized_party: string;
  issuer: string;
  expires_at: string;
}

export interface ServiceData {
  service: string;
  resource: string;
  required_role: string;
  requested_by: string;
  items: Array<Record<string, unknown>>;
}

export interface ServicePayload {
  service: string;
  title: string;
  status: number;
  data: ServiceData;
}

interface ApiErrorOptions {
  readonly service?: string;
  readonly cause?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly service: string | undefined;

  constructor(status: number, message: string, options: ApiErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.status = status;
    this.service = options.service;
  }
}

export function buildApiUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

interface DetailResult {
  readonly message: string;
  readonly service: string | undefined;
}

function parseDetail(payload: unknown, status: number): DetailResult {
  if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === 'string' && detail.trim() !== '') {
      return { message: detail, service: undefined };
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first: unknown = detail[0];
      if (typeof first === 'object' && first !== null && 'msg' in first) {
        const msg = (first as { msg: unknown }).msg;
        if (typeof msg === 'string' && msg.trim() !== '') {
          return { message: msg, service: undefined };
        }
      }
    }
    if (typeof detail === 'object' && detail !== null) {
      const record = detail as Record<string, unknown>;
      if (typeof record.message === 'string' && record.message.trim() !== '') {
        const service = typeof record.service === 'string' ? record.service : undefined;
        return {
          message: service === undefined ? record.message : `${service}: ${record.message}`,
          service,
        };
      }
    }
  }
  if (status === 403) {
    return { message: 'Access denied.', service: undefined };
  }
  if (status === 404) {
    return { message: 'Not found.', service: undefined };
  }
  return { message: `Request failed with HTTP ${status}.`, service: undefined };
}

async function request<T>(url: string, token: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiError(0, 'Cannot reach the API. Is the cluster running?', { cause: error });
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text !== '') {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = undefined;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new ApiError(401, 'Your session has expired. Please sign in again.');
    }
    const { message, service } = parseDetail(payload, response.status);
    throw new ApiError(response.status, message, service === undefined ? {} : { service });
  }

  if (payload === undefined || payload === null || typeof payload !== 'object') {
    throw new ApiError(502, 'The API returned an unexpected response.');
  }
  return payload as T;
}

export function fetchMe(
  token: string,
  config: AppConfig,
  signal?: AbortSignal,
): Promise<MeResponse> {
  return request<MeResponse>(buildApiUrl(config.apiBaseUrl, '/me'), token, signal);
}

export function fetchService(
  token: string,
  key: ServiceKey,
  config: AppConfig,
  signal?: AbortSignal,
): Promise<ServicePayload> {
  return request<ServicePayload>(
    buildApiUrl(config.apiBaseUrl, `/services/${key}`),
    token,
    signal,
  );
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof Error) {
    return new ApiError(0, error.message, { cause: error });
  }
  return new ApiError(0, 'Unexpected error.');
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
