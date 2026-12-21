import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Runtime configuration comes from /config.json so one image works in every
// environment. For `npm run dev`, forward only the central API locally (Keycloak
// is reached through the ingress at http://keycloak.localhost):
//   kubectl -n keycloak-playground port-forward svc/central-api 8000:8000
// and then open http://localhost:5173/ (public/config.json points at the public
// Keycloak issuer and the Vite dev server proxies /api to localhost:8000).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
