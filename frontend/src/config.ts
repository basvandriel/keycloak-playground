export interface AppConfig {
  readonly authority: string;
  readonly clientId: string;
  readonly apiBaseUrl: string;
  readonly protectedUrl: string;
  readonly scope: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ConfigError('config.json must contain a JSON object');
  }
  return value as Record<string, unknown>;
}

function readString(source: Record<string, unknown>, field: string): string {
  const value = source[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`config.json: "${field}" must be a non-empty string`);
  }
  return value.trim();
}

function parseHttpUrl(value: string, field: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`config.json: "${field}" must be an absolute URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`config.json: "${field}" must use http or https`);
  }
  return url;
}

function normalizeApiBaseUrl(value: string): string {
  // Same-origin path prefixes such as "/api" are preferred; absolute URLs are
  // also accepted for local development against another host.
  if (value.startsWith('/') && !value.startsWith('//')) {
    return value.replace(/\/+$/, '');
  }
  const url = parseHttpUrl(value, 'apiBaseUrl');
  if (url.search !== '' || url.hash !== '') {
    throw new ConfigError('config.json: "apiBaseUrl" must not contain a query or fragment');
  }
  return url.toString().replace(/\/+$/, '');
}

export function parseConfig(raw: unknown): AppConfig {
  const source = asRecord(raw);

  const authority = parseHttpUrl(readString(source, 'authority'), 'authority');
  if (authority.search !== '' || authority.hash !== '') {
    throw new ConfigError('config.json: "authority" must not contain a query or fragment');
  }

  const scope = readString(source, 'scope').split(/\s+/).join(' ');
  if (!scope.split(' ').includes('openid')) {
    throw new ConfigError('config.json: "scope" must include "openid"');
  }

  return {
    authority: authority.toString().replace(/\/+$/, ''),
    clientId: readString(source, 'clientId'),
    apiBaseUrl: normalizeApiBaseUrl(readString(source, 'apiBaseUrl')),
    protectedUrl: parseHttpUrl(readString(source, 'protectedUrl'), 'protectedUrl').toString(),
    scope,
  };
}

export async function loadConfig(fetchImpl: typeof fetch = fetch): Promise<AppConfig> {
  let response: Response;
  try {
    response = await fetchImpl('/config.json', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'network error';
    throw new ConfigError(`Could not load /config.json: ${reason}`);
  }
  if (!response.ok) {
    throw new ConfigError(`Could not load /config.json (HTTP ${response.status})`);
  }
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new ConfigError('/config.json is not valid JSON');
  }
  return parseConfig(raw);
}
