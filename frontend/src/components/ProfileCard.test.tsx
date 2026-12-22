import { render } from '@testing-library/react';
import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type MeResponse } from '../api';
import { ProfileCard, type MeState } from './ProfileCard';

const ME: MeResponse = {
  subject: '8f1c2d3e-user-id',
  username: 'alice',
  name: 'Alice Anderson',
  email: 'alice@example.test',
  roles: ['service-a-access', 'service-b-access', 'offline_access'],
  scopes: ['openid', 'profile', 'email'],
  audience: ['central-api', 'service-a', 'service-b', 'service-c'],
  authorized_party: 'frontend',
  issuer: 'http://keycloak.localhost/realms/playground',
  expires_at: '2026-12-21T10:00:00Z',
};

function renderProfile(state: MeState) {
  const onRetry = vi.fn();
  const onSignInAgain = vi.fn();
  render(<ProfileCard state={state} onRetry={onRetry} onSignInAgain={onSignInAgain} />);
  return { onRetry, onSignInAgain };
}

describe('ProfileCard', () => {
  it('shows a loading status while verifying the token', () => {
    renderProfile({ status: 'loading' });

    expect(screen.getByRole('status').textContent).toContain('Verifying your access token');
    expect(screen.getByRole('article').getAttribute('aria-busy')).toBe('true');
  });

  it('renders identity, granted roles, and token details', () => {
    renderProfile({ status: 'success', me: ME });

    expect(screen.getByRole('heading', { name: 'Alice Anderson' })).toBeTruthy();
    expect(screen.getByText(/@alice/)).toBeTruthy();
    expect(screen.getByText(/alice@example\.test/)).toBeTruthy();
    expect(screen.getByTestId('profile-role-a').className).toContain('role-chip--granted');
    expect(screen.getByTestId('profile-role-b').className).toContain('role-chip--granted');
    expect(screen.getByTestId('profile-role-c').className).toContain('role-chip--missing');
    expect(screen.getByText('Token and session details')).toBeTruthy();
  });

  it('offers a retry for non-authentication errors', async () => {
    const user = userEvent.setup();
    const { onRetry, onSignInAgain } = renderProfile({
      status: 'error',
      error: new ApiError(502, 'central-api is unreachable'),
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Could not load your profile')).toBeTruthy();
    expect(within(alert).getByText('central-api is unreachable')).toBeTruthy();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onSignInAgain).not.toHaveBeenCalled();
  });

  it('offers to sign in again after a 401', async () => {
    const user = userEvent.setup();
    const { onRetry, onSignInAgain } = renderProfile({
      status: 'error',
      error: new ApiError(401, 'Your session has expired. Please sign in again.'),
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Session expired')).toBeTruthy();
    await user.click(within(alert).getByRole('button', { name: 'Sign in again' }));
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
