import { WebStorageStateStore } from 'oidc-client-ts';
import type { AuthProviderProps } from 'react-oidc-context';
import type { AppConfig } from './config';

export function buildOidcConfig(config: AppConfig): AuthProviderProps {
  const redirectUri = `${window.location.origin}/`;
  return {
    authority: config.authority,
    client_id: config.clientId,
    redirect_uri: redirectUri,
    post_logout_redirect_uri: redirectUri,
    response_type: 'code',
    scope: config.scope,
    // The SPA reads identity claims from the ID token and roles from the API,
    // so there is no need for an extra userinfo request.
    loadUserInfo: false,
    automaticSilentRenew: true,
    // Remove the authorization code and state from the URL after the callback.
    onSigninCallback: () => {
      window.history.replaceState({}, document.title, window.location.pathname);
    },
    // Tokens live in sessionStorage and disappear when the tab is closed.
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  };
}
