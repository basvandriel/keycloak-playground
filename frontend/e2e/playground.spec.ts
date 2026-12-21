import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page, type Response } from '@playwright/test';

type ServiceKey = 'a' | 'b' | 'c';

function readDemoPassword(): string {
  const envFile =
    process.env.PLAYGROUND_SECRETS_FILE ??
    resolve(process.cwd(), '..', 'k8s', 'secrets', 'playground.env');
  let contents: string;
  try {
    contents = readFileSync(envFile, 'utf8');
  } catch {
    throw new Error(
      `Cannot read ${envFile}. Run 'make up' (or 'make secrets') first so the demo users exist.`,
    );
  }
  const match = /^DEMO_USER_PASSWORD=(.+)$/m.exec(contents);
  const password = match?.[1]?.trim();
  if (!password) {
    throw new Error(`DEMO_USER_PASSWORD is missing from ${envFile}`);
  }
  return password;
}

const DEMO_PASSWORD = readDemoPassword();
const KEYCLOAK_AUTH_PREFIX =
  'http://keycloak.localhost/realms/playground/protocol/openid-connect/auth';

async function submitKeycloakLogin(page: Page, username: string): Promise<void> {
  await expect(page.locator('#username')).toBeVisible();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(DEMO_PASSWORD);
  await page.locator('#kc-login').click();
}

async function signInToApp(page: Page, username: string, displayName: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with Keycloak' }).click();
  await expect(page).toHaveURL(/^http:\/\/keycloak\.localhost\/realms\/playground\/protocol\/openid-connect\/auth\?/);
  await submitKeycloakLogin(page, username);
  await expect(page).toHaveURL('http://app.localhost/');
  await expect(page.getByRole('heading', { level: 1, name: `Welcome, ${displayName}` })).toBeVisible();
  // The profile card is rendered from GET /api/me once the central API has
  // validated the access token.
  await expect(page.getByRole('heading', { level: 3, name: displayName })).toBeVisible();
}

async function expectRoleChips(
  page: Page,
  granted: readonly ServiceKey[],
  missing: readonly ServiceKey[],
): Promise<void> {
  for (const key of granted) {
    await expect(page.getByTestId(`profile-role-${key}`)).toHaveClass(/role-chip--granted/);
    await expect(page.getByTestId(`service-role-${key}`)).toHaveClass(/role-chip--granted/);
  }
  for (const key of missing) {
    await expect(page.getByTestId(`profile-role-${key}`)).toHaveClass(/role-chip--missing/);
    await expect(page.getByTestId(`service-role-${key}`)).toHaveClass(/role-chip--missing/);
  }
}

async function loadService(page: Page, key: ServiceKey, actionLabel: string): Promise<void> {
  const card = page.getByTestId(`service-card-${key}`);
  await card.getByRole('button', { name: actionLabel }).click();
}

async function expectServiceSuccess(
  page: Page,
  key: ServiceKey,
  expectedText: readonly string[],
): Promise<void> {
  const result = page.getByTestId(`service-result-${key}`);
  await expect(result).toBeVisible();
  await expect(result).toContainText('HTTP 200');
  await expect(result).toContainText('requested by alice');
  for (const text of expectedText) {
    await expect(result).toContainText(text);
  }
}

async function expectServiceDenied(
  page: Page,
  key: ServiceKey,
  service: string,
  role: string,
): Promise<void> {
  const alert = page.getByTestId(`service-card-${key}`).getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Access denied');
  await expect(alert).toContainText(`${service}: Missing required role(s): ${role}`);
  await expect(page.getByTestId(`service-result-${key}`)).toHaveCount(0);
}

