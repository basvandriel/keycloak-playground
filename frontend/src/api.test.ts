import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  buildApiUrl,
  fetchMe,
  fetchService,
  toApiError,
  type MeResponse,
  type ServicePayload,
} from './api';
import { parseConfig } from './config';

const CONFIG = parseConfig({
  authority: 'http://keycloak.localhost/realms/playground',
  clientId: 'frontend',
  apiBaseUrl: '/api',
  protectedUrl: 'http://protected.localhost/',
  scope: 'openid profile email',
});

function fakeResponse(status: number, body: unknown): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildApiUrl', () => {
  it('joins path prefixes without double slashes', () => {
    expect(buildApiUrl('/api/', '/me')).toBe('/api/me');
    expect(buildApiUrl('http://localhost:8000', '/services/a')).toBe(
      'http://localhost:8000/services/a',
    );
    expect(buildApiUrl('', '/me')).toBe('/me');
  });
});

describe('fetchMe', () => {
  it('sends the bearer token and returns the validated profile', async () => {
    const me: MeResponse = {
      subject: 'sub-1',
      username: 'alice',
      name: 'Alice Anderson',
      email: 'alice@example.test',
      roles: ['service-a-access'],
      scopes: ['openid', 'profile'],
      audience: ['central-api'],
      authorized_party: 'frontend',
      issuer: 'http://keycloak.localhost/realms/playground',
      expires_at: '2026-12-21T10:00:00Z',
    };
    const fetchMock = vi.fn(async () => fakeResponse(200, me));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMe('token-123', CONFIG);

    expect(result).toEqual(me);
    expect(fetchMock).toHaveBeenCalledWith('/api/me', {
      method: 'GET',
      headers: { Authorization: 'Bearer token-123', Accept: 'application/json' },
      cache: 'no-store',
    });
  });
});

describe('fetchService', () => {
  it('calls the central API path for the requested service', async () => {
    const payload: ServicePayload = {
      service: 'service-b',
      title: 'Inventory',
      status: 200,
      data: {
        service: 'service-b',
        resource: 'inventory',
        required_role: 'service-b-access',
        requested_by: 'alice',
        items: [],
      },
    };
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) =>
      fakeResponse(200, payload),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchService('token-123', 'b', CONFIG);

    expect(result).toEqual(payload);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/services/b');
  });

  it('surfaces downstream role failures with their service name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        fakeResponse(403, {
          detail: {
            service: 'service-a',
            message: 'Missing required role(s): service-a-access',
          },
        }),
      ),
    );

    const error = await fetchService('token-123', 'a', CONFIG).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(403);
    expect((error as ApiError).service).toBe('service-a');
    expect((error as ApiError).message).toBe(
      'service-a: Missing required role(s): service-a-access',
    );
  });

  it('maps 401 to a session-expired error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fakeResponse(401, { detail: 'Invalid or expired access token' })),
    );
    await expect(fetchService('expired', 'a', CONFIG)).rejects.toMatchObject({
      status: 401,
      message: 'Your session has expired. Please sign in again.',
    });
  });

  it('extracts string and validation details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fakeResponse(502, { detail: 'service-a is unreachable' })),
    );
    await expect(fetchService('tok', 'a', CONFIG)).rejects.toMatchObject({
      status: 502,
      message: 'service-a is unreachable',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        fakeResponse(422, { detail: [{ loc: ['path', 'service_key'], msg: 'Input should be a/b/c' }] }),
      ),
    );
    await expect(fetchService('tok', 'a', CONFIG)).rejects.toMatchObject({
      status: 422,
      message: 'Input should be a/b/c',
    });
  });

  it('falls back to a generic message for unknown error shapes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fakeResponse(500, '<html>boom</html>')),
    );
    await expect(fetchService('tok', 'a', CONFIG)).rejects.toMatchObject({
      status: 500,
      message: 'Request failed with HTTP 500.',
    });
  });

  it('maps network failures to status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(fetchService('tok', 'a', CONFIG)).rejects.toMatchObject({
      status: 0,
      message: 'Cannot reach the API. Is the cluster running?',
    });
  });

  it('rejects invalid JSON on successful responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => fakeResponse(200, '<html>not json</html>')),
    );
    await expect(fetchService('tok', 'a', CONFIG)).rejects.toMatchObject({
      status: 502,
      message: 'The API returned an unexpected response.',
    });
  });
});

describe('toApiError', () => {
  it('passes ApiError through and wraps plain errors', () => {
    const apiError = new ApiError(403, 'denied');
    expect(toApiError(apiError)).toBe(apiError);
    expect(toApiError(new Error('boom'))).toMatchObject({ status: 0, message: 'boom' });
    expect(toApiError('nope')).toMatchObject({ status: 0, message: 'Unexpected error.' });
  });
});
