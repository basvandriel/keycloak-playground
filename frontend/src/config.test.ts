import { describe, expect, it, vi } from 'vitest';
import { ConfigError, loadConfig, parseConfig } from './config';

const VALID = {
  authority: 'http://keycloak.localhost/realms/playground/',
  clientId: 'frontend',
  apiBaseUrl: '/api/',
  protectedUrl: 'http://protected.localhost/',
  scope: 'openid  profile email',
};

describe('parseConfig', () => {
  it('normalizes a valid runtime config', () => {
    expect(parseConfig(VALID)).toEqual({
      authority: 'http://keycloak.localhost/realms/playground',
      clientId: 'frontend',
      apiBaseUrl: '/api',
      protectedUrl: 'http://protected.localhost/',
      scope: 'openid profile email',
    });
  });

  it('accepts an absolute apiBaseUrl', () => {
    const config = parseConfig({ ...VALID, apiBaseUrl: 'http://localhost:8000/' });
    expect(config.apiBaseUrl).toBe('http://localhost:8000');
  });

  it.each([
    ['a non-object payload', null, /JSON object/],
    ['an array payload', [], /JSON object/],
    ['a missing authority', { ...VALID, authority: '' }, /authority/],
    ['a non-http authority', { ...VALID, authority: 'ftp://keycloak.localhost' }, /http/],
    ['a relative authority', { ...VALID, authority: '/realms/playground' }, /absolute URL/],
    ['an authority with a query', { ...VALID, authority: 'http://x.test/realms?a=1' }, /query/],
    ['a protocol-relative apiBaseUrl', { ...VALID, apiBaseUrl: '//api.test' }, /absolute URL/],
    ['a scope without openid', { ...VALID, scope: 'profile email' }, /openid/],
    ['a relative protectedUrl', { ...VALID, protectedUrl: '/protected' }, /absolute URL/],
  ])('rejects %s', (_label, raw, message) => {
    expect(() => parseConfig(raw)).toThrow(ConfigError);
    expect(() => parseConfig(raw)).toThrow(message);
  });
});

describe('loadConfig', () => {
  it('fetches /config.json without caching', async () => {
    const fetchMock = vi.fn(
      async () => ({ ok: true, status: 200, json: async () => VALID }) as Response,
    );
    const config = await loadConfig(fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledWith('/config.json', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    expect(config.clientId).toBe('frontend');
  });

  it('reports HTTP errors', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404 }) as Response);
    await expect(loadConfig(fetchMock as unknown as typeof fetch)).rejects.toThrow(
      /Could not load \/config\.json \(HTTP 404\)/,
    );
  });

  it('reports network errors', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('offline');
    });
    await expect(loadConfig(fetchMock as unknown as typeof fetch)).rejects.toThrow(
      /Could not load \/config\.json: offline/,
    );
  });

  it('reports invalid JSON', async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('unexpected token');
          },
        }) as unknown as Response,
    );
    await expect(loadConfig(fetchMock as unknown as typeof fetch)).rejects.toThrow(
      /not valid JSON/,
    );
  });
});
