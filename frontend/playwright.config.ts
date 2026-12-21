import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the deployed Kubernetes cluster via ingress:
//   http://app.localhost        React SPA
//   http://keycloak.localhost   Keycloak
//   http://protected.localhost  oauth2-proxy + whoami
// Set PLAYWRIGHT_CHANNEL=chromium to use Playwright's bundled browser instead
// of an installed Google Chrome.
const baseURL = process.env.E2E_BASE_URL ?? 'http://app.localhost';
const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL,
    channel,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
