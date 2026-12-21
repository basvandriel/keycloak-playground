import '@fontsource-variable/inter';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from 'react-oidc-context';
import { App } from './App';
import { buildOidcConfig } from './auth';
import { StartupError } from './components/StartupError';
import { loadConfig, type AppConfig } from './config';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('The #root element is missing from index.html');
}
const root = createRoot(container);

function renderConfigError(error: unknown): void {
  const message = error instanceof Error ? error.message : 'Unknown configuration error';
  root.render(
    <StrictMode>
      <StartupError
        title="Configuration error"
        message={message}
        actionLabel="Reload page"
        onAction={() => {
          window.location.reload();
        }}
      />
    </StrictMode>,
  );
}

function renderApp(config: AppConfig): void {
  root.render(
    <StrictMode>
      <AuthProvider {...buildOidcConfig(config)}>
        <App config={config} />
      </AuthProvider>
    </StrictMode>,
  );
}

loadConfig().then(renderApp).catch(renderConfigError);
