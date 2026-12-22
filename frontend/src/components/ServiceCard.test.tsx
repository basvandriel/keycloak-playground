import { render } from '@testing-library/react';
import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ServicePayload } from '../api';
import { SERVICES, type ServiceDefinition } from '../services';
import { ServiceCard, type ServiceCardState } from './ServiceCard';

function requireService(index: number): ServiceDefinition {
  const service = SERVICES[index];
  if (service === undefined) {
    throw new Error('Service definition missing');
  }
  return service;
}

const orders = requireService(0);

const ORDERS_PAYLOAD: ServicePayload = {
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

function renderCard(
  options: {
    state?: ServiceCardState;
    roleGranted?: boolean | null;
  } = {},
) {
  const onLoad = vi.fn();
  const onSignInAgain = vi.fn();
  render(
    <ServiceCard
      service={orders}
      state={options.state ?? { status: 'idle' }}
      roleGranted={options.roleGranted === undefined ? true : options.roleGranted}
      onLoad={onLoad}
      onSignInAgain={onSignInAgain}
    />,
  );
  return { onLoad, onSignInAgain };
}

describe('ServiceCard', () => {
  it('renders service metadata and triggers a load', async () => {
    const user = userEvent.setup();
    const { onLoad } = renderCard();

    expect(screen.getByRole('heading', { name: 'Orders' })).toBeTruthy();
    expect(screen.getByText('service-a')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Load orders' });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    await user.click(button);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });

  it('reflects granted, missing, and unknown roles', () => {
    renderCard({ roleGranted: true });
    expect(screen.getByTestId('service-role-a').className).toContain('role-chip--granted');
    expect(screen.getByTestId('service-role-a').textContent).toContain('service-a-access');
  });

  it('shows a neutral chip when the role is missing', () => {
    renderCard({ roleGranted: false });
    expect(screen.getByTestId('service-role-a').className).toContain('role-chip--missing');
  });

  it('shows a checking state while the profile is loading', () => {
    renderCard({ roleGranted: null });
    const chip = screen.getByTestId('service-role-a');
    expect(chip.className).toContain('role-chip--unknown');
    expect(chip.textContent).toContain('Checking role');
  });

  it('disables the action while loading', () => {
    renderCard({ state: { status: 'loading' } });
    const button = screen.getByRole('button', { name: /Loading/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('renders a result table after a successful load', () => {
    renderCard({ state: { status: 'success', payload: ORDERS_PAYLOAD } });

    const result = screen.getByTestId('service-result-a');
    expect(within(result).getByText(/HTTP 200/)).toBeTruthy();
    expect(within(result).getByText('alice')).toBeTruthy();
    const table = within(result).getByRole('table');
    for (const heading of ['Order', 'Item', 'Amount']) {
      expect(within(table).getByRole('columnheader', { name: heading })).toBeTruthy();
    }
    expect(within(table).getByText('ORD-1001')).toBeTruthy();
    expect(within(table).getByText('Mechanical keyboard')).toBeTruthy();
    expect(within(table).getByText(/€129\.00/)).toBeTruthy();
  });

  it('shows a 403 error without a sign-in-again button', () => {
    renderCard({
      state: {
        status: 'error',
        error: new ApiError(403, 'service-a: Missing required role(s): service-a-access', {
          service: 'service-a',
        }),
      },
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Access denied')).toBeTruthy();
    expect(
      within(alert).getByText('service-a: Missing required role(s): service-a-access'),
    ).toBeTruthy();
    expect(within(alert).queryByRole('button', { name: 'Sign in again' })).toBeNull();
    expect(screen.queryByTestId('service-result-a')).toBeNull();
  });

  it('offers to sign in again after a 401', async () => {
    const user = userEvent.setup();
    const { onSignInAgain } = renderCard({
      state: { status: 'error', error: new ApiError(401, 'Your session has expired.') },
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Session expired')).toBeTruthy();
    await user.click(within(alert).getByRole('button', { name: 'Sign in again' }));
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });
});
