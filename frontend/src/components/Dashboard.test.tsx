import { render } from '@testing-library/react';
import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse, ServicePayload } from '../api';
import { parseConfig } from '../config';
import { Dashboard } from './Dashboard';

const CONFIG = parseConfig({
  authority: 'http://keycloak.localhost/realms/playground',
  clientId: 'frontend',
  apiBaseUrl: '/api',
  protectedUrl: 'http://protected.localhost/',
  scope: 'openid profile email',
});

const ALICE: MeResponse = {
  subject: '8f1c2d3e-user-id',
  username: 'alice',
  name: 'Alice Anderson',
  email: 'alice@example.test',
  roles: ['service-a-access', 'service-b-access', 'default-roles-playground'],
  scopes: ['openid', 'profile', 'email'],
  audience: ['central-api', 'service-a', 'service-b', 'service-c'],
  authorized_party: 'frontend',
  issuer: 'http://keycloak.localhost/realms/playground',
  expires_at: '2026-12-21T10:00:00Z',
};

const ORDERS: ServicePayload = {
  service: 'service-a',
  title: 'Orders',
  status: 200,
  data: {
    service: 'service-a',
    resource: 'orders',
    required_role: 'service-a-access',
    requested_by: 'alice',
    items: [{ id: 'ORD-1001', description: 'Mechanical keyboard', amount_eur: 129 }],
  },
};

function jsonResponse(status: number, body: unknown): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Dashboard', () => {
  it('loads the profile, calls services with the token, and reports role failures', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string, _init?: RequestInit) => {
      if (input === '/api/me') {
        return jsonResponse(200, ALICE);
      }
      if (input === '/api/services/a') {
        return jsonResponse(200, ORDERS);
      }
      if (input === '/api/services/c') {
        return jsonResponse(403, {
          detail: {
            service: 'service-c',
            message: 'Missing required role(s): service-c-access',
          },
        });
      }
      return jsonResponse(404, { detail: 'Not Found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onSignOut = vi.fn();
    const onSignInAgain = vi.fn();

    render(
      <Dashboard
        config={CONFIG}
        accessToken="token-123"
        displayName="Alice Anderson"
        onSignOut={onSignOut}
        onSignInAgain={onSignInAgain}
      />,
    );

    // The profile arrives from /api/me and drives the role chips.
    expect(
      await screen.findByRole('heading', { level: 3, name: 'Alice Anderson' }),
    ).toBeTruthy();
    expect(screen.getByTestId('profile-role-a').className).toContain('role-chip--granted');
    expect(screen.getByTestId('profile-role-b').className).toContain('role-chip--granted');
    expect(screen.getByTestId('profile-role-c').className).toContain('role-chip--missing');

    const meCall = fetchMock.mock.calls.find(([url]) => url === '/api/me');
    expect(meCall?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token-123' });

    const protectedLink = screen.getByRole('link', { name: /protected\.localhost/ });
    expect(protectedLink.getAttribute('href')).toBe('http://protected.localhost/');

    // Authorized service call renders the returned rows.
    const ordersCard = screen.getByTestId('service-card-a');
    await user.click(within(ordersCard).getByRole('button', { name: 'Load orders' }));
    const result = await within(ordersCard).findByTestId('service-result-a');
    expect(within(result).getByText('ORD-1001')).toBeTruthy();
    expect(within(result).getByText(/HTTP 200/)).toBeTruthy();

    // Forbidden service call shows the downstream role error.
    const invoicesCard = screen.getByTestId('service-card-c');
    await user.click(within(invoicesCard).getByRole('button', { name: 'Load invoices' }));
    const alert = await within(invoicesCard).findByRole('alert');
    expect(within(alert).getByText('Access denied')).toBeTruthy();
    expect(within(alert).getByText(/service-c-access/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onSignInAgain).not.toHaveBeenCalled();
  });

  it('retries loading the profile after a failure', async () => {
    const user = userEvent.setup();
    let meCalls = 0;
    const fetchMock = vi.fn(async (input: string) => {
      if (input === '/api/me') {
        meCalls += 1;
        return meCalls === 1
          ? jsonResponse(502, { detail: 'central-api is unreachable' })
          : jsonResponse(200, ALICE);
      }
      return jsonResponse(404, { detail: 'Not Found' });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <Dashboard
        config={CONFIG}
        accessToken="token-123"
        displayName="Alice Anderson"
        onSignOut={vi.fn()}
        onSignInAgain={vi.fn()}
      />,
    );

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('central-api is unreachable')).toBeTruthy();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('heading', { level: 3, name: 'Alice Anderson' }),
    ).toBeTruthy();
    expect(meCalls).toBe(2);
  });
});