test.describe('Keycloak Playground', () => {
  test('gateway rejects API calls without a bearer token', async ({ request }) => {
    const meResponse = await request.get('/api/me');
    expect(meResponse.status()).toBe(401);
    expect(meResponse.headers()['www-authenticate']).toBe('Bearer realm="keycloak-playground"');
    expect(await meResponse.json()).toEqual({ detail: 'Not authenticated' });

    const serviceResponse = await request.get('/api/services/a');
    expect(serviceResponse.status()).toBe(401);
  });

  test('alice sees A + B, gets orders and inventory, is denied invoices, and can sign out', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });
    page.on('pageerror', (error) => {
      consoleErrors.push(error.message);
    });

    // Record Authorization headers sent by the SPA to the central API.
    const apiAuthorizations: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) {
        apiAuthorizations.push(request.headers()['authorization'] ?? '');
      }
    });

    await signInToApp(page, 'alice', 'Alice Anderson');
    await expectRoleChips(page, ['a', 'b'], ['c']);

    await loadService(page, 'a', 'Load orders');
    await expectServiceSuccess(page, 'a', ['ORD-1001', 'Mechanical keyboard']);
    // The test helper hard-codes "alice" in one message; keep the success
    // assertion explicit here.
    await expect(page.getByTestId('service-result-a')).toContainText('requested by alice');

    await loadService(page, 'b', 'Load inventory');
    await expectServiceSuccess(page, 'b', ['KB-001', 'Mechanical keyboard']);

    await loadService(page, 'c', 'Load invoices');
    await expectServiceDenied(page, 'c', 'service-c', 'service-c-access');

    // Every browser -> central API request carried the Keycloak access token.
    expect(apiAuthorizations.length).toBeGreaterThanOrEqual(4);
    for (const header of apiAuthorizations) {
      expect(header).toMatch(/^Bearer eyJ/);
    }

    // Only the expected 403 from service-c may appear as a console error; CSP
    // violations or uncaught exceptions are real failures.
    const unexpectedErrors = consoleErrors.filter(
      (text) => !text.includes('Failed to load resource') && !text.includes('status of 403'),
    );
    expect(unexpectedErrors).toEqual([]);

    // Signing out ends the Keycloak SSO session, so signing in again asks for
    // credentials instead of silently reusing the old session.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in with Keycloak' })).toBeVisible();
    await expect(page).toHaveURL('http://app.localhost/');
    await page.getByRole('button', { name: 'Sign in with Keycloak' }).click();
    await expect(page.locator('#username')).toBeVisible();
    await expect(page).toHaveURL(/^http:\/\/keycloak\.localhost\/realms\/playground\/protocol\/openid-connect\/auth\?/);
  });

  test('bob sees B + C, gets inventory and invoices, is denied orders', async ({ page }) => {
    await signInToApp(page, 'bob', 'Bob Baker');
    await expectRoleChips(page, ['b', 'c'], ['a']);

    await loadService(page, 'b', 'Load inventory');
    const inventory = page.getByTestId('service-result-b');
    await expect(inventory).toBeVisible();
    await expect(inventory).toContainText('HTTP 200');
    await expect(inventory).toContainText('requested by bob');
    await expect(inventory).toContainText('KB-001');

    await loadService(page, 'c', 'Load invoices');
    const invoices = page.getByTestId('service-result-c');
    await expect(invoices).toBeVisible();
    await expect(invoices).toContainText('HTTP 200');
    await expect(invoices).toContainText('INV-2026-001');
    await expect(invoices).toContainText('paid');
    await expect(invoices).toContainText('€1,043.50');

    await loadService(page, 'a', 'Load orders');
    await expectServiceDenied(page, 'a', 'service-a', 'service-a-access');
  });

  test('carol sees only A and is denied B', async ({ page }) => {
    await signInToApp(page, 'carol', 'Carol Clark');
    await expectRoleChips(page, ['a'], ['b', 'c']);

    await loadService(page, 'a', 'Load orders');
    const orders = page.getByTestId('service-result-a');
    await expect(orders).toBeVisible();
    await expect(orders).toContainText('HTTP 200');
    await expect(orders).toContainText('requested by carol');
    await expect(orders).toContainText('ORD-1001');

    await loadService(page, 'b', 'Load inventory');
    await expectServiceDenied(page, 'b', 'service-b', 'service-b-access');
  });

  test('dave has no roles and every microservice returns 403', async ({ page }) => {
    await signInToApp(page, 'dave', 'Dave Davis');
    await expectRoleChips(page, [], ['a', 'b', 'c']);

    await loadService(page, 'a', 'Load orders');
    await expectServiceDenied(page, 'a', 'service-a', 'service-a-access');

    await loadService(page, 'b', 'Load inventory');
    await expectServiceDenied(page, 'b', 'service-b', 'service-b-access');

    await loadService(page, 'c', 'Load invoices');
    await expectServiceDenied(page, 'c', 'service-c', 'service-c-access');
  });

  test('protected.localhost reuses the SPA Keycloak session (SSO, no second login)', async ({
    context,
    page,
  }) => {
    await signInToApp(page, 'alice', 'Alice Anderson');

    const authorizationResponses: Response[] = [];
    context.on('response', (response) => {
      if (response.url().startsWith(KEYCLOAK_AUTH_PREFIX)) {
        authorizationResponses.push(response);
      }
    });

    const popupPromise = context.waitForEvent('page');
    await page.getByRole('link', { name: /protected\.localhost/ }).click();
    const popup = await popupPromise;

    // whoami prints the headers injected by ingress-nginx after oauth2-proxy
    // approved the request using the existing Keycloak SSO session.
    await expect(popup.locator('body')).toContainText(/X-Auth-Request-User: [0-9a-f-]{36}/);
    await expect(popup.locator('body')).toContainText('X-Auth-Request-Email: alice@example.test');
    await expect(popup.locator('body')).toContainText('X-Auth-Request-Preferred-Username: alice');
    await expect(popup.locator('body')).toContainText(/X-Auth-Request-Access-Token: eyJ/);
    expect(popup.url()).toBe('http://protected.localhost/');

    // Keycloak answered the oauth2-proxy authorization request straight away
    // with a redirect back to /oauth2/callback: no login form was rendered.
    expect(authorizationResponses.length).toBeGreaterThanOrEqual(1);
    for (const response of authorizationResponses) {
      expect([302, 303]).toContain(response.status());
    }
  });

  test('protected.localhost sends a signed-out visitor through oauth2-proxy and Keycloak', async ({
    page,
  }) => {
    await page.goto('http://protected.localhost/');

    // ingress-nginx -> oauth2-proxy /oauth2/start -> Keycloak (PKCE S256).
    await expect(page.locator('#username')).toBeVisible();
    const authUrl = new URL(page.url());
    expect(`${authUrl.origin}${authUrl.pathname}`).toBe(KEYCLOAK_AUTH_PREFIX);
    expect(authUrl.searchParams.get('client_id')).toBe('oauth2-proxy');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(
      'http://protected.localhost/oauth2/callback',
    );
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('code_challenge')).toBeTruthy();

    await page.locator('#username').fill('bob');
    await page.locator('#password').fill(DEMO_PASSWORD);
    await page.locator('#kc-login').click();

    await expect(page.locator('body')).toContainText(/X-Auth-Request-User: [0-9a-f-]{36}/);
    await expect(page.locator('body')).toContainText('X-Auth-Request-Email: bob@example.test');
    await expect(page.locator('body')).toContainText('X-Auth-Request-Preferred-Username: bob');
    await expect(page.locator('body')).toContainText(/X-Auth-Request-Access-Token: eyJ/);
    expect(page.url()).toBe('http://protected.localhost/');
  });
});
