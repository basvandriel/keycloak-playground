import { useAuth } from 'react-oidc-context';
import { Dashboard } from './components/Dashboard';
import { LoadingScreen } from './components/LoadingScreen';
import { LoginScreen } from './components/LoginScreen';
import { StartupError } from './components/StartupError';
import type { AppConfig } from './config';

function readProfileString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export function App({ config }: { config: AppConfig }) {
  const auth = useAuth();

  if (auth.error) {
    return (
      <StartupError
        title="Sign-in failed"
        message={auth.error.message || 'Keycloak sign-in did not complete.'}
        actionLabel="Try signing in again"
        onAction={() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          void auth.signinRedirect();
        }}
      />
    );
  }

  if (
    auth.isLoading ||
    auth.activeNavigator === 'signinRedirect' ||
    auth.activeNavigator === 'signoutRedirect'
  ) {
    const message =
      auth.activeNavigator === 'signoutRedirect'
        ? 'Signing you out…'
        : auth.activeNavigator === 'signinRedirect'
          ? 'Redirecting to Keycloak…'
          : 'Loading your session…';
    return <LoadingScreen message={message} />;
  }

  const accessToken = auth.user?.access_token;
  if (!auth.isAuthenticated || accessToken === undefined || accessToken === '') {
    return (
      <LoginScreen
        onSignIn={() => {
          void auth.signinRedirect();
        }}
        onSignInWithGitHub={() => {
          void auth.signinRedirect({
            extraQueryParams: { kc_idp_hint: 'github' },
          });
        }}
      />
    );
  }

  const displayName =
    readProfileString(auth.user?.profile.name) ??
    readProfileString(auth.user?.profile.preferred_username) ??
    'there';

  return (
    <Dashboard
      config={config}
      accessToken={accessToken}
      displayName={displayName}
      onSignOut={() => {
        void auth.signoutRedirect();
      }}
      onSignInAgain={() => {
        window.history.replaceState({}, document.title, window.location.pathname);
        void auth.signinRedirect();
      }}
    />
  );
}
