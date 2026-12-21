import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Runtime configuration comes from /config.json so one image works in every
// environment. For `npm run dev`, forward /api to a local central API process:
//   kubectl -n keycloak-playground port-forward svc/central-api 8000:80
//   kubectl -n keycloak-playground port-forward svc/keycloak 8080:80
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
